import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';

const PORT = 42793;

// Runs the start script's look for an open scope, knocks as `origin` while it listens, and tells what it found.
async function look(origin?: string) {
  const run = spawn('python3', ['voice/there.py'], { env: { ...process.env, AWACS_THERE_PORT: String(PORT), AWACS_THERE_WAIT: '1.5' } });
  const ended = new Promise<number | null>((done) => run.on('exit', done));
  if (origin) {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 50));
      if (await fetch(`http://127.0.0.1:${PORT}/awacs-scope`, { method: 'POST', headers: { Origin: origin } }).then(() => true, () => false)) break;
    }
  }
  return ended;
}

test('the start script hears a scope that is already open, and nothing else', async () => {
  assert.equal(await look('null'), 0);
  assert.equal(await look('https://example.com'), 1);
  assert.equal(await look(), 1);
});
