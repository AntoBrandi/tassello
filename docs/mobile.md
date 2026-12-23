# Phones that reach a robot by themselves

What a robot's Tassello does for a native app on phones: it is found on the network, gives each
phone a key of its own, says how the robot is, and serves the code of its widgets. The app itself
is in the making, in a repository of its own; nothing here is needed to use the dashboard in a
phone's browser, which works as before.

The app keeps a list of robots and connects to each directly. It holds no widget: each robot
serves its own, Tassello's and its plugins', as it serves browsers the page. So an app shows robots
of other versions of Tassello than its own, and a new widget on a robot needs no new app. What the
two agree on is little, in `src/shared/mobile.ts`, under one number, `MOBILE_CONTRACT`.

| | | Who |
|---|---|---|
| `_tassello._tcp` | The robot's announcement on its network | Anyone on it |
| `GET /api/identity` | Which robot this is | Anyone |
| `POST /api/auth/devices` | A key for a phone | With a password, or a code shown on the page |
| `POST /api/auth/devices/<id>/proof` | The robot proves it gave the key | Anyone |
| `GET /api/status` | How the robot is, for the list | A viewer |
| `GET /api/mobile` | The widgets' code | A viewer |

The rest is what the page uses: the REST API and the WebSocket (`/ws`), with the phone's key in an
`Authorization: Bearer` header instead of a cookie.

## Found on the network

The robot announces itself with mDNS (Bonjour, zeroconf) as a `_tassello._tcp` service, on its
Ethernet and Wi-Fi networks as they come and go, its own hotspot included. Not on VPNs, which do
not carry such announcements, nor on containers' networks. Avahi may run besides.

- **Its name** is `--name "Warehouse 1"`, else the computer's. Two robots of one name on a network:
  the second is announced as `Warehouse 1 (2)`.
- **Its id** (`id` in the TXT record) is made at random at the first start and kept in
  `identity.json`, in the sign-in folder: the robot stays the same one when its address changes. A
  disk copied to another robot makes another id there, told by `/etc/machine-id`.
- **`--no-announce`** turns the announcement off. It says nothing that `GET /api/identity` does not
  say to anyone who asks, but it says it unasked.

A robot in a container needs the host's network (`--network host`) to be found. Otherwise, and
from other subnets or through a VPN, it is added by its address or by a code, which holds its
addresses.

```bash
avahi-browse -rt _tassello._tcp     # what a phone finds
```

## Keys

A phone signs in once, with its user's password or by scanning a code, and gets a **key**: 32
random bytes, of which the robot keeps the SHA-256 (`devices.json`, 0600). It then acts as its user,
with their role at that moment.

**A code** is shown on the robot's page: account menu, *Phones…*, *Add a phone*. Everyone signed in
may show one for themselves, administrators for anyone. It adds one phone, within five minutes, and
the next one shown replaces it. It holds the robot's id and name, the addresses it may be reached
at, the SHA-256 of its certificate if it serves HTTPS, and the code itself:
`tassello://robot?v=1&i=…&n=…&f=…&c=…&a=…`.

**A key ends**

- when the phone is removed: in *Phones…*, by its user or an administrator, or by the phone itself;
- when its user's password changes, or the user is disabled or removed;
- after 90 days unused.

Its connections close at once. A role changed reaches them at once too.

**A key does less than its user**: it manages no users, no hubs' tokens and no other phones. An
administrator's key can still open terminals and change files, as they do.

**Before it sends its key**, a phone asks the robot to prove it is the one that gave it: anyone on
a network may announce a copied id. The phone sends 16 random bytes or more (`nonce`), and the
robot answers with an HMAC that takes the key's hash to make. Over HTTPS the certificate's
fingerprint is part of it, so that nobody can pass on the robot's answer as their own. **Over HTTP
someone on the network can**, and can read the key as it goes by: serve robots over HTTPS
(`--tls-cert`, `--tls-key`) on networks you do not trust.

With `--no-auth` there are no keys: a phone does anything without one, as a browser does.

## How the robot is

`GET /api/status` is what the list of robots shows, asked every few seconds while it is open:

```json
{
  "battery": 82, "charging": true, "emergencyStop": false,
  "diagnostics": { "level": "warning", "errors": 0, "warnings": 1, "stale": 0,
                   "worst": { "name": "lidar", "message": "Dirty" } }
}
```

`null` is what the robot does not say. By default the battery is that of `/battery_state`, else of
the first topic by name of type `sensor_msgs/msg/BatteryState`, and the diagnostics those of
`/diagnostics`, on the server's ROS domain. They are followed from the first request until ten
minutes after the last. The first answers may lack what has not been received yet.

A robot that says it its own way says so in a plugin:

```js
activate(ctx) {
  let stopped = null;
  ctx.node.createSubscription('std_msgs/msg/Bool', '/emergency_stop', (m) => { stopped = m.data; });
  ctx.provideStatus(() => ({ emergencyStop: stopped }));
}
```

`battery` is 0 to 100. What the function leaves out stays as the server found it; `null` hides it.

## The widgets' code

`GET /api/mobile` lists the modules a phone runs to show the robot's widgets: Tassello's own
(`dist/mobile/index.js`), then those of the plugins that have one:

```json
"tassello": { "client": "dist/client.js", "mobile": "dist/mobile/index.js" }
```

Each is one file of plain JavaScript, at most 16 MB, named by its SHA-256: a phone fetches it again
only when it changed. What such a module may use is part of the app's work and not settled yet.
