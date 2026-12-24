// A robot that is not there, for who has none at hand: the app holds this
// module, with Tassello's own, and runs it in the place of a robot. What the
// widgets ask a robot they ask it, and it drives about its rooms.

import type { MobileHost, MobileTransfer } from '../../src/shared/mobile.ts';
import { DemoRobot } from './server.ts';

// The host the widgets get: of the app's it keeps what is the phone's
export function demoHost(app: MobileHost): MobileHost {
  const demo = new DemoRobot();
  const none = <T>(answer: T): MobileTransfer<T> => ({ result: Promise.resolve(answer), cancel: () => {} });
  const refused = { status: 404, body: JSON.stringify({ error: 'The demo robot keeps no files' }) };
  return {
    ...app,
    request: async (method, path) => demo.answer(method, path),
    bytes: async () => ({ status: 404, body: new ArrayBuffer(0) }),
    save: () => none(refused),
    upload: () => none(refused),
    open(_path, listener) {
      let open = true;
      const later = (action: () => void) => queueMicrotask(() => open && action());
      const connection = { current: null as ReturnType<DemoRobot['open']> | null };
      later(() => {
        listener.opened();
        connection.current = demo.open((message) =>
          // As from a network: after what the widgets are doing
          later(() => (typeof message === 'string' ? listener.text(message) : listener.bytes(message))),
        );
      });
      return {
        send(text) {
          connection.current?.receive(text);
          return connection.current !== null;
        },
        close() {
          open = false;
          connection.current?.close();
        },
      };
    },
  };
}
