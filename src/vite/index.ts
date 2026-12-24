// tassello/vite: builds the client module of a Tassello plugin.
//
//   // vite.config.ts
//   import { defineConfig } from 'vite';
//   import { tassello } from 'tassello/vite';
//
//   export default defineConfig({ plugins: [tassello()] });
//
// builds src/client/index.tsx (or the entry given) into dist/client/index.js,
// and its styles into dist/client/index.css: an ES module that imports React,
// tassello/sdk, and for the Robot Viewer's displays tassello/viewer and three,
// as the page provides them (its import map), instead of bundling copies. The
// modules it imports dynamically (displays' classes) are chunks of their own,
// next to it. Name them in package.json:
//
//   "tassello": { "client": "dist/client/index.js", "styles": ["dist/client/index.css"] }
//
// tasselloMobile() builds its module for phones (docs/plugins.md), in a
// configuration of its own:
//
//   // vite.mobile.config.ts, for vite build --config vite.mobile.config.ts
//   export default defineConfig({ plugins: [tasselloMobile()] });
//
// src/mobile/index.tsx into dist/mobile/index.js: "mobile" in package.json.

import { createRequire } from 'node:module';
import path from 'node:path';

import type { Plugin } from 'vite';

import { MODULE_MARK } from '../shared/mobile.ts';

// What the page shares with the plugins (see Tassello's vite.config.ts)
export const SHARED_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  'tassello/sdk',
  'tassello/viewer',
  'three',
];

export interface TasselloPluginOptions {
  // The client module's source, src/client/index.tsx by default
  entry?: string;
  // Where it is built, dist/client by default: the whole folder is served
  outDir?: string;
}

export function tassello(options: TasselloPluginOptions = {}): Plugin {
  return {
    name: 'tassello-plugin',
    // What the Vite configuration or command line sets wins, e.g. --outDir
    config: (config) => ({
      // The browser runs it as it is: no process.env there
      define: { 'process.env.NODE_ENV': JSON.stringify('production') },
      // JSX through React's automatic runtime, as the page's own: not its
      // development one, whatever NODE_ENV is
      oxc: { jsx: { runtime: 'automatic', importSource: 'react', development: false } },
      build: {
        outDir: config.build?.outDir ?? options.outDir ?? 'dist/client',
        emptyOutDir: config.build?.emptyOutDir ?? true,
        lib: {
          entry: options.entry ?? 'src/client/index.tsx',
          formats: ['es'],
          fileName: 'index',
          cssFileName: 'index',
        },
        rolldownOptions: {
          external: (id: string) => SHARED_MODULES.includes(id),
        },
      },
    }),
  };
}

// What a robot's modules for phones get from the app
export const PHONE_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-native',
  'react-native-svg',
  '@shopify/react-native-skia',
  'react-native-gesture-handler',
  'tassello/gl',
];
// Those of a viewer's displays: Tassello's own, not the app's
const VIEWER_MODULES = ['three', 'tassello/viewer'];
const NATIVE = 'tassello/native';
// Of the page only, whatever is around them
const PAGE_ONLY = ['react-dom', 'react-dom/client'];

interface Babel {
  transformAsync(code: string, options: object): Promise<{ code?: string | null } | null>;
}

// Babel is the project's: only those who build for phones install it
function babelOf(root: string): { babel: Babel; blockScoping: unknown } {
  const require = createRequire(path.join(root, 'package.json'));
  const load = (name: string) => {
    try {
      return require(name) as { default?: unknown };
    } catch (e) {
      throw new Error(`Building for phones needs ${name}: npm install --save-dev @babel/core @babel/plugin-transform-block-scoping`, { cause: e });
    }
  };
  const blockScoping = load('@babel/plugin-transform-block-scoping');
  return { babel: load('@babel/core') as unknown as Babel, blockScoping: blockScoping.default ?? blockScoping };
}

// The last step of any module for phones: MODULE_MARK says it was taken. The
// app's JavaScript engine (Hermes) compiles the code as it is given with let
// and const as if they were var: what a loop's functions remember of its
// variables is the last turn's, without an error. So none are left.
export function forPhones(): Plugin {
  let root = process.cwd();
  return {
    name: 'tassello-for-phones',
    enforce: 'post',
    configResolved(config) {
      root = config.root;
    },
    async generateBundle(_options, bundle) {
      const { babel, blockScoping } = babelOf(root);
      for (const [file, output] of Object.entries(bundle)) {
        if (output.type === 'chunk') {
          const result = await babel.transformAsync(output.code, {
            babelrc: false,
            configFile: false,
            compact: true,
            plugins: [blockScoping],
          });
          output.code = `${MODULE_MARK}\n${result?.code ?? output.code}`;
        } else if (file.endsWith('.css')) {
          this.error('Phones have no CSS: style with StyleSheet of react-native');
        }
      }
    },
  };
}

export interface TasselloMobileOptions {
  // The source of the module for phones, src/mobile/index.tsx by default
  entry?: string;
  // Where it is built, dist/mobile by default, as index.js
  outDir?: string;
}

export function tasselloMobile(options: TasselloMobileOptions = {}): Plugin[] {
  return [
    {
      name: 'tassello-mobile',
      enforce: 'pre',
      config: (config) => ({
        define: { 'process.env.NODE_ENV': JSON.stringify('production') },
        oxc: { jsx: { runtime: 'automatic', importSource: 'react', development: false } },
        build: {
          outDir: config.build?.outDir ?? options.outDir ?? 'dist/mobile',
          emptyOutDir: config.build?.emptyOutDir ?? true,
          target: 'es2022',
          lib: {
            entry: options.entry ?? 'src/mobile/index.tsx',
            formats: ['cjs'],
            fileName: () => 'index.js',
          },
          // One file, whose default export stays one (exports.default)
          rolldownOptions: { output: { exports: 'named', codeSplitting: false } },
        },
      }),
      resolveId(id) {
        // What the page and phones share asks for the page's
        if (id === 'tassello/sdk' || id === NATIVE) {
          return { id: NATIVE, external: true };
        }
        if (PAGE_ONLY.includes(id)) {
          this.error(`${id} is the page's: phones do not have it`);
        }
        return PHONE_MODULES.includes(id) || VIEWER_MODULES.includes(id) ? { id, external: true } : null;
      },
    },
    forPhones(),
  ];
}
