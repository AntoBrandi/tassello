// A robot's description (URDF) as three.js objects: its meshes, from the
// robot's ROS packages (through the REST API of the server it is reached on),
// its materials as ROS reads them, and the arrows that show a joint's motion
// (an arc around a revolute joint's axis, a straight arrow along a prismatic
// one's).

import {
  ConeGeometry,
  CylinderGeometry,
  FileLoader,
  Group,
  LoadingManager,
  Mesh,
  TorusGeometry,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import URDFLoader, { type URDFJoint, type URDFLink, type URDFRobot } from 'urdf-loader';

import type { TargetApi } from '../../../api.ts';
import { inTurns, measure, readStl } from './mesh_files.ts';

// Without one given, the API of the shown panel's target (shownApi): for the
// plugins' displays of before, which do not give their viewer's (a display's
// api)

// package:// is resolved by URDFLoader.packages; a file:// path into a ROS
// package's share directory (xacro's $(find ...)) is mapped to its package
function meshUrl(url: string, api: TargetApi): string {
  const shared = /^file:\/\/.*\/share\/([^/]+)\/(.+)$/.exec(url);
  return shared ? api.packageUrl(shared[1], shared[2]) : url;
}

// A mesh resource's URL, as a marker gives it: package://, a file:// into a
// package's share directory, or http(s)://. api: of the robot's server (a
// display's api).
export function resourceUrl(url: string, api: TargetApi): string {
  const packaged = /^package:\/\/([^/]+)\/(.+)$/.exec(url.trim());
  return packaged ? api.packageUrl(packaged[1], packaged[2]) : meshUrl(url.trim(), api);
}

// A mesh, from the robot's packages: STL and OBJ of the material given,
// Collada with its own. Rejects if it cannot be loaded.
export async function loadMeshResource(url: string, material: Material, api: TargetApi): Promise<Object3D> {
  return (await readMesh(resourceUrl(url, api), new LoadingManager()))(material);
}

// What a mesh's file gives: a mesh of the material, unless it has its own. All
// those made share the file's geometries.
type MeshFile = (material: Material) => Object3D;

async function readMesh(url: string, manager: LoadingManager): Promise<MeshFile> {
  const extension = url.split('?')[0].split('.').pop()?.toLowerCase();
  if (extension === 'stl') {
    const data = await new FileLoader(manager).setResponseType('arraybuffer').loadAsync(url);
    const geometry = await inTurns(readStl(data as ArrayBuffer));
    return (material) => new Mesh(geometry, material);
  }
  if (extension === 'dae') {
    const collada = await new ColladaLoader(manager).loadAsync(url);
    if (!collada) {
      throw new Error(`Invalid Collada file ${url}`);
    }
    await measured(collada.scene);
    return copiesOf(collada.scene);
  }
  if (extension === 'obj') {
    const group = await new OBJLoader(manager).loadAsync(url);
    await measured(group);
    const copy = copiesOf(group);
    return (material) => {
      const object = copy();
      for (const mesh of meshesOf(object)) {
        mesh.material = material;
      }
      return object;
    };
  }
  throw new Error(`No loader for ${url}`);
}

function meshesOf(object: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  object.traverse((child) => {
    if (child instanceof Mesh) {
      meshes.push(child);
    }
  });
  return meshes;
}

// The object itself, then copies
function copiesOf(object: Object3D): () => Object3D {
  let given = false;
  return () => {
    const copy = given ? clone(object) : object;
    given = true;
    return copy;
  };
}

async function measured(object: Object3D): Promise<void> {
  for (const { geometry } of meshesOf(object)) {
    await inTurns(measure(geometry));
  }
}

// As ROS's URDF parser (and so RViz) does, unlike urdf-loader: a material
// defined with its colour in one link's visual, then named alone in others,
// e.g. <material name="black"/>, has that colour everywhere
function resolveMaterials(urdf: string): Document {
  const document = new DOMParser().parseFromString(urdf, 'text/xml');
  const defined = new Map<string, Element>();
  for (const material of document.querySelectorAll('material[name]')) {
    if (material.children.length > 0 && !defined.has(material.getAttribute('name')!)) {
      defined.set(material.getAttribute('name')!, material);
    }
  }
  for (const material of document.querySelectorAll('material[name]')) {
    const definition = defined.get(material.getAttribute('name')!);
    if (material.children.length === 0 && definition) {
      for (const child of definition.children) {
        material.append(child.cloneNode(true));
      }
    }
  }
  return document;
}

export interface LoadedRobot {
  robot: URDFRobot;
  // Resolves with the meshes that could not be loaded, once all the others are
  meshes: Promise<string[]>;
}

// Throws if the description is not a robot's. onMesh: a mesh came, or failed.
// api: of the robot's server (a display's api).
export function loadRobot(
  urdf: string,
  onProgress: (loaded: number, total: number) => void,
  onMesh: () => void,
  api: TargetApi,
): LoadedRobot {
  const manager = new LoadingManager();
  const loader = new URDFLoader(manager);
  loader.parseCollision = false;
  // A package's folder: its files' URLs without their path
  loader.packages = (name: string) => api.packageUrl(name, '').replace(/\/$/, '');
  const failed: string[] = [];
  // By URL: a robot's wheels are often one file
  const files = new Map<string, Promise<MeshFile>>();
  let meshes = 0;
  let loaded = 0;
  loader.loadMeshCb = async (url, _manager, material, done) => {
    const from = meshUrl(url, api);
    meshes++;
    // Until it is in the robot: the manager knows of its file only
    manager.itemStart(url);
    try {
      const file = files.get(from) ?? readMesh(from, manager);
      files.set(from, file);
      done((await file)(material));
    } catch (e) {
      failed.push(url);
      done(null as unknown as Object3D, e instanceof Error ? e : new Error(String(e)));
    }
    onMesh();
    onProgress(++loaded, meshes);
    manager.itemEnd(url);
  };
  const robot = loader.parse(resolveMaterials(urdf));
  if (Object.keys(robot.links).length === 0) {
    throw new Error('it has no links');
  }
  if (meshes === 0) {
    return { robot, meshes: Promise.resolve(failed) };
  }
  return {
    robot,
    meshes: new Promise((resolve) => {
      manager.onLoad = () => resolve(failed);
    }),
  };
}

export function isJoint(object: Object3D): object is URDFJoint {
  return (object as URDFJoint).isURDFJoint === true;
}

export function childLink(joint: URDFJoint): URDFLink | undefined {
  return joint.children.find((child) => (child as URDFLink).isURDFLink) as URDFLink | undefined;
}

// The meshes of the link itself: not those of the links below its joints, nor
// the display's own helpers
export function linkMeshes(link: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  const visit = (object: Object3D) => {
    for (const child of object.children) {
      if (isJoint(child) || child.userData.helper) {
        continue;
      }
      if (child instanceof Mesh) {
        meshes.push(child);
      }
      visit(child);
    }
  };
  visit(link);
  return meshes;
}

// An arc of a circle in the xy plane, turning counterclockwise about +z
export function turnArrow(radius: number, material: Material): Object3D {
  const arrow = new Group();
  const tube = radius * 0.07;
  const arc = 1.5 * Math.PI;
  arrow.add(new Mesh(new TorusGeometry(radius, tube, 8, 48, arc), material));
  const head = new Mesh(new ConeGeometry(tube * 2.8, tube * 7, 16), material);
  // Its +y along the arc's tangent at its end
  const tangent = new Vector3(-Math.sin(arc), Math.cos(arc), 0);
  head.position.set(radius * Math.cos(arc), radius * Math.sin(arc), 0).addScaledVector(tangent, tube * 3);
  head.rotation.z = arc;
  arrow.add(head);
  return arrow;
}

// Along +z, from the joint
export function straightArrow(length: number, material: Material): Object3D {
  const arrow = new Group();
  // Built along +y, then turned to +z
  const shape = new Group();
  shape.rotation.x = Math.PI / 2;
  const shaft = new Mesh(new CylinderGeometry(length * 0.05, length * 0.05, length * 0.7, 12), material);
  shaft.position.y = length * 0.35;
  const head = new Mesh(new ConeGeometry(length * 0.14, length * 0.3, 16), material);
  head.position.y = length * 0.85;
  shape.add(shaft, head);
  arrow.add(shape);
  return arrow;
}

// Frees an object's geometries, and its materials but those kept
export function disposeObject(object: Object3D, keep: Set<Material>): void {
  object.traverse((child) => {
    if (child instanceof Mesh) {
      child.geometry.dispose();
      for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
        if (!keep.has(material)) {
          material.dispose();
        }
      }
    }
  });
}
