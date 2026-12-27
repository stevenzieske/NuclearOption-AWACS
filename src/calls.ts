// What the controller says, and when. Positions come only from the picture the scope holds, so a call never knows more than the screen.
// Brevity wording after ATP 1-02.1; distances are always nautical miles and feet, as on the radio.
import { aspect, bearing, braa, groups, isAir, type Picture, type Point, type Track } from './scope.ts';

export type Kind = 'missile' | 'threat' | 'merged' | 'bogey' | 'declare' | 'picture' | 'new' | 'faded' | 'test';
export type Call = { kind: Kind; ids: number[] };
/** bullseye null: every position is bra from you. off: calls not to make. every: the picture again after minutes ± spread.
 * hold: say nothing yet (bullseye off and not spawned, so there is nothing to measure from). */
export type Setup = { you: string; us: string; bullseye: Point | null; off?: Kind[]; every?: { minutes: number; spread: number }; hold?: boolean };
/** started: the opening picture was called. pictured: mission time of the last one; roll: -1 to 1, where in the spread the next falls. */
export type Memory = { mission: number; time: number; started: boolean; pictured: number; roll: number; known: Set<number>; threats: Set<number>; merged: Set<number>; missiles: Set<number> };

/** Lower goes first; the first two also cut off what is being said. */
export const PRIORITY: Record<Kind, number> = { missile: 0, threat: 1, merged: 2, bogey: 3, declare: 3, picture: 4, new: 5, faded: 6, test: 3 };

const THREAT = 15;
const POPUP = 20;
const MERGE = 3;

export const newMemory = (mission = 0): Memory => ({ mission, time: 0, started: false, pictured: 0, roll: 0, known: new Set(), threats: new Set(), merged: new Set(), missiles: new Set() });

const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
const SMALL = [...DIGITS.slice(0, 9), 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const digits = (n: number, width = 1) => [...String(n).padStart(width, '0')].map((d) => DIGITS[Number(d)]).join(' ');
const number = (n: number) => (n < 20 ? SMALL[n] : n < 100 ? [TENS[Math.floor(n / 10)], n % 10 ? SMALL[n % 10] : ''].join(' ').trim() : digits(n));
const heading = (degrees: number) => digits(Math.round(degrees) % 360 || 360, 3);
const cardinal = (degrees: number) => ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west'][Math.round(degrees / 45) % 8];
function height(metres: number) {
  const thousands = Math.round(metres / 304.8);
  return thousands < 1 ? 'low' : `${thousands < 10 ? DIGITS[thousands].replace('niner', 'nine') : digits(thousands)} thousand`;
}

const position = (from: Point, to: Point) => {
  const p = braa(from, to);
  return `${heading(p.bearing)}, ${number(Math.round(p.miles))}`;
};
const meOf = (picture: Picture) => (picture.me === null ? undefined : picture.tracks.get(picture.me));
const hostiles = (picture: Picture) => [...picture.tracks.values()].filter((t) => t.side === 'hostile' && isAir(t) && !t.lost);
const miles = (a: Point, b: Point) => braa(a, b).miles;

/** Hostile groups, nearest to you (or the bullseye) first, each led by its nearest aircraft. */
function clusters(picture: Picture, setup: Setup): Track[][] {
  const from = meOf(picture) ?? setup.bullseye;
  if (!from) return [];
  return groups(hostiles(picture), 1)
    .map((g) => g.sort((a, b) => miles(from, a) - miles(from, b)))
    .sort((a, b) => miles(from, a[0]) - miles(from, b[0]));
}

/** Where a group is: from the bullseye, or bra from you with altitude and aspect. */
function where(picture: Picture, setup: Setup, t: Track, direct = false): string {
  const me = meOf(picture);
  const many = groups(hostiles(picture)).find((g) => g.some((x) => x.id === t.id))?.length;
  const size = many ? `, ${number(many)} contacts` : '';
  if (setup.bullseye && !(direct && me)) return `bullseye ${position(setup.bullseye, t)}, ${height(t.alt)}, hostile${size}`;
  const turn = t.heading === undefined || !me ? '' : aspect(t.heading, t, me);
  const way = turn && turn !== 'hot' ? ` ${cardinal(t.heading!)}` : '';
  return `bra ${position(me!, t)}, ${height(t.alt)}${turn ? `, ${turn}${way}` : ''}, hostile${size}`;
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** The words for a call from the picture as it is now, or null when it is no longer true. Call it right before speaking. */
export function say(call: Call, picture: Picture, setup: Setup): string | null {
  const me = meOf(picture);
  const open = `${setup.you}, ${setup.us},`;
  if (call.kind === 'test') return `${open} radio check, how do you read?`;
  if (setup.hold) return null;
  if (call.kind === 'missile') {
    const t = picture.tracks.get(call.ids[0]);
    if (!me || !picture.incoming.includes(call.ids[0])) return null;
    return `${setup.you}! Missile!${t && !picture.jam ? ` ${capital(cardinal(bearing(me, t)))}!` : ''}`;
  }
  if (call.kind === 'declare') {
    const t = picture.tracks.get(call.ids[0]);
    return t ? `${open} ${t.side === 'own' ? 'friendly' : t.side}.` : null;
  }
  // Everything below tells positions, which a jammed scope does not have.
  if (picture.jam > 0) return null;
  if (call.kind === 'faded') {
    const t = picture.tracks.get(call.ids[0]);
    const from = setup.bullseye ?? me;
    return t?.lost && from ? `${setup.us}, group faded, ${setup.bullseye ? 'bullseye' : 'bra'} ${position(from, t)}.` : null;
  }
  const all = clusters(picture, setup);
  if (call.kind === 'picture') {
    if (!all.length) return `${open} picture clean.`;
    const told = all.slice(0, 3).map((g, i) => `Group ${number(i + 1)}, ${where(picture, setup, g[0])}.`);
    return `${open} picture, ${number(all.length)} group${all.length > 1 ? 's' : ''}. ${told.join(' ')}`;
  }
  if (call.kind === 'bogey') {
    if (!me) return null;
    return all.length ? `${open} group ${where(picture, setup, all[0][0], true)}.` : `${open} picture clean.`;
  }
  const group = all.find((g) => g.some((t) => call.ids.includes(t.id)));
  if (!group) return null;
  const range = me ? miles(me, group[0]) : Infinity;
  if (call.kind === 'merged') return range <= MERGE + 1 ? `${setup.you}! Merged!${group.length > 1 ? ` ${capital(number(group.length))} contacts!` : ''}` : null;
  // Gone far again while it waited its turn: no threat any more.
  if (call.kind === 'threat') return me && range <= THREAT + 5 ? `${setup.you}! ${setup.us}! Threat! Group ${where(picture, setup, group[0], true)}!` : null;
  return `${open} ${range <= POPUP ? 'pop up group' : 'new group'}, ${where(picture, setup, group[0])}.`;
}

/** The calls the latest picture gives reason for. Each reason is reported once. */
export function watch(memory: Memory, picture: Picture, setup: Setup, random = Math.random): Call[] {
  if (!picture.mission) return [];
  // Start over while held, so that spawning (again) brings a fresh picture, told from you.
  if (setup.hold) {
    Object.assign(memory, newMemory());
    return [];
  }
  // Another mission, or time running backwards: the game was restarted or a recording plays again.
  if (memory.mission !== picture.mission || picture.time < memory.time) Object.assign(memory, newMemory(picture.mission));
  memory.time = picture.time;
  const me = meOf(picture);
  const calls: Call[] = [];
  for (const id of picture.incoming) {
    if (!memory.missiles.has(id)) calls.push({ kind: 'missile', ids: [id] });
    memory.missiles.add(id);
  }
  // Jammed positions are not to be trusted: wait with everything else, and warn again of what is still close afterwards.
  if (picture.jam > 0) {
    memory.threats.clear();
    memory.merged.clear();
    return calls.filter((call) => !setup.off?.includes(call.kind));
  }
  const first = !memory.started;
  memory.started = true;
  const made = (kind: Kind) => !setup.off?.includes(kind);
  // Spread so the calls do not come like clockwork. Worked out each time, so a changed setting applies at once.
  const due = setup.every && picture.time >= memory.pictured + Math.max(0.5, setup.every.minutes + memory.roll * setup.every.spread) * 60;
  if (first || due) {
    calls.push({ kind: 'picture', ids: [] });
    memory.pictured = picture.time;
    memory.roll = random() * 2 - 1;
  }

  for (const group of clusters(picture, setup)) {
    const ids = group.map((t) => t.id);
    const isNew = !first && ids.every((id) => !memory.known.has(id));
    const range = me ? miles(me, group[0]) : Infinity;
    let urgent = false;
    if (range <= MERGE) {
      if (ids.every((id) => !memory.merged.has(id))) calls.push({ kind: 'merged', ids }), (urgent = made('merged'));
      ids.forEach((id) => (memory.merged.add(id), memory.threats.add(id)));
    } else if (range <= THREAT && !ids.some((id) => picture.targets.includes(id))) {
      if (ids.every((id) => !memory.threats.has(id))) calls.push({ kind: 'threat', ids }), (urgent = made('threat'));
      ids.forEach((id) => memory.threats.add(id));
    }
    // Far enough out again, the next time counts anew.
    if (range > MERGE + 2) ids.forEach((id) => memory.merged.delete(id));
    if (range > THREAT + 5) ids.forEach((id) => memory.threats.delete(id));
    if (isNew && !urgent) calls.push({ kind: 'new', ids });
    ids.forEach((id) => memory.known.add(id));
  }

  // Lost for a while, not only out of sight for a moment.
  const gone = [...picture.tracks.values()].filter((t) => memory.known.has(t.id) && t.lost && (t.age > 15 || (t.removedAt !== undefined && picture.time - t.removedAt > 10)));
  for (const group of groups(gone.map((t) => ({ ...t, seen: true })), 1)) calls.push({ kind: 'faded', ids: group.map((t) => t.id) });
  // Forgotten, so it is called afresh should it come back; so is whatever left the scope altogether.
  for (const id of memory.known) if (!picture.tracks.has(id)) memory.known.delete(id), memory.threats.delete(id), memory.merged.delete(id);
  gone.forEach((t) => (memory.known.delete(t.id), memory.threats.delete(t.id), memory.merged.delete(t.id)));
  return calls.filter((call) => made(call.kind)).sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind]);
}
