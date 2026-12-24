# __PLUGIN_NAME__

A [Tassello](https://www.npmjs.com/package/tassello) plugin: widgets for the robot's web dashboard, and
for the Tassello app on phones.

```bash
npm install
npm run build       # dist/client: the widgets; dist/mobile: the phones'; dist/server: the server's side
tassello --plugin . # with ROS sourced: http://localhost:8080
```

Then edit a panel, **Add widget**: the plugin's widgets have a section of their own, as its
status widgets have in the status bar's **＋ Status**. After a change, `npm run build` and reload
the page, or open the robot again in the app; restart Tassello for a change of the server's side.

- `src/shared/hello.ts`: what the page's widgets and the phones' share, all but their drawing: their
  properties, what they ask of the robot.
- `src/client/index.tsx`: the page's widgets and status widgets, exported by
  `definePlugin({ widgets, statusWidgets })`.
- `src/client/style.css`: their styles.
- `src/mobile/index.tsx`: the same ones for phones, drawn with React Native. Without them (and
  without `"mobile"` in `package.json`, its Vite and TypeScript configurations and `react-native`),
  the app shows a card that opens the page instead.
- `src/server/index.ts`: the server's side, `activate(ctx)`: requests (`ctx.handle`) and streams
  (`ctx.stream`) for the widgets, with the server's ROS node. Delete it, and `"server"` in
  `package.json`, if the widgets need none: from the page they can already publish, subscribe and
  call services (`useConnection()` of `tassello/sdk`).
- `package.json`'s `"tassello"` field tells Tassello where they are.

Publish it to npm as `tassello-plugin-<name>`: installed next to Tassello, it loads by itself.
See [Writing a Tassello plugin](https://github.com/AntoBrandi/tassello/blob/main/docs/plugins.md).
