// tassello robots ...: the robots a hub reaches (tassello --hub), managed on
// the hub as its page's Robots dialog does: added with a token the robot gave
// (tassello tokens add on the robot; the same on every robot of a fleet), or
// by signing in on the robot as one of its administrators, once. Changes the
// robots file a running hub reads again.

import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { isRole, ROLE_LABELS } from '../shared/auth.ts';
import { forgetToken, pairRobot, UntrustedCertificate } from './pairing.ts';
import { agentFor } from './robot_link.ts';
import { checkMinRole, checkRobotId, checkRobotName, checkTags, RobotStore } from './robots.ts';
import { readSecret } from './users_cli.ts';
import { defaultAuthDirectory, errorMessage } from './util.ts';

export const ROBOTS_USAGE = `Usage: tassello robots <command> [--auth-dir <dir>]

  list                          the robots this hub reaches
  add <id> <address> [--name <name>] [--tags <a,b>] [--min-role <role>]
      [--token-stdin | --user <robot administrator>] [--fingerprint <sha256>]
                                a robot, e.g. tb3-1 https://10.0.0.21:8080.
                                --token-stdin: the token the robot gave
                                (tassello tokens add on it), on the first line
                                of the standard input. --user: signs in on the
                                robot as that administrator (password asked)
                                to make one. --fingerprint: the robot's
                                certificate's, when no authority vouches for it
                                (shown when it is missing). --min-role: who on
                                the hub reaches it (viewer)
  remove <id>                   the robot forgets the hub's token too

The hub reaches its robots when started with --hub. The robots are in
~/.local/share/tassello/auth/robots.json (with their tokens) unless
--auth-dir: run the command as the server's user.`;

// The exit code
export async function robotsCommand(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    options: {
      'auth-dir': { type: 'string' },
      name: { type: 'string' },
      tags: { type: 'string' },
      'min-role': { type: 'string' },
      'token-stdin': { type: 'boolean', default: false },
      user: { type: 'string' },
      fingerprint: { type: 'string' },
      role: { type: 'string' },
    },
    allowPositionals: true,
  });
  const [command, id, address] = positionals;
  const dir = values['auth-dir'] ? path.resolve(values['auth-dir']) : defaultAuthDirectory();
  const robots = new RobotStore(path.join(dir, 'robots.json'));
  try {
    await robots.load();
    switch (command) {
      case 'list': {
        const all = robots.sorted();
        if (all.length === 0) {
          console.log(`No robots in ${robots.file}: add one with tassello robots add <id> <address> --token-stdin`);
        }
        for (const robot of all) {
          const tags = robot.tags.map((tag) => `#${tag}`).join(' ');
          console.log(`${robot.id}\t${robot.name}\t${robot.url}\t${tags}\t${ROLE_LABELS[robot.minRole]}s and up`);
        }
        return 0;
      }
      case 'add': {
        const robotId = checkRobotId(id);
        if (!address) {
          throw new Error('Which address? tassello robots --help');
        }
        if (values['token-stdin'] === (values.user !== undefined)) {
          throw new Error('Either --token-stdin, or --user and the robot administrator’s password');
        }
        if (values.role !== undefined && !isRole(values.role)) {
          throw new Error(`A role is viewer, operator or admin, not "${values.role}"`);
        }
        const token = values['token-stdin'] ? await readSecret('Token: ') : undefined;
        const password = values.user !== undefined ? await readSecret(`Password of ${values.user} on the robot: `) : undefined;
        let paired;
        try {
          paired = await pairRobot({
            url: address,
            fingerprint: values.fingerprint ?? null,
            token,
            login: values.user !== undefined ? { username: values.user, password: password ?? '' } : undefined,
            hubName: os.hostname(),
            role: isRole(values.role) ? values.role : 'admin',
          });
        } catch (e) {
          if (e instanceof UntrustedCertificate) {
            console.error(`${e.message}:\n  ${e.fingerprint}\nIf it is the robot's, add it again with --fingerprint ${e.fingerprint}`);
            return 1;
          }
          throw e;
        }
        await robots.add({
          id: robotId,
          name: checkRobotName(values.name, robotId),
          url: paired.url,
          tags: checkTags(values.tags),
          minRole: checkMinRole(values['min-role']),
          token: paired.token,
          fingerprint: paired.fingerprint,
          added: new Date().toISOString(),
        });
        console.log(`Added ${robotId}: ${paired.info.hostname}, Tassello ${paired.info.version}`);
        if (new URL(paired.url).protocol === 'http:') {
          console.error('Reached over HTTP: its token crosses the network readable. Use HTTPS (--tls, or --tls-cert, on the robot)');
        }
        return 0;
      }
      case 'remove': {
        const robot = robots.get(checkRobotId(id));
        if (!robot) {
          throw new Error(`No robot ${id}`);
        }
        const agent = agentFor(robot.url, robot.fingerprint);
        await forgetToken({ url: robot.url, agent }, robot.token)
          .catch((e: unknown) => console.error(`The robot was not told to forget the token: ${errorMessage(e)}`))
          .finally(() => agent.destroy());
        await robots.remove(robot.id);
        console.log(`Removed ${robot.id}`);
        return 0;
      }
      default:
        console.error(`Unknown command "${command ?? ''}"\n\n${ROBOTS_USAGE}`);
        return 2;
    }
  } catch (e) {
    console.error(`tassello robots: ${errorMessage(e)}`);
    return 1;
  }
}
