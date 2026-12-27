import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
    writeFileSync(join(dir, 'bin', name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(dir, 'bin', name), 0o755);
  }
  copyFileSync('start.sh', join(dir, 'start.sh'));
  const out = execFileSync('bash', [join(dir, 'start.sh'), 'echo', 'game'], { env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, AWACS_TOKEN_FILE: join(dir, 'token.txt'), AWACS_RAISE_AFTER: '0', XDG_RUNTIME_DIR: dir } });
  return { out: String(out), file: join(dir, 'dist/token.js'), opened: join(dir, 'opened') };
}

test('the game starts, and the page gets a whole token only', () => {
  const token = 'ab12'.repeat(12);
  const good = start(token);
  assert.match(good.out, /game/);
  assert.equal(readFileSync(good.file, 'utf8'), `window.AWACS_TOKEN = "${token}";\n`);
  assert.equal(existsSync(start('"; alert(1) //').file), false);
  assert.match(readFileSync(good.opened, 'utf8'), /firefox --new-window .*dist\/index\.html/);
});
