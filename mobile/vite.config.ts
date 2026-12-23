// Builds dist/mobile/index.js: one CommonJS module, which imports from the app
// what the app has (src/shared/mobile.ts), as the plugins' do but for
// tassello/native, which it is

import { defineConfig } from 'vite';

import { forPhones, PHONE_MODULES } from '../src/vite/index.ts';

export default defineConfig({
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [forPhones()],
  build: {
    outDir: '../dist/mobile',
    emptyOutDir: true,
    target: 'es2022',
    lib: { entry: 'src/index.tsx', formats: ['cjs'], fileName: () => 'index.js' },
    rolldownOptions: { external: [...PHONE_MODULES, 'tassello/host'] },
  },
});
