import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropLine, dropTexts, newDropMemory, type DropCue } from '../src/drop.ts';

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
  assert.equal(new Set(dropTexts('Mesa')).size, 15);
  assert.ok(dropTexts('Mesa').includes('One minute, Mesa.'));
});
