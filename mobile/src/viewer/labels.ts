// The names the displays put in the scene (CSS2DObject), which the page has
// elements for: drawn by the same renderer, over the rest, as large however
// far they are

import { MathUtils, Matrix4, OrthographicCamera, Scene, Sprite, SpriteMaterial, SRGBColorSpace, Texture, Vector3 } from 'three';
import type { Camera, Object3D, WebGLRenderer } from 'three';
import type { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

import { PageCanvas } from './elements.ts';

// In CSS pixels, as styles.css's .robot-frame-label
const SIZE = 11;
const PAD = 5;
const HEIGHT = 17;
const ROUND = 4;
const FAR = 1000;

interface Label {
  text: string;
  sprite: Sprite;
  seen: boolean;
}

export class Labels {
  private readonly ratio: number;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(0, 1, 1, 0, 0, 2 * FAR);
  private readonly labels = new Map<Object3D, Label>();

  constructor(ratio: number) {
    this.ratio = ratio;
    this.camera.position.z = FAR;
  }

  // width, height: of the view, in CSS pixels
  draw(renderer: WebGLRenderer, scene: Scene, camera: Camera, width: number, height: number): void {
    for (const label of this.labels.values()) {
      label.seen = false;
    }
    const seen: { label: Label; depth: number }[] = [];
    const projection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const at = new Vector3();
    scene.traverseVisible((object) => {
      // A flag, not instanceof: a plugin's may be of its own copy
      if (!(object as { isCSS2DObject?: boolean }).isCSS2DObject) {
        return;
      }
      const { element, center } = object as CSS2DObject;
      const label = this.labelOf(object, element.textContent ?? '');
      label.seen = true;
      at.setFromMatrixPosition(object.matrixWorld).applyMatrix4(projection);
      label.sprite.visible = at.z >= -1 && at.z <= 1;
      label.sprite.position.set(this.whole(((at.x + 1) / 2) * width), this.whole(((at.y + 1) / 2) * height), 0);
      // Down is up
      label.sprite.center.set(center.x, 1 - center.y);
      seen.push({ label, depth: at.z });
    });
    for (const [object, label] of this.labels) {
      if (!label.seen) {
        this.forget(object, label);
      }
    }
    if (seen.length === 0) {
      return;
    }
    // The nearest over the others
    seen.sort((a, b) => b.depth - a.depth).forEach(({ label }, i) => (label.sprite.renderOrder = i));
    this.camera.right = width;
    this.camera.top = height;
    this.camera.updateProjectionMatrix();
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = true;
  }

  dispose(): void {
    for (const [object, label] of this.labels) {
      this.forget(object, label);
    }
  }

  // On the screen's own pixels, so that its letters are sharp
  private whole(position: number): number {
    return Math.round(position * this.ratio) / this.ratio;
  }

  private labelOf(object: Object3D, text: string): Label {
    const known = this.labels.get(object);
    if (known?.text === text) {
      return known;
    }
    if (known) {
      this.forget(object, known);
    }
    const label = { text, sprite: this.written(text), seen: true };
    this.labels.set(object, label);
    this.scene.add(label.sprite);
    return label;
  }

  private forget(object: Object3D, { sprite }: Label): void {
    this.labels.delete(object);
    sprite.removeFromParent();
    sprite.material.map?.dispose();
    sprite.material.dispose();
  }

  private written(text: string): Sprite {
    const { ratio } = this;
    const canvas = new PageCanvas();
    const context = canvas.getContext('2d')!;
    const font = `${SIZE * ratio}px monospace`;
    context.font = font;
    canvas.width = MathUtils.clamp(Math.ceil(context.measureText(text).width + 2 * PAD * ratio), 1, 2048);
    canvas.height = Math.ceil(HEIGHT * ratio);
    const { width, height } = canvas;
    const round = ROUND * ratio;
    context.fillStyle = 'rgba(0, 0, 0, 0.55)';
    context.beginPath();
    context.arc(round, round, round, Math.PI, 1.5 * Math.PI);
    context.arc(width - round, round, round, 1.5 * Math.PI, 2 * Math.PI);
    context.arc(width - round, height - round, round, 0, 0.5 * Math.PI);
    context.arc(round, height - round, round, 0.5 * Math.PI, Math.PI);
    context.closePath();
    context.fill();
    context.font = font;
    context.textBaseline = 'middle';
    context.fillStyle = '#f1f3f6';
    context.fillText(text, PAD * ratio, height / 2);
    const map = new Texture(canvas as unknown as HTMLCanvasElement);
    map.colorSpace = SRGBColorSpace;
    map.generateMipmaps = false;
    map.needsUpdate = true;
    const sprite = new Sprite(new SpriteMaterial({ map, depthTest: false, depthWrite: false, transparent: true }));
    sprite.scale.set(width / ratio, height / ratio, 1);
    return sprite;
  }
}
