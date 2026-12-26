# Changelog

Tassello follows [semantic versioning](https://semver.org): before 1.0, a new minor version may
change the plugin API (`tassello/sdk`, `tassello/viewer`, `tassello/server`, `tassello/vite`), as
noted here.

## Unreleased

- **HTTPS with no files to make** (`--tls`): at its first start Tassello makes a key and a
  self-signed certificate, and keeps them in the sign-in folder (`tls/`). Browsers warn once per
  device: compare the SHA-256 printed at start. No HSTS is sent with it. The certificate is renewed
  with the same key about every 26 months, when hubs and paired phones must pair with the robot
  again. A page with no warning still takes `--tls-cert` and `--tls-key`, or a proxy. A hub that
  reaches the robot over HTTP must add it again, at its `https://` address (see
  [docs/fleet.md](docs/fleet.md#https)).

## 2.1.0

- **For a native app on phones**, [in the making](https://github.com/AntoBrandi/tassello-mobile) (see
  [docs/mobile.md](docs/mobile.md)):
  - The robot **announces itself on its network** (mDNS, `_tassello._tcp`), as `--name` or the
    computer's name, with an id of its own. **On by default**: `--no-announce` turns it off.
  - **Phones** have a key of their own, given for a password or for a code shown on the page
    (account menu, **Phones…**), where they are listed and removed.
  - `GET /api/status` says how the robot is: battery, charging, emergency stop, the worst of the
    diagnostics. A plugin says what the server does not find with `ctx.provideStatus()`
    (`tassello/server`).
  - `GET /api/mobile` serves the widgets' code for phones: Tassello's, and that of plugins with a
    `mobile` module in their `package.json`.
  - **Plugins' widgets on phones**: written with `tassello/native`, built with `tasselloMobile()`
    of `tassello/vite`, in `tassello create-plugin`'s template (see
    [docs/plugins.md](docs/plugins.md#on-phones)).
  - A **demo robot** for the app to hold, simulated (`dist/demo`), for who has none at hand.

- **Laser scans and point clouds stay on the walls while the robot turns** (Navigation, Robot
  Viewer): each is placed where its sensor was when it was taken, not where it is when it comes.

- **Robot Viewer**: the points of scans and clouds are of the size asked for on high-density
  screens too, where they were twice as large. A robot's meshes load faster, and without holding up
  the rest of the panel: each file is read once, however many links show it, and STL files a little
  at a time.

- **File Manager**: an entry stays selected once it is renamed, or moved, where the selection was
  lost.

- **Arm Teleop**: joints that slide (a gripper, a lift) read in millimetres, where they read as if
  they turned; long names lose what they all start with, where they were all cut to it.

- **Terminal**: a full screen program (htop, tmux) is found as it was once the page is reloaded,
  where it no longer followed the mouse, and showed the cursor it had hidden; a terminal restarted
  from one has its cursor back.

- **Networking**: its Share dialog’s button to show the password is an icon, where its word was
  written down the dialog.

- **Behavior Tree Inspector**: following the running nodes, the view stays on those that keep
  running, where a planner ticked every second moved it back and forth.

- **Behavior Tree Editor**: a double click on a node at the graph's edge opens it, where the first
  click brought its properties over it and the second fell on them; a subtree of a tree the file
  has is no longer drawn as a node in no library, and says which file it is in.

- `tassello/vite` builds plugins right whatever `NODE_ENV` is: not `production`, their widgets
  failed in the page.

## Up to 2.0.0

- **ROS 2 Lyrical**: checked on it, with CycloneDDS and Fast DDS, as on Humble and Jazzy; the
  tests now run on Humble, Jazzy, Kilted and Lyrical.

- **Another ROS 2 distribution than the one Tassello was installed with** no longer crashes it at
  start: rclnodejs's code of the ROS interfaces, which is of one distribution, is made again when
  it changes (and once after an install), in a few seconds. If its folder cannot be written,
  Tassello says what to run instead of starting.

- **Rosbags**: recording all topics but some (**Exclude**) works on Jazzy and later, whose
  `ros2 bag record` refused the option.

- **Behavior Tree Editor's palette**: a node dropped off the nodes goes by the nearest one that
  takes it, as shown while dragging (it was not added); dropped back on the palette, or with
  Escape, it is not added. Clicked with no selection, or with one that takes no other child, it
  goes after the nearest ancestor whose parent takes it, else into the control node nearest the
  root (it was refused); a click right after a cancelled drag is no longer ignored. The palette is
  resized by its right edge (with the arrows, Home and End when focused; double click: its width
  again), kept by the browser.

- **Viewers in plugins' widgets** (`tassello/viewer`): `ViewerView`'s `tools` and `viewTools`, a
  widget's buttons in the view's toolbar (before Reset, and after it); a display's
  `context.follow(object, onStop?)`, the view kept on a moving object until panned;
  `viewerFeatures` says a Tassello has them.

- **Robots that cannot reach the hub** reach its ports through its link: `tassello --hub --forward
  [host:]port` (repeatable), or a plugin's `ctx.forwardToRobots(port, { host? })` (`tassello/server`,
  with `ctx.hub`); each robot listens on its own `127.0.0.1:<port>`, for a hub whose token is an
  administrator's, and its status says so (`RobotStatus.forwards`). For a VPN or a NAT that lets
  the hub reach its robots, not them reach it. See [docs/fleet.md](docs/fleet.md#robots-that-cannot-reach-the-hub).

- **Fleets: robots on one dashboard.** A Tassello started with `--hub` (the ROS parameter `hub`)
  reaches other robots' Tassellos, listed by its administrators (account menu, **Robots…**, or
  `tassello robots add`), each added by signing in on it once as one of its administrators, or
  with an access token it gave (`tassello tokens add`, or **Hubs reaching this robot…** on it;
  the same token for a whole fleet). The hub relays its pages' WebSockets and REST requests to the
  robots (`/robots/<id>/ws`, `/robots/<id>/api/...`) as they are, signed in once, the robots
  reached from the hub only. A robot's certificate no authority vouches for is pinned once
  confirmed. Without `--hub`, nothing changes. See [docs/fleet.md](docs/fleet.md).
  - **A panel's robot**: this server, a robot, or one **chosen when viewing** among all the
    robots, a tag or some, from the top bar (`#/<panel>@<robot>`): one panel for a fleet. The
    panel's **ROS domain** is a domain of its robot (**⋯ → Robot…**, `robot`, `robotPicker` and
    `domainId` in its file).
  - **A widget's robot and domain**: each widget and status widget may reach its own (**Robot**,
    **ROS domain** in its properties, `robot` and `domainId` in the panel's file), shown in its
    corner: robot A's camera next to robot B's, or a bag replayed on another domain next to the
    robot live, on this server too.
  - **Fleet**, a widget: the robots of a selection side by side, reached or not, with fields of
    their topics as columns; a row opens a panel for that robot.
  - **Import from a robot** (**⋯**): a robot's own panels become the hub's, reaching it.
  - A widget whose robot the hub does not have, or does not reach (off, refused, another version),
    says so and reaches nothing else; **⋯ → Robot…** replaces the robots a panel names that the
    hub does not have.
  - A hub's users act on a robot as `<user>@<token name>`, with their role on the hub never above
    the token's; a wrong token is refused even with `--anonymous-role viewer`; removing a token
    closes its connections. The hub's buttons run their commands on the robot over the hub's link
    (`/hub-link`), with an administrator's token only; a page never sends one.
  - `GET /api/info`: what a server runs (`ServerInfo`). `PROTOCOL_VERSION` (`hello.protocol`): a
    hub reaches robots of the same.
- **Plugin API** (`tassello/sdk`): `useConnection()`, `useApi()` (`TargetApi`: topics, files (`fs`),
  uploads, `imageUrl`, `packageUrl`), `useTarget()`, `useMay(role)`, and for several robots the
  `robots` property kind, `useRobots(selection)` (the robots of a selection, `'*'`, `'#tag'` or ids:
  the page's own helpers for selections, such as `resolveSelection`, are not part of the API),
  `RobotScope`, `useRobot()`, `useRobotStatus()`. `robotAware: true` in a widget's (or status
  widget's) definition lets it reach a robot of its own. `connection`, `fsApi` and `imageUrl` are
  now the shown panel's (`connection` sends `command.*` to the page's server);
  `chartNow(connection?)`; `useCommandState(panelId, widgetId, robot?)`, and `command.run` /
  `command.stop` take the widget's `robot`. `tassello/viewer`: a display's `this.connection` and
  `this.api` are its viewer's; `loadRobot`, `loadMeshResource` and `resourceUrl` take a `TargetApi`
  (the shown panel's if not given).
- `tassello/server`: a hub's users' `session.user.provider` is `'hub'`.

- **Rosbags: Repair.** A bag whose recording did not end (the recorder killed, the robot turned
  off) has no `metadata.yaml`, and `ros2 bag` does not play it: *Repair* (beside the bag's
  warning, or in its **⋯** menu) writes it from the bag's files, as `ros2 bag reindex` does, but
  for compressed bags too, which Humble's reindex skips. Each file is read whole, as rosbag2 will
  read it, its messages counted by topic over the bag's time span; the metadata is written in the
  version of the QoS rosbag2 stored with the topics (Humble's 5, Jazzy's 9), and Humble and
  Jazzy's `ros2 bag info` and `ros2 bag play` read it. A file cut short counts up to its last
  whole chunk; one of which nothing can be read is left out, and said so. The file being recorded
  when a compressed bag's recording stopped is compressed as rosbag2 would have, beside it;
  nothing else of the bag changes. One bag at a time, its progress shown to every page,
  cancelled at will; a bag still open in another process, or just written to, is refused.
- `BagsRequest` (`tassello/sdk`): `repair` and `cancel-repair`; `BagInfo.repairable` and
  `BagInfo.repair` (the progress), and `BagRepair`.

- **Robot Viewer pan.** Besides its zoom, the viewer opens, and Reset goes back, centred where
  saved with the panel: *Pan x* and *Pan y* in its properties (metres from the robot along the
  fixed frame's x and y), or, in edit mode, dragging the viewer with the right (or middle)
  button, which moves it, in 2D as in 3D, along the ground. Restored after a reload or a restart
  of the server.
- `ViewerView` (`tassello/viewer`): `pan` (`{ x, y }`) and `onPanChange(pan)`, for a plugin's
  viewer to do the same.
- **A ROS domain per panel.** A panel's widgets may reach the nodes of another ROS domain than
  the server's (**⋯ → ROS domain…** in edit mode, `domainId` in its file): a robot and its
  simulation, or two robots, each with its panels on one dashboard. The page connects on the
  domain of the panel it shows (`/ws?domain=<id>`), and the server joins each domain asked for
  with a node of its own, kept until it stops. The panel's terminals, button commands and
  rosbags run with its `ROS_DOMAIN_ID`. Administrators may open any domain, the others the
  server's and those of the panels they see. The top bar shows a panel's domain when it is not
  the server's. `/api/topics?domain=<id>` lists a domain's topics.
- **Logs: a fair share for each node.** The 10,000 messages of the ROS log the server and the
  page keep are shared among the nodes that logged them: a node flooding the log loses its own
  oldest messages first, never those of a quiet node (of N nodes, each keeps at least its latest
  10,000 / N, or all it logged). A burst over 500 messages in a tenth of a second skips the
  flooding node's the same way.
- **Status bar: ROS domain.** The `ROS_DOMAIN_ID` the panel's widgets reach, its own or the
  server's, with a label of your own; *Mark another domain* shows it in yellow when it is not
  the server's.
- Plugin API: `PluginSession.domainId` and `ctx.nodeOf(session)` (`tassello/server`), the node
  on a page's domain; `connection.domainId` and `connection.serverDomainId` (`tassello/sdk`).
  The `hello` message has `domainId` and `serverDomainId`.
- The *Visible to* dialog's choices are laid out as cards, as the *ROS domain* one's.
- **Robot Viewer zoom.** The viewer opens, and Reset goes back, at a zoom saved with the panel:
  *Zoom* in its properties (1 fits the robot, 2 is twice as close), or, in edit mode, scrolling
  on the viewer, which shows the zoom it opens at (a scroll is one change, undone at once; a
  drag still moves the widget). Restored after a reload or a restart of the server.
- `ViewerView` (`tassello/viewer`): `zoom` and `onZoomChange(zoom)`, for a plugin's viewer to do
  the same.
- **Teleop on rails.** A button in the Teleop widget locks the pads to one axis at a time, as on
  a track: the one first pushed, until the pads are released. Going forward does not turn,
  turning does not move (nor, omnidirectional, x with y). *On rails* is how the widget starts.
- **Twist Mux controls.** Operators lock and release a twist_mux's locks from their cards (a
  release asks twice; a lock with a timeout is not released from here), and, when twist_mux's
  joystick relay feeds the mux, switch it between *Autonomous* and *Manual* and step its turbo
  up and down (the linear velocities, turning alone) or reset it, in a bar under the toolbar,
  as a joystick's buttons do: goals to the relay's `twist_mux_msgs` actions. The relay does not
  publish its turbo steps: the widget reads them in the velocities it publishes for the
  joystick's commands, follows them through its actions' goals, whoever sends them, and knows
  them when it starts or resets; until then, the steps they may be. The velocities at full
  stick at those steps, from its `turbo.*` parameters. *Controls* turns them off.
- `TwistMuxState.relay` (`MuxRelay`, `src/shared/twist_mux.ts`): the joystick relay feeding the
  mux, found by its actions, with its priority, turbo and steps. A new `twistmux.control`
  message, an operator's, answered with what was done (`connection.controlTwistMux`).

- **Sign-in and roles.** Everyone signs in with a username and a password, and is a viewer
  (watches), an operator (also drives and operates the robot) or an administrator (also the
  panels, terminals, files, networks and users). The server checks the role of every request and
  WebSocket message, and what it refuses is said in the widget: *Not allowed for your role*. Edit
  mode is for administrators. **Breaking:** a robot without users gets one, `admin`, whose random password is in
  `~/.local/share/tassello/auth/initial-admin-password` (or is `TASSELLO_ADMIN_PASSWORD`), to be
  changed at the first sign-in; `--no-auth` keeps the old behaviour.
- Passwords an administrator makes for someone (a new user, a reset) are changed at their first
  sign-in, before anything else.
- Passwords hashed with scrypt; sessions in HttpOnly, SameSite=Strict cookies, ending when
  signed out, unused for 12 hours (`--session-idle`), after 7 days, or when the password changes;
  failed sign-ins slowed down by username and address; sign-ins and changes of users logged.
- Users managed in the page (account menu, *Users…*) or on the robot: `tassello users list`,
  `add`, `passwd`, `role`, `disable`, `enable`, `remove`. Users change their own password.
- HTTPS: `--tls-cert` and `--tls-key`.
- Other sites' pages can no longer reach the robot through a visitor's browser: WebSockets open
  from the dashboard's own pages only (before: terminals, networks and deleting rosbags only),
  every change of the REST API needs the dashboard's header, and the page cannot be framed (but by the sites of `--frame-ancestors`).
- Panels say who sees them: `minRole` (*Visible to* in the panel's ⋯ menu: viewers and up,
  operators and up, administrators only), enforced by the server: its list, the panel, its
  changes and its commands' states and runs. Panels saved before are everyone's; new panels are
  administrators' until said otherwise; exported and imported with it.
- `--anonymous-role viewer`: anyone not signed in watches as a viewer, signing in to operate
  (kiosks, wall displays, deployments that relied on an open dashboard).
- `--frame-ancestors`: the sites whose pages may frame the dashboard, e.g. a Web Page widget of
  another Tassello (before and by default, none).
- Plugins: handlers declare who may use them, `ctx.handle(name, handler, { role })` and
  `ctx.stream(name, handler, { role })`, an operator's for requests and a viewer's for streams if
  not said, the server refusing the others before calling them; `session.user` on the server
  side; `currentUser()` and `may(role)` of `tassello/sdk`, optional helpers.
- Robot Viewer: a **Pose Array** display: a set of poses (`geometry_msgs/PoseArray`), or AMCL's
  particles (`nav2_msgs/ParticleCloud`), as arrows in the poses' frame, a particle's arrow longer
  the heavier it is (optional); colour, opacity, line width, arrow length, at most N arrows
  (evenly through the message), at most N a second. `PoseArrayDisplay` exported from
  `tassello/viewer`.
- Plugins: a viewer in their own widgets. `ViewerView` of `tassello/viewer` is the Robot Viewer's
  view for any widget, given `fixedFrame`, `view` and `displays` (Tassello's and the plugins'),
  with optionally its 3D/2D switch and fixed frame's menu (`onViewChange`, `onFixedFrameChange`),
  `emptyMessage` and overlays (`children`). The Robot Viewer widget is one, of its config.
- `tassello/sdk` exports the Rosbags widget's `PlaybackControls`, the file browser of the
  properties' file inputs (`FileBrowser`, `FileKind`), and the Plot widget's chart (`PlotChart`,
  `ChartSeries`, `SeriesBuffer`, `PlotView`, `chartNow`), which takes a clock of its own (`now`,
  `timeText`): e.g. a replayed bag's time.

- Robot Viewer widget, in place of the Robot Model: the robot in 3D, or from above in 2D (the
  toolbar's **3D** and **2D**), as RViz shows it, made of *displays* drawn in a fixed frame,
  chosen in the toolbar from the TF frames (**Auto**: the robot model's root link, as the Robot
  Model showed the robot, else the root of the TF tree). Its first displays: **Robot Model** (the
  Robot Model widget's robot, its moving joints highlighted with their arrows, placed by TF),
  **TF** (the frames' axes and names, as its frames were shown, all of TF's, filtered by name,
  optionally with lines to their parents), **Occupancy Grid** (a map or a costmap on the ground of
  its frame, kept up to date by its `_updates`), **Laser Scan** and **Point Cloud** (their points,
  one colour or by intensity, height or their own `rgb`, at a size in pixels). The displays are
  listed in the side panel in the order they are drawn: each shown or hidden, renamed, moved,
  removed, opened to edit its properties; others added from Tassello's and the plugins'. What a
  display waits for or cannot show (no TF to the fixed frame, a topic of another type) is said in
  the middle while nothing is shown, else in a note; a display that fails says so, the others carry
  on. It keeps the Robot Model's type: saved panels open their robot models as viewers of the robot
  model and, if its frames were shown, of TF. In 2D, drag to pan and scroll to zoom.
- Laser scans and point clouds for the viewer are thinned on the robot (evenly, to at most the
  points asked for), quantized to 16 bits about their centre (6 bytes a point, 7 with an
  intensity, 9 with a colour) and placed by TF as each message arrives, then sent one at a time
  as the cameras' images are: a new `points.subscribe` stream of binary frames (format 2,
  `POINTS_FORMAT`, `PointsInfo` metadata, see `src/shared/points.ts`). A new `tf.frames`
  subscription sends every TF frame, its parent and its 3D pose in a fixed frame, 15 times a
  second for a viewer.
- Plugins: displays of their own for the Robot Viewer, as RViz's display plugins:
  `displays: [defineDisplay({ type, name, description, icon, properties, load })]`, `load`
  importing a class that extends `Display` of the new `tassello/viewer` (with three.js, fetched
  only when a viewer shows the display): `configure(config, previous)`, `onTransforms()`,
  `onFixedFrameChange()`, `focus()`, `dispose()`, and `pose`, `place`, `attach`,
  `subscribeTopic`, `setStatus`, `setNotes`. `three` and `tassello/viewer` are the page's, through
  its import map, as React and `tassello/sdk` are, and kept external by `tassello/vite`;
  Tassello's displays and `PointsLayer` are in `tassello/viewer`, to extend. Display types are
  unique across widgets and status widgets, and `defaults` apply to them
  (`'robot-model-display'`, `'tf-display'`, `'grid-display'`, `'laser-scan-display'`,
  `'point-cloud-display'`). `connection.subscribeTfFrames`, `connection.subscribePoints` and
  `useTfFrames`; a `displays` property kind; widgets' `migrate(stored)`, upgrading a config
  saved by an earlier version. **Changed**: the `robot-model` widget's properties are now
  `fixedFrame`, `view` and `displays`: defaults of its former `descriptionTopic`,
  `jointStatesTopic` and `highlightMotion` go to `'robot-model-display'`, of `showFrames` to the
  `tf` display's `enabled` in `displays`.
- Robot Viewer displays: **Camera** (a camera's images, raw or compressed, on a plane in front of
  it, at a distance chosen, sized as the camera sees by its camera info, beside the images' topic
  or chosen, with the edges of its frustum; a field of view is assumed without camera info; the
  images' frame optical, as drivers' are, or a body's), **Polygon** (a `PolygonStamped`'s outline,
  e.g. Nav2's footprint), **Path** (a `nav_msgs/Path`'s line, with arrows or axes at its poses if
  asked for), **Octomap** (an `octomap_msgs/Octomap`'s occupied voxels as cubes, of binary or full
  maps, coloured by height, by a ColorOcTree's colours or in one colour, to a depth of the tree
  chosen).
- Octomaps for the viewer are decoded on the robot: a new `octomap.subscribe` stream of binary
  frames (format 2, `POINTS_FORMAT`, with `OctomapInfo` metadata: the voxels' centres, largest
  first, how many of each size, their colours), at most `maxVoxels`, evenly, the nodes below
  `maxDepth` drawn as their parent. `path.subscribe` takes `poses: true` for the poses in 3D, with
  their orientations (`PathUpdate.poses`). Image frames carry their header's frame
  (`ImageInfo` metadata).
- Robot Viewer displays: **Pose** (a `PoseStamped`, or a `PoseWithCovarianceStamped`'s pose such
  as AMCL's, as RViz's solid arrow, its shaft and head sized, or as axes) and **Interactive
  Markers** (an interactive marker server's markers, chosen by its update topic, as RViz shows
  them: asked for on `<ns>/get_interactive_markers`, kept up to date by `<ns>/update`, asked for
  again when an update was missed or the server restarted; completed as interactive_markers'
  client completes them, with arrows to move along an axis, rings to turn around it or move in
  its plane, and the descriptions above them; every marker type but `ARROW_STRIP`, meshes from the
  robot's packages. Their controls are dragged as RViz's are (along an axis, in a plane, around an
  axis, pulled by a ring, freely in 3D across the view, turned as a trackball with Ctrl), clicked
  (buttons, menus), and their menus opened by a right click or a long touch, submenus in place; the
  server is told on `<ns>/feedback` (mouse down and up, poses at 20 Hz, clicks, menu entries), a
  message at a time, as servers keep one. **Interactive** off shows them only. The viewer
  highlights a control under the pointer, and a press on it no longer moves the view.
- Plugins: displays' objects can be picked: `pickable(object, { hover, press, drag, release,
  menu, cursor })` takes the pointer from the view while pressed, `showMenu(x, y, items)` shows a
  menu in the viewer, `context.camera()` and the `onRender()` hook turn objects to the camera. In
  `tassello/viewer`, `PoseDisplay` and `InteractiveMarkersDisplay` to extend, `markerObject` (a
  `visualization_msgs/Marker`), `arrowObject`, `axesObject`, `loadMeshResource`, and the
  interactive markers' `autoComplete`, `UpdateSequence`, `MarkerDrag`; `LinesLayer`'s
  `worldUnits`. Their types, for `defaults`: `'pose-display'`, `'interactive-markers-display'`.
- Plugins: `connection.subscribeOctomap`; in `tassello/viewer`, `CameraDisplay`,
  `PolygonDisplay`, `PathDisplay` and `OctomapDisplay` to extend, `LinesLayer` (lines of a width
  in pixels, of one colour or of their own), `toLinear`, and the cameras' `cameraInfoTopic`,
  `intrinsicsOf`, `intrinsicsFromFov` and `imageCorners`. Their types, for `defaults`:
  `'camera-display'`, `'polygon-display'`, `'path-display'`, `'octomap-display'`.

- Status bars: each panel has its own, above its board, of readings at a glance. Its first
  status widgets: **Wi-Fi**, the network the robot is on and its signal, as NetworkManager has
  them (yellow when weak, red when too weak or disconnected, thresholds of its own; the robot's
  own access point shown as such; which interface, with several); **CPU**, the load of all the
  cores or of the busiest, against its thresholds, with a chart of the last minute. It is one row
  of 24 columns stretched to the window's width: what is at its right end stays there on any
  screen, and a status widget shows what fits its width (the icon or the value, both, a label, a
  chart). In edit mode, as on the board, **＋ Status** adds one (after the one selected, else in
  the first free place); they are dragged to move them and by their corner to resize them, a move
  or resize onto another being refused; selected to edit their properties in the side panel,
  removed with their × or Delete, moved a column at a time with the arrow keys; every change is
  saved, followed by the other pages, and undone with Ctrl+Z as the panel's are. Hidden in view
  mode while empty. It is part of the panel's file (`statusBar`: each status widget's `id`,
  `type`, `x` and `w` in columns, `config`), so exported, imported and duplicated with it; the
  example panels have the Wi-Fi and the CPU.
- Status widget **Disk**: a disk's use, as the File Manager's overview shows the disks, read every
  30 s while the page is shown (once for all of a page's): the share used or the space free of
  the disk mounted where chosen, else of the fullest of those written to, with a bar of it; in
  yellow above 85 %, red above 95 % (thresholds of its own), of its space or of its inodes. Its
  details: the free space of the size, the space used, the device and file system, the inodes
  when they run short, and, for the fullest, the other disks. Its type, for `defaults`:
  `'disk-status'`.
- Plugins: status widgets of their own, `statusWidgets: [defineStatusWidget({ ... })]`, made as
  widgets are, with a width in the bar's columns (`defaultWidth`, `minWidth`, `STATUS_COLUMNS`);
  `StatusReadout` lays out an icon, a value, a label and a chart as Tassello's do, keeping what
  fits the width. Their types and widgets' are unique across both; `defaults` apply to either.
  `subscribeNetwork(callback, { scan: false })` follows the networks without looking for those
  in range (`network.subscribe`'s `scan`).

- Edit mode on tablets and phones: widgets are moved and resized by touch again. Pressing a
  widget selects it when the press ends, not as it begins: the properties it opened moved the
  board from under the finger (a tablet's cells shrank to make room for the side panel, a
  phone's board was covered by the sheet). The sheet steps aside while a widget is dragged, the
  resize corner is larger on touch screens, and on iOS a long press no longer selects text or
  opens a callout, losing the drag.
- Speedometer widget: the robot's speed on a dial, from its velocity commands (`Twist` or
  `TwistStamped`, e.g. `cmd_vel`, told apart by their type): the speed of the linear velocity
  (x, and y for omnidirectional robots), with a minus going backwards, on a scale from 0 to its
  max speed, at round steps (faster commands pegged at the end, in red), and the angular
  velocity under it. A command not renewed within its timeout (0.5 s, as base controllers'
  `cmd_vel_timeout`) shows as a stop: the latest may be the last of a publisher gone.
- Twist Mux widget: a twist_mux node, live, as the multiplexer it is. Its inputs, the highest
  priority first, with their topics, timeouts, rates and publishers; its locks above it, wired
  into its top, locked (red) or free, the lock priority a dashed line between the inputs it
  leaves and those it masks; the mux, its arm joining the input that has the priority to the
  output; the output, its rate, its latest command and the input it came from. Each message
  moves along its wire: on through the arm to the output if it passes, stopped at the mux if
  outranked or locked out. Each input says what it is doing (*Passes*, *Holds* without a
  timeout though silent, *Blocked*, *Locked*, *Idle*, *Standby*, *Never* at priority 0). Other
  nodes publishing on the output, bypassing the mux, inputs it does not subscribe to (remapped)
  and publishers of a type it does not take (`Twist` on a `TwistStamped` mux) are pointed out.
  What it takes and what it publishes are each its own, as the graph shows them: `Twist`,
  `TwistStamped`, or `Twist → TwistStamped`, as older versions do with `use_stamped`.
  Its node is Auto (the graph's twist_mux) or chosen; wide, the output beside the mux, narrow,
  under the inputs. Its type, for `defaults`: `'twist-mux'`.
- A new `twistmux.subscribe` subscription (`TwistMuxState`, `src/shared/twist_mux.ts`): the
  server follows a twist_mux once for every page, its configuration from its diagnostics
  (what it runs with) or its parameters, its inputs, locks and output subscribed as twist_mux
  does (each input as the mux subscribes to it, the output as it publishes it), and works out
  which input has the priority as twist_mux does, each message found again on the output by its
  velocities, and its header if the mux forwards it; a lock published once before is as its
  diagnostics say. `TwistMuxState`'s `inputType` and `outputType`. Plugins:
  `connection.subscribeTwistMux(node, callback)`.
- Edit mode selects several widgets: Ctrl+click (⌘, Shift) adds one, or takes a selected one
  out; a band dragged across the board from an empty place selects those it touches (with Ctrl
  or Shift, added to those selected). Dragging any of them moves them together, refused as a
  whole if one would land on another widget; the arrow keys move them too, Delete removes them,
  Esc unselects them, each a single change that Ctrl+Z undoes. The side panel shows a widget's
  properties when it is the only one selected.
- Web Page widget: another web page in the panel, e.g. a server's interface (the robot's router,
  a camera's, Grafana, Foxglove). Its address may be a port alone (`:8081/`), on the host the
  dashboard was opened by, so that a panel works from any network. An address bar with the
  address, Reload and Open in a new tab (hidden if not wanted), and a zoom from 25 to 200 %. Only
  `http(s)` pages; not the dashboard itself, nor `http://` pages in a dashboard served over HTTPS
  (browsers block them), which are offered in a new tab instead.
- Panels are exported (**⋯ → Export panel**) as their JSON file, named after the panel (its
  latest name, if renamed), with their desktop, tablet and phone layouts, and imported from
  such files (**⋯ → Import panel…**, or from the page without panels), several at once: each a new panel, named as in its file, with
  “(2)” after it if the name is taken. The file is the same as in the panels directory, so
  either can be imported or copied there.
- Duplicating a panel keeps its tablet and phone layouts; the copy had the desktop's only.
- Plot widget: numbers of any topic over time, as rqt_plot and PlotJuggler plot them
  (`/odom.twist.twist.linear.x`, a battery's voltage, joints' efforts), up to 8 series on a
  chart, from every message. Live over the latest *time shown*; paused, zoomed (drag across it,
  the wheel, a pinch) and scrolled through time (Shift+wheel, a swipe, the arrow keys); the value
  axis fitted to what is shown or fixed; the values at the pointer; series hidden from the
  legend. What is shown exported as CSV, a row a message. The series are picked in the widget,
  from the topics of the graph and the numeric fields of their latest message (a `JointState`'s
  named by joint), and saved with the panel, or listed in its properties.
- The topic monitor (`topic.monitor`) samples: the numbers of every message at some fields, sent
  ten times a second (`TopicSamples`). Plugins: `subscribeTopicMonitor`'s `samples`; its `stats`
  and `echo` handlers are optional.
- Plugins: widgets get `updateConfig`, which changes their properties and saves the panel, as the
  side panel does.
- System Monitor widget: the robot's computer, every second. The CPU's load, of each core (those
  offline too), their frequencies and the load average; the memory, its cache and the swap; the
  temperatures of the thermal zones and hwmon chips, by chip with their hottest, against their
  own limits; the fans; a Raspberry Pi's throttling (under-voltage, frequency capped, throttled,
  soft temperature limit, now and since boot); the GPUs: a Jetson's (devfreq), NVIDIA's
  (`nvidia-smi`), AMD's (amdgpu); the power rails: a Jetson's INA3221 (L4T 32's too), hwmon's
  power sensors, Intel's RAPL when readable; the disks' traffic and busy time, and the file
  systems' space; the networks' traffic, of the device's own interfaces or those chosen. Charts
  of the last 5 minutes, kept by the server, with the values at the pointer (or the arrow keys).
  The board, its OS, uptime, and a Jetson's L4T release and power mode.
- Plugins: `connection.subscribeSystem`, and the types of `src/shared/system.ts`.
- Rosbags widget: the robot's rosbags, as `ros2 bag` makes and reads them. A folder's bags, the
  newest first, with their time span, size, storage and compression, and each topic's type,
  count and rate, from their `metadata.yaml` (Humble's and Jazzy's), else from their files (a
  recording killed: MCAP's summary, SQLite's tables). Downloaded (folders as `.tar.gz`), deleted
  (bags only, from the dashboard's own pages), or played on the robot's topics with
  `ros2 bag play`: paused, sought, sped up, looped, from an offset, some topics only, `/clock`
  published. New ones recorded with `ros2 bag record`: topics chosen from the graph, all of them,
  or matching a regular expression, but those matching another; with its advanced options, the
  storage (MCAP, SQLite) and its preset, a new file by size or duration, the compression of each
  file or message and its format, the cache, hidden topics, sim time. The recordings and the
  playback are the robot's: every page sees them, and stops them.
- Behavior Tree Inspector: its recordings are made by the same rosbags service, with the same
  advanced options, and listed (and stopped) by the Rosbags widgets. Bags compressed by rosbag2
  (zstd, each file or each message) are played back too.
- Plugins: `connection.subscribeBags`, `bagsAction`, `recordBehaviorTree`'s options, and the
  types of `src/shared/rosbag.ts`.
- Parameters widget: nodes' parameters, as rqt_reconfigure and `ros2 param` show them. A node's
  parameters grouped by their prefixes, each edited in place (a switch, a slider within its range,
  a field), with what the node refuses and why; changes made elsewhere followed live on
  `/parameter_events`. Their descriptions, ranges and constraints (`describe`); new ones set and
  undeclared ones deleted (`set`, `delete`); all of them dumped as YAML, downloaded, saved on the
  robot or copied (`dump`), and loaded from a YAML file of the robot or of the page's device
  (`load`), as `ros2 param` does, with Python's yaml. A widget can be for one node, or view only.
- The file browser picks parameter files (YAML) too.
- Plugins: `connection.subscribeParameters`, `setParameters`, `dumpParameters`, `loadParameters`,
  and the types of `src/shared/parameters.ts`.
- Navigation widget: the laser scan, put in the map frame by TF as each arrives (in 3D: a lidar
  mounted upside down lands where it looks), the quickest check of the localization; and the
  robot drawn with Nav2's footprint (`published_footprint`), moving with the robot. A scan no
  longer coming turns gray; what cannot be shown is said over the map.
- Plugins: `connection.subscribeOverlay`, a laser scan's points or a footprint's polygon in a
  frame.
- ROS Monitor widget: the ROS graph, as the `ros2` command line shows it, on three sheets: its
  topics, services and actions, filtered by name or type, the hidden ones on demand. A topic's
  messages (`ros2 topic echo`: a field of them, lists cut, the latest 100 kept while paused), their
  rate, bandwidth and delay over a window (`hz`, `bw`, `delay`: from the serialized messages,
  exact), its publishers and subscriptions with their QoS and those that cannot talk (`info -v`),
  a message to publish, field by field or as JSON, once or at a rate (`pub`: QoS matching the
  subscriptions, `now` stamps), going on while other topics are shown. A service to call, once
  or at a rate (`ros2 service call`), its nodes (`info`) and its events (`echo`, since Jazzy).
  Every goal of an action, whoever sent it, with its latest feedback, to cancel one or all; a
  goal to send and follow to its result (`ros2 action send_goal`). Their types' definitions
  (`ros2 interface show`).
- rclnodejs's code of the ROS interfaces sourced since it was installed (a robot's own messages,
  services and actions), or rebuilt with new ones, is made when the server starts: their topics,
  services and actions work in every widget without `npx generate-ros-messages`. rclnodejs's own
  fallback missed services' and actions' interfaces.
- Plugins: `connection.subscribeGraph`, `subscribeTopicInfo`, `subscribeTopicMonitor`,
  `publishTopic`, `interfaceInfo`, `subscribeAction`, `sendGoal`, `cancelGoal`, and `callService`'s
  `checked` option, which makes the request from the service's definition: 64 bit integers, which
  rclnodejs takes as BigInt only, now work. The types of `src/shared/monitor.ts`, and the
  `MinusIcon`, `TopicIcon`, `ServiceIcon`, `ActionIcon`, `MonitorIcon` and `SendIcon` icons.
- Behavior Tree Inspector widget: what a BT.CPP behavior tree is doing, from its
  `nav2_msgs/BehaviorTreeLog` (Nav2's `/behavior_tree_log`), on the tree of its XML file: the
  running branch, each node's status, last result, counts and ports, and the latest transitions,
  as a graph or a list. The server follows the log for every page and keeps the nodes' state.
- The inspector records its log into rosbags (`ros2 bag record`), and plays rosbags back in the
  widget (MCAP or SQLite, Humble's or Jazzy's), with pause, seek and speed.
- Behavior Tree Editor widget: a BT.CPP behavior tree's XML file of the robot, edited as a graph,
  with a palette of nodes (BT.CPP's, Nav2's, node libraries of `TreeNodesModel`, the file's own),
  drag and drop, a side panel for the nodes' names and ports, subtrees, undo and redo, copy and
  paste, and an XML view. Saves only what changed, keeping the file's comments and layout, and
  never over changes made on the robot since it was read.
- The file browser is resizable, and shows long names whole.
- Plugins: the `behavior-tree` property kind, `connection.subscribeBehaviorTree`,
  `recordBehaviorTree`, `subscribeBehaviorTreePlayback`, `controlBehaviorTreePlayback`,
  `subscribeBehaviorTreeFile`, `saveBehaviorTreeFile`.
- Uploads take behavior trees (XML) as well as images.
- Logs widget: the ROS log (`/rosout`), as rqt_console and swri_console show it: every node's
  messages coloured by level, the nodes running and those that logged with their counts, filters
  by node, level and text (terms or regular expressions, to show or to hide), pause, follow,
  clear, download, and a message's details. A widget can be for some nodes only (`amcl,
  *_server`). The server follows the log for every page and keeps its latest 10,000 messages.
- Plugins: `connection.subscribeRosout`, and the `LogsIcon`, `NodesIcon`, `SearchIcon`,
  `BanIcon`, `FilterIcon`, `DownloadIcon` and `ArrowDownToLineIcon` icons.
- Diagnostics widget: the robot's diagnostics (`diagnostic_msgs/msg/DiagnosticArray`), from every
  node's `diagnostic_updater` (`/diagnostics`, by node) or the aggregator's tree
  (`/diagnostics_agg`): each status's level, message, hardware ID and values, the groups with the
  worst under them, as a tree, as a list or as the latest changes of level, filtered by level and
  text. A widget can be for some statuses only (`Sensors, motor_*`). The server follows the
  diagnostics for every page, marks stale the statuses no longer received, and keeps their changes
  of level.
- Plugins: `connection.subscribeDiagnostics`, and the `DiagnosticsIcon` and `UnfoldIcon` icons.
- File Manager widget: the robot's files, in the behavior tree editor's look. Folders listed with
  their entries' sizes and times, unfolded in place, sorted and filtered; places (home, the ROS
  workspaces sourced, bookmarks) and the disks with their free space; an entry's details, its
  permissions changed there; an overview of the disks and of what takes a folder's space (its
  largest entries, its files by type, the largest and latest files). Entries made, renamed in
  place, cut, copied and pasted, moved or copied by dragging them onto folders, deleted,
  downloaded (folders as `.tar.gz`), uploaded by dropping files and folders onto the widget, with
  their progress; names taken are asked about. Text files are edited in tabs, as gedit does: line
  numbers, syntax highlighting (YAML, XML, Python, C++, CMake, JSON, shell, INI, Markdown, ROS
  interfaces), search and replace, indentation, line ends kept, undo and redo, never saved over
  changes made on the robot since they were read. Images are shown, PGM maps too. A widget can
  stay in its folder, or be read-only. The server polls the folders and files shown.
- Plugins: `fsApi` and `ApiError`, the `Fs*` types, and the `FolderIcon`, `FolderPlusIcon`,
  `FileIcon`, `FileTextIcon`, `FilePlusIcon`, `UploadIcon`, `ArrowUpIcon`, `ArrowLeftIcon`,
  `HomeIcon`, `HardDriveIcon`, `BookmarkIcon`, `SidebarIcon`, `PieChartIcon`, `InfoIcon`,
  `WrapIcon`, `LinkIcon`, `LockIcon` and `ArchiveIcon` icons.
- REST errors of the API reject with an `ApiError`, which has the HTTP status.
- Terminal widget: a shell on the robot (the login shell of the server's user), or a command, in
  a full terminal (xterm.js): colours, full screen programs and their mouse, copy and paste. It
  outlives the page: reloaded, reconnected or shown again, it is as it was, full screen programs
  included; hung up an hour after no page shows it. On touch screens, Termux's extra keys (Esc,
  Tab, Ctrl, Alt, Home, End, the arrows, Page Up and Down): sticky modifiers that also apply to the
  on-screen keyboard, keys swiped up for another character, a layout of one's own; the terminal
  fills the screen above the on-screen keyboard while typing; one finger scrolls, two pinch the
  text's size. Needs Python 3 (ROS 2's), no native module. Terminals open from the dashboard's own
  pages only.
- Plugins: `connection.subscribeTerminal`, `terminalInput`, `resizeTerminal`, `ackTerminal`,
  `restartTerminal`, the `TerminalOutput` and `TerminalExit` types, and the `ShellIcon`,
  `KeyboardIcon`, `MaximizeIcon`, `MinimizeIcon`, `ClipboardIcon`, `TextSmallerIcon` and
  `TextLargerIcon` icons.
- Networking widget: the robot's networks, through NetworkManager (`nmcli`), as a phone's settings
  show them. The Wi-Fi networks in range, joined with their password (WPA, WPA2 and WPA3 Personal,
  WEP, WPA Enterprise with PEAP), hidden ones by name; the connections saved, connected and
  disconnected, edited (password, interface, IPv4 by DHCP or static with gateway and DNS, shared,
  connecting automatically and with which priority) and forgotten; wired connections with an
  address of their own; the robot as an access point (WPA2, band, channel, its address), started
  now or at boot, and a network shared by its password and a QR code; the interfaces, their state,
  addresses, gateway, DNS, MAC address and speed. The server tells each page which interface it
  reaches the robot through, and the widget asks before a change that would cut it off. The server
  follows NetworkManager for every page (`nmcli monitor`), shows every page what is being done and
  how it ended, and says when its user may not change the networks (a polkit rule, see the
  README). Networks change from the dashboard's own pages only.
- Plugins: `connection.subscribeNetwork`, `networkAction`, the `Network*`, `WifiNetwork`,
  `WifiSecurity` and `ConnectionKind` types, and the `NetworkIcon`, `WifiIcon`, `WifiOffIcon`,
  `EthernetIcon`, `HotspotIcon` and `ShieldIcon` icons.
- Plugins: a `select` property's options can be known at run time, e.g. the robot's: `useOptions`,
  a hook the properties panel calls. Its values are not checked against the options.

## 0.1.0

The first release, from the Dieletrikbot's web dashboard.

- Panels of widgets on a grid, edited in the browser, with layouts of their own for tablets and
  phones.
- Widgets: Teleop, Navigation, Robot Model, Arm Teleop, Camera, Image Viewer, Button,
  Application Manager.
- Plugins: widgets loaded at run time (`tassello/sdk`, built with `tassello/vite`), server sides
  (`tassello/server`), defaults for any widget's properties, example panels. Found on the command
  line, in the ament index (`tassello_plugins`) and as `tassello-plugin-*` npm packages.
- Generic ROS access from the page: publish, call services, subscribe to topics, TF.
- `tassello create-plugin`.
