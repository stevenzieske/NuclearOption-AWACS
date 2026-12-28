import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

/** Runs the start script in a folder of its own, with stand-ins for the programs it starts. */
function start(token: string) {
  const dir = mkdtempSync(join(tmpdir(), 'awacs-start-'));
  for (const folder of ['dist', 'voice', 'bin']) mkdirSync(join(dir, folder));
  writeFileSync(join(dir, 'dist/index.html'), '');
  writeFileSync(join(dir, 'token.txt'), token);
  // Stand-ins for everything that would reach the desktop; the browser's writes down how it was called.
  for (const name of ['uv', 'xdg-open', 'xdg-settings', 'systemd-run', 'firefox', 'qdbus6']) {
    const body = name === 'xdg-settings' ? 'echo firefox.desktop' : name === 'systemd-run' ? `echo "$@" > '${join(dir, 'opened')}'` : '';
    // The voice service's stand-in stays running, as the real one does, and leaves its process id.
    writeFileSync(join(dir, 'bin', name), name === 'uv' ? `#!/bin/sh\necho $$ > '${join(dir, 'service')}'\nexec sleep 30\n` : `#!/bin/sh\n${body}\n`);
    chmodSync(join(dir, 'bin', name), 0o755);
  }
  copyFileSync('start.sh', join(dir, 'start.sh'));
  const out = execFileSync('bash', [join(dir, 'start.sh'), 'sh', '-c', 'sleep 0.3; echo game'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000, env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, AWACS_TOKEN_FILE: join(dir, 'token.txt'), AWACS_RAISE_AFTER: '0', AWACS_VOICE_PORT: '1', XDG_RUNTIME_DIR: dir } });
  const service = Number(readFileSync(join(dir, 'service'), 'utf8'));
  return { service, out: String(out), file: join(dir, 'dist/token.js'), opened: join(dir, 'opened') };
}

test('the game starts, and the page gets a whole token only', { skip: process.platform === 'win32' }, () => {
  const token = 'ab12'.repeat(12);
  const good = start(token);
  assert.match(good.out, /game/);
  // Nothing is left when the game ends, or Steam calls it still running.
  assert.throws(() => process.kill(good.service, 0), 'the voice service survived the game');
  assert.equal(readFileSync(good.file, 'utf8'), `window.AWACS_TOKEN = "${token}";\n`);
  assert.equal(existsSync(start('"; alert(1) //').file), false);
  assert.match(readFileSync(good.opened, 'utf8'), /firefox --new-tab .*dist\/index\.html/);
});

// The Windows script runs here with stand-ins too; Windows itself (explorer, taskkill) is not tested.
test('the Windows start script does the same', { skip: process.platform === 'win32' }, () => {
  const token = 'cd34'.repeat(12);
  const dir = mkdtempSync(join(tmpdir(), 'awacs-win-'));
  // A game in a folder of its own: the token is found next to the program Steam starts.
  const game = join(dir, 'Nuclear Option');
  for (const folder of ['dist', 'voice', 'bin', 'Nuclear Option/BepInEx/config']) mkdirSync(join(dir, folder), { recursive: true });
  writeFileSync(join(dir, 'dist/index.html'), '');
  writeFileSync(join(game, 'BepInEx/config/NuclearOptionAwacs.token.txt'), token);
  const script = (path: string, body: string) => (writeFileSync(path, `#!/bin/sh\n${body}\n`), chmodSync(path, 0o755));
  script(join(dir, 'bin/uv'), `echo "$$ $AWACS_TOKEN_FILE" > '${join(dir, 'service')}'\nexec sleep 30`);
  script(join(dir, 'bin/explorer'), `echo "$1" > '${join(dir, 'opened')}'`);
  script(join(game, 'NuclearOption.exe'), 'sleep 0.5; echo "game $1"; exit 3');
  copyFileSync('start.mjs', join(dir, 'start.mjs'));
  const run = spawnSync(process.execPath, [join(dir, 'start.mjs'), join(game, 'NuclearOption.exe'), '-x'], { encoding: 'utf8', timeout: 10000, env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, AWACS_VOICE_PORT: '1', AWACS_THERE_PORT: '42794' } });
  assert.equal(run.status, 3);
  assert.match(run.stdout, /game -x/);
  assert.equal(readFileSync(join(dir, 'dist/token.js'), 'utf8'), `window.AWACS_TOKEN = "${token}";\n`);
  assert.match(readFileSync(join(dir, 'opened'), 'utf8'), /dist\/index\.html/);
  const [pid, file] = readFileSync(join(dir, 'service'), 'utf8').trim().split(/ (.*)/);
  assert.equal(file, join(game, 'BepInEx/config/NuclearOptionAwacs.token.txt'));
  assert.throws(() => process.kill(Number(pid), 0), 'the voice service survived the game');
});
