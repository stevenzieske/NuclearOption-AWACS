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
  for (const name of ['uv', 'xdg-open']) {
    writeFileSync(join(dir, 'bin', name), '#!/bin/sh\n');
    chmodSync(join(dir, 'bin', name), 0o755);
  }
  copyFileSync('start.sh', join(dir, 'start.sh'));
  const out = execFileSync('bash', [join(dir, 'start.sh'), 'echo', 'game'], { env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, AWACS_TOKEN_FILE: join(dir, 'token.txt') } });
  return { out: String(out), file: join(dir, 'dist/token.js') };
}

test('the game starts, and the page gets a whole token only', () => {
  const token = 'ab12'.repeat(12);
  const good = start(token);
  assert.match(good.out, /game/);
  assert.equal(readFileSync(good.file, 'utf8'), `window.AWACS_TOKEN = "${token}";\n`);
  assert.equal(existsSync(start('"; alert(1) //').file), false);
});
