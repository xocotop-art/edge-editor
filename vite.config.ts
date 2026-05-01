import { defineConfig } from 'vite';
import path from 'path';

export default defineConfig({
  base: './',
  resolve: {
    alias: {
      'three/addons': 'three/examples/jsm',
    },
  },
  server: {
    port: 5173,
    open: true
  }
});
