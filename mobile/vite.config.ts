// Builds dist/mobile/index.js: one CommonJS module, which imports from the app
// what the app has (src/shared/mobile.ts)

import { transformAsync } from '@babel/core';
import blockScoping from '@babel/plugin-transform-block-scoping';
import { defineConfig, type Plugin } from 'vite';

const FROM_THE_APP = [
  'react',
  'react/jsx-runtime',
  'react-native',
  'react-native-svg',
  '@shopify/react-native-skia',
  'react-native-gesture-handler',
  'tassello/host',
];

// The phone's engine (Hermes) compiles the code as it is given with let and
// const as if they were var: what a loop's functions remember of its variables
// is the last turn's. Without an error: so none are left.
function forHermes(): Plugin {
  return {
    name: 'tassello-hermes',
    enforce: 'post',
    async generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'chunk') {
          const result = await transformAsync(chunk.code, {
            babelrc: false,
            configFile: false,
            compact: true,
            plugins: [blockScoping],
          });
          chunk.code = result?.code ?? chunk.code;
        }
      }
    },
  };
}

export default defineConfig({
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [forHermes()],
  build: {
    outDir: '../dist/mobile',
    emptyOutDir: true,
    target: 'es2022',
    lib: { entry: 'src/index.tsx', formats: ['cjs'], fileName: () => 'index.js' },
    rolldownOptions: { external: FROM_THE_APP },
  },
});
