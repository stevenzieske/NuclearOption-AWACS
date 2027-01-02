import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropLine, dropTexts, newDropMemory, waits, type DropCue } from '../src/drop.ts';

const cue = (rest: Partial<DropCue> = {}): DropCue => ({ point: 'Mesa', cargo: 'LCV25', items: 2, dropped: 0, release: 100, door: false, doorLead: 15, offTrack: false, targets: false, done: false, ...rest });

/** What is said at each moment, in order. */
const run = (moments: [number, Partial<DropCue>?][]) => {
  const memory = newDropMemory();
  return moments.map(([time, rest]) => dropLine(memory, cue(rest), time)).filter(Boolean);
};

test('a drop run, each line once', () => {
  assert.deepEqual(
    run([[20], [40], [41], [85], [86], [90.1, { door: true }], [99, { door: true }], [99.8, { door: true }], [100, { door: true }], [101, { door: true, done: true }], [102, { door: true, done: true }]]),
    ['One minute, Mesa.', 'Open the ramp.', 'Ten seconds.', 'Green light!', 'Load clear.'],
  );
});

test('no green light with the ramp shut or off track', () => {
  assert.deepEqual(run([[99.8]]), ['No drop, no drop.']);
  assert.deepEqual(run([[99.8, { door: true, offTrack: true }]]), ['No drop, no drop.']);
});

test('late to the run: stale lines are skipped', () => {
  assert.deepEqual(run([[92, { door: true }]]), ['Ten seconds.']);
  assert.deepEqual(run([[120, { door: true }]]), []);
});

test('a go-around is called again, its release time moving smoothly', () => {
  const moments: [number, Partial<DropCue>][] = [];
  // In at 100, past it, and round again: the release moves out a little with every picture.
  for (let time = 40; time <= 99; time += 0.5) moments.push([time, { door: true }]);
  for (let time = 99.5; time <= 101; time += 0.5) moments.push([time, { door: true, offTrack: true }]);
  for (let time = 101.5, release = 100; release <= 200; time += 0.5, release += 2) moments.push([time, { door: true, release }]);
  for (let time = 126.5; time <= 200; time += 0.5) moments.push([time, { door: true, release: 200 }]);
  assert.deepEqual(run(moments), ['One minute, Mesa.', 'Ten seconds.', 'No drop, no drop.', 'One minute, Mesa.', 'Ten seconds.', 'Green light!']);
});

test('a run joined after the minute says how long is left', () => {
  assert.deepEqual(run([[68, { door: true, run: 1 }], [69, { door: true, run: 1 }]]), ['30 seconds.']);
  assert.deepEqual(run([[79, { run: 1 }]]), ['20 seconds.']);
  // Not just before the ramp is due.
  assert.deepEqual(run([[83, { run: 1 }]]), []);
});

test('a rejoined run says what is due again', () => {
  assert.deepEqual(run([[42, { run: 1 }], [66, { run: 2 }], [67, { run: 2 }]]), ['One minute, Mesa.', '35 seconds.']);
});

test('an automatic drop asks the pilot for nothing', () => {
  const auto = { auto: true, run: 1 };
  assert.deepEqual(
    run([[41, auto], [85, auto], [90.1, { ...auto, door: true }], [99.9, { ...auto, door: true }], [100.5, { ...auto, door: true, dropped: 1 }], [103, { ...auto, door: true, dropped: 2, done: true }]]),
    ['One minute, Mesa.', 'Ramp opening.', 'Ten seconds.', 'Dropping, hold it steady.', 'Load clear.'],
  );
});

test('an automatic drop calls the ramp ahead of the ten seconds, a manual one when it is due', () => {
  // Release at 100, door lead 15: left 18.5.
  assert.deepEqual(run([[81.5, { auto: true, run: 1 }]]), ['Ramp opening.']);
  assert.deepEqual(run([[81.5, { run: 1 }]]), ['20 seconds.']);
});

test('a second automatic run says "dropping" only once another item is out', () => {
  const rest = { auto: true, run: 2, door: true, dropped: 1, items: 3 };
  assert.deepEqual(run([[90.1, rest], [99.9, rest], [100.5, { ...rest, dropped: 2 }]]), ['Ten seconds.', 'Dropping, hold it steady.']);
  assert.deepEqual(run([[90.1, rest], [99.9, rest]]), ['Ten seconds.']);
});

test('a cancelled automatic drop is said once with its reason, and nothing after it', () => {
  const off = { auto: true, run: 1, offTrack: true, cancel: 'too high' };
  assert.deepEqual(run([[41, { auto: true, run: 1 }], [85, off], [86, off], [90.1, off], [99.9, off]]), ['One minute, Mesa.', 'Drop cancelled, too high.']);
  // The next run may be cancelled for the same reason.
  assert.deepEqual(run([[85, off], [86, { ...off, run: 2 }]]), ['Drop cancelled, too high.', 'Drop cancelled, too high.']);
});

test('selected targets are mentioned once', () => {
  assert.deepEqual(run([[10, { targets: true }], [11, { targets: true }]]), ['Deselect your targets.']);
});

test('every line of a run can be made in advance', () => {
  assert.equal(new Set(dropTexts('Mesa', 1)).size, 18);
  assert.deepEqual(dropTexts('Mesa', 4).slice(18), ['Two away.', 'Three away.']);
  assert.ok(dropTexts('Mesa', 1).includes('One minute, Mesa.'));
});

test('a stick is counted out after the first item, the last one being load clear', () => {
  const stick = (dropped: number, rest: Partial<DropCue> = {}) => ({ auto: true, run: 1, door: true, items: 4, dropped, ...rest });
  assert.deepEqual(
    run([[99.9, stick(0)], [100, stick(1, { release: 101.3 })], [101.3, stick(2, { release: 102.6 })], [101.4, stick(2, { release: 102.6 })], [102.6, stick(3, { release: 103.9 })], [103.9, stick(4, { done: true })], [104, stick(4, { done: true })]]),
    ['Dropping, hold it steady.', 'Two away.', 'Three away.', 'Load clear.'],
  );
  // By hand, and with a picture missed in between.
  assert.deepEqual(run([[99.8, stick(0, { auto: false })], [101, stick(1, { auto: false })], [103, stick(3, { auto: false })]]), ['Green light!', 'Three away.']);
  assert.deepEqual(run([[99.9, stick(0, { items: 2 })], [100, stick(1, { items: 2 })], [101, stick(2, { items: 2, done: true })]]), ['Dropping, hold it steady.', 'Load clear.']);
  // What was out before this run is not counted again.
  assert.deepEqual(run([[90.1, stick(2, { run: 2, items: 5 })], [100, stick(3, { run: 2, items: 5 })], [101, stick(4, { run: 2, items: 5 })]]), ['Ten seconds.', 'Dropping, hold it steady.', 'Four away.']);
});

test('an older flight plan mod, without runs, is counted out too', () => {
  assert.deepEqual(run([[99.8, { door: true, items: 3 }], [101, { door: true, items: 3, dropped: 1, release: 102 }], [102, { door: true, items: 3, dropped: 2, release: 103 }]]), ['Green light!', 'Two away.']);
});

/** What the flight plan mod sends after the drop, without a run. */
const after = (note: DropCue['note'], rest: Partial<DropCue> = {}): Partial<DropCue> => ({ items: 0, release: -1000, door: true, run: 1, note, ...rest });
const closed = { number: 1, what: 'closed' };

test('the ramp and the landing are told once each', () => {
  const done = { door: true, run: 1, done: true };
  assert.deepEqual(run([[101, done], [106, after(closed)], [106.5, after(closed)], [160, after({ number: 2, what: 'down', way: 'on', miss: 0 })], [200, after({ number: 3, what: 'down', way: 'on', miss: 0 })]]), ['Load clear.', 'Ramp closed.', 'Load down, on target.', 'Load down, on target.']);
  assert.deepEqual(run([[1, after({ number: 1, what: 'later' })], [2, after({ number: 2, what: 'down', way: 'up', miss: 90 })]]), []);
});

test('a miss in the units of the calls', () => {
  const told = (way: string, miss: number, metric: boolean) => dropLine(newDropMemory(), cue(after({ number: 1, what: 'down', way, miss })), 500, metric);
  assert.equal(told('short', 190, true), 'Load down, 200 metres short.');
  assert.equal(told('right', 60, false), 'Load down, 200 feet right.');
  assert.equal(told('left', 20, true), 'Load down, 50 metres left.');
  assert.equal(told('reach', 0, true), "Load down, out of the ship's reach.");
});

test('a note during a run neither takes its calls nor starts it over', () => {
  const next = { door: true, run: 2 };
  assert.deepEqual(run([[41, next], [90.1, { ...next, note: closed }], [90.2, { ...next, note: closed }], [99.9, next]]), ['One minute, Mesa.', 'Ten seconds.', 'Ramp closed.', 'Green light!']);
});

test('only what can wait waits for the line before it', () => {
  assert.deepEqual(['Two away.', 'Ramp closed.', 'Load down, 200 metres short.', 'Load clear.', 'Green light!'].map(waits), [true, true, true, false, false]);
});

test('what was out before is not counted again on a new pass or point', () => {
  const out = { door: true, items: 5, dropped: 2 };
  // An older flight plan mod, back at a point where two are out.
  assert.deepEqual(run([[60, { door: true, point: 'Oak', items: 5 }], [90.1, out]]), ['Ten seconds.']);
  // The point moved ahead during the run.
  for (const auto of [true, false])
    assert.deepEqual(run([[99.8, { ...out, auto, run: 1, dropped: 0 }], [100.2, { ...out, auto, run: 1, dropped: 1 }], [101, { ...out, auto, run: 1 }], [102, { ...out, auto, run: 1, release: 114 }], [104.1, { ...out, auto, run: 1, release: 114 }]]).slice(-2), ['Two away.', 'Ten seconds.']);
});
