import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ask, inCockpit, newMemory, picker, say, watch, type Call, type Setup, written } from '../src/calls.ts';
import { retry } from '../src/speaker.ts';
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

const shot = (id: number, rest: Partial<Unit> = {}): Unit => ({ ...me, id, kind: 'missile', weapon: 'surface', ...rest });
const tank = (id: number, rest: Partial<Unit> = {}): Unit => foe({ id, kind: 'vehicle', alt: 0, z: 20 * NM, ...rest });
const spoken = (calls: (string | null)[][]) => calls.flat().filter((c) => !/picture/.test(c!));

test('a salvo is one call, worded after the weapon', () => {
  const calls = spoken(fly([snap(0, [tank(5)]), snap(1, [tank(5), shot(20, { target: 5 })]), snap(1.5, [tank(5), shot(20, { target: 5 }), shot(21, { target: 5 })]), snap(3, [tank(5), shot(20, { target: 5 }), shot(21, { target: 5 })]), snap(4, [tank(5), shot(20), shot(21)])]));
  assert.deepEqual(calls, ['Viper one one, Magic, copy, rifle, two.']);
  const word = (weapon: Unit['weapon'], target?: Unit) => at(snap(0, [...(target ? [target] : []), shot(20, { weapon, target: target?.id })]), { kind: 'weapon', ids: [20] })!.split('copy, ')[1];
  assert.equal(word('antiradar'), 'magnum.');
  assert.equal(word('bomb'), 'pickle.');
  assert.equal(word('heat'), 'fox two.');
  assert.equal(word('radar'), 'fox three.');
  assert.equal(word('semiradar'), 'fox one.');
  assert.equal(word('surface', tank(5, { kind: 'ship' })), 'bruiser.');
});

test('splash once, when the weapon and its target are both gone', () => {
  const flying = [tank(5), shot(20, { target: 5 }), shot(21, { target: 5 })];
  const hit = spoken(fly([snap(0, [tank(5)]), snap(1, flying), snap(3, flying), snap(10, [tank(5)]), snap(11, []), snap(12, [])]));
  assert.deepEqual(hit.slice(1), ['Viper one one, Magic, splash one.']);
  const miss = spoken(fly([snap(0, [tank(5)]), snap(1, flying), snap(3, flying), snap(10, [tank(5)]), snap(30, [])]));
  assert.equal(miss.length, 1);
});

test('no splash for a target you never saw, or did not see die', () => {
  const fired = [shot(20, { target: 5 })];
  assert.equal(spoken(fly([snap(0, []), snap(1, fired), snap(3, fired), snap(4, [])])).length, 1);
  const unseen = tank(5, { seen: false, age: 30 });
  assert.equal(spoken(fly([snap(0, [unseen]), snap(1, [unseen, ...fired]), snap(3, [unseen, ...fired]), snap(4, [])])).length, 1);
});

test('a known air defence is called once, when you come within its reach', () => {
  const site = [tank(5, { z: 8 * NM, reach: 10 * NM }), tank(6, { z: 8.5 * NM, reach: 10 * NM })];
  const calls = spoken(fly([snap(0, [tank(5, { reach: 10 * NM })]), snap(1, site), snap(2, site)]));
  assert.deepEqual(calls, ['Viper one one, Magic, SAM, bullseye three six zero, eight, threatening.']);
  assert.deepEqual(spoken(fly([snap(0, []), snap(1, [tank(5, { z: 1 * NM, reach: 2000 })])])), []);
});

test('the ground picture comes with the picture, only when asked for', () => {
  const units = [tank(5), tank(6, { z: 30 * NM })];
  assert.equal(fly([snap(0, units)])[0].length, 1);
  assert.deepEqual(fly([snap(0, units)], { ...setup, ground: true })[0].slice(1), ['Viper one one, Magic, ground picture, two groups. Group one, bullseye three six zero, twenty. Group two, bullseye three six zero, thirty.']);
});

test('spawning gets a radio check, taking off the check-in, then the picture', () => {
  const on = { ...setup, checkin: true };
  const calls = fly([snap(0, [], { agl: 2 }), snap(1, [], { agl: 2 }), snap(20, [], { agl: 450 }), snap(21, [], { agl: 500 })], on);
  assert.deepEqual(calls[0], ['Magic, Viper one one, radio check.', 'Viper one one, Magic, loud and clear.']);
  assert.deepEqual(calls[1], []);
  assert.deepEqual(calls[2], [
    'Magic, Viper one one, checking in, airborne, angels one zero.',
    'Viper one one, Magic, radar contact, bullseye three six zero, zero.',
    'Viper one one, Magic, picture clean.',
  ]);
  assert.deepEqual(calls[3], []);
});

test('the check-in can be switched off, or only your own side of it', () => {
  const up = [snap(0, [], { agl: 450 })];
  assert.deepEqual(fly(up, { ...setup, checkin: true, off: ['checkin', 'mine'] })[0], ['Viper one one, Magic, picture clean.']);
  assert.equal(fly(up, { ...setup, checkin: true, off: ['mine'] })[0].filter((c) => c!.startsWith('Magic,')).length, 0);
  assert.equal(fly(up, { ...setup, checkin: true, off: ['checkin'] })[0].length, 1);
});

// A runway from 0 to 2000 m north: taken off towards three six zero, landed from either end.
const bases = [{ x: 100, z: 1000, runways: [[0, 0, 0, 2000, true, true, true]] as [number, number, number, number, boolean, boolean, boolean][] }];
const tower = { ...setup, checkin: true, tower: true };
const here = (time: number, z: number, rest: Partial<Snapshot> = {}, alt = 0): Snapshot => ({ ...snap(time, [], { bases, hdg: 0, agl: 2, gear: true, ...rest }), units: [{ ...me, z, alt }] });

test('the tower clears you for takeoff and hands you to the controller', () => {
  const calls = fly([here(0, -100, { hdg: 90 }), here(10, 10), here(11, 10), here(40, 3000, { agl: 200 }, 200)], tower);
  assert.deepEqual(calls[0], ['Magic, Viper one one, radio check.', 'Viper one one, Magic, loud and clear.', 'Tower, Viper one one, ready for taxi.', 'Viper one one, Tower, taxi to runway three six.']);
  assert.deepEqual(calls[1], ['Tower, Viper one one, ready for departure.', 'Viper one one, Tower, runway three six, cleared for takeoff.']);
  assert.deepEqual(calls[2], []);
  assert.deepEqual(calls[3]!.slice(0, 3), ['Viper one one, Tower, airborne, contact Magic.', 'Contact Magic, Viper one one.', 'Magic, Viper one one, checking in, airborne, angels one.']);
});

test('lowering the gear near your base brings you home, once', () => {
  const up = (time: number, z: number, gear: boolean, agl = 300, speed = {}) => here(time, z, { gear, agl, hdg: 180, ...speed }, agl);
  const calls = fly([up(0, 20000, false), up(1, 9000, true), up(2, 8000, true), up(100, 1500, true, 1), up(103, 1500, true, 1)], tower);
  const home = calls.slice(1).flat();
  assert.deepEqual(home, [
    'Magic, Viper one one, returning to base.',
    'Viper one one, Magic, copy, contact Tower.',
    'Tower, Viper one one, four miles north, gear down, full stop.',
    'Viper one one, Tower, runway one eight, cleared to land.',
    'Viper one one, Tower, welcome back, taxi to parking.',
  ]);
});

test('no tower calls with them switched off, or away from a base', () => {
  const calls = fly([here(0, -100, { hdg: 90 }), here(10, 10)], { ...tower, off: ['tower'] }).flat();
  assert.equal(calls.filter((c) => /Tower/.test(c!)).length, 0);
  assert.equal(fly([here(0, 50000)], tower).flat().filter((c) => /Tower/.test(c!)).length, 0);
});

// A pad 1000 m north of where the helicopter starts; no runway.
const pad = { bases: [{ x: 0, z: 1000, runways: [] }], home: { x: 0, z: 1000 }, vtol: true };

test('a helicopter is cleared to lift where it stands, without taxi or runway', () => {
  const calls = fly([here(0, 900, pad), here(10, 900, pad), here(40, 900, { ...pad, agl: 100 }, 100)], tower);
  assert.deepEqual(calls[0], ['Magic, Viper one one, radio check.', 'Viper one one, Magic, loud and clear.', 'Tower, Viper one one, ready to lift.', 'Viper one one, Tower, cleared for takeoff.']);
  assert.deepEqual(calls[1], []);
  assert.deepEqual(calls[2]!.slice(0, 2), ['Viper one one, Tower, airborne, contact Magic.', 'Contact Magic, Viper one one.']);
});

test('a helicopter coming back low and slow is cleared to land, once, whatever its gear does', () => {
  const up = (time: number, z: number, agl: number) => here(time, z, { ...pad, agl }, agl);
  // Over the pad, away, back fast over it (a fly-by), away again, then slow, and down. Pairs, so it has a speed.
  const calls = fly([up(0, 1000, 100), up(100, 6000, 100), up(200, 1400, 100), up(202, 1000, 100), up(300, 6000, 100), up(400, 1400, 100), up(402, 1380, 100), up(600, 1000, 1), up(602, 1000, 1)], tower);
  assert.deepEqual(calls.slice(1, 6).flat().filter((c) => /Tower/.test(c!)), []);
  assert.deepEqual(calls.slice(6).flat(), [
    'Magic, Viper one one, returning to base.',
    'Viper one one, Magic, copy, contact Tower.',
    'Tower, Viper one one, one mile north, request landing.',
    'Viper one one, Tower, cleared to land.',
    'Viper one one, Tower, welcome back.',
  ]);
});

const air = (time: number, rest: Partial<Snapshot> = {}) => snap(time, [], { agl: 500, ...rest });

test('bingo and winchester once each, with the way home', () => {
  const home = { x: 0, z: -15 * NM };
  const calls = fly([air(0, { fuel: 0.9, ammo: 4, home }), air(1, { fuel: 0.24, ammo: 0, home }), air(2, { fuel: 0.23, ammo: 0, home })], { ...setup, bingo: 0.25 });
  assert.deepEqual(calls[1], [
    'Magic, Viper one one, bingo.',
    'Viper one one, Magic, copy bingo, return to base, home plate one eight zero, fifteen.',
    'Magic, Viper one one, winchester.',
    'Viper one one, Magic, copy winchester, return to base, home plate one eight zero, fifteen.',
  ]);
  assert.deepEqual(calls[2], []);
  // Spawned without weapons is not winchester.
  assert.equal(fly([air(0, { ammo: 0 }), air(1, { ammo: 0 })]).flat().filter((c) => /winchester/.test(c!)).length, 0);
});

test('mayday after ejecting, also while everything else is held', () => {
  const out = (time: number) => air(time, { me: null, ejected: 1 });
  const calls = fly([air(0), out(1), out(2)]);
  assert.deepEqual(calls[1], ['Mayday, mayday, mayday, Viper one one, ejecting.', 'Viper one one, Magic, copy mayday, bullseye three six zero, zero, search and rescue notified.']);
  assert.deepEqual(calls[2], []);
  let picture = newPicture();
  const memory = newMemory();
  const held = { ...setup, bullseye: null, hold: true };
  picture = step(picture, out(1));
  assert.deepEqual(watch(memory, picture, held).map((c) => say(c, picture, held)), ['Mayday, mayday, mayday, Viper one one, ejecting.', 'Viper one one, Magic, copy mayday, search and rescue notified.']);
  picture = step(picture, out(2));
  assert.deepEqual(watch(memory, picture, held), []);
});

test('mud for a surface radar that has you, singer for its missile', () => {
  const sam = foe({ id: 9, kind: 'missile', x: 5 * NM, z: 0 });
  const ping = { mud: [{ id: 7, bearing: 270 }] };
  const calls = fly([air(0), air(1, ping), air(2, ping), air(3, { ...ping }), snap(4, [sam], { agl: 500, incoming: [9], singer: [9] })]);
  assert.deepEqual(calls[1], ['Magic, Viper one one, mud, two seven zero.', 'Viper one one, Magic, copy mud, two seven zero.']);
  assert.deepEqual(calls[2], []);
  assert.deepEqual(calls[4], ['Viper one one! Missile! East!', 'Magic, Viper one one, singer, zero niner zero.', 'Viper one one, Magic, copy singer.']);
});

test('the controller signs on and off, jammed or held', () => {
  const rough = { ...setup, hold: true };
  assert.equal(at(snap(0, [], { jam: 1 }), { kind: 'sunrise', ids: [] }, rough), 'All players, Magic, sunrise.');
  assert.equal(at(snap(0, []), { kind: 'sunset', ids: [] }, rough), 'All players, Magic, sunset.');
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

test('the first call waits for a voice service still loading', async () => {
  const signal = new AbortController().signal;
  let asked = 0;
  assert.equal(await retry(async () => (++asked < 3 ? Promise.reject(new Error('refused')) : 'ok'), signal, 5, 0), 'ok');
  await assert.rejects(retry(() => Promise.reject(new Error('refused')), signal, 2, 0), /refused/);
});

test('with the check-in on, the controller says nothing before it, missiles included', () => {
  const on = { ...setup, checkin: true };
  const down = { agl: 2, incoming: [2] };
  const close = foe({ z: 2 * NM });
  const calls = fly([snap(0, [close], down), snap(1, [close], down), snap(9, [close], { agl: 450, incoming: [2] })], on);
  assert.deepEqual(calls[0], ['Magic, Viper one one, radio check.', 'Viper one one, Magic, loud and clear.']);
  assert.deepEqual(calls[1], []);
  // The check-in first, then what is waiting, the missile ahead.
  assert.deepEqual(calls[2]!.slice(0, 2), ['Viper one one! Missile! North!', 'Magic, Viper one one, checking in, airborne, angels one zero.']);
  // Not spawned yet: nothing to check in with, so nothing is said.
  assert.deepEqual(fly([snap(0, [foe()], { me: null })], on)[0], []);
});

test('a jammed scope does not hold the check-in', () => {
  const calls = fly([snap(0, [], { agl: 450, jam: 1, incoming: [] })], { ...setup, checkin: true });
  assert.equal(calls[0].length, 2);
});

test('a missile warning names how the missile guides', () => {
  const threat = foe({ z: 5 * NM, kind: 'missile' });
  for (const [seeker, words] of [['IR', 'Heat seeker'], ['ARH', 'Active radar'], ['SARH', 'Semi active radar'], ['ARAD', 'Anti radar'], ['Optical', 'Optical'], ['Laser', 'Laser guided']])
    assert.equal(at(snap(0, [threat], { incoming: [2], seekers: { 2: seeker } }), { kind: 'missile', ids: [2] }), `Viper one one! Missile! ${words}! North!`);
  assert.equal(at(snap(0, [threat], { incoming: [2], seekers: { 2: 'INS' } }), { kind: 'missile', ids: [2] }), 'Viper one one! Missile! North!');
  // Jammed, the warning receiver still knows what is coming.
  assert.equal(at(snap(0, [threat], { jam: 1, incoming: [2], seekers: { 2: 'IR' } }), { kind: 'missile', ids: [2] }), 'Viper one one! Missile! Heat seeker!');
});

test('ejecting from a landed aircraft ends the sortie without a mayday', () => {
  const after = (rest: Partial<Snapshot>) => ({ ...snap(2, [], { me: null, ejected: 1, ...rest }), units: [] });
  for (const with_ of [setup, { ...setup, bullseye: null, hold: false }]) {
    assert.deepEqual(fly([snap(0, [], { agl: 1 }), snap(1, [], { agl: 1 }), after({})], with_)[2], []);
    assert.equal(fly([snap(0, [], { agl: 500 }), snap(1, [], { agl: 500 }), after({})], with_)[2].length, 2);
  }
  // Held by then, because there is nothing left to measure from: still no mayday.
  let picture = step(newPicture(), snap(0, [], { agl: 1 }));
  const memory = newMemory();
  watch(memory, picture, setup);
  picture = step(picture, after({}));
  assert.deepEqual(watch(memory, picture, { ...setup, hold: true }), []);
});

test('a tripwire is called once per group as it crosses your line, not for what the picture already told', () => {
  const trip = { ...setup, tripwire: 40 };
  const at_ = (time: number, range: number) => snap(time, [foe({ z: range * NM })]);
  const calls = fly([at_(0, 60), at_(1, 39), at_(2, 38), at_(3, 44), at_(4, 39), at_(5, 46), at_(6, 39)], trip);
  assert.deepEqual(calls[1], ['Viper one one, Magic, tripwire. Group bra three six zero, thirty nine, eight thousand, hostile.']);
  // Still inside, or only just out again: said already. Once well out, the next crossing counts anew.
  assert.deepEqual([calls[2], calls[3], calls[4], calls[5]], [[], [], [], []]);
  assert.equal(calls[6].length, 1);
  // Inside the line from the start: the picture has it.
  assert.deepEqual(fly([at_(0, 30), at_(1, 29)], trip)[1], []);
});

test('a tripwire stands for the new group call, stays out of the way of a threat, and is off unless set', () => {
  const trip = { ...setup, tripwire: 40 };
  const appears = (range: number, with_: Setup) => fly([snap(0, []), snap(1, [foe({ z: range * NM })])], with_)[1];
  assert.equal(appears(30, trip).length, 1);
  assert.match(appears(30, trip)[0]!, /tripwire/);
  assert.match(appears(10, trip).join(' '), /Threat!/);
  assert.doesNotMatch(appears(10, trip).join(' '), /tripwire/);
  assert.doesNotMatch(appears(30, setup).join(' '), /tripwire/);
  // Switched off, or gone far off, while it waited its turn.
  const far = snap(0, [foe({ z: 60 * NM })]);
  assert.equal(at(far, { kind: 'tripwire', ids: [2] }, trip), null);
  assert.equal(at(snap(0, [foe({ z: 30 * NM })]), { kind: 'tripwire', ids: [2] }, setup), null);
});

test('a tripwire inside the threat range is called as the group crosses it', () => {
  const at_ = (time: number, range: number) => snap(time, [foe({ z: range * NM })]);
  const calls = fly([at_(0, 30), at_(1, 14), at_(2, 9), at_(3, 8)], { ...setup, tripwire: 10 });
  assert.match(calls[1].join(' '), /Threat!/);
  assert.match(calls[2].join(' '), /tripwire/);
  assert.deepEqual(calls[3], []);
});

test('the threat and merged distances are yours to set', () => {
  const with_ = { ...setup, threat: 30, merge: 8 };
  const at_ = (time: number, range: number) => snap(time, [foe({ z: range * NM })]);
  const calls = fly([at_(0, 50), at_(1, 25), at_(2, 7), at_(3, 25), at_(4, 7), at_(5, 11), at_(6, 7)], with_).map((c) => c.join(' '));
  assert.match(calls[1], /Threat!/);
  assert.match(calls[2], /Merged!/);
  // Out past the merge distance by more than 2 nm, it counts anew; still a threat, said already.
  assert.deepEqual([calls[3], calls[4], calls[5]], ['', 'Viper one one! Merged!', '']);
  assert.match(calls[6], /Merged!/);
});

test('a greeting matches the clock, and a varied line is never said twice in a row', () => {
  const up = snap(0, []);
  const reply: Call = { kind: 'checkin', ids: [1], step: 'up' };
  // Always the last wording of the line, which greets.
  const greet = (hour: number) => at(up, reply, { ...setup, hour, vary: (_: string, count: number) => count - 1 });
  assert.match(greet(8)!, /^Viper one one, Magic, good morning, radar contact/);
  assert.match(greet(14)!, /good afternoon/);
  assert.match(greet(23)!, /good evening/);
  assert.match(greet(3)!, /good evening/);
  // Off: the one wording it always was.
  assert.match(at(up, reply)!, /^Viper one one, Magic, radar contact/);
  const pick = picker(() => 0);
  assert.deepEqual([1, 2, 3, 4].map(() => pick('splash', 3)), [0, 1, 0, 1]);
  assert.equal(pick('rtb', 2), 0);
  // The numbers in a line do not make it another line.
  const lines: string[] = [];
  const spy = { ...setup, vary: (line: string) => (lines.push(line), 0) };
  at(up, reply, spy), at(snap(1, [], {}), reply, { ...spy, bullseye: null });
  assert.equal(lines[0], lines[1]);
});

test('the tactical calls keep their wording however the small talk varies', () => {
  const varied = { ...setup, hour: 8, vary: (_: string, count: number) => count - 1 };
  const snaps = [snap(0, []), snap(1, [foe()]), snap(2, [foe({ z: 10 * NM })])];
  assert.deepEqual(fly(snaps, varied), fly(snaps, setup));
});

test('you ask for bogey dope, picture or declare: your line, then the answer', () => {
  const s = snap(0, [foe()], { targets: [2] });
  const heard = (what: Parameters<typeof ask>[3], picture = s, with_: Setup = setup) =>
    ask(newMemory(1), step(newPicture(), picture), with_, what).map((call) => at(picture, call, with_));
  assert.deepEqual(heard('bogey'), ['Magic, Viper one one, bogey dope.', 'Viper one one, Magic, group bra three six zero, forty, eight thousand, hostile.']);
  assert.deepEqual(heard('declare'), ['Magic, Viper one one, declare.', 'Viper one one, Magic, hostile, Me, bra three six zero, forty, eight thousand.']);
  assert.equal(heard('picture')[0], 'Magic, Viper one one, request picture.');
  assert.match(heard('picture')[1]!, /picture, one group/);
  // No target, or a mix of sides.
  assert.equal(heard('declare', snap(0, [foe()]))[1], 'Viper one one, Magic, unable, no target.');
  const mixed = snap(0, [foe(), { ...foe(), id: 3, side: 'neutral' }], { targets: [2, 3] });
  assert.match(heard('declare', mixed)[1]!, /two targets\. Target one, hostile, Me, .* Target two, neutral, Me, /);
  // Jammed: a side is no position, the rest is.
  const jam = snap(0, [foe()], { targets: [2], jam: 1 });
  assert.equal(heard('declare', jam)[1], 'Viper one one, Magic, hostile, Me.');
  assert.equal(heard('bogey', jam)[1], 'Viper one one, Magic, unable, we are being jammed.');
  assert.equal(heard('picture', jam)[1], 'Viper one one, Magic, unable, we are being jammed.');
});

test('a request gets no answer before the check-in or without an aircraft, and a picture asked for counts as the regular one', () => {
  assert.deepEqual(ask(newMemory(1), step(newPicture(), snap(0, [foe()])), { ...setup, checkin: true }, 'bogey'), []);
  assert.deepEqual(ask(newMemory(1), step(newPicture(), snap(0, [foe()], { me: null })), setup, 'bogey'), []);
  const memory = newMemory(1);
  ask(memory, step(newPicture(), snap(500, [foe()])), setup, 'picture');
  assert.deepEqual([memory.started, memory.pictured], [true, 500]);
});

test('declare says what the target is, where it is and how it flies', () => {
  const flying = (time: number) => snap(time, [foe({ name: 'Ifrit', z: 40 * NM - time * 250 })], { targets: [2] });
  const picture = step(step(newPicture(), flying(0)), flying(2));
  assert.equal(say({ kind: 'declare', ids: [2], step: 'asked' }, picture, setup), 'Viper one one, Magic, hostile, Ifrit, bra three six zero, forty, eight thousand, hot, heading one eight zero, speed four niner zero.');
});

test('the gear far out, high or pointed elsewhere brings no landing calls', () => {
  const up = (time: number, z: number, hdg: number, agl: number, gear = true) => here(time, z, { gear, agl, hdg }, agl);
  const tower_ = (z: number, hdg: number, agl: number) => fly([up(0, z, hdg, agl, false), up(1, z, hdg, agl)], tower).slice(1).flat().filter((c) => /Tower/.test(c!)).length;
  assert.equal(tower_(16000, 180, 300), 0); // 7.5 miles out
  assert.equal(tower_(8000, 180, 1500), 0); // far above an approach
  assert.equal(tower_(8000, 90, 300), 0); // passing by
  assert.equal(tower_(8000, 0, 300), 0); // leaving
  assert.ok(tower_(8000, 180, 300) > 0);
  assert.ok(tower_(2500, 90, 100) > 0); // close in and low, as a helicopter comes
});

test('a call that waited too long, or about a weapon that is gone, is dropped', () => {
  const rifle = (removed: boolean) => {
    const flying = snap(0, [{ ...me, id: 5, kind: 'missile', weapon: 'surface' }]);
    const picture = step(newPicture(), flying);
    return removed ? step(picture, snap(1, [])) : picture;
  };
  const call: Call = { kind: 'weapon', ids: [5], at: 0 };
  assert.match(say(call, rifle(false), setup)!, /copy, rifle/);
  assert.equal(say(call, rifle(true), setup), null);
  const late = (kind: Call['kind'], time: number) => say({ kind, ids: [2], at: 0 }, step(newPicture(), snap(time, [foe()])), setup);
  assert.equal(late('new', 31), null);
  assert.match(late('new', 29)!, /new group/);
  assert.equal(late('splash', 21), null);
});

test('a tower or departure line still waiting when you have landed, or taken off, is left unsaid', () => {
  const line = (step_: Call['step'], agl: number) => say({ kind: 'tower', ids: [1], step: step_ }, step(newPicture(), here(0, 3000, { agl, hdg: 180 }, agl)), tower);
  assert.match(line('inbound', 300)!, /cleared to land/);
  for (const landed of ['rtb', 'inbound'] as const) assert.equal(line(landed, 2), null);
  assert.match(line('takeoff', 2)!, /cleared for takeoff/);
  for (const departing of ['taxi', 'takeoff'] as const) assert.equal(line(departing, 300), null);
  assert.match(line('parked', 2)!, /welcome back/);
});

test('declare on a ground target tells how far to stay from the air defence it belongs to', () => {
  const unit = (id: number, z: number, more: Partial<Unit> = {}) => foe({ id, z: z * NM, alt: 0, kind: 'vehicle', name: `U${id}`, ...more });
  const declare = (units: Unit[], rest: Partial<Snapshot> = {}) => at(snap(0, units, rest), { kind: 'declare', ids: [2], step: 'asked' });
  const launcher = (z: number) => unit(3, z, { reach: 15 * NM });
  // A launcher itself, and a radar beside it: half a mile on, so that much is added.
  assert.match(declare([unit(2, 40, { reach: 15 * NM })])!, /, stay outside fifteen miles\.$/);
  assert.match(declare([unit(2, 40), launcher(39.5)])!, /, stay outside sixteen miles\.$/);
  // Guns, a site too far off, a destroyed one and a jammed scope give none.
  assert.doesNotMatch(declare([unit(2, 40, { reach: 1500 })])!, /stay outside/);
  assert.doesNotMatch(declare([unit(2, 40), launcher(36)])!, /stay outside/);
  assert.doesNotMatch(declare([unit(2, 40), launcher(39.5)], { jam: 1 })!, /stay outside/);
  const gone_ = step(step(newPicture(), snap(0, [unit(2, 40), launcher(39.5)])), snap(1, [unit(2, 40)]));
  assert.doesNotMatch(say({ kind: 'declare', ids: [2], step: 'asked' }, gone_, setup)!, /stay outside/);
});

test('on screen a bearing is three figures; the voice keeps the words', () => {
  assert.equal(written('Viper one one, Magic, bra zero three zero, five, two thousand, hot.'), 'Viper one one, Magic, bra 030, five, two thousand, hot.');
  assert.equal(written('Viper one one, mud, zero four five. Group, bra niner zero niner, heading three six zero.'), 'Viper one one, mud, 045. Group, bra 909, heading 360.');
});

test('vector home: the way to the field the game would send your aircraft to, not just the nearest', () => {
  // A helipad next to you, which the game would not send a jet to.
  const bases = [{ x: 2 * NM, z: 0, runways: [] }, { x: 12 * NM, z: 0, runways: [] }];
  const home = { x: 12 * NM, z: 0 };
  const heard = (s: Snapshot) => ask(newMemory(1), step(newPicture(), s), setup, 'home').map((call) => at(s, call));
  assert.deepEqual(heard(snap(0, [], { bases, home })), ['Magic, Viper one one, request vector home.', 'Viper one one, Magic, home plate, bra zero niner zero, twelve.']);
  assert.equal(heard(snap(0, [], { bases, home: null }))[1], 'Viper one one, Magic, unable, no airfield.');
  assert.equal(heard(snap(0, [], { bases, home, jam: 1 }))[1], 'Viper one one, Magic, unable, we are being jammed.');
});

test('say again repeats what the controller said last, in one piece', () => {
  const s = snap(0, []);
  const memory = newMemory(1);
  const heard = () => ask(memory, step(newPicture(), s), setup, 'again').map((call) => at(s, call));
  assert.deepEqual(heard(), ['Magic, Viper one one, say again.', 'Viper one one, Magic, nothing to repeat.']);
  memory.said = 'Viper one one, Magic, picture clean.';
  assert.equal(heard()[1], 'Viper one one, Magic, I say again, picture clean.');
  // A line not said to you by name is repeated whole.
  memory.said = 'Magic, group faded, bullseye zero niner zero, ten.';
  assert.equal(heard()[1], 'Viper one one, Magic, I say again, Magic, group faded, bullseye zero niner zero, ten.');
});

test('a call shows in the cockpit when it is chosen; say again follows the line it repeats', () => {
  assert.ok(inCockpit({ kind: 'sam', ids: [] }, ['sam']));
  assert.ok(!inCockpit({ kind: 'picture', ids: [] }, ['sam']));
  assert.ok(inCockpit({ kind: 'again', ids: [], text: 'x' }, ['sam'], 'sam'));
  assert.ok(!inCockpit({ kind: 'again', ids: [], text: 'x' }, ['sam'], 'picture'));
  // Nothing to repeat: whatever was said in an earlier mission does not count.
  assert.ok(!inCockpit({ kind: 'again', ids: [] }, ['sam'], 'sam'));
});

const metric: Setup = { ...setup, metric: true };

test('metric calls: kilometres, and the altitude in metres', () => {
  const told = (alt: number, km = 74) => at(snap(0, [foe({ x: km * 1000, z: 0, alt })]), { kind: 'picture', ids: [] }, metric);
  assert.equal(told(3100), 'Viper one one, Magic, picture, one group. Group one, bullseye zero niner zero, seventy four, altitude three thousand, hostile.');
  assert.match(told(12400)!, /altitude twelve thousand five hundred, hostile/);
  assert.match(told(320)!, /seventy four, low, three hundred metres, hostile/);
  assert.match(told(30)!, /seventy four, low, hostile/);
  assert.match(told(980)!, /altitude one thousand, hostile/);
});

test('metric calls: speed in km/h, shown as one figure past a thousand', () => {
  let picture = newPicture();
  for (const t of [0, 1, 2]) picture = step(picture, snap(t, [foe({ x: 0, z: 40000 - t * 340, alt: 3000 })]));
  const said = say({ kind: 'declare', ids: [2], step: 'asked' }, picture, metric)!;
  assert.match(said, /bra three six zero, thirty nine, altitude three thousand, hot, heading one eight zero, speed one two two zero\./);
  assert.match(written(said), /bra 360, thirty nine, .*heading 180, speed 1220\./);
});

test('metric calls: how far to stay away, and your own altitude and distance', () => {
  const site = foe({ kind: 'vehicle', z: 40000, alt: 0, reach: 20000 });
  assert.match(at(snap(0, [site]), { kind: 'declare', ids: [2], step: 'asked' }, metric)!, /stay outside twenty kilometres/);
  const up = snap(0, [], { units: [{ ...me, alt: 2900 }] });
  assert.match(at(up, { kind: 'mine', ids: [1], step: 'up' }, metric)!, /checking in, airborne, altitude three thousand\./);
  const out = snap(0, [], { home: { x: 5000, z: 0 }, vtol: true, agl: 100 });
  assert.match(at(out, { kind: 'mine', ids: [1], step: 'inbound' }, metric)!, /five kilometres west, request landing/);
});
