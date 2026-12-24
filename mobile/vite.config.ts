// Builds dist/mobile: a CommonJS module, index.js, whose part viewer.js is run
// when a viewer is first shown (VIEWER_PART of src/shared/mobile.ts). It imports from the app
// what the app has (src/shared/mobile.ts), as the plugins' do but for
// tassello/native, which it is

import { defineConfig } from 'vite';

import { forPhones, PHONE_MODULES } from '../src/vite/index.ts';

// What a viewer runs, and nothing else does
const VIEWER_ONLY =
  /node_modules\/(three|urdf-loader)\/|mobile\/src\/viewer(\/|\.ts)|sdk\/viewer|robot_viewer\/(displays\/(?!index\.ts)|(display|interactive_markers|Viewer|view_state)\.ts)/;

export default defineConfig({
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [forPhones()],
  build: {
    outDir: '../dist/mobile',
    emptyOutDir: true,
    target: 'es2022',
    lib: { entry: { index: 'src/index.tsx', viewer: 'src/viewer.ts' }, formats: ['cjs'], fileName: (_format, name) => `${name}.js` },
    rolldownOptions: {
      external: [...PHONE_MODULES, 'tassello/host'],
      output: {
        chunkFileNames: '[name].js',
        // Two files: the page fetches the displays' classes one by one
        codeSplitting: {
          groups: [
            { name: 'panels', test: (id: string) => !VIEWER_ONLY.test(id), priority: 1 },
            { name: 'three', test: VIEWER_ONLY },
          ],
        },
      },
    },
  },
});
