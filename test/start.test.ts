import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const script = (path: string, body: string) => (writeFileSync(path, `#!/bin/sh\n${body}\n`), chmodSync(path, 0o755));
const lines = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n') : []);

/** The stand-in game: clicks the menu button as often as `clicks` says, waiting each time until the script took the request. */
const game = (clicks: string[]) =>
  [
    'request="$(dirname "$0")/BepInEx/config/NuclearOptionAwacs.start"',
    ...clicks.map((what) => `printf '${what}\\n' > "$request"; i=0; while [ -f "$request" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i+1)); done; sleep 0.5`),
    'sleep 1.2',
    'echo "game $1"',
    'exit 3',
  ].join('\n');

/** Runs a start script in a folder of its own, with stand-ins for the programs it starts, around a game in another folder. */
function start(name: 'start.sh' | 'start.mjs', clicks: string[], { token = 'ab12'.repeat(12), stale = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'awacs-start-'));
  // A game in a folder of its own: the token and the request are found next to the program Steam starts.
  const home = join(dir, 'Nuclear Option');
  for (const folder of ['dist', 'voice', 'bin', 'Nuclear Option/BepInEx/config']) mkdirSync(join(dir, folder), { recursive: true });
  writeFileSync(join(dir, 'dist/index.html'), '');
  writeFileSync(join(home, 'BepInEx/config/NuclearOptionAwacs.token.txt'), token);
  // Left over from a click whose game ran without the script.
  if (stale) writeFileSync(join(home, 'BepInEx/config/NuclearOptionAwacs.start'), 'tab\n');
  // Stand-ins for everything that would reach the desktop. Those that open the page write down how they were called.
  for (const stub of ['xdg-open', 'xdg-settings', 'systemd-run', 'firefox', 'qdbus6', 'explorer'])
    script(join(dir, 'bin', stub), stub === 'xdg-settings' ? 'echo firefox.desktop' : stub === 'qdbus6' ? `touch '${join(dir, 'raised')}'` : stub === 'systemd-run' || stub === 'explorer' ? `echo "$@" >> '${join(dir, 'opened')}'` : '');
  // The voice service's stand-in stays running, as the real one does, and leaves its process id and the token file it was given.
  script(join(dir, 'bin/uv'), `echo "$$ $AWACS_TOKEN_FILE" >> '${join(dir, 'service')}'\nexec sleep 30`);
  script(join(home, 'NuclearOption.exe'), game(clicks));
  copyFileSync(name, join(dir, name));
  const run = spawnSync(name === 'start.sh' ? 'bash' : process.execPath, [join(dir, name), join(home, 'NuclearOption.exe'), '-x'], {
    encoding: 'utf8',
    timeout: 20000,
    env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOME: dir, AWACS_RAISE_AFTER: '0', AWACS_VOICE_PORT: '1', XDG_RUNTIME_DIR: dir },
  });
  assert.equal(run.status, 3, run.stderr);
  assert.match(run.stdout, /game -x/);
  return {
    services: lines(join(dir, 'service')).map((line) => ({ pid: Number(line.split(' ')[0]), tokenFile: line.slice(line.indexOf(' ') + 1) })),
    opened: lines(join(dir, 'opened')),
    raised: existsSync(join(dir, 'raised')),
    token: join(dir, 'dist/token.js'),
    tokenFile: join(home, 'BepInEx/config/NuclearOptionAwacs.token.txt'),
  };
}

// The Windows script runs here with stand-ins too; Windows itself (explorer, taskkill) is not tested.
for (const name of ['start.sh', 'start.mjs'] as const) {
  const options = { skip: process.platform === 'win32' };

  test(`${name}: the game starts, and nothing else until the menu button is clicked`, options, () => {
    const run = start(name, [], { stale: true });
    assert.deepEqual([run.services, run.opened, existsSync(run.token)], [[], [], false]);
  });

  test(`${name}: a click starts the voice and opens the scope, once`, options, () => {
    const run = start(name, ['tab', 'raise']);
    assert.equal(run.services.length, 1);
    assert.equal(run.services[0].tokenFile, run.tokenFile);
    // Nothing is left when the game ends, or Steam calls it still running.
    assert.throws(() => process.kill(run.services[0].pid, 0), 'the voice service survived the game');
    assert.equal(run.opened.length, 1);
    assert.match(run.opened[0], /dist\/index\.html/);
    assert.equal(readFileSync(run.token, 'utf8'), `window.AWACS_TOKEN = "${'ab12'.repeat(12)}";\n`);
  });

  test(`${name}: a tab left open gets its voice without a click: none is opened, none comes to the front`, options, () => {
    const run = start(name, ['voice']);
    assert.deepEqual([run.services.length, run.opened, run.raised], [1, [], false]);
    assert.equal(start(name, ['raise']).raised, name === 'start.sh');
  });

  test(`${name}: with a scope connected none is opened, and only a whole token is passed on`, options, () => {
    const run = start(name, ['raise'], { token: '"; alert(1) //' });
    assert.deepEqual([run.services.length, run.opened, existsSync(run.token)], [1, [], false]);
  });
}
