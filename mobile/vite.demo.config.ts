// Builds dist/demo/demo.js: the demo robot (demo/), a module as those a robot
// gives phones, which the app keeps

import { defineConfig } from 'vite';

import { forPhones } from '../src/vite/index.ts';

export default defineConfig({
  plugins: [forPhones()],
  build: {
    outDir: '../dist/demo',
    emptyOutDir: true,
    target: 'es2022',
    lib: { entry: 'demo/index.ts', formats: ['cjs'], fileName: () => 'demo.js' },
  },
});
