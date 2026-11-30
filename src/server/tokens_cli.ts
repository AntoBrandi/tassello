// tassello tokens ...: the access tokens this robot gives hubs (tassello
// --hub), managed on the robot: one per hub, or the same token for a whole
// fleet, given on the standard input, which the hub is given too (tassello
// robots add ... --token-stdin). A hub's administrator can also make one by
// signing in on the robot once, from the hub's page (pairing).

import path from 'node:path';
import { parseArgs } from 'node:util';

import { isRole, ROLE_LABELS, type Role } from '../shared/auth.ts';
import { TokenStore } from './tokens.ts';
import { readSecret } from './users_cli.ts';
import { defaultAuthDirectory, errorMessage } from './util.ts';

export const TOKENS_USAGE = `Usage: tassello tokens <command> [--auth-dir <dir>]

  list                          the tokens, their roles and last use
  add <name> [--role <role>] [--stdin]
                                a new token for a hub (role: viewer, operator,
                                admin; admin if not given: the hub's buttons
                                run their commands only with an
                                administrator's), printed once. --stdin: the
                                token given on the first line of the standard
                                input, e.g. the same on every robot of a fleet
  role <name> <role>            changes a token's role
  remove <name>                 the hub no longer reaches this robot

A hub's users reach this robot with their own role, never above the token's.
The tokens are in ~/.local/share/tassello/auth/tokens.json (only their
SHA-256) unless --auth-dir: run the command as the server's user.`;

function role(value: string | undefined): Role {
  if (!isRole(value)) {
    throw new Error(`A role is viewer, operator or admin, not "${value ?? ''}"`);
  }
  return value;
}

// The exit code
export async function tokensCommand(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    options: {
      'auth-dir': { type: 'string' },
      role: { type: 'string' },
      stdin: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
  const [command, name, extra] = positionals;
  const dir = values['auth-dir'] ? path.resolve(values['auth-dir']) : defaultAuthDirectory();
  const tokens = new TokenStore(path.join(dir, 'tokens.json'));
  try {
    await tokens.load();
    switch (command) {
      case 'list': {
        const all = tokens.list();
        if (all.length === 0) {
          console.log(`No tokens in ${tokens.file}: no hub reaches this robot. Add one with tassello tokens add <name>`);
        }
        for (const token of all) {
          const used = token.lastUsed ? new Date(token.lastUsed).toLocaleString() : 'never';
          console.log(`${token.name}\t${ROLE_LABELS[token.role]}\tlast used: ${used}`);
        }
        return 0;
      }
      case 'add': {
        requireName(name);
        const given = values.stdin ? await readSecret('Token: ') : undefined;
        const made = await tokens.add(name, values.role === undefined ? 'admin' : role(values.role), given);
        console.error(`Added ${made.info.name}, ${ROLE_LABELS[made.info.role].toLowerCase()}`);
        if (!values.stdin) {
          console.error('The token, shown only now: give it to the hub (tassello robots add ... --token-stdin)');
          console.log(made.token);
        }
        return 0;
      }
      case 'role': {
        requireName(name);
        const changed = await tokens.setRole(name, role(extra));
        console.log(`${changed.name} is now ${ROLE_LABELS[changed.role].toLowerCase()}'s`);
        return 0;
      }
      case 'remove':
        requireName(name);
        if (!(await tokens.remove(name))) {
          throw new Error(`No token ${name}`);
        }
        console.log(`Removed ${name}: its hub no longer reaches this robot`);
        return 0;
      default:
        console.error(`Unknown command "${command ?? ''}"\n\n${TOKENS_USAGE}`);
        return 2;
    }
  } catch (e) {
    console.error(`tassello tokens: ${errorMessage(e)}`);
    return 1;
  }
}

function requireName(name: string | undefined): asserts name is string {
  if (!name) {
    throw new Error('Which token? tassello tokens --help');
  }
}
