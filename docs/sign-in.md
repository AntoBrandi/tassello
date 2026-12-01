# Sign-in and roles

How Tassello's sign-in works, and what changes for those who upgrade to the version that brings
it. For using it, see the README's **Security** section.

## What it does

Everyone signs in with a username and a password, and has one of three roles. Each can do what
the roles before it can:

| Role | Can |
|---|---|
| **viewer** | Watch: cameras, maps, the robot model, logs, diagnostics, plots, the ROS graph, parameters, rosbags, the system monitor |
| **operator** | Also operate the robot: drive, send goals, press buttons, publish, call services, set parameters, record, play and repair rosbags, start and stop services, plugins' requests; read the robot's files and networks |
| **admin** | Also the robot's system: edit panels, terminals, change files and networks, save behavior tree files, delete rosbags, manage users |

**The server decides; the page only hides.** Every REST request and every WebSocket message is
checked against the user's role on the server. The page hides or disables what a role cannot
use, so that nobody presses a button that will be refused.

## How it is built

```
 browser ── POST /api/auth/login ──────────────► auth.ts: verify (passwords.ts),
         ◄─ Set-Cookie: tassello_session_<port>    open a session
         │
         ├─ GET/PUT /api/... (cookie) ─────────► http.ts: auth.require(req, apiRole(route))
         │
         └─ WebSocket /ws (cookie) ────────────► server.ts: auth.verifyUpgrade(req)
                                                    own page? signed in? else 403/401
                                                 session.ts: requiredRole(message) per message
```

| File | What it holds |
|---|---|
| `src/shared/auth.ts` | The roles, the password rules (shared by the page and the server), and `MESSAGE_ROLES`: the role of each WebSocket message. A `Record` over every message type, so a new message does not compile until it is given a role; an unknown one needs an admin |
| `src/server/passwords.ts` | scrypt hashing (`scrypt$N$r$p$salt$hash`), constant-time checks, rehashing at a new cost on the next sign-in |
| `src/server/users.ts` | `UserStore`: `users.json`, written whole by a rename, re-read when another process (the CLI) changes it. Refuses to leave no admin who can sign in |
| `src/server/auth.ts` | Sessions, the cookie, slowing down failed sign-ins, the default administrator and its first password, the `/api/auth/*` endpoints, `verifyUpgrade` for WebSockets |
| `src/server/http.ts` | `apiRole`: the role of each REST route; security headers on every response; files never read for a page (below) |
| `src/server/session.ts` | Refuses a message below its role, answering it as its kind expects (a request's error, a stream's status) |
| `src/server/users_cli.ts` | `tassello users ...` |
| `src/server/tokens.ts`, `tokens_cli.ts` | The access tokens this server gave hubs (`tokens.json`, SHA-256 only), `tassello tokens ...` |
| `src/server/hub_link.ts` | A hub's link (`/hub-link`): the commands of a hub's buttons, for an administrator's token only |
| `src/server/hub.ts`, `robots.ts`, `robot_link.ts`, `pairing.ts` | A hub's side (`--hub`): its robots (`robots.json`), what it relays to them, adding them |
| `src/client/auth.ts`, `src/client/account/` | Who is signed in, the sign-in page, the account menu, the users dialog |

**Panels say who sees them.** Each panel has a `minRole`, chosen by administrators in edit mode
(⋯ → *Visible to*: viewers and up, operators and up, administrators only). The server lists and
sends a panel only to those roles (`GET /api/panels` leaves the others out, `GET
/api/panels/<id>` answers 404), tells only their pages of its changes and its commands' states,
and runs its commands (`command.run`, `command.stop`) only for them. Panels saved before have
none: they are everyone's, as they were. New panels are for administrators until said
otherwise. Widgets have no role of their own: what one does is refused by the server, below its
role, with *Not allowed for your role: it takes an operator*, which the widget shows.

**Watching without signing in.** `--anonymous-role viewer` makes anyone who has not signed in a
viewer (a *Sign in* button in the header, to operate): for kiosk screens and wall displays, and
deployments that relied on an open dashboard. The default, `none`, asks everyone to sign in.

**Framing.** The page refuses to be framed (`frame-ancestors 'none'`, `X-Frame-Options: DENY`),
against clickjacking. `--frame-ancestors "'self' https://ops.example.com"` lets those sites frame
it, e.g. a Web Page widget of another Tassello; `X-Frame-Options` is then left out, as it cannot
list sites. The session cookie is `SameSite=Strict`, so a framed dashboard of another site is not
signed in: give it `--anonymous-role viewer`.

**Sessions.** Signing in sets a cookie holding 32 random bytes: `HttpOnly`, `SameSite=Strict`,
`Secure` over HTTPS, named after the port, since robots on one host share cookies. The server
keeps only the SHA-256 of each token, in `sessions.json`, so a restart signs nobody out. A
session ends:

- on sign-out;
- after 12 hours unused (`--session-idle`) or 7 days in all;
- when the user's password changes (except the session that changed its own);
- when the user is disabled or removed.

When a user's role changes, or their session ends, their open pages are disconnected and load
again, as who they are now or at the sign-in.

**Passwords made for someone** must be changed before anything else: the default
administrator's first one, and those an administrator sets (a new user, a reset). Such a session
can read `/api/auth/session`, change its password and sign out; every other request gets 403
*Choose a new password first*, and its WebSocket does not open. The page shows *Choose your
password* instead of the dashboard. Passwords set on the robot (`tassello users add`, `passwd`)
are the user's own, not to be changed.

**Failed sign-ins** are free 5 times per username and 20 per address. After that, each attempt
waits twice as long as the one before, up to 15 minutes (HTTP 429 with `Retry-After`). An unknown
username takes as long as a known one and gets the same answer.

**Other sites' pages.** A browser lets any website open a WebSocket to the robot, and a
`SameSite=Strict` cookie stops the session going with it. On top of that:

- the WebSocket opens only from the dashboard's own pages (`Origin` matching `Host` or
  `X-Forwarded-Host`);
- REST changes need the `X-Dashboard-Client` header, which another site's page cannot send;
- the page cannot be framed (`frame-ancestors 'none'`, `X-Frame-Options: DENY`).

**Hubs.** A hub (`tassello --hub`, see [fleet.md](fleet.md)) reaches a robot with an access
token the robot gave it: 32 random bytes, of which the robot keeps the SHA-256 (`tokens.json`),
made by its administrators (account menu, *Hubs reaching this robot…*, or `tassello tokens
add`), or by a hub's administrator signing in once as one of the robot's administrators, the
password not kept. The hub sends `Authorization: Bearer <token>` and names the user it acts for
(`X-Tassello-Acting-User`, `-Name`, `-Role`), never copying the page's headers or cookie. The robot
takes them for `<user>@<token name>` (`provider: 'hub'`), with the hub's role **capped by the
token's**:

- a wrong token is refused (401), even where anyone may watch (`--anonymous-role viewer`): it is
  never taken for someone who has not signed in;
- a token makes no tokens: managing them takes a session of the robot's administrators;
- removing a token, or lowering its role, closes its connections, as a sign-out does;
- the commands of a hub's buttons run on the robot only over the hub's link (`/hub-link`), with an
  administrator's token, never from a page's WebSocket (`/ws`), relayed or not;
- the hub keeps its robots' tokens in `robots.json` (0600, in the sign-in folder, never read for
  a page), and pins the certificate of a robot no authority vouches for, once confirmed.

A hub's own users reach every robot their role reaches (each robot's *Who reaches it*), on its
own ROS domain and those of the hub's panels they see; the hub checks it before relaying.

**Files never read for a page.** The sign-in folder is never read for a page, whatever the
role: not by the File Manager, its downloads (folders are archived without it), or the behavior
tree readers. A symbolic link to it counts as the folder itself. An operator can read the robot's
files but not the password hashes, which could be cracked offline into an admin password.

### On disk

```
~/.local/share/tassello/auth/      0700, or --auth-dir
├── users.json                     0600: users, roles, scrypt hashes, last sign-in
├── sessions.json                  0600: SHA-256 of the session tokens, who, when, from where
├── tokens.json                    0600: SHA-256 of the access tokens given hubs, their roles
├── robots.json                    0600, a hub's: its robots, their addresses and tokens
├── initial-admin-password         0600: admin's first password, until it is changed
└── providers.json                 0600 (yours to make): directories, identity providers
```

Back up `users.json` with the robot's configuration. Deleting `sessions.json` signs everybody
out. Deleting `users.json` makes a new `admin` at the next start.

## Company accounts

Besides the robot's own users, people can sign in with a **directory** (LDAP, Active Directory),
on the same form, choosing it under *Account*, or with an **identity provider** (OpenID Connect),
on its own page through a *Continue with…* button. Each is set up in `providers.json`, next to
`users.json`; the server reads it at start, and refuses to start if it is wrong, saying where.

**Roles come from groups**, at each sign-in: the highest role one of the user's groups is listed
under in `roles`, else `defaultRole`, else the sign-in is refused (*in no group allowed on this
robot*). Groups compare without case, and DNs without spaces around their commas.

**Such users are kept with the others**, from their first sign-in, without a password: they show
in *Users…* with where they come from, and can be disabled (they cannot sign in until enabled,
whatever the directory says) or removed. Their role and password cannot be changed here. Their
sessions end `sessionHours` after the sign-in (12), so that someone disabled in the directory is
out within it. A provider's username that is already a local user's, or another provider's, is
refused: nobody named `admin` in the directory becomes the robot's `admin`.

**A user is who the provider says, for good.** An identity provider's user is kept with its
`sub`, the provider's own id for them: a later sign-in under the same username but another `sub`
(the name renamed or given to someone else) is refused until an administrator removes the old
user. With `"usernameClaim": "email"`, the provider must have verified the address
(`email_verified`). A directory checks the password of the very entry it reads. Usernames are
sent to the directory as typed (`DOMAIN\ada`, `o'brien`, escaped); the one kept on the robot,
`usernameAttribute` or `usernameClaim`, must be letters, digits and `. _ @ -`, else the sign-in is
refused, saying so.

**Limits.** An address starts at most 120 identity provider sign-ins a minute (behind a reverse
proxy, everyone's address is the proxy's), and 1,000 can be
under way (10 minutes each), each with its own cookie, so that two tabs do not undo each other's.
A directory checks at most 8 sign-ins at once, each within three times its `timeoutSeconds`; it
answers 503 when busy or unreachable, which does not count as a failed sign-in. The provider's
keys are fetched again every hour, and when a token names a new one; a provider that cannot be
reached is not asked again for 30 seconds. Errors that are not the provider's or Tassello's
answer (a network error) are logged, and the sign-in page only says the provider cannot be
reached.

**Trying it** against real ones on your machine: [dev/sso](../dev/sso/README.md) starts Keycloak,
OpenLDAP and a Samba Active Directory in Docker, and Tassello on ROS 2 Humble against them, with
test accounts and a script that signs in as each.

**Keep a local administrator.** The robot refuses to disable or remove the last local one: when
the directory cannot be reached, someone can still sign in.

| File | What it holds |
|---|---|
| `src/server/providers.ts` | `providers.json`: reading and checking it, roles from groups |
| `src/server/ldap.ts` | LDAP and Active Directory sign-in, with [ldapts](https://github.com/ldapts/ldapts) |
| `src/server/oidc.ts` | OpenID Connect: discovery, PKCE, ID token checks (no dependency) |

### LDAP and Active Directory

```json
{"providers": [
  {"id": "corp", "type": "ldap", "flavor": "ad", "label": "Corporate account",
   "url": "ldaps://dc1.corp.example",
   "baseDn": "DC=corp,DC=example",
   "bindDn": "CN=svc-tassello,OU=Service Accounts,DC=corp,DC=example",
   "bindPasswordFile": "/etc/tassello/ldap-password",
   "roles": {"admin": ["CN=Robot Admins,OU=Groups,DC=corp,DC=example"],
             "operator": ["CN=Robot Operators,OU=Groups,DC=corp,DC=example"]},
   "defaultRole": "viewer"}
]}
```

With a service account (`bindDn`), the server binds as it, finds the user with `userFilter`,
binds as the user's DN with their password, then reads their groups as the service account.
Without one, it binds directly as `userDn` (`"{username}@corp.example"` in AD,
`"uid={username},ou=people,dc=example,dc=org"` in OpenLDAP) and reads their own entry.

| Option | Default | |
|---|---|---|
| `id` | | 1 to 32 of a-z, 0-9, `-`; in the URLs and the users file |
| `label` | the id | On the sign-in page |
| `flavor` | `ldap` | `ad`: Active Directory's attributes, and groups through groups |
| `url` | | `ldaps://host[:port]`, or `ldap://` with `startTls` |
| `startTls` | `false` | StartTLS on `ldap://`; without either, passwords cross the network readable (the server warns) |
| `caFile` | the system's | PEM file of the directory's certificate authority |
| `baseDn` | | Where users (and groups) are searched |
| `bindDn`, `bindPassword` / `bindPasswordFile` / `bindPasswordEnv` | | The service account |
| `userDn` | | Without a service account: who to bind as, with `{username}` |
| `userFilter` | AD: `sAMAccountName` or `userPrincipalName`; LDAP: `uid` | With `{username}`, escaped |
| `usernameAttribute` | AD `sAMAccountName`, LDAP `uid` | The username kept on the robot |
| `displayNameAttribute` | AD `displayName`, LDAP `cn` | |
| `groupAttribute` | `memberOf` | The user's groups, as DNs |
| `nestedGroups` | AD `true` | Also the groups of their groups (`LDAP_MATCHING_RULE_IN_CHAIN`) |
| `groupFilter`, `groupBaseDn` | | Directories without `memberOf`: e.g. `(&(objectClass=groupOfNames)(member={dn}))` |
| `roles`, `defaultRole`, `sessionHours` | `{}`, `null`, `12` | As above |
| `timeoutSeconds` | `10` | |

Try it on the robot, as the server's user: `tassello users check corp ada` asks for ada's
password, and prints the groups found (a `*` before those listed in `roles`) and the role they
give. A directory that cannot be reached answers *cannot be reached: try again, or sign in with
a local account* (503), and is logged; a wrong password, *Wrong username or password*, slowed
down as the local ones.

### OpenID Connect

```json
{"providers": [
  {"id": "sso", "type": "oidc", "label": "Microsoft",
   "issuer": "https://login.microsoftonline.com/<tenant id>/v2.0",
   "clientId": "<application (client) id>",
   "clientSecretEnv": "TASSELLO_SSO_SECRET",
   "redirectUri": "https://robot.example/api/auth/oidc/sso/callback",
   "groupsClaim": "roles",
   "roles": {"admin": ["Robot.Admin"], "operator": ["Robot.Operator"]}}
]}
```

Register the robot at the provider as a web application, with `redirectUri` as its redirect (or
reply) URI: the robot's address as people open it, then `/api/auth/oidc/<id>/callback`. A sign-in
started at another of the robot's addresses (its IP, another name) first moves to that one, as
the browser keeps the sign-in's cookie by address. The
browser goes to the provider and comes back; the robot itself must reach the provider's
discovery, keys and token endpoint (for a private CA: `NODE_EXTRA_CA_CERTS`).

| Option | Default | |
|---|---|---|
| `issuer` | | Its discovery is at `<issuer>/.well-known/openid-configuration` |
| `clientId` | | |
| `clientSecret` / `clientSecretFile` / `clientSecretEnv` | | None: a public client, PKCE only |
| `redirectUri` | | `https://…/api/auth/oidc/<id>/callback` (`http://` only on localhost) |
| `scopes` | `openid profile email` | Add `groups` where the provider needs it |
| `usernameClaim` | `preferred_username` | `email`, `upn`… |
| `displayNameClaim` | `name` | |
| `groupsClaim` | `groups` | `roles` for Entra ID's app roles |
| `signOutAtProvider` | `true` | Signing out of the robot signs out at the provider too (RP-initiated logout), if its discovery has an `end_session_endpoint`; else the provider's session signs them in again at once |
| `postLogoutRedirectUri` | the dashboard: `redirectUri` without `api/auth/oidc/<id>/callback` | Where the provider sends the browser back after signing out: register it at the provider too (Keycloak: *Valid post logout redirect URIs*, Entra ID: the redirect URIs) |
| `roles`, `defaultRole`, `sessionHours`, `timeoutSeconds` | | As above |

| Provider | `issuer` | Groups |
|---|---|---|
| Microsoft Entra ID | `https://login.microsoftonline.com/<tenant id>/v2.0` | App roles in the registration, assigned to groups: `"groupsClaim": "roles"`. (The `groups` claim lists group ids, and none past 200.) |
| Okta | `https://<org>.okta.com/oauth2/default` | A `groups` claim in the authorization server, and the `groups` scope |
| Keycloak | `https://<host>/realms/<realm>` | A *Group Membership* mapper (full path off), or client roles |
| Google | `https://accounts.google.com` | No groups: `defaultRole`, with the users allowed by the OAuth consent screen |
| ADFS | `https://<host>/adfs` | A claim rule sending the groups as `groups` |

The server checks, as OpenID Connect asks: the authorization code flow with **PKCE** (S256); a
**state** kept on the server and in a cookie of the browser that started (`SameSite=Lax`, 10
minutes, used once), so that nobody's code can be slipped into another's browser; the ID token's
**signature** with the provider's published keys, fetched again when a new key appears (RS, PS,
ES and EdDSA only: never `none`, nor HMAC), its **issuer**, **audience** (and `azp`), **time**
(2 minutes of clock skew) and **nonce**. When the ID token lacks the username or the groups,
they are read from the userinfo endpoint, for the same subject only. A refusal sends the browser
back to the sign-in with the reason.

### Adding other providers

`AuthUser.provider` says where an account comes from (`'local'`, `'none'` with `--no-auth`,
`'hub'` for a hub's users, or a provider's id: those three are reserved). A new kind of provider only has to produce an `ExternalProfile` (username, name,
groups); `Auth.signInExternal` gives the role, keeps the user and opens the session. SAML 2.0 is
the next one, for the providers that offer nothing else; most offer OpenID Connect too.

## What happens when it ships

This is a **breaking change**: anyone who upgrades must sign in from then on.

**On the first start after upgrading**, the robot has no users, so the server creates `admin`,
an administrator, with a random password, and logs where it is (e.g. `journalctl -u tassello`):

```
No users yet: created the user admin, an administrator. Its password is in
/home/robot/.local/share/tassello/auth/initial-admin-password (cat it as the server's user);
signed in, it is changed at once.
```

The page shows the sign-in. Signed in as `admin` with that password, it asks for a new one
before anything else, then deletes the file. Until then nobody can use the dashboard: there is
no default password anyone could guess, so the robot is safe, not open.

Not wanted? Create users before the first start (`tassello users add`), and no `admin` is made.
Or give `TASSELLO_ADMIN_PASSWORD` to the first start, and `admin` gets that password, with no
change asked: for fleets provisioned by script.

**For those who upgrade:**

| Who | What changes | What to do |
|---|---|---|
| A robot run as a systemd service | Signing in as `admin` needs the password from the robot | As the service's user: `cat ~/.local/share/tassello/auth/initial-admin-password`, sign in, choose a password |
| A fleet of robots | Each has its own users | `Environment=TASSELLO_ADMIN_PASSWORD=...` in the unit for the first start, or `echo "$PASSWORD" \| tassello users add ops --role admin` in the provisioning |
| Phones and tablets on the home screen, wall displays | They sign in once, then again after 12 hours unused or after 7 days | Raise `--session-idle` for displays; give them a viewer account |
| Anyone not an admin | No edit mode; what their role cannot do is refused, and says so | Give each person the role they need |
| Their panels | Kept as they were, visible to everyone; new ones administrators' only | *Visible to* in each panel's ⋯ menu |
| Kiosk screens, wall displays, an open dashboard | Ask to sign in | `--anonymous-role viewer`: they watch without signing in |
| A Tassello shown in another's Web Page widget | Refused in a frame | `--frame-ancestors` with the other's address, and `--anonymous-role viewer` |
| Robots on a trusted network that want things as before | Nothing, with `--no-auth` | Add `--no-auth` to the command; the server warns at every start |
| Behind a reverse proxy | Works as before. The proxy's own login may now be redundant | Forward `X-Forwarded-Proto` and `X-Forwarded-Host`; note that failed sign-ins slow down by the proxy's address |
| Served over plain HTTP | Works, but passwords cross the network readable; the server warns | `--tls-cert` and `--tls-key`, or HTTPS at the proxy |
| Organizations with LDAP, AD or single sign-on | Nothing until `providers.json` is made | See *Company accounts*: keep a local administrator |
| Pages open on a robot while it upgrades | They reconnect, are refused, and go to the sign-in | Nothing |

**For plugins** (`tassello/sdk` and `tassello/server` change, as a new minor version may):

- their requests need an operator, their streams a viewer, unless their handlers say otherwise
  (`ctx.handle(name, handler, { role: 'viewer' })`);
- the server side gets `session.user` (`username`, `displayName`, `role`) to refuse more;
- the page side gets `currentUser()` and `may(role)`, optional helpers;
- a plugin's REST calls or `fetch` from its widgets need the session cookie, which the browser
  sends by itself, and the `X-Dashboard-Client` header for changes.

Plugins that only use the SDK keep working for operators and admins. A plugin whose widgets
change things for viewers will see those requests refused.

**Rolling back** to the previous version needs nothing: it ignores the `auth` folder, which stays
for the next upgrade.

### Before releasing

- [ ] `npm run typecheck`, `npm test`, `npm run build`, on Humble and Jazzy
- [ ] On a robot: `admin` with the password of `initial-admin-password`, the forced change, the
      file gone after it; signing in and out; a
      viewer, an operator and an admin each see and can do what the table says
- [ ] A role changed in *Users…* reaches that user's open page at once
- [ ] HTTPS with `--tls-cert`, and behind a proxy (nginx, Caddy): cookie `Secure`, WebSocket upgrades
- [ ] Phones: the sign-in page, password managers filling it, the account menu
- [ ] Company accounts, against real ones: Active Directory over `ldaps://` (nested groups), an
      OpenLDAP with StartTLS, Entra ID or Keycloak; `tassello users check`; a user disabled in
      *Users…*; a directory switched off (the 503, local sign-in still working)
- [ ] The CHANGELOG's breaking change is at the top of the release notes, with the one-line
      `tassello users add` for those who upgrade
