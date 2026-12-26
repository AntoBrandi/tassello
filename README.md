# Tassello

**A web dashboard for ROS 2 robots.** Drive the robot, send it navigation goals, see it move in 3D,
watch its cameras, run commands on it, open a terminal on it and manage its services from any
browser on the network, phones included. Arrange it all in the browser, as panels of widgets, and extend it with plugins.

*Tassello* is Italian for a mosaic tile, and for a wall plug: the dashboard is a mosaic of widgets,
and plugins add more.

- **Panels of widgets** on a grid: add, move and resize them in the browser, no code or config files.
- **Every device**: a desktop canvas, and layouts of their own for tablets and phones.
- **Built in**: teleop pads, a twist_mux's inputs, locks and messages live, a Nav2 map with goals, the robot's URDF in 3D, an arm jogger, cameras,
  images, command buttons, a systemd application manager, a behavior tree inspector and
  editor, the ROS log of every node, the robot's diagnostics, its topics, services and actions
  as the `ros2` command line shows them, plots of their numbers over time, its nodes'
  parameters, its rosbags (recorded, listed,
  downloaded and played back), a file manager, a terminal, its networks (Wi-Fi
  joined, connections switched, the robot as an access point), and its computer: CPU, memory,
  temperatures, a Raspberry Pi's throttling, a Jetson's GPU and power, disks and networks.
- **Fleets**: one Tassello started with `--hub` shows every robot's: a panel reaches a robot (or
  one chosen in the top bar), a widget its own, and the Fleet widget lists them side by side.
- **Plugins**: widgets of your own, with server-side code if they need it, as npm or ROS packages.
- **One process**: a ROS 2 node in Node.js. Nothing to install on the robot but Node.js.

## Install

Tassello runs on the robot (or any machine on its ROS network) and needs:

- ROS 2: Humble, Jazzy, Kilted or Lyrical, on x64 or arm64 (e.g. a Raspberry Pi), for which
  [rclnodejs](https://github.com/RobotWebTools/rclnodejs) ships prebuilt binaries;
- Node.js 22 or newer, and npm;
- Python 3, which ROS 2 comes with: the Terminal widget's pseudo-terminals;
- NetworkManager, which Ubuntu runs, for the Networking widget.

```bash
npm install -g tassello
```

Then, with your ROS 2 setup sourced:

```bash
source /opt/ros/jazzy/setup.bash
tassello
```

and open `http://<robot>:8080`. The first start creates the panels directory with two example
panels, Teleoperation and Navigation.

Everyone signs in (see [Security](#security)). The first start also creates the user **admin**,
an administrator, with a password made at random, which only the server's user can read:

```bash
cat ~/.local/share/tassello/auth/initial-admin-password
```

Sign in with it: the page then asks for a password of your own, and the file is deleted. For a
fleet, `TASSELLO_ADMIN_PASSWORD=...` gives admin its first password instead (not asked to
change). Users added before the first start (`tassello users add ada --role admin`) mean no
admin is made.

Source the workspaces whose messages the widgets use too, a robot's own (`/opt/<vendor>/…`, a
colcon workspace's `install/setup.bash`): rclnodejs needs JavaScript code of every interface it
uses, which it makes when installed for the packages then sourced. Tassello makes that of the
others when it starts, and again for a package rebuilt with new interfaces, in a fraction of a
second; rclnodejs keeps it in its `generated` folder, which the server's user must be able to
write (else, run `npx generate-ros-messages` in Tassello's folder, with them sourced, as a user who
can).

That code is of one ROS 2 distribution: Tassello makes all of it again, in a few seconds, on its
first start and when another distribution is sourced (a robot upgraded from Humble to Lyrical).
Running it on two at once, e.g. on a computer and in a container sharing its home folder, takes an
installation for each.

```text
tassello [options] [--ros-args ...]

  -p, --port <port>         HTTP port (8080)
      --host <address>      the address to listen on (all of them)
      --panels-dir <dir>    where the panels are kept (~/.local/share/tassello/panels)
      --plugin <plugin>     loads a plugin: a folder, or an installed package's name. Repeatable
      --no-discover         loads only those plugins, not the installed ones
      --node-name <name>    the ROS node's name (tassello)
      --no-auth             no sign-in: anyone who opens the page can do anything
      --auth-dir <dir>      where the users and their sessions are kept (~/.local/share/tassello/auth)
      --session-idle <h>    hours without use after which one signs in again (12)
      --tls                 serves HTTPS with a certificate it makes and keeps (in the auth dir)
      --tls-cert <file>     serves HTTPS with this certificate (PEM)...
      --tls-key <file>      ...and its private key (PEM)
      --anonymous-role <r>  viewer: anyone not signed in watches, as a viewer
                            (kiosks); signing in operates. none: everyone signs in
      --frame-ancestors <l> sites that may frame the page, e.g. "'self' https://ops.example.com" ('none')
      --hub                 a hub: its panels and widgets also reach other robots' Tassellos, see Fleets

tassello users <list|add|passwd|role|disable|enable|remove> ...   the users, see Security
tassello tokens <list|add|role|remove> ...                        the hubs reaching this robot
tassello robots <list|add|remove> ...                             a hub's robots, see Fleets
```

ROS arguments go after `--ros-args`, e.g. `tassello --ros-args -p use_sim_time:=true`. The port,
the panels directory and `--hub` are also the node's parameters `port`, `panels_dir` and `hub`.

### As a service

To start it at boot, a systemd unit like this one (as the user the commands should run as):

```ini
[Unit]
Description=Tassello robot dashboard
After=network-online.target

[Service]
User=robot
ExecStart=/bin/bash -c 'source /opt/ros/jazzy/setup.bash && exec tassello'
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

## Using it

The page shows one **panel** at a time: a canvas of fixed-size cells on which **widgets** lie,
each spanning as many cells as needed. A panel is made for a task (teleoperation, navigation,
manipulation, ...) and the top bar switches between them. It has two modes:

- **View**: the widgets work: drive, watch, press.
- **Edit**: add widgets (**Add widget**), drag them to move them, drag their corner to resize
  them, click one to edit its properties in the side panel, and create, rename, duplicate,
  export, import or delete panels (**⋯**). Select several widgets with **Ctrl**+click (⌘,
  **Shift**), or by dragging a band across them from an empty place of the board (with **Ctrl**
  or **Shift**: added to those selected), and drag any of them to move them together. Every
  change is saved as you make it; **Ctrl+Z** undoes it, the arrow keys move the selected widgets,
  **Delete** removes them and **Esc** unselects them.

The URL names the panel (`#/teleoperation`), so a panel can be bookmarked, e.g. on a phone's
home screen. Each panel is a JSON file, `<panels dir>/<id>.json`: copy it to copy the panel to
another robot, or download it from the page (**⋯ → Export panel**) and import it on the other
robot's (**⋯ → Import panel…**, several files at once). The file holds the panel's widgets and
its desktop, tablet and phone layouts. An import always makes a new panel, never replaces one:
named as in the file, with “(2)” after it if a panel has that name already. Files uploaded from
the page (images, behavior trees) stay on the robot, not in the panel's file: on another robot,
upload them again.

### The status bar

Above its board, each panel has a **status bar** of readings at a glance, its own: e.g. the
**Wi-Fi** network the robot is on and its signal (in yellow when weak, red when too weak or
disconnected), the **CPU**'s load, of all the cores or of the busiest, with its last minute, a
**Disk**'s use (one chosen, or the fullest: the share used or the space free, with a bar, in
yellow when filling and red when full, as the File Manager colours it; its details and the other
disks under the pointer), the **ROS domain** its widgets reach (see [ROS domains](#ros-domains):
the panel's own or the server's, in yellow when not the server's if asked). It is one row of 24 columns stretched to the window's width, so that
what is at its right end stays there on any screen; narrower, a status widget shows less (the
icon or the value, then both, the network's name or the disk's mount point, the CPU's chart or
the disk's bar). In edit mode, as on the board, **＋ Status** at its end adds
status widgets, after the one selected; drag one to move it and its corner to resize it, a move
or resize onto another being refused; click it to edit its properties, and remove it with its
**×** or **Delete**. Every change is saved and undone like the panel's; the arrow keys move the
status widget selected a column at a time. Hidden in view mode while empty.

The status bar is part of the panel: saved in its file (`statusBar`), exported, imported and
duplicated with it. The example panels have the Wi-Fi and the CPU; plugins add status widgets of
their own (see [docs/plugins.md](docs/plugins.md)).

### ROS domains

A panel's widgets reach the ROS nodes of the server's domain (the `ROS_DOMAIN_ID` Tassello was
started with), unless the panel is on another: **⋯ → ROS domain…** in edit mode. A robot and its
simulation, or two robots each on its own domain, then each have their panels, on one dashboard.
The page connects to the server on the domain of the panel it shows, and moves to another's when
another panel is shown; the top bar shows the domain of a panel that is not on the server's.

A widget or a status widget (Tassello's, and plugins' that say so) may reach a domain of its own
(its **ROS domain** property, in edit mode), shown in its corner: a bag replayed on another domain,
apart from the robot's topics, next to the robot live on one panel. One that names none reaches its
panel's; one that names the server's own shares the server's connection.

The server joins a domain with a node of its own (of the same name) the first time a page asks
for it, and keeps it until it stops. A widget's terminal, button command and rosbags run with its
`ROS_DOMAIN_ID` too. Administrators may open any domain, 0 to 232; the others only the
server's and those of the panels (and widgets) they see. The domain is saved in the panel's file
(`domainId`, the panel's and its widgets'), exported, imported and duplicated with it.

### Phones and tablets

A panel has a layout per kind of device, chosen by the width of the window: **desktop** (from
1100 px), **tablet** (from 640 px) and **phone**. The widgets and their properties are the same on
all of them; only where they are differs.

- On a desktop the board is a canvas of fixed cells, which scrolls both ways.
- Tablets have 12 columns and phones 6, stretched to the width of the screen: a layout looks the
  same on every phone, and the page only scrolls down.

Until arranged, a tablet's or phone's layout is made from the desktop's: the widgets in its reading
order, narrowed to the columns (keeping their shape), side by side where they fit. In edit mode the
device buttons of the top bar show each device's layout, at its width: moving or resizing a widget
there arranges the layout for that device, and the eye button hides a widget on it (e.g. the 3D
model on phones). **Back to automatic** forgets the device's own layout. Widgets added later go
after the others on the devices already arranged.

## Widgets

| Widget | What it does |
|---|---|
| **Teleop** | Publishes velocity commands (`Twist` or `TwistStamped`) while its pads are held: one pad (x, z), or two in omnidirectional mode (x and y, z). Then one zero, and nothing, so that the lower priorities of a twist_mux, e.g. navigation, take over again |
| **Speedometer** | The robot's speed on a dial, from its velocity commands (`Twist` or `TwistStamped`, e.g. `cmd_vel`): the linear speed (x, and y for omnidirectional robots), with a minus going backwards, on a scale up to a max speed (faster ones in red), and the angular velocity. A command not renewed within the timeout (0.5 s, as base controllers' `cmd_vel_timeout`) shows as a stop |
| **Twist Mux** | A twist_mux live, as the multiplexer it is: its inputs by priority, with their topics, timeouts and rates; its locks above it, locked or free, and the priority below which they mask the inputs; the input that has the priority, joined to the output by the mux's arm; the output, its rate, its latest command and where it came from. Every message moves along its wire: on to the output if it passes, stopped at the mux if outranked or locked out. Nodes publishing on the output, bypassing the mux, and publishers of a type the mux does not take are pointed out. Operators lock and release its locks, and switch its joystick relay between Autonomous and Manual and its turbo steps up and down |
| **Navigation** | The map, optionally the global and local costmaps and the planned path, the laser scan, and the robot where TF puts it, drawn with Nav2's footprint. Its tools set the pose estimate and send navigation goals, as RViz's do: press where the robot is or should go, drag towards where it faces. Pan, zoom, fit the map or follow the robot |
| **Robot Viewer** | The robot in 3D, or from above in 2D, as RViz shows it: *displays* drawn in a fixed frame (chosen in its toolbar, or Auto: the robot), each a kind of thing with its own properties. **Robot Model**: the robot from its URDF and meshes, posed by the joint states, the links of moving joints orange with an arrow at the joint in the direction of the motion. **TF**: the frames' axes and names, and the links to their parents. **Occupancy Grid**: a map or a costmap on the ground. **Laser Scan** and **Point Cloud**: their points, thinned on the robot, coloured by intensity, height or their own colours. **Octomap**: an octomap's occupied voxels as cubes, coloured by height or by its own colours. **Camera**: a camera's images, raw or compressed, in front of it as it sees, with its frustum. **Path**: a path, e.g. Nav2's plan, with arrows or axes at its poses. **Polygon**: a polygon, e.g. Nav2's footprint. **Pose**: a pose, e.g. a goal or AMCL's estimate, as an arrow or axes. **Interactive Markers**: an interactive marker server's markers, as in RViz: dragged along their arrows, around their rings, in their planes or freely, clicked, their menus opened, the server told. Plugins add displays of their own. It replaces the Robot Model widget, whose panels open as viewers of the same robot |
| **Arm Teleop** | Jogs an arm driven by ros2_control `JointTrajectoryController`s: a slider per joint, or pads moving the end effector in a straight line (damped least squares on the URDF's kinematics, collision checked by MoveIt's move_group when it runs) |
| **Camera** | An image topic, raw (`sensor_msgs/Image`) or compressed (`sensor_msgs/CompressedImage`) |
| **Image Viewer** | A static image: a file of the robot, typed (`/…`, `~/…`, `package://…`) or picked by browsing its folders, or an image uploaded from the page's device |
| **Web Page** | Another web page in the panel, e.g. a server's own interface: the robot's router, a camera's, Grafana, Foxglove, a robot's web UI. Its address may be a port alone (`:8081/`), on the host the dashboard was opened by. An address bar to reload it and open it in a new tab, and a zoom to fit a page made for a large screen |
| **Button** | Runs a bash command on the robot, showing its output. Takes its running colour until the command finishes, on every page showing it; pressing it again stops the command |
| **Application Manager** | The robot's systemd services matching a name: their state, whether they start at boot, buttons to start, stop and restart them, and their journal |
| **Behavior Tree Inspector** | What a BT.CPP behavior tree is doing, from its log (Nav2's `/behavior_tree_log`): the tree of its XML file with the running branch lit, each node's status, last result, counts and ports, and the latest transitions. As a graph (pan, zoom, follow the running nodes) or a list. Records the log into rosbags, and plays rosbags back at any speed |
| **Behavior Tree Editor** | Edits a BT.CPP behavior tree's XML file of the robot as a graph: nodes from a palette (BT.CPP's, Nav2's, your libraries'), dragged where they go, moved with their children, their names and ports edited in a side panel. Subtrees, undo and redo, copy and paste, an XML view. Saves only what changed, never over changes made meanwhile |
| **Logs** | The ROS log (`/rosout`), as rqt_console and swri_console show it: every node's messages coloured by level, the nodes running and those that logged with their counts, filtered by node, by level and by text (terms or a regular expression, to show or to hide). Pause, follow the newest, clear, download, and a message's details: where it was logged |
| **Diagnostics** | The robot's diagnostics (`/diagnostics`, or the aggregator's `/diagnostics_agg`), as rqt_robot_monitor shows them: each status's level, the groups with the worst under them, those with problems unfolded. As a tree, as a list (the worst first) or as the latest changes of level, filtered by level and by text; a widget can be for some statuses only. A status's details: its message, hardware ID, values and latest changes. Pause, download, and forget the statuses no longer published |
| **ROS Monitor** | The ROS graph, as the `ros2` command line shows it, on three sheets: its topics, services and actions, filtered by name or type, the hidden ones on demand. A topic's messages, their rate, bandwidth and delay, its publishers and subscriptions with their QoS and those that cannot talk, a message to publish once or at a rate (`ros2 topic echo`, `hz`, `bw`, `delay`, `info -v`, `pub`); a service to call, once or at a rate (`ros2 service call`, `info`, `echo`); every goal of an action, whoever sent it, with its feedback, and a goal to send or cancel (`ros2 action send_goal`, `info`); their types' definitions (`ros2 interface show`) |
| **Plot** | Numbers of any topic over time, as rqt_plot and PlotJuggler plot them: `/odom.twist.twist.linear.x`, a battery's voltage, joints' efforts (named by their joints), up to 8 series on a chart, from every message. Paused, zoomed and scrolled through time, each series shown or hidden; what is shown exported as CSV. Its series are picked in the widget, from the topics of the graph and the fields of their messages, or listed in its properties |
| **Parameters** | Nodes' parameters, as rqt_reconfigure and `ros2 param` show them: the nodes of the graph, and the parameters of the one chosen grouped by their prefixes, each edited in place (a switch, a slider within its range, a field), live as they change wherever they are set. Their descriptions, ranges and constraints (`ros2 param describe`); new ones set and undeclared ones deleted (`set`, `delete`); all of them dumped as YAML, downloaded or saved on the robot (`dump`), and loaded from a YAML file of the robot or of the page's device (`load`) |
| **Rosbags** | The robot's rosbags, as `ros2 bag` makes and reads them: those of a folder, the newest first, with when, how long and how big, their storage and compression, each topic's type, count and rate (`ros2 bag info`); downloaded, deleted, or played on the robot's topics (`ros2 bag play`: paused, sought, sped up, looped, some topics only), and repaired when their recording did not end (their `metadata.yaml` written from their files, compressed bags too). New ones recorded (`ros2 bag record`): topics chosen from the graph, all of them, or matching an expression, with rosbag2's options: the storage (MCAP, SQLite) and its preset, a new file by size or duration, compression of each file or message. Every page sees the recordings and the playback, the behavior tree inspectors' too |
| **File Manager** | The robot's files: folders unfolded in place, places (home, the ROS workspaces, bookmarks) and the disks' free space, an entry's details and permissions, what takes a folder's space. Make, rename, cut, copy, paste, drag onto folders, delete, download (folders as `.tar.gz`) and upload (drop files and folders onto it). Text files edited in tabs as gedit does: highlighting, search and replace, undo; images and PGM maps shown |
| **Terminal** | A shell on the robot, or a command (`htop`, `tmux attach`), in a full terminal: colours, full screen programs, the mouse. It outlives the page: reloaded, reconnected or shown again, it is as it was. On touch screens, the keys phones lack, as Termux has them: Esc, Tab, Ctrl, Alt, Home, End, the arrows, Page Up and Down, and while typing the terminal fills the screen above the on-screen keyboard |
| **System Monitor** | The robot's computer, as top, sensors and a Jetson's jtop show it: the CPU's load, of each core, and their frequencies; the memory and swap; the temperatures by chip, and the fans; a Raspberry Pi's throttling (under-voltage, capped frequency, now and since boot); the GPUs (a Jetson's, NVIDIA's, AMD's) and the power rails (a Jetson's); the disks' traffic and space; the networks' traffic. With charts of the last 5 minutes |
| **Networking** | The robot's networks, through NetworkManager, as a phone's settings show them: the Wi-Fi networks in range, joined with their password; the connections saved, switched between, edited (their addresses by DHCP or static), forgotten; the robot as an access point, its network shared by a QR code; the interfaces, their state and addresses. Asks before a change that would cut the page off from the robot |
| **Fleet** | A hub's robots side by side (see [Fleets](#fleets)): all of them, those of a tag, or some, each reached or not, with its computer, its ROS domain and fields of its topics' latest messages as columns (a battery's charge, the speed). A row opens a panel for that robot |

Their properties (topics, frames, speeds, colours, ...) are edited in the side panel of edit mode.

Notes on some of them:

- **Twist Mux** follows a twist_mux node: its *node*, or Auto, the one named `twist_mux`, else
  one with `mux` in its name (a picker in its toolbar when there are several). Its inputs and
  locks are those it runs with, as its diagnostics say once a second (it reads its parameters
  only when it starts), and its parameters until they come; its output is the topic it publishes
  on (`cmd_vel_out` as remapped). What it takes and what it publishes are each as the graph shows
  them, shown in its toolbar: `Twist`, `TwistStamped` (twist_mux 4.4's `use_stamped`), or
  `Twist → TwistStamped`, as older versions do with `use_stamped`, taking `Twist` and stamping
  each command as they forward it. The server subscribes to its inputs, locks and output as
  twist_mux does, and works out as it does which input has the priority: the highest of those
  not masked (a message within its timeout, a priority not below the lock priority), the first
  by name among equals, above 0; a lock is locked by a `true`, or when silent past its timeout.
  Each message is then looked for on the output, by its velocities (and its header, if the mux
  forwards it): there, it passed; else it was outranked, locked out, or, if it should have
  passed, dropped. A lock published once, before the dashboard
  watched, is as twist_mux's diagnostics say. An input without a timeout keeps the priority
  while silent, keeping the lower ones out (*Holds*). The lock priority is the dashed line
  between the inputs it leaves and those it masks. The cards' tooltips say why, and who
  publishes. Messages are drawn at most 9 a second a wire; *Animate the messages* off, or with
  reduced motion, the wires only. Timeouts run on the server's clock, not a simulation's.

  Its *Controls* (on by default; the server refuses them below an operator): each lock has a
  button that locks it (`true` published on its topic, once) or releases it (`false`, after a
  second click to confirm). A lock with a timeout is not released from here: a `false` once
  would lock it again when its timeout passes, so its own publisher must keep publishing it.
  When twist_mux's joystick relay (`joystick_relay.py`) feeds the mux, found by its actions
  (`twist_mux_msgs`), a bar under the toolbar has its priority, *Autonomous* or *Manual*
  (`joy_priority`, usually a lock of the mux: in Manual, the joystick's lock masks the inputs
  below it), and its turbo: *Speed* steps the linear velocities (and turning with them) up and
  down, *Turn* turning alone, ↺ resets both to the initial step, and the velocities at full
  stick at those steps. These send goals to the relay's actions, as a joystick's buttons do
  through joy_teleop; the lock it publishes is toggled through it too. The relay does not
  publish its steps: they are read in the velocities it publishes for the joystick's commands,
  followed through its actions' goals, whoever sends them, and known when it starts or resets;
  until then, the steps they may be are shown hatched (`?/4`, `3–4/4`). twist_mux's own
  priorities are read once, when it starts: they cannot be changed while it runs, but a lock
  masks those below it.
- **Navigation** publishes goals as `geometry_msgs/PoseStamped` (`/goal_pose`, which Nav2's
  bt_navigator follows) and pose estimates as `geometry_msgs/PoseWithCovarianceStamped`
  (`/initialpose`, with RViz's covariance, which AMCL starts from). Layers in another frame, like
  Nav2's local costmap, are placed in the map frame by TF.

  The laser scan (`sensor_msgs/LaserScan`, `/scan`) is the quickest check of the localization:
  its points fall on the map's walls when the robot is where the map frame says. Each scan is put
  in the map frame by TF as it was when the scan was taken, on the server, in 3D (a lidar mounted
  upside down or tilted lands where it looks), its points without a return left out, at most 5 a second; a scan
  no longer coming turns gray after 1.5 s. The robot is drawn with the footprint Nav2's costmaps
  use (`geometry_msgs/PolygonStamped`, `/local_costmap/published_footprint`), put in the robot's
  frame as it was then and drawn where the robot is now, so that it moves with it; a circle
  without it, or zoomed out too far to see it. What cannot be shown, e.g. a scan whose frame TF
  does not connect to the map, is said above the robot's pose.
- **Robot Viewer** loads the meshes of the description from the robot's ROS packages
  (`package://` paths), which the server serves compressed. three.js is only fetched by the pages
  showing one. Its displays are listed in its side panel, in the order they are drawn: each shown
  or hidden, renamed, moved, removed, opened to edit its properties, others added from
  Tassello's and the plugins'. Everything is placed in the fixed frame by TF: `map` or `odom` to
  see the robot move, Auto for the robot's root link, as the Robot Model showed it (the root of
  the TF tree without a robot model). Laser scans and point clouds are placed as each message
  arrives, on the server: a scan lands on the map's walls when the localization is right. Drag
  to orbit (in 2D, to pan), right drag (two fingers) to pan, scroll (pinch) to zoom; Reset
  fits the robot. It opens, and Reset goes back, at its *Zoom*, saved with the panel: 1 fits the
  robot, 2 is twice as close, and centred at its *Pan x* and *Pan y*, metres from the robot
  along the fixed frame's x and y. In edit mode, scrolling on the viewer chooses the zoom and
  dragging it with the right button the pan (the view shows where it opens); a left drag still
  moves the widget. A press on an interactive marker's control is the marker's: dragged, it moves
  or turns as its control says (with Ctrl, a 3D control turns), clicked, a button is pressed or a
  menu opens; a right click (a long touch) opens the marker's menu.
- **Arm Teleop** streams its controllers one-point trajectories just ahead of the arm, 20 times
  a second: when the stream stops, the arm stops at the last point. A joint stays within the
  URDF's limits, or those of an optional *calibration state*: a `std_msgs/String` topic whose
  JSON a robot's hardware interface may publish:

  ```json
  {
    "active": true,
    "calibrating": false,
    "problem": null,
    "joints": [
      { "name": "joint_1", "has_motor": true, "located": true, "drivable": true,
        "lower": -1.5, "upper": 1.5, "allowed_lower": -1.4, "allowed_upper": 1.4 }
    ]
  }
  ```

  A drivable joint moves within `allowed_lower`..`allowed_upper`; others do not move, and the
  widget says why (no motor, not located, no limits).
- **Button** commands run with `bash -c`, as the server's user and in its environment (the
  sourced ROS setup), from the home directory.
- **Application Manager** lists the services of the system's and the user's service managers. It
  acts as the server's user: for the system's services, give that user the right to manage them,
  e.g. a polkit rule allowing it to start, stop and restart `myrobot-*` units. To read systemd's
  own journal lines, the user must be in the `systemd-journal` group.
- **Image Viewer** reads only images (PNG, JPEG, GIF, WebP, BMP, SVG). Uploads are kept next to
  the panels (`~/.local/share/tassello/images`). Images are served sandboxed: an SVG cannot run
  scripts in the dashboard.
- **Web Page** shows the page in a frame, loaded by the browser, not through the robot: the page's
  server must be reachable from the browser's device. Its address is `http(s)://…`, `host:port/…`
  (over HTTP), `:port/…` (on the host in the dashboard's address bar, whichever name or address it
  was opened by, so that a panel works from any network), or `/…` (on the dashboard's own server,
  e.g. another app behind the same reverse proxy: such a page runs in the dashboard's origin, so
  embed only apps you trust there). Some sites refuse to be framed (`X-Frame-Options`,
  `Content-Security-Policy: frame-ancestors`), and the browser shows an error in their place: open
  those in a new tab. A dashboard served over HTTPS cannot frame `http://` pages, but those of
  `localhost`.
- **Behavior Tree Inspector** follows a `nav2_msgs/BehaviorTreeLog` topic, which BT.CPP trees
  log with Nav2's `RosTopicLogger`: Nav2's bt_navigator on `/behavior_tree_log`. Its *tree file*
  is the XML the robot runs (`/…`, `~/…`, `package://…`, browsed or uploaded), read with its
  includes and subtrees, and again when it changes; e.g. Nav2's default,
  `package://nav2_bt_navigator/behavior_trees/navigate_to_pose_w_replanning_and_recovery.xml`.
  Without it, the nodes are listed as the log names them. Since Jazzy, the log gives the nodes'
  UIDs, which tell them apart exactly; before, nodes of the same name (a `RecoveryNode` named
  after its action) are told apart by their statuses and their parents'. The log only says what
  changes: the server follows it for every page, and for 10 minutes after the last one closes,
  so that a page opened later sees the nodes as they are. A node reset to idle by its parent
  shows how it last ended.

  Its record button records the log on the robot with `ros2 bag record`, into a new folder
  (`<recordings folder>/behavior_tree_<date>_<time>` by default), with the Rosbags widget's
  advanced options, until pressed again: every page showing the topic shows it recording, and
  the Rosbags widgets list it (and may stop it). Its playback button opens a rosbag of the robot
  (a bag's folder, or its `.mcap` or `.db3` file, e.g. of a whole run recorded with
  `ros2 bag record -a`) and plays its log in the widget, on the tree of its file, without
  publishing anything: pause, seek and choose the speed (0.1× to 16×). Bags of Humble and of
  Jazzy are read either way, compressed by rosbag2 (zstd, each file or each message) or not;
  SQLite bags need Node.js 22.13, zstd compressed ones 22.15.
- **Behavior Tree Editor** edits one BehaviorTree of the file at a time (its toolbar switches
  between them, adds new ones, and double clicking a subtree opens its tree, even in an included
  file). Add a node from the palette by dragging it where it goes (into a node, or beside one;
  dropped off the nodes, by the nearest one that takes it; back on the palette, or with Escape,
  nowhere), or click it to add it into the selected node or after it, or with no selection into
  the control node nearest the root. Drag the palette's right edge to widen it, for long names
  (double click: its width again). Drag nodes to move them with their children. The side panel edits the selected node's name and ports, with their types, defaults
  and descriptions from its model, and its other attributes (BT.CPP 4's `_skipIf`, `_while`…);
  it moves, duplicates, wraps, unwraps and replaces it. What BT.CPP would refuse, such as a
  decorator without its child, is marked. Keys: Delete, Ctrl+Z, Ctrl+Shift+Z, Ctrl+C, Ctrl+X,
  Ctrl+V, Ctrl+D, Ctrl+S, the arrows to move the selection (Alt: the node).

  The palette has BT.CPP's nodes (of the file's format, `BTCPP_format`), Nav2's (its
  `nav2_tree_nodes.xml`, when installed), those of the file's `TreeNodesModel` and includes, and
  those of the *node libraries*: XML files of `TreeNodesModel`, as Groot exports them, set in the
  widget's properties or loaded from the palette. Saving writes back only the elements changed,
  the rest of the file (comments, blank lines, indentation) as it was. The file is read again when
  it changes on the robot: without changes in the editor it is shown at once, with changes the
  editor asks which to keep, and a save over a file changed since it was read is refused.
  Uploads, and files the server cannot write, are saved elsewhere with *Save as*. The editor keeps
  its changes while the page is open, and the page asks before closing with changes not saved.
- **Logs** follows `/rosout` (`rcl_interfaces/msg/Log`), on which every node's logger publishes.
  Its list of nodes has those running in the ROS graph and those that logged, with their
  warnings and errors: choose some to see only theirs. A node's logger is named after it, dots
  for slashes (`robot1.amcl` for `/robot1/amcl`). The level buttons show and hide each level
  (Shift+click: that level only); *Include* and *Exclude* keep or drop the messages containing any
  of their terms, separated by `;`, or matching a regular expression. Pausing holds the list while
  the new messages wait; clearing empties it for this page. A message clicked shows whole, with its
  file, line and function; the arrow keys go through the list. *Download* saves the messages shown
  as ROS prints them (`[WARN] [1729435407.512346] [robot1.amcl]: ...`). The widget's properties
  set its nodes (names or globs, e.g. `amcl, *_server`: one widget per subsystem), the levels and
  filters it opens with, and the time shown: the clock, ROS stamps, or none. The server follows the
  log for every page, keeping its latest 10,000 messages shared fairly among the nodes (a node
  flooding the log loses its own oldest messages first, never a quiet node's: of N nodes, each
  keeps at least its latest 10,000 / N, or all it logged), and for 10 minutes after the last page
  closes: a page opened later sees what was logged meanwhile, and when first opened, what each
  node logged in its last 10 seconds (rosout's own history).
- **Diagnostics** follows a `diagnostic_msgs/msg/DiagnosticArray` topic: `/diagnostics`, on which
  every node's `diagnostic_updater` publishes its statuses (named `node: task`, grouped by node),
  or `/diagnostics_agg`, the aggregator's tree of them (`/Robot/Sensors/Lidar`). A group shows the
  worst level under it; one the aggregator puts in error only because some statuses under it are
  stale shows as stale. A status not received for 5 s, or for 3 of its periods if it is slower, is
  stale: what published it stopped. The level buttons show and hide each level (Shift+click: that
  level only), counting the statuses, not the groups that sum them up; *Filter* keeps the statuses
  whose name, message or hardware ID contain any of its terms, separated by `;`, or match a
  regular expression, and a group's with all those under it. The groups with problems unfold, and
  stay unfolded once these are gone, until folded; the arrow keys go through the tree and fold
  and unfold it. A status clicked shows its message, hardware ID, values and latest changes of
  level. Pausing holds the statuses as they are; *Forget* hides those no longer published, until
  they are again; *Download* saves the statuses shown, the worst first, with their values (or the
  changes shown). The widget's properties set its statuses (names, paths or globs, e.g.
  `Sensors, motor_*`: from the root if they start with `/`, else at any depth), and the levels,
  filter and view it opens with. The server follows the diagnostics for every page, and for 10
  minutes after the last page closes, keeping the latest status of each name and their latest
  1,000 changes of level.
- **ROS Monitor** lists the topics (`ros2 topic list -v`: their types, publishers and
  subscribers), the services and the actions (with the nodes serving and using them, asked node
  by node as `ros2 action info` does), read again every 2 s. The filter keeps those whose name or
  type contain any of its terms, separated by `;` (`ros2 topic find`), or match a regular
  expression; the eye shows the hidden ones: names with a part starting with `_` (an action's
  topics and services), and every node's parameter services. A topic, service or action clicked
  shows its details in tabs, beside the list or under it; the arrow keys go through the list. The
  widget's properties set the sheet and filter it opens with, and a topic, service or action to
  open (one widget for `/odom`'s messages).

  A topic's **Echo** shows its messages as `ros2 topic echo` prints them, folding: the latest,
  at most 10 a second, or only a *field* of them (`pose.position`, `ranges[0]`); lists and
  strings longer than the widget's *length* are cut (`--truncate-length`), NaN and infinities
  written `.nan`, `.inf`. Pausing keeps the latest 100 to go back through. Copy writes a message
  as YAML; the pencil edits it in the Publish tab. **Rate** shows, over the latest messages (the
  *window*, `--window`), their rate and the spread of the intervals between them (`ros2 topic
  hz`), their bandwidth and sizes, serialized (`ros2 topic bw`), and for messages with a header,
  the delay from its stamp to their arrival on the ROS clock (`ros2 topic delay`). The server
  takes the messages serialized: their sizes are exact, the stamps read from their bytes, and
  only those shown are deserialized. **Info** lists the publishers and subscriptions with their
  QoS (`ros2 topic info -v`), the dashboard's own named so, and says which do not talk and why: a
  best effort publisher and a reliable subscription, a volatile publisher and a transient local
  (latched) one, deadlines and liveliness that do not match, other types. **Publish** fills in a
  message field by field, made from its type's definition (lists of numbers on a line, nested
  messages folding, constants suggested), or as JSON; a time may be *now*, made the time of each
  message as `ros2 topic pub` does (`"now"` in JSON, `"auto"` for a header). It is published
  once, or at a rate, a number of times or until stopped (`-r`, `-t`), with its QoS: by default
  reliable, and transient local if one of the topic's subscriptions is, which every subscription
  matches. A new publisher waits up to a second for the subscriptions to match it, as a first
  message would be lost. Publishing goes on while other topics are shown, until stopped from the
  status line or the widget goes. **Type** shows the type's definition as `ros2 interface show`
  prints it.

  A service's **Call** fills in its request as Publish does a message, and calls it once or at
  a rate (`ros2 service call -r`), with a timeout, showing its response and how long it took.
  **Echo** shows its requests and responses as they go (`ros2 service echo`), when its node
  introspects them: since Jazzy, with `configure_introspection`. An action's **Goals** are those
  its servers have, whoever sent them, from its status topic, with the latest feedback of each:
  what Nav2 is doing, goals sent from RViz included. Those sent from the dashboard have their
  result too. Any goal is canceled with its button, all of them with *Cancel all*. **Send** fills
  in a goal and sends it (`ros2 action send_goal -f`), following it to its result. The server
  follows an action for the pages, and for 10 minutes after the last one: a page opened later
  finds the goals sent and their results. **Info** lists the nodes serving and using a service
  or an action (`ros2 service info`, `ros2 action info`).

  Messages, requests and goals are made from rclnodejs's code of their types, which Tassello
  makes when it starts for the workspaces sourced (see Install).
- **Plot** draws up to 8 series on one value axis: a topic, a dot and its field
  (`/odom.twist.twist.linear.x`, `/joint_states.effort[2]`, list items by their index), then a
  label if any, one a line in its *series* property. *Series…* picks them in the widget, in view
  mode, and saves them with the panel: a topic of the graph, then fields among those of its
  latest message that are numbers, with their values (a `JointState`'s by joint name), or a field
  typed. Numbers, booleans (0 or 1) and times (in seconds, a header's stamp) are plotted; NaN and
  infinities break the line, as does a topic that stopped. The server reads every message of the
  topics plotted, not 10 a second, and sends the numbers of the fields asked for ten times a
  second; each sample is on the server's clock, when its message came. The page keeps the
  latest 10 minutes of each series (200,000 samples at most, 200 s of a 1 kHz topic), from when
  the widget opened.

  Live, it shows the latest *time shown* (30 s), the value axis fitted to what is shown or
  *fixed*. Drag across it to zoom in on that span, which pauses it; the wheel zooms around the
  pointer (live, a shorter or longer span to now), Shift+wheel or a sideways swipe scrolls
  through time, two fingers pinch; *Live* or a double click goes on. Space pauses, the arrow keys
  scroll, `+` and `-` zoom, Escape goes back live. The pointer shows each series' value at its
  time, the legend the values at the right edge; clicking a series in the legend hides it. The
  download button exports what is shown as CSV: the time (s since the epoch), then a column a
  series, a row a message (those of a topic's series on the same rows).
- **Parameters** lists the nodes of the graph (but the hidden ones, as `ros2 node list` does), or
  shows one node only, its *node* (a panel to tune `/controller_server`). A node's parameters are
  read through its parameter services (`rcl_interfaces`), grouped by the prefixes of their names
  (the groups of read-only parameters only, such as `qos_overrides`, folded), and filtered by name
  or description. Each is edited with its type's editor: a switch for a boolean, a slider and a
  field for a number with a range, a field for the others (lists' items separated by commas),
  applied on Enter or when left; what the node refuses (out of its range, of another type, read
  only) is said under it, with the node's reason, and the value goes back. Changes made elsewhere
  (`ros2 param set`, the node itself) show as they come: the server follows `/parameter_events`.
  A parameter's details give its description, type, range and constraints, copy its value or its
  `ros2 param set` command, and delete it (`ros2 param delete`, which only undeclared parameters
  allow). *Add* sets a parameter the node did not declare, which nodes allow only if they say so;
  its type is read from its value as `ros2 param set` reads it (`[1, 2.5]`: doubles), or chosen.
  *Dump* writes the YAML `ros2 param dump` writes, downloaded, saved on the robot or copied; *Load*
  reads a parameter file of the robot or of the page's device as `ros2 param load` does (the
  node's section, and the `/**` one) and sets its parameters one by one, saying which the node
  refused and why. Parameter files are read and written by Python's yaml, as `ros2 param` does. A
  widget can be *view only*.
- **Rosbags** lists the bags of its *folder* (`~/bags` by default; the toolbar browses for
  another): its folders holding a bag, and its lone `.mcap` and `.db3` files, the newest first,
  read again every 2 s while shown. What a bag holds is read from its `metadata.yaml` (Humble's
  and Jazzy's); a bag without it (its recording killed) from its files: MCAP's summary, SQLite's
  tables (up to 64 MB), and it says so. *Repair* writes the missing `metadata.yaml`, without which
  `ros2 bag` plays no bag, as `ros2 bag reindex` does, but for compressed bags too (Humble's
  reindex skips their `.zstd` files): the robot reads each file whole, as rosbag2 will
  (decompressed, MCAP's chunks one after the other, SQLite's messages by batches), and counts each
  topic's messages over the bag's time span, with the QoS rosbag2 stored with them, in the
  version they are of (Humble's 5, Jazzy's 9). A file cut short counts up to its last whole chunk,
  as far as rosbag2 plays it; one of which nothing can be read (empty, cut short in its first
  chunk, compressed only in part) is left out. The file being recorded when a compressed bag's
  recording stopped is compressed, its `.zstd` made beside it, as rosbag2 would have, and a
  `.zstd` cut short is made again from its file if still there; nothing else of the bag changes.
  One bag at a time, its progress shown to every page, and cancelled at will; a bag open in
  another process, or written to in the last 10 s, is taken as being recorded and refused. A
  bag's details
  give its path, its time span, its files, and its topics with their types, counts and rates.
  *Download* sends a folder as a `.tar.gz`, a file as it is; *Delete* deletes bags only, a folder
  holding anything else than a bag's files being refused (the File Manager deletes those).
  *Record* runs `ros2 bag record` into a new folder (`<folder>/rosbag2_<date>_<time>`): the
  topics chosen from the graph (the widget's *topics to record* chosen first, others typed in),
  or all of them, and those matching a regular expression, but those matching another. Its
  *Advanced* options are `ros2 bag record`'s: the storage (the distribution's default, MCAP or
  SQLite, as `ros2 bag list storage` lists them) and its preset (MCAP's `fastwrite`, `zstd_fast`,
  `zstd_small`, SQLite's `resilient`), a new file at a size or a duration (`-b`, `-d`), the
  compression of each file or of each message and its format (`ros2 bag list compressor`: zstd;
  MCAP compresses its chunks with its presets instead, each message is refused), the cache, the
  hidden topics and sim time. The page remembers them for the next recording, the behavior tree
  inspector's too. Recordings show above the bags with their time and size, stopped as Ctrl+C
  stops them, which completes the bag; the server stops them too when it stops. *Play* runs
  `ros2 bag play`, one bag at a time: its messages published again on the robot's topics, at a
  rate, looped, from an offset, some topics only, `/clock` published or not, started paused.
  Pause, seek and the rate go through the player's services (`/rosbag2_player/…`); where it is
  is the server's reckoning from them. A widget can be *view only*.
- **File Manager** opens its *folder* (`~` by default; `/…`, `~/…`, `package://…`) and lists it
  with its entries' sizes and times, sorted by name (naturally: `run_2` before `run_10`), size or
  time, folders first; the chevrons unfold folders in place. Its places are home, the root, the
  ROS installations and workspaces sourced (`AMENT_PREFIX_PATH`), its *bookmarks* (the widget's,
  and those made in the page, kept by the browser) and the disks, with their free space. Click to
  select (Ctrl, Shift: several), double click (on touch screens tap) to open: folders, text files
  into the editor, images (PNG, JPEG, SVG…, and PGM maps, converted on the robot) into a viewer.
  Right click, or the ⋯ of a row, for the rest: download (a folder, or several entries, as one
  `.tar.gz`), cut, copy and paste (between file managers too), duplicate, move or copy to a folder
  picked, rename (F2, in place), copy the path, details, delete (there is no trash: it asks
  first). Drag entries onto a folder, a place or the address bar's folders to move them (Ctrl:
  copy them); drop files or folders from the computer to upload them, with their progress. Where
  names are taken, it asks: replace, keep both (`map (2).yaml`) or skip. *Details* show an entry's
  kind, size (a folder's computed on demand), times, owner, mode, link and disk, an image's
  preview, and change its permissions; *what takes the space* shows the disks (size, use, free
  space, inodes when short) and analyzes the folder: its largest entries, its files by type, the
  largest and the latest files under it, on its disk only, for 15 s at most. Keys: the arrows
  (Left and Right fold), Enter, Backspace, Alt+arrows (up, back, forward), Delete, F2, Ctrl+A,
  Ctrl+C, Ctrl+X, Ctrl+V, Ctrl+F (filter), Ctrl+L (type a path), Ctrl+H (hidden files), and typing
  a name's first letters.

  Text files (UTF-8, 5 MB at most) open in tabs, edited as with gedit: line numbers, the line of
  the cursor lit, syntax highlighting (YAML, XML for URDF, xacro, launch and SDF, Python, C and
  C++, CMake, JSON, shell, INI, TOML and systemd units, Markdown, ROS interfaces), search and
  replace (case, whole words, regular expressions with `$1`), Tab and Shift+Tab indenting the lines
  selected, new lines indented as the one before, Ctrl+/ commenting lines out, go to line (Ctrl+I),
  undo and redo a word at a time, long lines wrapped on demand (then not highlighted). The status
  line shows the cursor's line and column, and switches the highlighting, the indentation and the
  line ends (kept as the file has them, LF or CRLF). As the behavior tree editor, it saves only
  over the version read: a file changed on the robot is shown at once without changes in the
  editor, with changes the editor asks which to keep, and a save over a file changed since it was
  read is refused. *Save as* writes elsewhere, e.g. a file the server's user cannot write. Changes
  are kept while the page is open, and the page asks before closing with changes not saved.

  The folders shown and the files open are read again every 3 s. A widget can *stay in its
  folder* (e.g. one for the maps, or the rosbags) or be *read-only*: these are the page's choices,
  not a protection (see Security).
- **Terminal** runs the login shell of the server's user (`$SHELL -l`, as SSH does: its
  `~/.bashrc` and the ROS setup Tassello was started with), or the widget's *command* through it,
  in its *folder* (`~` by default; `/…`, `~/…`, `package://…`), on a pseudo-terminal of its own:
  `TERM=xterm-256color`, true colour, full screen programs (vim, htop, less) and their mouse. A
  terminal belongs to the browser's tab: reloading the page, losing the connection or showing
  another panel and coming back finds it as it was, what it printed meanwhile included, screens of
  full screen programs too. A terminal no page shows is hung up after an hour (its programs get
  SIGHUP, as when a terminal window is closed), as is the one unseen the longest when 16 are open:
  for jobs that should outlive it, `tmux` or `nohup`. A *command* such as `tmux new -A -s robot` gives every page, and every
  device, the same session. When the program ends, Enter or *Restart* starts it again; *Restart*
  also hangs up a program that hangs. Changing the widget's command or folder starts it anew.

  Copy with Ctrl+C while text is selected (it interrupts otherwise) or Ctrl+Shift+C, paste with
  Ctrl+Shift+V or the toolbar's button (pages served over http cannot read the clipboard: it opens
  a box to paste into, on phones too). The toolbar changes the size of the text for this device, as
  pinching does, and fills the window with the terminal.

  On touch screens (or always, or never: *Extra keys*) the keys phones lack are under the
  terminal, as Termux has them: Esc, `/`, `-`, Home, ↑, End, Page Up, then Tab, Ctrl, Alt, ←, ↓,
  →, Page Down. Tapped, they type without closing the on-screen keyboard. Ctrl, Alt and Shift
  apply to the next key, of the row or of the keyboard (Ctrl, then `c`: interrupt); tapped twice,
  or held, they stay until tapped again. Swiping up on a key, or holding it, types what its corner
  shows (`\`, `|`, `~`); the arrows repeat while held. Their *layout* is a property: a line per
  row, keys by name (`ESC TAB CTRL ALT SHIFT HOME END PGUP PGDN UP DOWN LEFT RIGHT INS DEL BKSP
  ENTER SPACE F1`…`F12 KEYBOARD PASTE`) or what they type (`~`, `|`, `ros2`), what swiping up
  types after a colon (`-:|`). While the on-screen keyboard is open, the terminal fills the screen
  above it, the keys right above the keyboard (*Full screen while typing*). One finger scrolls (the
  scrollback, or the program: less, htop), flung or not; two pinch the text's size.
- **Networking** changes the networks through NetworkManager (`nmcli`), which Ubuntu runs (a
  robot whose netplan renders with systemd-networkd shows its interfaces as not managed). Its
  **Wi-Fi** view lists the networks in range of each Wi-Fi interface, the one connected to first,
  then those saved, then by signal. *Join* asks for the password (WPA and WPA2 Personal, WPA3
  Personal, WEP, and WPA Enterprise with PEAP and MSCHAPv2), *Connect* uses the one saved, and
  asks for it again if it is found wrong; *Join a hidden network…* looks for one by name. *New
  access point…* makes the robot a Wi-Fi network of its own: WPA2 with a password made for it,
  2.4 or 5 GHz, a channel, the robot's address on it (10.42.0.1 if not given), giving addresses to
  who joins (NetworkManager's shared mode, with `dnsmasq-base`). *Start automatically* makes it
  the robot's network from when it starts, wherever it is. *Share…* shows a network's name and
  password, and the QR code phones join it by. The **Saved** view lists the connections saved, by
  kind (Wi-Fi networks, access points, wired, VPN), the active then the latest used first: connect
  and disconnect them, edit them (their name, password, interface, IPv4: DHCP, static with a
  gateway and DNS servers, shared or disabled, whether they connect by themselves and with which
  priority) and forget them; *New wired connection…* gives a cable an address of its own, e.g. on
  a lidar's network. The **Interfaces** view shows each interface's state, addresses, gateway, DNS
  servers, MAC address and speed, and the connections it may connect with. A widget can be for
  some interfaces only (`wlan0, eth*`), or read-only. Those other programs configure (docker's
  bridges, VPN clients' tunnels) are left out, unless *Show every interface*.

  The server tells each page which interface it reaches the robot through: a change that would
  cut the page off (disconnecting that interface, switching its Wi-Fi to another network, making
  it an access point, turning Wi-Fi off) is asked about first, saying so. What is being done shows
  on every page, and how it ended, also to a page that lost the robot meanwhile: after switching
  networks, the robot is reached on the new one; if it could not join it, NetworkManager connects
  by itself to one of those saved that connect automatically. A Wi-Fi network or an access point
  that fails to start is not kept; a cable's waits for its cable.

  A desktop's NetworkManager lets the users of its session change the networks, not a service's:
  give the server's user the right with a polkit rule. On Ubuntu 22.04 (polkit 0.105),
  `/etc/polkit-1/localauthority/50-local.d/tassello-networking.pkla`, for the user `robot`:

  ```ini
  [Let the dashboard change the networks]
  Identity=unix-user:robot
  Action=org.freedesktop.NetworkManager.*
  ResultAny=yes
  ResultInactive=yes
  ResultActive=yes
  ```

  From Ubuntu 24.04 (and Debian 12), `/etc/polkit-1/rules.d/50-tassello-networking.rules`:

  ```js
  polkit.addRule(function (action, subject) {
    if (action.id.indexOf('org.freedesktop.NetworkManager.') === 0 && subject.user === 'robot') {
      return polkit.Result.YES;
    }
  });
  ```

  Without it, the widget says the networks cannot be changed. *Share…* reads the passwords with
  `nmcli --show-secrets`, which needs the same right; those a desktop's keyring keeps cannot be
  read.
- **System Monitor** reads `/proc` and `/sys` every second, for every page at once, while one
  shows it, and keeps the last 5 minutes for the charts (a page opened later has them at once).
  The temperatures are the kernel's thermal zones and its hwmon chips' sensors (the chips that
  are a thermal zone again, once), grouped by chip with the hottest of each; a sensor is hot from
  its own limits (else 80 °C), and critical at its own critical (else 95 °C). A **Raspberry Pi**'s
  throttling is its firmware's (`get_throttled` in `/sys`, else `vcgencmd get_throttled`): under-
  voltage, frequency capped, throttled, soft temperature limit, now and since boot. A **Jetson**'s
  GPU is devfreq's (its load and clock), its power the INA3221's rails (`VDD_IN` the whole
  board's), its L4T release and power mode (`nvpmodel -q`) are shown with the board. NVIDIA's
  GPUs are read with `nvidia-smi` every 2 s, AMD's from amdgpu's files; an Intel CPU's package
  power from RAPL, if its counters are readable (root's only, since Linux 5.10). Cores taken
  offline (a Jetson's power modes) show as such. The disks are the whole ones (not partitions,
  loop devices, device mapper or RAID), their space the File Manager's; the networks are the
  device's own interfaces (not docker's bridges, VPN clients' tunnels: their traffic is the
  devices' too), or those of its *interfaces* (`wlan0, tun*`). Each section can be hidden.
- **Fleet** lists the robots of its *Robots*: *All robots*, a `#tag`, some, or *This server*;
  robots added to the hub later appear in *All robots* and in their tags'. On a server that is not
  a hub, only *This server*. Its *Columns* are, one a line, a topic, a dot and a field of its
  messages, then a label, as the Plot's series (`/battery_state.percentage Battery`), each the
  latest message's, at most twice a second. *A row opens* a panel whose robot is chosen when
  viewing, shown for the robot of the row. At most 50 robots: each is a WebSocket of the page's to
  the hub, and of the hub's to the robot.

## Fleets

Each robot runs its Tassello. One more, started with `--hub` (on a PC, or a robot), shows them
all, signed in once, its panels and widgets reaching the robots through it:

```bash
tassello --hub
```

- an administrator adds the robots (account menu, **Robots…**): each by signing in on it once as
  one of its administrators, or with a token it gave (`tassello tokens add hub-ops` on the robot,
  the same for a whole fleet);
- a panel reaches a robot, or one **chosen when viewing** from the top bar (`#/navigation@tb1`):
  one panel for the fleet, a widget added once (**⋯ → Robot…**), on a ROS domain of it (a bag
  replayed apart from its topics);
- a widget may reach its own robot and domain (its **Robot** and **ROS domain** properties): robot
  A's camera next to robot B's;
- the **Fleet** widget lists the robots side by side, with fields of their topics.

The hub relays each widget's connection to its robot as it is: the robot compresses its images,
thins its points and stops its teleop as it does for its own pages, and checks every message for
the hub's user, whose role there is never above the token's. A hub's buttons run their commands
on the robot, as saved in the hub's panel. Without `--hub`, Tassello is as before.
See **[docs/fleet.md](docs/fleet.md)**.

## Plugins

A plugin adds widgets, and server-side code if they need it, to any Tassello: an npm package or
a folder whose `package.json` says what it has. Robots get their own controls this way without
forking the dashboard: a gripper, a battery gauge, a calibration procedure, a custom service.

```bash
tassello create-plugin my-robot      # a plugin with an example widget and server side
cd my-robot && npm install && npm run build
tassello --plugin .
```

Plugins are found:

- on the command line: `--plugin <folder or package>`;
- in ROS packages of the sourced workspaces that register a `tassello_plugins` resource in the
  ament index, so that a robot's ROS package can carry its own;
- as npm packages named `tassello-plugin-*` (or `@scope/tassello-plugin-*`), installed next to
  Tassello (e.g. both with `npm install -g`) or in the working directory's `node_modules`.

A plugin can also add status widgets to the status bar (a battery's charge, a robot's mode),
displays to the Robot Viewer (a robot's own messages in 3D, as RViz's display plugins), draw its
widgets natively on phones, give Tassello's widgets and displays new defaults (a robot's topic
names and speed limits) and ship example panels.
See **[docs/plugins.md](docs/plugins.md)**.

## Security

Everyone signs in, with a username and a password, and has a **role**. The server checks the role
of every request and of every message of the page; the page only hides what a role cannot use.

| Role | Can |
|---|---|
| **Viewer** | Watch: cameras, maps, the robot model, logs, diagnostics, plots, the ROS graph and its messages, parameters, rosbags, the system monitor, behavior trees |
| **Operator** | Also operate the robot: drive it (Teleop, Arm Teleop), send navigation goals and pose estimates, press buttons, lock a twist_mux's locks and switch its joystick relay, publish on topics, call services, send and cancel goals, set and load parameters, start and stop services, record, play and repair rosbags, plugins' requests; see the robot's files and networks |
| **Administrator** | Also everything about the robot's system: edit the panels, open terminals, change the files (File Manager, behavior tree files), change the networks and read their passwords, delete rosbags, manage the users, a hub's robots and the tokens of the hubs reaching the robot |

**Who sees a panel** is its choice: in edit mode, ⋯ → *Visible to*: viewers and up, operators and
up, or administrators only. The server lists and sends a panel, and runs its commands, for those
roles only. Panels of before are everyone's; new ones are administrators' until said otherwise.
Widgets have no role of their own: what a role cannot do is refused, and the widget says *Not
allowed for your role*.

**Kiosks and wall displays** can watch without signing in: `--anonymous-role viewer` makes anyone
not signed in a viewer, with a *Sign in* button to operate.

The users are managed in the page (the account menu, *Users…*, for administrators) or on the
robot, as the server's user, which also recovers a forgotten password:

```bash
tassello users list
tassello users add bob --role operator --name "Bob"   # asks for the password
tassello users passwd bob                              # or: echo "$PASSWORD" | tassello users passwd bob
tassello users role bob viewer
tassello users disable bob                             # enable, remove
```

**Hubs** (see [Fleets](#fleets)) reach a robot with an access token it gave them, made by its
administrators (the account menu, *Hubs reaching this robot…*, or `tassello tokens add hub-ops`),
of which it keeps only a hash, as of the sessions. A hub's users act on the robot as
`<user>@<token name>`, with their role on the hub but never above the token's; a wrong token is
refused, even with `--anonymous-role viewer`, and removing a token, or lowering its role, closes
its hubs' connections. A hub's buttons run their commands on a robot only with an administrator's
token of it.

**Phones** may keep a key of their own instead of signing in: added with a code shown on the page
(the account menu, *Phones…*), each acts as its user until it is removed there, the user's password
changes, or it is not used for 90 days. It is for a
[native app](https://github.com/AntoBrandi/tassello-mobile), in the making: see
[docs/mobile.md](docs/mobile.md). The robot announces itself to phones on its network (mDNS,
`_tassello._tcp`), under `--name` or the computer's name; `--no-announce` turns that off.

How it is protected:

- **The default administrator**, `admin`, is made only while there is no user. Its password is
  96 random bits in `initial-admin-password` (0600), never in the log; it must be changed at the
  first sign-in, as must every password an administrator makes for someone (a new user, a
  forgotten password): until then, the session can do nothing else.
- **Passwords** are hashed with scrypt (OWASP's cost: N=2^15, r=8, p=3), each with its own salt,
  in `~/.local/share/tassello/auth/users.json`, readable by the server's user only. A password
  has at least 12 characters, not the username, nor little more than a common one (NIST SP
  800-63B: length, not composition rules). Users change theirs from the account menu.
- **Sessions** are 256 random bits in an `HttpOnly`, `SameSite=Strict` cookie (`Secure` over
  HTTPS), of which the server keeps only a hash. A session ends when signed out, after 12 hours
  unused (`--session-idle`) or 7 days, when its user's password changes (the other sessions of
  one who changes their own), or when the user is disabled or removed; a user whose role changes
  gets it at once. Pages of a session that ended go back to the sign-in.
- **Failed sign-ins** slow down, by username and by address: after 5 (20 from one address), each
  waits twice as long as the one before, up to 15 minutes. A wrong username and a wrong password
  get the same answer in the same time. Sign-ins, failures and changes of users are logged.
- **Other sites' pages** cannot use the dashboard through a visitor's browser: WebSockets open
  only from the dashboard's own pages (whose origin is the host they reached: the `Host` header,
  or the `X-Forwarded-Host` a reverse proxy sets), changes need a header another site's page
  cannot send, and the page cannot be put in another site's frame (`frame-ancestors 'none'`)
  but those of `--frame-ancestors`, e.g. another Tassello's Web Page widget.
- **HTTPS**: over HTTP, passwords and sessions cross the network readable by whoever is on it.
  `tassello --tls` serves HTTPS with no files to make: at its first start it makes a key and a
  self-signed certificate (for the computer's name, `<name>.local`, `localhost` and its addresses
  then), kept in `tls/` in the sign-in folder (`~/.local/share/tassello/auth/tls/`). Each browser
  warns once: compare the certificate's SHA-256 with the one printed at start. No HSTS is sent
  with it. It is renewed, with the same key, when under 30 days are left (about every 26 months):
  browsers then warn again, and hubs and paired phones must pair with the robot again. A hub that
  reached the robot over HTTP must add it again once it serves HTTPS
  ([how](docs/fleet.md#https)). For a page
  with no warning, serve HTTPS with `--tls-cert` and `--tls-key` (a certificate for the robot's
  name, e.g. from your organization's CA, or `mkcert`), or put Tassello behind a reverse proxy
  that does (it serves everything under `/`, its WebSockets at `/ws`, `/hub-link` and a hub's
  `/robots/…/ws`; forward `X-Forwarded-Proto`). A hub's tokens too cross HTTP readable: serve its
  robots over HTTPS. A robot's certificate no authority vouches for is pinned by the hub, once its
  fingerprint is confirmed.

The root, the home folder and the system's top folders (`/usr`, `/etc`…) are never deleted nor
moved by the File Manager. Behind a proxy the addresses failed sign-ins slow down are the proxy's.

How it is built, and what changes when upgrading to it: **[docs/sign-in.md](docs/sign-in.md)**.

`--no-auth` turns the sign-in off: **anyone who can open the page can then drive the robot, run
any command as the server's user (a terminal), read and change its files and its networks**.
Only on a network you trust.

## How it works

```
 browser ── HTTP: page, /api (panels, topics, files), /plugins ────┐
         └─ WebSocket /ws: twists, poses, images, maps, TF, ───────┤
                           topics, services, commands, plugins     └─ server (Node.js, a ROS node per domain)
                                                                        ├─ rclnodejs: ROS
                                                                        ├─ sharp: raw images to JPEG, maps to PNG
                                                                        ├─ bash: the buttons' commands
                                                                        ├─ python3: the terminals' pseudo-terminals
                                                                        ├─ nmcli: the networks (NetworkManager)
                                                                        ├─ ros2 bag: rosbags recorded and played
                                                                        ├─ /proc, /sys, nvidia-smi: the system monitor
                                                                        └─ the plugins' server sides
```

Safety and bandwidth are the server's concern:

- A teleop widget streams its command while a pad is held. When the stream stops without its
  final zero (page closed, network lost), the server publishes it after 0.5 s. A page that stops
  answering the server's pings is dropped within 20 s. Arm jogs stop the same way.
- Each camera or map widget gets one frame at a time, the latest, and the next once it has drawn
  it: a slow network or phone skips frames instead of lagging behind. Raw images are scaled down
  and compressed once per frame, however many pages watch them. Maps are coloured and compressed
  on the server and kept up to date with their `<topic>_updates`, subscribed with the durability
  of their publishers, so latched maps arrive.
- Topics are subscribed once, whatever the number of pages, with the type and QoS of their
  publishers; TF only while a page shows the robot.
- A Robot Viewer gets every TF frame's pose in its fixed frame 15 times a second. Its laser scans
  and point clouds are thinned on the robot (evenly, to at most the points asked for, 30,000 by
  default), quantized to 16 bits (a millimetre or two over a lidar's range: 6 bytes a point, 7
  with an intensity, 9 with a colour) and sent one at a time, the latest once the page drew the
  previous one, as the cameras' images; one subscription and one encoding per topic, fixed frame
  and size, whatever the number of pages. Octomaps are decoded on the robot too, into their
  occupied voxels (at most 200,000 by default, a depth of the tree chosen), sent the same way;
  paths are thinned to 5,000 poses; a camera's images come as the camera widget's.
- A twist_mux is followed once for every page showing it: its inputs, locks and output
  subscribed best effort, as twist_mux subscribes (every publisher matches), each message read
  to tell which input passes and found again on the output. Each page gets its state at most
  10 times a second while anything changes, about 1 KB, with the messages since the last time
  by what became of them. Its joystick relay, if one runs, is looked for with the graph, every
  2 seconds; the joystick's commands and the relay's velocities are subscribed only then.
- Behavior tree logs, streams of transitions, are followed whole, none dropped: each page gets
  the nodes that changed, at most 10 times a second, however fast the tree ticks.
- The ROS log is followed once for every page: each gets the new messages at most 10 times a
  second, at most 500 at a time (the nodes logging faster have some of theirs skipped, not the
  others', which the page shows).
  Only the rows in sight are drawn.
- Diagnostics are followed once for every page: each gets the statuses that changed, at most 4
  times a second, not those received the same again. Subscribed best effort, they come from
  every publisher, whatever its QoS.
- A button runs the command saved in its panel, never one sent by the page.
- A page reaches one ROS domain, its panel's (`/ws?domain=<id>`), and the server keeps a node on
  each domain its pages asked for: what is said above of a topic, a map or a log is said of each
  domain's. A widget with a domain of its own has a connection of its own, on it.
- A hub (`--hub`) relays a page's connection to a robot (`/robots/<id>/ws`) frame by frame, the
  frames' acknowledgements included, so that the robot paces its cameras and points to the page
  as to its own; a page slower than the robot's messages slows the robot's sending, not the hub's
  memory. The robot's REST answers (meshes, downloads, uploads) are streamed through, not held.
  The hub keeps one link to each robot, pinged every 10 s: a robot that stops answering is seen
  within seconds.
- A terminal's pseudo-terminal is opened by a few lines of Python (ROS 2's own), no native module
  to build. Its output is also played on a terminal of the server's own (xterm.js, headless), which
  paces the program, never the pages: a page gets at most 256 KB ahead of what it has drawn, and a
  page further behind (a slow phone, a hidden tab, a flood of output) gets the screen as it is
  instead of all that led to it. A page that reconnects gets what it missed, from the last 1 MB.
- The networks are read once for every page: again as soon as `nmcli monitor` reports a change,
  and every 3 s for the signals of the Wi-Fi networks in range, which are scanned for when a page
  opens the widget (at most every 30 s) or asks. Passwords are on `nmcli`'s command line only for
  the moment it takes to save them, activating a connection being another command.
- Rosbags are recorded and played by `ros2 bag`, the robot's own, as children of the server:
  one recording per folder, for every page (the behavior tree inspectors' among them), one
  playback. A repair is the server's own, one at a time: its files streamed (zstd decompressed
  on the way, never whole in memory), its progress sent every half second. A folder of bags is read once for every page showing it, every 2 s, a bag's metadata
  again only when its files change; the recordings' sizes every second.
- A topic plotted is followed once for every page (the ROS Monitor's subscription, with its
  publishers' QoS): its messages are deserialized only while a page plots it, and each page gets
  the numbers of its own fields, ten batches a second: for a 200 Hz topic, about 3 KB a second
  for when its messages came, and 4 KB for each field.
- The system monitor's sensors are read once for every page, every second while one watches and
  for 30 s after the last leaves; they are looked for again every 30 s (USB ones come and go).
  Each page gets a sample a second, about 4 KB.
- The File Manager's folders are read again every 3 s, and answered "unchanged" while they are;
  the largest are listed in part (5,000 entries), and only the rows in sight are drawn. Uploads
  and downloads are streamed, folders archived by `tar` as they are sent; saves replace files at
  once (a temporary file renamed over them).

## Developing

```bash
git clone https://github.com/AntoBrandi/tassello && cd tassello
npm install && npm install --prefix mobile
npm run build        # the page (dist/www), phones' widgets (dist/mobile), the server and the plugin API (dist/)
npm run server       # the server from its sources, with ROS sourced: http://localhost:8080
npm run dev          # the page, reloaded on every change, at http://localhost:5173
npm run typecheck
npm test
```

`npm run dev` forwards the API and the WebSocket to `DASHBOARD_SERVER`, `http://localhost:8080`
by default: point it at a robot to work on the page against the real thing.

- `src/client/`: the page, React built by Vite. `widgets/` holds the widgets (the Robot Viewer's
  displays in `widgets/robot_viewer/displays/`), `board/` the grid, `sdk/` what plugins import as
  `tassello/sdk` and `tassello/viewer`.
- `src/server/`: the server, TypeScript that Node.js runs as is in development and that the
  build compiles to JavaScript for the package. `api.ts` is what plugins import as
  `tassello/server`.
- `src/shared/`: what both sides agree on: the panels and the WebSocket protocol (`protocol.ts`).
- `src/vite/`: the Vite plugin that builds plugins, `tassello/vite`.
- `mobile/`: the panels and widgets of the app for phones, which the robot gives it
  ([docs/mobile.md](docs/mobile.md)). A package of its own, for React Native's types.
- `template/`: what `tassello create-plugin` copies.

To add a widget to Tassello itself, write it in `src/client/widgets/` like `ButtonWidget.tsx` and
list it in `registry.ts`. Never change a widget's `type`: the panels store it.

## License

[Apache 2.0](LICENSE)
