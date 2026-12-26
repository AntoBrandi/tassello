# Fleets: robots on one dashboard

Each robot runs its own Tassello, as usual. One more Tassello, started with `--hub` (on a PC,
a server, or one of the robots), shows them all: its panels and widgets reach the robots'
Tassellos through it, each with its own robot and ROS domain.

- **A panel's robot.** A panel reaches this server, one robot, or a robot **chosen when
  viewing** (from the top bar, among all the robots or those of a tag): one Navigation panel
  serves the whole fleet, and a widget added to it is there for every robot.
- **A widget's robot.** Widgets of one panel may each reach their own robot, or their own ROS
  domain: robot A's camera next to robot B's, or robot A live next to a bag of robot A replayed
  on another domain.
- **Widgets of several robots.** The **Fleet** widget lists the robots side by side, reached or
  not, with fields of their topics (their batteries' charge...); plugins make their own with
  `useRobots` and `RobotScope` ([plugins.md](plugins.md#several-robots)).

The page stays on the hub's site, signed in once: the hub relays its widgets' WebSockets and
requests to each robot as they are (`/robots/<id>/ws`, `/robots/<id>/api/...`), and the robot does
what it does for its own pages: images compressed, points thinned, the teleop stopped when its
stream stops. A robot need not be reachable from the browsers, only from the hub.

```
 browser ── hub (tassello --hub) ─┬─ /robots/tb1/... ── robot tb1 (tassello)
                                  ├─ /robots/tb2/... ── robot tb2 (tassello)
                                  └─ its own ROS graph, panels, users
```

Without `--hub`, Tassello is as it was: it reaches its own robot only, and robots are neither
listed nor shown. A robot needs no option to be reached by a hub: only the access token it gave it.

## Adding robots

On the hub, an administrator adds robots in the account menu, **Robots…**: they are the hub's,
for all its panels, which name them by id. A robot is added in one of two ways:

- **Sign in on the robot, once**, as one of its administrators: the robot makes an access token
  for the hub (named `hub-<hub's hostname>`), and the hub keeps the token, not the password.
- **A token it gave**: made on the robot, by its administrators (**Hubs reaching this robot…** in
  the account menu, or `tassello tokens add hub-ops`), shown once.

Each robot has an id (in the panels and the URLs: not changed later), a name, tags (groups: `amr`,
`lab`), and who on the hub reaches it (viewers and up, by default).

For a fleet, the same token can be given to every robot and to the hub, e.g. when making the
robots' images:

```bash
# On each robot (or in its image), as the server's user
echo "$FLEET_TOKEN" | tassello tokens add hub-ops --role admin --stdin
# On the hub
echo "$FLEET_TOKEN" | tassello robots add tb1 https://10.0.0.21:8080 --name "TurtleBot 1" --tags amr --token-stdin
tassello robots add tb2 https://10.0.0.22:8080 --tags amr --user admin   # signs in, asks the password
tassello robots list
tassello robots remove tb2                                                 # the robot forgets the token
```

A running hub reads the changes of `robots.json` (in `~/.local/share/tassello/auth/`, 0600: it
holds the tokens) within seconds.

### Who does what on a robot

The hub's users reach a robot as themselves (`ada@hub-ops` in its log and for its plugins), with
their role on the hub, **never above the token's**: with an operator's token, the hub's
administrators are operators there. The robot checks every request and message as it does its
own pages'. The robot's own panels and users are not the hub's: a robot shows the hub nothing of
its sign-in.

- **Buttons.** A button of the hub's panels reaching a robot runs its command there, as the hub
  saved it: the hub asks the robot, over the link it keeps to it (`/hub-link`), to run it, only
  with an **administrator's token** (whoever makes the hub's panels then runs commands on the
  robot, as its administrators do). A page never sends a command, to the hub or to the robot.
  The command runs on the widget's ROS domain, its state and output shown on every page of the
  hub.
- **Terminals, files, networks**: as the robot's administrators and operators have them, for the
  hub's users whose role (and the token's) allows it.
- **ROS domains.** The hub's users reach a robot's own domain, and the other domains of it that
  the hub's panels they see reach (administrators any).

Removing a token on the robot (or lowering its role) closes the hub's connections to it, at once
from its page, within seconds from the command line; the hub's widgets reaching it say the robot
refused the hub.

### HTTPS

Over HTTP, the token crosses the network readable, as passwords do: serve the robots over HTTPS
(`--tls`, or `--tls-cert` and `--tls-key`). A certificate no authority vouches for (`--tls`'s,
mkcert's) is shown when the robot is added, its fingerprint to check on the robot. With `--tls`,
the robot prints it at every start; of a file:

```bash
openssl x509 -noout -fingerprint -sha256 -in cert.pem
```

Confirmed, the hub pins it: it sends its token to that certificate only, and says so if the
robot's certificate changes (remove the robot and add it again). `--tls`'s certificate is kept
from one start to the next (in `~/.local/share/tassello/auth/tls/`) and renewed about every 26
months: the hub must then add the robot again.

**A robot of the hub turned to HTTPS** (`--tls` or `--tls-cert` on one added as `http://…`): its
port no longer answers HTTP, so the hub no longer reaches it until it is added again at its
`https://` address. Under the same id, the hub's panels find it as before; its name, tags and who
reaches it are given again.

```bash
# On the hub, before the robot is restarted: the robot forgets the hub's token
tassello robots remove tb1
# Once it is restarted with --tls: the SHA-256 it printed at start
tassello robots add tb1 https://10.0.0.21:8080 --user admin --fingerprint <sha256>
```

Removed after the restart, the robot cannot be told to forget the token: remove it there
(`tassello tokens list`, `tassello tokens remove hub-…`). With one token for the whole fleet, do
remove the robot after its restart: it keeps the token, and is added again with it
(`--token-stdin`). Turned back to HTTP, the robot must likewise be added again.

### Versions

The hub relays the pages' messages as they are: the hub and its robots run versions of Tassello
of the same protocol (`PROTOCOL_VERSION`, raised only when the messages change). A robot of
another one is shown **Another version** in the Robots dialog, and its widgets say so: upgrade
them to the same.

## Panels

In edit mode, **⋯ → Robot…** chooses what a panel's widgets reach:

- **This server**: the hub's own ROS graph, as without a hub.
- **A robot**: one of the hub's.
- **Chosen when viewing**, among all the robots, those of tags, or some: the top bar then has a
  robot picker, and the URL says which (`#/navigation@tb1`), to bookmark. *Shown first* picks
  one until another is chosen.

and on which **ROS domain** of it: its own, or another (`ROS_DOMAIN_ID`), on which the robot's
Tassello joins with a node of its own, its terminals, commands and bags running there too.

Each widget and status widget may reach its own robot and domain (**Robot** and **ROS domain** in
its properties): one that keeps its panel's robot keeps its domain unless it names one; one that
names another robot reaches that robot's own domain unless it names one. Such a widget shows its
robot and domain in its corner. The properties list what it reaches: a topic field suggests its
robot's topics, a file its robot's files.

A widget whose robot the hub does not have (removed, or a panel of another hub imported) shows it,
and reaches nothing else: **⋯ → Robot…** replaces the robots the panel names that the hub does
not have. A robot not reached (off, refused, of another version) shows why over its widgets, which
reconnect when it is back.

**⋯ → Import from a robot…** imports a robot's own panels into the hub, each reaching that robot
(on the domain it had there): one panel to keep up to date, rather than a copy on each robot.
Uploaded images and behavior trees resolve on the robot a widget reaches: those of imported panels
stay on their robot.

## The Fleet widget

The robots of a selection (*All robots*, a `#tag`, some, *This server*), one a row: reached or
not, their computer and ROS domain, and **Columns** of their topics' latest messages, one a line
as the Plot's series:

```
/battery_state.percentage Battery
/odom.twist.twist.linear.x Speed
/diagnostics_agg.status[0].level Health
```

**A row opens**: a panel whose robot is chosen when viewing, for the robot of the row. Robots
added to the hub later appear in *All robots* and in their tags'. At most 50 robots a widget:
each is a WebSocket of the page's.

## Robots that cannot reach the hub

A VPN or a NAT may let the hub reach its robots and not them reach it. What a robot reaches of the
hub's computer by itself (a fleet's server there: a map store, a sync hub), it reaches through the
hub's link instead: the hub **forwards** that port, and the robot's Tassello listens for it on its
own `127.0.0.1`, each connection made there carried by the link to the hub's port, its bytes as
they are (HTTP, its long waits and its uploads, any TCP).

```
tassello --hub --forward 8471            # the robots reach the hub's 127.0.0.1:8471 at their own 127.0.0.1:8471
tassello --hub --forward 10.0.0.2:9000   # a host of the hub's side
```

Plugins forward theirs with `ctx.forwardToRobots(port)` ([plugins.md](plugins.md#the-servers-side)).
A robot listens only for a hub whose token is an administrator's, on its loopback only, each port
from 1024; the hub's **Robots…** status of each robot (`RobotStatus.forwards`) says whether it does,
or why not (the port taken there). The robot's program then reaches `http://127.0.0.1:8471` while
the hub's link is up, and tries again as it would a server down while it is not.

## Plugins

The hub loads its own plugins' page code, never a robot's: install on the hub the plugins whose
widgets its panels show (their server side may stay on the robots, where those widgets' requests
go). A plugin's widget reaching a robot whose plugin is another version, or missing, says so.

Plugin widgets made before this (`connection` imported from `tassello/sdk`) reach their panel's
robot only; those that ask for theirs (`useConnection()`) and say so (`robotAware: true`) may
reach their own: see [plugins.md](plugins.md#the-robot).

## Limits

- Each widget reaching a robot shares its page's WebSocket to that robot and domain: a panel of 5
  robots is 5 WebSockets to the hub, and 5 from the hub to the robots, for each page.
- The hub relays a page's connection to a robot one to one: a robot watched by 10 pages sends its
  camera 10 times, to the hub.
- Every signed-in user of the hub reaches every robot their role reaches (each robot's *Who
  reaches it*): panels choose what they show, not what their users may reach.
