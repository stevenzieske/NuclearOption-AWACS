import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatter, LINES, mentions, SEATS } from '../src/room.ts';

// The same "chance" every run.
const dice = (seed = 1) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const all = () => 3;

test('enough different lines, none that could pass for a call to you', () => {
  assert.ok(LINES.length >= 40);
  assert.equal(new Set(LINES).size, LINES.length);
  for (const line of LINES) assert.doesNotMatch(line, /viper|magic|missile|break|threat|mayday|merged|defend|spike|hostile|bandit|bullseye|!/i, line);
});

test('your callsign and the AWACS callsign are told apart from the room, whatever they are', () => {
  assert.ok(mentions('Dodge two one, radar contact.', ['Dodge one one', 'Magic']));
  assert.ok(mentions('Push to Darkstar.', ['Viper one one', 'Darkstar']));
  assert.ok(!mentions('Colt one one, radar contact.', ['Viper one one', 'Magic']));
});

test('several controllers, each with a voice, pace, level and distance of their own', () => {
  assert.ok(new Set(SEATS.map((s) => s.voice)).size >= 5);
  assert.equal(new Set(SEATS.map((s) => s.rate)).size, SEATS.length);
  assert.equal(new Set(SEATS.map((s) => s.gain)).size, SEATS.length);
  // Never the voices of the radio itself, and always below the call.
  for (const s of SEATS) assert.ok(!['mary', 'eve', 'michael', 'george'].includes(s.voice) && s.gain <= 1 && s.lowpass <= 1600);
});

test('irregular, overlapping talk, already going when the key is pressed, never the same line twice running', () => {
  const random = dice();
  const recent: number[] = [];
  const said: number[] = [];
  let overlaps = 0;
  const gaps = new Set<number>();
  for (let n = 0; n < 50; n++) {
    const heard = chatter(8, all, recent, random);
    assert.ok(heard.length >= 2);
    assert.ok(heard[0].at === 0);
    const ends: Record<string, number> = {};
    heard.forEach((h, i) => {
      assert.ok(h.at >= 0 && h.at < 8 && h.from >= 0 && h.from < 3);
      // Nobody talks over themselves.
      assert.ok(h.at >= (ends[h.seat.voice] ?? 0));
      ends[h.seat.voice] = h.at + (3 - h.from) / h.seat.rate;
      if (heard.slice(0, i).some((o) => o.at + (3 - o.from) / o.seat.rate > h.at)) overlaps++;
      if (i > 1) gaps.add(Math.round((h.at - heard[i - 1].at) * 10));
      said.push(h.line);
    });
  }
  assert.ok(overlaps > 20);
  assert.ok(gaps.size > 5);
  said.forEach((line, i) => assert.ok(!said.slice(Math.max(0, i - 5), i).includes(line), `line ${line} again`));
});

test('quiet until a few lines are ready, and only what is ready is said', () => {
  assert.deepEqual(chatter(8, () => undefined, [], dice()), []);
  assert.deepEqual(chatter(8, (line) => (line < 3 ? 3 : undefined), [], dice()), []);
  const heard = chatter(30, (line) => (line < 8 ? 3 : undefined), [], dice());
  assert.ok(heard.length > 3 && heard.every((h) => h.line < 8));
  assert.ok(heard.every((h, i) => h.line !== heard[i - 1]?.line));
});
