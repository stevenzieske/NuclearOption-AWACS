// The Windows counterpart of start.sh: starts the voice service and the scope with the game, and hands the scope its token.
// Steam launch options: "C:\path\to\NuclearOption-AWACS\start.bat" %command%
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [program, ...args] = process.argv.slice(2);
// The game's folder: where Steam's program lies, so another Steam library works too.
const game = /NuclearOption\.exe$/i.test(program ?? '') ? dirname(program) : join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Steam/steamapps/common/Nuclear Option');
const tokenFile = process.env.AWACS_TOKEN_FILE || join(game, 'BepInEx/config/NuclearOptionAwacs.token.txt');

// The mod writes the token on the game's first start; the page reads it from this file next to itself.
const token = existsSync(tokenFile) ? readFileSync(tokenFile, 'utf8').trim() : '';
if (/^[0-9a-f]{48}$/.test(token) && existsSync(join(here, 'dist'))) writeFileSync(join(here, 'dist/token.js'), `window.AWACS_TOKEN = "${token}";\n`);

// A voice service already running is used as it is.
const running = await new Promise((done) => {
  const probe = connect(Number(process.env.AWACS_VOICE_PORT ?? 42681), '127.0.0.1', () => (probe.end(), done(true)));
  probe.on('error', () => done(false));
});
let service;
if (!running) {
  service = spawn('uv', ['run', '--directory', join(here, 'voice'), 'python', 'serve.py'], { stdio: 'ignore', env: { ...process.env, AWACS_TOKEN_FILE: tokenFile } });
  service.on('error', () => console.error('awacs: uv not found, no voice'));
}

// A scope tab left open from before knocks every second and connects by itself (voice/there.py on Linux).
const there = () =>
  new Promise((done) => {
    const server = createServer((request, response) => {
      response.writeHead(204).end();
      if (request.method === 'POST' && request.url === '/awacs-scope' && request.headers.origin === 'null') found(true);
    });
    const found = (yes) => (clearTimeout(timer), server.close(), server.closeAllConnections(), done(yes));
    const timer = setTimeout(found, 3000, false);
    server.on('error', () => found(false)).listen(Number(process.env.AWACS_THERE_PORT ?? 42683), '127.0.0.1');
  });

const page = join(here, 'dist/index.html');
// Explorer opens the page in the default browser and needs no quoting.
if (existsSync(page))
  void there().then((open) => open || spawn('explorer', [page], { stdio: 'ignore', detached: true }).on('error', () => {}).unref());
else console.error('awacs: no dist/index.html, run pnpm build');

const stop = () => {
  if (!service?.pid) return;
  // Windows stops only the process named: uv's Python would stay, and Steam would call the game still running.
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(service.pid), '/t', '/f']);
  else service.kill();
  service.unref();
};
if (program) {
  const run = spawn(program, args, { stdio: 'inherit' });
  run.on('error', (error) => (console.error(`awacs: ${error.message}`), stop(), (process.exitCode = 1)));
  run.on('exit', (code) => (stop(), (process.exitCode = code ?? 1)));
} else stop();
