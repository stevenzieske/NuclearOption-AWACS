import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newMemory, say, watch, type Call, type Setup } from '../src/calls.ts';
import { newPicture, step, type Picture, type Snapshot, type Unit } from '../src/scope.ts';

const NM = 1852;
const FT = 0.3048;
const setup: Setup = { you: 'Viper one one', us: 'Magic', bullseye: { x: 0, z: 0 } };
const me: Unit = { id: 1, side: 'own', kind: 'air', name: 'Me', x: 0, z: 0, alt: 3000, seen: true, age: 0 };
const foe = (u: Partial<Unit> = {}): Unit => ({ ...me, id: 2, side: 'hostile', x: 0, z: 40 * NM, alt: 8000 * FT, ...u });
const snap = (time: number, units: Unit[], rest: Partial<Snapshot> = {}): Snapshot => ({ mission: 1, time, jam: 0, me: 1, targets: [], incoming: [], units: [me, ...units], ...rest });

/** Feeds snapshots one by one; returns what was said after each. */
function fly(snaps: Snapshot[], with_: Setup = setup) {
  let picture: Picture = newPicture();
  const memory = newMemory();
  return snaps.map((s) => {
    picture = step(picture, s);
    return watch(memory, picture, with_).map((call) => say(call, picture, with_));
  });
}
const at = (picture: Snapshot, call: Call, with_ = setup) => say(call, step(newPicture(), picture), with_);

test('a mission starts with the picture, numbers said the radio way', () => {
  const [first, second] = fly([snap(0, [foe({ x: 40 * NM, z: 0 })]), snap(1, [foe({ x: 40 * NM, z: 0 })])]);
  assert.deepEqual(first, ['Viper one one, Magic, picture, one group. Group one, bullseye zero niner zero, forty, eight thousand, hostile.']);
  assert.deepEqual(second, []);
  assert.deepEqual(fly([snap(0, [])])[0], ['Viper one one, Magic, picture clean.']);
});

test('a new group is called once; close by it pops up', () => {
  const calls = fly([snap(0, []), snap(1, [foe()]), snap(2, [foe()])]);
  assert.deepEqual(calls[1], ['Viper one one, Magic, new group, bullseye three six zero, forty, eight thousand, hostile.']);
  assert.deepEqual(calls[2], []);
  assert.match(fly([snap(0, []), snap(1, [foe({ z: 18 * NM })])])[1][0]!, /pop up group, bullseye three six zero, eighteen/);
});

test('without the bullseye every position is bra from you', () => {
  const calls = fly([snap(0, []), snap(1, [foe({ alt: 12000 * FT })])], { ...setup, bullseye: null });
  assert.deepEqual(calls[1], ['Viper one one, Magic, new group, bra three six zero, forty, one two thousand, hostile.']);
});

test('a threat is called once, not while you engage it', () => {
  const near = foe({ z: 10 * NM });
  const calls = fly([snap(0, []), snap(1, [foe({ z: 30 * NM })]), snap(2, [near]), snap(3, [near])]);
  assert.match(calls[2][0]!, /^Viper one one! Magic! Threat! Group bra three six zero, ten, eight thousand.*hostile!$/);
  assert.deepEqual(calls[3], []);
  assert.deepEqual(fly([snap(0, []), snap(1, [near], { targets: [2] })])[1].filter((c) => /Threat/.test(c!)), []);
});

test('merged, missile and faded', () => {
  assert.deepEqual(fly([snap(0, []), snap(1, [foe({ z: 2 * NM })], { targets: [2] })])[1], ['Viper one one! Merged!']);
  const missile = foe({ id: 9, kind: 'missile', x: 5 * NM, z: -5 * NM });
  assert.deepEqual(fly([snap(0, []), snap(1, [missile], { incoming: [9] })])[1], ['Viper one one! Missile! South east!']);
  const gone = fly([snap(0, [foe()]), snap(30, [foe({ seen: false, age: 20 })]), snap(31, [foe({ seen: false, age: 21 })])]);
  assert.deepEqual(gone[1], ['Magic, group faded, bullseye three six zero, forty.']);
  assert.deepEqual(gone[2], []);
});

test('an aircraft that is gone from the stream fades too, and a threat that left is not called', () => {
  assert.deepEqual(fly([snap(0, [foe()]), snap(1, []), snap(12, [])])[2], ['Magic, group faded, bullseye three six zero, forty.']);
  assert.equal(at(snap(0, [foe()]), { kind: 'threat', ids: [2] }), null);
});

test('a hostile that faded and comes back is called again', () => {
  const near = [foe({ z: 10 * NM })];
  const calls = fly([snap(0, []), snap(1, near), snap(20, []), snap(60, []), snap(100, near)]);
  assert.match(calls[1].join(), /Threat/);
  assert.match(calls[4].join(), /Threat/);
});

test('a restarted game or replayed recording starts over', () => {
  const calls = fly([snap(100, [foe()]), snap(1, [foe()])]);
  assert.match(calls[1].join(), /picture, one group/);
});

test('jamming delays the opening picture and repeats the warning afterwards', () => {
  const near = [foe({ z: 10 * NM })];
  const jam = { jam: 1 };
  assert.match(fly([snap(0, near, jam), snap(1, near)])[1].join(), /picture, one group/);
  assert.match(fly([snap(0, []), snap(1, near), snap(2, near, jam), snap(3, near)])[3].join(), /Threat/);
});

test('the picture is repeated at a random time within the spread', () => {
  const run = (roll: number) => {
    let picture = newPicture();
    const memory = newMemory();
    const every = { ...setup, every: { minutes: 5, spread: 1 } };
    const at: number[] = [];
    for (let time = 0; time <= 800; time += 1) {
      picture = step(picture, snap(time, []));
      if (watch(memory, picture, every, () => roll).some((c) => c.kind === 'picture')) at.push(time);
    }
    return at;
  };
  assert.deepEqual(run(0), [0, 240, 480, 720]);
  assert.deepEqual(run(1), [0, 360, 720]);
});

test('a call that is switched off is not made, and does not hide another', () => {
  const near = [foe({ z: 10 * NM })];
  const calls = fly([snap(0, []), snap(1, near)], { ...setup, off: ['threat', 'picture'] });
  assert.deepEqual(calls[0], []);
  assert.match(calls[1].join(), /pop up group/);
});

test('the voice can be tried at any time, jammed or not', () => {
  assert.equal(at(snap(0, [], { jam: 1 }), { kind: 'test', ids: [] }), 'Viper one one, Magic, radio check, how do you read?');
});

test('held until you spawn, then the picture comes from you', () => {
  const held = { ...setup, hold: true };
  assert.deepEqual(fly([snap(0, [foe()], { me: null })], held)[0], []);
  assert.equal(at(snap(0, [foe()]), { kind: 'picture', ids: [] }, held), null);
  let picture = newPicture();
  const memory = newMemory();
  picture = step(picture, snap(0, [foe()], { me: null }));
  assert.deepEqual(watch(memory, picture, held), []);
  picture = step(picture, snap(1, [foe()]));
  const spawned = { ...setup, bullseye: null };
  assert.match(watch(memory, picture, spawned).map((c) => say(c, picture, spawned)).join(), /picture, one group. Group one, bra /);
});

test('jammed, no position is told', () => {
  assert.deepEqual(fly([snap(0, []), snap(1, [foe({ z: 10 * NM })], { jam: 1 })])[1], []);
});

test('bogey dope and declare answer from what is known now', () => {
  const s = snap(0, [foe(), foe({ id: 3, z: 20 * NM, alt: 25000 * FT })]);
  assert.equal(at(s, { kind: 'bogey', ids: [] }), 'Viper one one, Magic, group bra three six zero, twenty, two five thousand, hostile.');
  assert.equal(at(s, { kind: 'declare', ids: [2] }), 'Viper one one, Magic, hostile.');
  assert.equal(at(s, { kind: 'declare', ids: [99] }), null);
  assert.equal(at(snap(0, []), { kind: 'bogey', ids: [] }), 'Viper one one, Magic, picture clean.');
});
