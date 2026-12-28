import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aspect, braa, groups, newPicture, pinch, place, scatter, step, type Snapshot, type Unit } from '../src/scope.ts';

const NM = 1852;
const unit = (u: Partial<Unit> = {}): Unit => ({ id: 1, side: 'hostile', kind: 'air', name: 'Test', x: 0, z: 0, alt: 1000, seen: true, age: 0, ...u });
const snap = (time: number, units: Unit[], rest: Partial<Snapshot> = {}): Snapshot => ({ mission: 1, time, jam: 0, me: null, targets: [], incoming: [], units, ...rest });

test('braa gives true bearing and nautical miles', () => {
  assert.deepEqual(braa({ x: 0, z: 0 }, { x: NM, z: 0 }), { bearing: 90, miles: 1 });
  assert.deepEqual(braa({ x: 0, z: 0 }, { x: 0, z: -2 * NM }), { bearing: 180, miles: 2 });
});

test('a paused game is passed on; a recording without the field is not paused', () => {
  assert.equal(step(newPicture(), snap(1, [], { paused: true })).paused, true);
  assert.equal(step(newPicture(), snap(1, [])).paused, false);
});

test('aspect is read from the target towards you', () => {
  // target north of you, so the bearing from it to you is 180
  const [you, target] = [{ x: 0, z: 0 }, { x: 0, z: NM }];
  assert.equal(aspect(180, target, you), 'hot');
  assert.equal(aspect(130, target, you), 'flank');
  assert.equal(aspect(90, target, you), 'beam');
  assert.equal(aspect(0, target, you), 'drag');
});

test('heading and speed come from the positions received', () => {
  let p = newPicture();
  for (let t = 0; t <= 4; t += 0.5) p = step(p, snap(t, [unit({ x: 100 * t })]));
  const track = p.tracks.get(1)!;
  assert.equal(track.heading, 90);
  assert.equal(Math.round(track.speed!), 100);
  assert.ok(track.history.length > 0);
});

test('a lost track freezes and keeps no speed', () => {
  let p = newPicture();
  for (let t = 0; t <= 4; t++) p = step(p, snap(t, [unit({ x: 100 * t })]));
  p = step(p, snap(5, [unit({ x: 400, seen: false, age: 5 })]));
  assert.equal(p.tracks.get(1)!.lost, true);
  assert.equal(p.tracks.get(1)!.speed, undefined);
});

test('a removed unit does not vanish at once, then drops', () => {
  let p = step(newPicture(), snap(0, [unit()]));
  p = step(p, snap(1, []));
  assert.equal(p.tracks.get(1)!.lost, true);
  p = step(p, snap(32, []));
  assert.equal(p.tracks.size, 0);
});

test('lost aircraft and missiles drop after a while, lost ships stay', () => {
  const old = { seen: false, age: 90 };
  const p = step(newPicture(), snap(0, [unit(old), unit({ id: 2, kind: 'ship', ...old })]));
  assert.deepEqual([...p.tracks.keys()], [2]);
});

test('a late joiner sees negative ages, which are never dropped', () => {
  const p = step(newPicture(), snap(0, [unit({ seen: true, age: -600 })]));
  assert.equal(p.tracks.size, 1);
});

test('a paused game does not pile up positions', () => {
  let p = step(newPicture(), snap(1, [unit()]));
  for (let i = 0; i < 50; i++) p = step(p, snap(1, [unit()]));
  assert.equal(p.tracks.get(1)!.samples.length, 1);
});

test('jamming scatters symbols as far as the game map does, and not without it', () => {
  assert.deepEqual(scatter(7, 3, 0), { x: 0, y: 0 });
  const far = [1, 2, 3, 4, 5].map((t) => scatter(7, t, 9));
  assert.ok(far.every((p) => Math.hypot(p.x, p.y) <= 10));
  assert.ok(new Set(far.map((p) => p.x)).size > 1);
});

test('a new mission forgets the picture', () => {
  let p = step(newPicture(), snap(9, [unit()]));
  p = step(p, snap(0, [unit({ id: 2 })], { mission: 2 }));
  assert.deepEqual([...p.tracks.keys()], [2]);
});

test('aircraft of one side within 3 nm are one group', () => {
  const at = (id: number, x: number, rest: Partial<Unit> = {}) => unit({ id, x: x * NM, ...rest });
  const found = groups([at(1, 0), at(2, 2), at(3, 4), at(4, 20), at(5, 0, { side: 'own' }), at(6, 1, { kind: 'ship' })]);
  assert.deepEqual(found.map((g) => g.map((u) => u.id)), [[1, 2, 3]]);
});

test('a data block keeps its corner while it fits and moves only when covered', () => {
  const size = { w: 80, h: 40 };
  const kept = place([{ id: 1, x: 100, y: 100 }], new Map([[1, 2]]), size);
  assert.equal(kept.get(1), 2);
  const covered = place([{ id: 1, x: 100, y: 100 }, { id: 2, x: 100, y: 130 }], new Map(), size);
  assert.equal(covered.get(1), 0);
  assert.notEqual(covered.get(2), 0);
});

test('two fingers zoom about the point between them and drag it along', () => {
  const size = { w: 400, h: 800 };
  const start = { x: 1000, z: 2000, range: 20 };
  const mpp = (range: number) => (range * NM) / 200;
  const fingers = (ax: number, ay: number, bx: number, by: number) => [{ x: ax, y: ay }, { x: bx, y: by }] as const;
  // Spread to twice as far apart, the point between them unmoved: half the range, and the same ground under it.
  const zoomed = pinch(start, fingers(250, 400, 350, 400), fingers(200, 400, 400, 400), size);
  assert.equal(zoomed.range, 10);
  assert.equal(zoomed.x + 100 * mpp(10), 1000 + 100 * mpp(20));
  assert.equal(zoomed.z, 2000);
  // Both fingers move down by 100: the ground follows them, so the centre moves north.
  assert.equal(pinch(start, fingers(150, 400, 250, 400), fingers(150, 500, 250, 500), size).z, 2000 + 100 * mpp(20));
  assert.equal(pinch(start, fingers(199, 400, 201, 400), fingers(0, 400, 400, 400), size).range, 1);
});
