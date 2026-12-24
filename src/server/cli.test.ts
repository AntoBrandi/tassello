import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('./cli.ts', import.meta.url));

test('--tls makes its own certificate: not with --tls-cert and --tls-key', () => {
  // Refused before the ROS environment is looked for
  const { status, stderr } = spawnSync(process.execPath, [CLI, '--tls', '--tls-cert', 'a.pem', '--tls-key', 'b.pem'], { encoding: 'utf8' });
  assert.equal(status, 2);
  assert.match(stderr, /--tls makes its own certificate: give either --tls or --tls-cert and --tls-key/);
});
