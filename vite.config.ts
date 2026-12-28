import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained index.html, so the app runs from disk without a server.
const build = String(Date.now());

export default defineConfig({
  define: { __BUILD__: JSON.stringify(build) },
  // build.js lies beside the page, which reads it to learn whether it is out of date.
  plugins: [viteSingleFile(), { name: 'build-id', generateBundle() { this.emitFile({ type: 'asset', fileName: 'build.js', source: `window.AWACS_BUILD = "${build}";\n` }); } }],
  // The dev server serves this folder to any page that asks: not the token start.sh leaves in dist.
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/dist/token.js'] } },
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
});
