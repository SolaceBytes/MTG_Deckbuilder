import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// `base: './'` + HashRouter lets the same build run as the phone PWA and as a
// static website on any host (GitHub Pages, Netlify, a sub-folder, ...).
export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
