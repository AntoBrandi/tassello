// rclnodejs's JavaScript code of the ROS interfaces, without which it cannot
// use them: rclnodejs makes it when installed, for the packages sourced then.
// Those sourced since (a robot's own installation, a workspace), or rebuilt
// with new interfaces, are made here at start, before anything uses them: by
// rclnodejs's own generator, as it makes them when installed, run on a prefix
// of their own (their ament index entries, their share folders linked). Its
// own fallback misses the interfaces of services and actions, and makes a
// whole prefix's while the server waits.
//
// The code holds for one ROS distribution: its messages' fields, and how they
// lie in memory (since Lyrical, sequences have two flags more). Another's
// crashes the process: all of it is made again when the distribution is not the
// one it was made for (a robot upgraded, a folder two systems share).

import { spawn } from 'node:child_process';
import { constants, existsSync, promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

import { errorMessage, tasselloRoot, type Logger } from './util.ts';

// Where the ament index lists each package's interfaces
const INDEX = path.join('share', 'ament_index', 'resource_index', 'rosidl_interfaces');
const GENERATION_TIMEOUT_MS = 5 * 60_000;
// In rclnodejs's generated folder, the distribution its code was made for:
// written here, and lost whenever rclnodejs makes all of it itself
const DISTRO_FILE = '.tassello-distro';
// A message whose code shows its sequences' layout
const LAYOUT_PROBE = path.join('std_msgs', 'std_msgs__msg__UInt8.js');
const BEFORE_LYRICAL = ['foxy', 'galactic', 'humble', 'iron', 'jazzy', 'kilted'];

export interface MissingPackage {
  name: string;
  // The prefix (of AMENT_PREFIX_PATH) it is installed in
  prefix: string;
}

// The files rclnodejs makes of a package's interfaces, from its entry in the
// ament index: msg/Pose.msg, msg/Pose.idl give <pkg>__msg__Pose.js. The
// services' and actions' parts are made with them.
export function expectedFiles(pkg: string, index: string, blocked: (name: string) => boolean = () => false): string[] {
  const files = new Set<string>();
  for (const line of index.split('\n')) {
    const match = /^([\w-]+)\/(\w+)\.(msg|srv|action|idl)$/.exec(line.trim());
    if (match && !blocked(match[2])) {
      // msg-common: msg, as rclnodejs names them
      files.add(`${pkg}__${match[1].split('-')[0]}__${match[2]}.js`);
    }
  }
  return [...files];
}

// The packages of the prefixes whose code is not all made: the first of each
// name, as the prefixes overlay those after them
export async function missingPackages(
  prefixes: string[],
  generatedRoot: string,
  blocklist: { pkgName?: string; interfaceName?: string }[] = [],
): Promise<MissingPackage[]> {
  const seen = new Set<string>();
  const missing: MissingPackage[] = [];
  const filters = blocklist.map((f) => ({
    pkg: f.pkgName ? new RegExp(f.pkgName) : null,
    name: f.interfaceName ? new RegExp(f.interfaceName) : null,
  }));
  for (const prefix of prefixes) {
    let packages: string[];
    try {
      packages = await fs.readdir(path.join(prefix, INDEX));
    } catch {
      continue;
    }
    for (const name of packages.sort()) {
      if (seen.has(name)) {
        continue;
      }
      seen.add(name);
      const applying = filters.filter((f) => !f.pkg || f.pkg.test(name));
      if (applying.some((f) => !f.name)) {
        continue;
      }
      let index: string;
      try {
        index = await fs.readFile(path.join(prefix, INDEX, name), 'utf8');
      } catch {
        continue;
      }
      const expected = expectedFiles(name, index, (interfaceName) => applying.some((f) => f.name?.test(interfaceName)));
      const made = new Set(await fs.readdir(path.join(generatedRoot, name)).catch(() => [] as string[]));
      if (expected.some((file) => !made.has(file))) {
        missing.push({ name, prefix });
      }
    }
  }
  return missing;
}

// What to do when rclnodejs has no code of an interface, after its error
export function missingCodeHint(message: string): string {
  return /message required does not exist/i.test(message)
    ? `${message}. Tassello makes the code of the interfaces sourced when it starts: restart it with their workspace sourced, or run npx generate-ros-messages in ${tasselloRoot()}`
    : message;
}

function rclnodejsRoot(): string {
  return path.dirname(createRequire(import.meta.url).resolve('rclnodejs/package.json'));
}

// Runs one of rclnodejs's generators: rejects with what it said if it fails
function generate(script: string, env: Record<string, string> = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const onOutput = (data: Buffer) => {
      output = (output + data.toString()).slice(-2000);
    };
    child.stdout.on('data', onOutput);
    child.stderr.on('data', onOutput);
    const timer = setTimeout(() => child.kill('SIGKILL'), GENERATION_TIMEOUT_MS);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(output.trim() || (signal ? `killed by ${signal}` : `exit code ${code}`)));
      }
    });
  });
}

// Whether the code is of the distribution: null if it cannot be told, made by
// rclnodejs itself and of the same layout
export async function codeMatches(generatedRoot: string, distro: string): Promise<boolean | null> {
  const madeFor = await fs.readFile(path.join(generatedRoot, DISTRO_FILE), 'utf8').catch(() => null);
  if (madeFor !== null) {
    return madeFor.trim() === distro;
  }
  const probe = await fs.readFile(path.join(generatedRoot, LAYOUT_PROBE), 'utf8').catch(() => null);
  const flags = !BEFORE_LYRICAL.includes(distro);
  return probe !== null && probe.includes('is_rosidl_buffer') !== flags ? false : null;
}

// Makes all the code again unless it is known to be of the distribution
// sourced: once after an install, then whenever the distribution changes. To
// be called before rclnodejs is loaded. Throws if the code is another
// distribution's and cannot be made: rclnodejs would crash with it.
export async function matchMessageCode(
  distro: string,
  logger: Pick<Logger, 'info'>,
  root = rclnodejsRoot(),
  make: () => Promise<void> = () => generate(path.join(root, 'scripts', 'generate_messages.cjs')),
): Promise<void> {
  const generatedRoot = path.join(root, 'generated');
  const matches = await codeMatches(generatedRoot, distro);
  if (matches) {
    return;
  }
  const byHand = `run npx generate-ros-messages in ${tasselloRoot()} with ROS 2 ${distro} sourced, as a user who may write in ${generatedRoot}`;
  const problem = `rclnodejs's code of the ROS interfaces is of another ROS 2 distribution than ${distro}, and would crash`;
  // Checked first: a generation begins by deleting what is there
  const readOnly = existsSync(generatedRoot)
    ? await fs.access(generatedRoot, constants.W_OK).then(() => false, () => true)
    : false;
  if (readOnly) {
    if (matches === false) {
      throw new Error(`${problem}: ${byHand}`);
    }
    logger.info(`Cannot tell which ROS 2 distribution rclnodejs's code of the ROS interfaces is of: if not ${distro}, ${byHand}`);
    return;
  }
  logger.info(`Making rclnodejs's code of the ROS interfaces for ROS 2 ${distro}`);
  const started = Date.now();
  try {
    await make();
    await fs.writeFile(path.join(generatedRoot, DISTRO_FILE), `${distro}\n`);
  } catch (e) {
    throw new Error(`Could not make rclnodejs's code of the ROS interfaces for ROS 2 ${distro} (${errorMessage(e)}): ${byHand}`);
  }
  logger.info(`Made in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}

// Makes the code of the packages sourced whose code is missing; says what it
// did, or why it could not, and goes on: those packages stay unusable then
export async function makeMessageCode(logger: Logger): Promise<void> {
  const prefixes = (process.env.AMENT_PREFIX_PATH ?? '').split(path.delimiter).filter(Boolean);
  let root: string;
  try {
    root = rclnodejsRoot();
  } catch (e) {
    logger.warn(`Cannot find rclnodejs to check its code of the ROS interfaces: ${errorMessage(e)}`);
    return;
  }
  const generatedRoot = path.join(root, 'generated');
  let blocklist: { pkgName?: string; interfaceName?: string }[] = [];
  try {
    blocklist = JSON.parse(await fs.readFile(path.join(root, 'rosidl_gen', 'blocklist.json'), 'utf8'));
  } catch {
    // None
  }
  const missing = await missingPackages(prefixes, generatedRoot, blocklist);
  if (missing.length === 0) {
    return;
  }
  const names = missing.map((p) => p.name).join(', ');
  const worker = path.join(root, 'rosidl_gen', 'generate_worker.cjs');
  if (!existsSync(worker)) {
    logger.warn(
      `rclnodejs has no code of the interfaces of ${names}: run npx generate-ros-messages in ${tasselloRoot()} with them sourced`,
    );
    return;
  }
  logger.info(`Making rclnodejs's code of the ROS interfaces it has not, of ${missing.length} package(s): ${names}`);
  const started = Date.now();
  const prefix = await fs.mkdtemp(path.join(os.tmpdir(), 'tassello-interfaces-'));
  try {
    await fs.mkdir(path.join(prefix, INDEX), { recursive: true });
    for (const pkg of missing) {
      await fs.copyFile(path.join(pkg.prefix, INDEX, pkg.name), path.join(prefix, INDEX, pkg.name));
      await fs.symlink(path.join(pkg.prefix, 'share', pkg.name), path.join(prefix, 'share', pkg.name));
    }
    await generate(worker, { WORKER_TARGET_PATH: prefix });
  } catch (e) {
    logger.warn(
      `Could not make rclnodejs's code of the interfaces of ${names} (${errorMessage(e)}): run npx generate-ros-messages in ${tasselloRoot()} with them sourced, as a user who may write in ${generatedRoot}`,
    );
    return;
  } finally {
    await fs.rm(prefix, { recursive: true, force: true });
  }
  const left = await missingPackages(
    missing.map((p) => p.prefix).filter((p, i, all) => all.indexOf(p) === i),
    generatedRoot,
    blocklist,
  );
  const still = left.filter((p) => missing.some((m) => m.name === p.name));
  if (still.length > 0) {
    logger.warn(`rclnodejs's code of some interfaces of ${still.map((p) => p.name).join(', ')} could not be made`);
  }
  logger.info(`Made in ${((Date.now() - started) / 1000).toFixed(1)} s`);
}
