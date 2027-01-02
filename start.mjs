// The Windows counterpart of start.sh: waits for the game's AWACS menu button, then starts the voice service and the scope.
// Steam launch options: "C:\path\to\NuclearOption-AWACS\start.bat" %command%
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [program, ...args] = process.argv.slice(2);
// The game's folder: where Steam's program lies, so another Steam library works too.
const game = /NuclearOption\.exe$/i.test(program ?? '') ? dirname(program) : join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Steam/steamapps/common/Nuclear Option');
const tokenFile = process.env.AWACS_TOKEN_FILE || join(game, 'BepInEx/config/NuclearOptionAwacs.token.txt');

// The mod's button writes this file: "tab" to open a scope, "raise" where one is connected already, "voice" by itself for one left open from the last game.
const request = join(game, 'BepInEx/config/NuclearOptionAwacs.start');
const page = join(here, 'dist/index.html');
let service;
let over = false;

async function launch(what) {
  if (!existsSync(page)) return console.error('awacs: no dist/index.html, run pnpm build');
  // The mod writes the token on the game's first start; the page reads it from this file next to itself.
  const token = existsSync(tokenFile) ? readFileSync(tokenFile, 'utf8').trim() : '';
  if (/^[0-9a-f]{48}$/.test(token)) writeFileSync(join(here, 'dist/token.js'), `window.AWACS_TOKEN = "${token}";\n`);
  // A voice service already running is used as it is.
  const running =
    (service && service.exitCode === null) ||
    (await new Promise((done) => {
      const probe = connect(Number(process.env.AWACS_VOICE_PORT ?? 42681), '127.0.0.1', () => (probe.end(), done(true)));
      probe.on('error', () => done(false));
    }));
  if (over) return;
  if (!running) {
    service = spawn('uv', ['run', '--directory', join(here, 'voice'), 'python', 'serve.py'], { stdio: 'ignore', env: { ...process.env, AWACS_TOKEN_FILE: tokenFile } });
    service.on('error', () => console.error('awacs: uv not found, no voice'));
  }
  // Explorer opens the page in the default browser and needs no quoting.
  if (what === 'tab') spawn('explorer', [page], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

const stop = () => {
  over = true;
  if (!service?.pid) return;
  // Windows stops only the process named: uv's Python would stay, and Steam would call the game still running.
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(service.pid), '/t', '/f']);
  else service.kill();
  service.unref();
};

if (program) {
  // A request left from before is no click of this game.
  rmSync(request, { force: true });
  let busy = false;
  const watch = setInterval(async () => {
    if (busy) return;
    let what;
    try {
      what = readFileSync(request, 'utf8');
      // Only a whole line: the mod may still be writing.
      if (!what.endsWith('\n')) return;
      rmSync(request);
    } catch {
      return; // none, or still held open: next time
    }
    busy = true;
    await launch(what.trim()).catch((error) => console.error(`awacs: ${error.message}`));
    busy = false;
  }, 500);
  const end = (code) => (clearInterval(watch), stop(), (process.exitCode = code));
  const run = spawn(program, args, { stdio: 'inherit' });
  run.on('error', (error) => (console.error(`awacs: ${error.message}`), end(1)));
  run.on('exit', (code) => end(code ?? 1));
}
