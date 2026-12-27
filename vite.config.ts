import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained index.html, so the app runs from disk without a server.
export default defineConfig({
  plugins: [viteSingleFile()],
  // The dev server serves this folder to any page that asks: not the token start.sh leaves in dist.
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/dist/token.js'] } },
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
});
