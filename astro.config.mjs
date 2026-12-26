import { defineConfig } from 'astro/config';
import { localEditorPlugin } from './scripts/editor/server.mjs';

// https://astro.build/config
export default defineConfig({
  site: process.env.SITE_URL || 'https://jajayu46.github.io',
  base: process.env.BASE_PATH || '/JaJaSite/',
  vite: {
    plugins: [localEditorPlugin({ base: process.env.BASE_PATH || '/JaJaSite/' })],
    server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.jaja-editor/**', '**/.astro/editor-tests/**'] } },
  },
  markdown: {
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
    },
  },
});
