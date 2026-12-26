import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('./cli.ts', import.meta.url));

// No ROS environment and a timeout: a regression fails, it starts no server
const env = { ...process.env };
delete env.ROS_DISTRO;
delete env.AMENT_PREFIX_PATH;

// Refused before the ROS environment is looked for
function refusesTlsWith(...args: string[]) {
  const { status, stderr } = spawnSync(process.execPath, [CLI, '--tls', ...args], { encoding: 'utf8', env, timeout: 10_000 });
  assert.equal(status, 2);
  assert.match(stderr, /--tls makes its own certificate: give either --tls or --tls-cert and --tls-key/);
}

test('--tls makes its own certificate: not with --tls-cert and --tls-key', () => {
  refusesTlsWith('--tls-cert', 'a.pem', '--tls-key', 'b.pem');
});

test('--tls with --tls-cert alone is refused for --tls, not for the missing key', () => {
  refusesTlsWith('--tls-cert', 'a.pem');
});
