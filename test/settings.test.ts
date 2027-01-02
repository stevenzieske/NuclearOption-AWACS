import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connect } from '../src/link.ts';
import { readSettings } from '../src/settings.ts';

const sent = {
  voice: 'eve', you: 'Cobra two', us: 'Darkstar', varied: false, urgency: false, metric: true, ground: true,
  levels: { volume: 70, hiss: 0, cabin: 10, chatter: 20, click: 100 },
  off: ['sam'], texts: ['picture', 'bogey'], tripwire: { on: true, miles: 60 }, every: { minutes: 2.5, spread: 0 }, threat: 20, merge: 5, bingo: 30,
};

test('settings from the mod are taken as they are', () => assert.deepEqual(readSettings(sent), sent));

test('a value of the wrong type or out of its range is left out, the others count', () => {
  assert.deepEqual(readSettings({ ...sent, voice: 'satan', you: '', us: 'x'.repeat(31), varied: 1, levels: { ...sent.levels, hiss: 101 }, tripwire: { on: true, miles: 1 }, every: null, threat: '20', merge: NaN, bingo: 91, extra: 1 }),
    { urgency: false, metric: true, ground: true, off: ['sam'], texts: ['picture', 'bogey'] });
  assert.deepEqual(readSettings({ you: 'a\nb', off: 'sam', texts: {} }), {});
  for (const nothing of [null, 5, 'x', []]) assert.deepEqual(readSettings(nothing), {});
});

test('only known kinds of call', () => assert.deepEqual(readSettings({ off: ['sam', 'nonsense', 3, 'bogey'], texts: ['drop', 'home'] }), { off: ['sam'], texts: ['home'] }));

test('the settings event is passed on, except to a viewer', (t) => {
  const names: string[][] = [];
  let hear: ((message: { data: string }) => void) | undefined;
  class Source {
    mine: string[] = [];
    constructor() {
      names.push(this.mine);
    }
    addEventListener(name: string, on: typeof hear) {
      this.mine.push(name);
      if (name === 'settings') hear = on;
    }
    close() {}
  }
  t.after(() => delete (globalThis as { EventSource?: unknown }).EventSource);
  (globalThis as { EventSource?: unknown }).EventSource = Source;
  const got: unknown[] = [];
  connect('t', () => {}, () => {}, undefined, undefined, undefined, (data) => got.push(data));
  hear!({ data: '{"voice":"eve"}' });
  assert.deepEqual(got, [{ voice: 'eve' }]);
  connect('t', () => {}, () => {});
  assert.ok(!names[1].includes('settings'));
});
