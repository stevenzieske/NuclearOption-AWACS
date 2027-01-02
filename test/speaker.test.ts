import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Call } from '../src/calls.ts';
import { duty, speaker } from '../src/speaker.ts';

const call = (kind: Call['kind'], id = 1): Call => ({ kind, ids: [id] });
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('one at a time, most urgent first; a threat cuts in', async () => {
  const log: string[] = [];
  let done = () => {};
  const s = speaker((c, signal) => {
    log.push(c.kind);
    signal.addEventListener('abort', () => log.push(`cut ${c.kind}`));
    return new Promise<void>((resolve) => (done = resolve));
  });
  s.add([call('new')]);
  s.add([call('faded'), call('merged'), call('merged')]);
  assert.deepEqual(log, ['new']);
  s.add([call('threat')]);
  assert.deepEqual(log, ['new', 'cut new', 'threat']);
  for (let i = 0; i < 4; i++) done(), await tick();
  assert.deepEqual(log, ['new', 'cut new', 'threat', 'merged', 'new', 'faded']);
  s.add([call('picture')]);
  s.cut((c) => c.kind === 'picture');
  assert.deepEqual(log.slice(-2), ['picture', 'cut picture']);
});

test('the check-in waits its turn behind what is being said', () => {
  const log: string[] = [];
  const s = speaker((c, signal) => {
    log.push(c.kind);
    signal.addEventListener('abort', () => log.push(`cut ${c.kind}`));
    return new Promise<void>(() => {});
  });
  s.add([call('tower')]);
  s.add([{ kind: 'checkin', ids: [1], step: 'up' }]);
  assert.deepEqual(log, ['tower']);
});

test('an asked picture replaces a waiting one, and an answer cut by jamming is said again', () => {
  const log: string[] = [];
  let done = () => {};
  const s = speaker((c) => {
    log.push(`${c.kind} ${c.step ?? ''}`.trim());
    return new Promise<void>((resolve) => (done = resolve));
  });
  s.add([call('new')]);
  s.add([call('picture', 9)]);
  s.add([{ kind: 'picture', ids: [], step: 'asked' }]);
  s.cut(() => false);
  done();
  return tick().then(async () => {
    assert.deepEqual(log, ['new', 'picture asked']);
    s.cut((c) => c.step === 'asked');
    assert.deepEqual(log, ['new', 'picture asked', 'picture asked']);
    done(), await tick();
    assert.equal(log.length, 3);
  });
});

test('the controller comes on with the game and leaves with it, also when the next one is flown in the same tab', () => {
  const idle = { on: true, there: true, station: false, was: 0, mission: 0 };
  assert.equal(duty({ ...idle, there: false }), null);
  assert.equal(duty({ ...idle, on: false }), null);
  assert.equal(duty(idle), 'sunrise');
  assert.equal(duty({ ...idle, station: true, mission: 1 }), null);
  assert.equal(duty({ ...idle, station: true, was: 1 }), 'sunset');
  // The game was closed in the middle of a mission, and its voice service with it: nobody is left to say goodbye.
  assert.equal(duty({ ...idle, there: false, station: true, was: 1 }), 'off');
  assert.equal(duty(idle), 'sunrise');
});
