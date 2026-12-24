import { defineConfig } from 'vite';
import { tasselloMobile } from 'tassello/vite';

// Builds src/mobile/index.tsx into dist/mobile/index.js: see tassello/vite
export default defineConfig({
  plugins: [tasselloMobile()],
});
