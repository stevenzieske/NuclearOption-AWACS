// What the controller says, and when. Positions come only from the picture the scope holds, so a call never knows more than the screen.
// Brevity wording after ATP 1-02.1; nautical miles, feet and knots as on the radio, or metric where the setup asks for it.
import { aspect, bearing, braa, groups, isAir, type Picture, type Point, type Track } from './scope.ts';

export type Kind = 'missile' | 'threat' | 'merged' | 'tripwire' | 'bogey' | 'declare' | 'picture' | 'new' | 'faded' | 'weapon' | 'splash' | 'sam' | 'ground' | 'checkin' | 'tower' | 'bingo' | 'winchester' | 'mayday' | 'mud' | 'singer' | 'drop' | 'mine' | 'sunrise' | 'sunset' | 'test' | 'home' | 'again';
/** step: which line of an exchange; ids then hold your aircraft. */
export type Step = 'radio' | 'up' | 'taxi' | 'takeoff' | 'handoff' | 'rtb' | 'inbound' | 'parked' | 'bingo' | 'winchester' | 'mayday' | 'mud' | 'singer' | Ask | 'asked';
/** What you can ask the controller for. */
export type Ask = 'bogey' | 'declare' | 'picture' | 'home' | 'again';
/** at: mission time it came up, for the calls that go out of date while they wait. */
/** text: what 'again' repeats. */
export type Call = { kind: Kind; ids: number[]; step?: Step; at?: number; text?: string };
/** metric: kilometres, metres and km/h instead of nautical miles, feet and knots.
 * bullseye null: every position is bra from you. off: calls not to make. every: the picture again after minutes ± spread.
 * checkin: a radio check when you spawn and the check-in once airborne, before any picture; 'mine' is your side of it.
 * tower: taxi, takeoff and landing at your side's airbases, and the handoffs to and from the controller.
 * bingo: the share of fuel left at which you call bingo.
 * threat, merge: miles from you at which a hostile group is a threat, or merged with you.
 * tripwire: miles from you; a hostile group crossing that line is called.
 * vary: picks one of several wordings for a line of small talk; without it the first is said. hour: your clock, for greetings.
 * hold: say nothing yet (bullseye off and not spawned, so there is nothing to measure from). */
export type Setup = { metric?: boolean; you: string; us: string; bullseye: Point | null; off?: Kind[]; every?: { minutes: number; spread: number }; hold?: boolean; ground?: boolean; checkin?: boolean; tower?: boolean; bingo?: number; tripwire?: number; threat?: number; merge?: number; vary?: (line: string, count: number) => number; hour?: number };
/** started: the opening picture was called. pictured: mission time of the last one; roll: -1 to 1, where in the spread the next falls. */
export type Memory = { /** The controller's last line, for say again. */
  said?: string; mission: number; time: number; started: boolean; pictured: number; roll: number; known: Set<number>; threats: Set<number>; merged: Set<number>; tripped: Set<number>; missiles: Set<number>;
  /** Your weapons in flight and what each goes for; fired waits until the salvo is over; hits counts down to the last chance of a splash. */
  shots: Map<number, number | undefined>; fired: number[]; firedAt: number; hits: Map<number, number>; splashed: Set<number>; sams: Set<number>;
  /** The aircraft that had its radio check, and the one that has checked in. */
  greeted: number | null; checked: number | null;
  /** Where this aircraft is with the tower: the last line said, and whether it was on the ground when first seen. */
  tower: Step | null; grounded: boolean; gearWasUp: boolean;
  /** bingo and armed: which aircraft has called bingo, and which still carries weapons. mud: when each surface radar was last heard. */
  /** landed: your aircraft, while it stands or rolls on the ground. */
  landed: number | null; mayday: number | null; bingo: number | null; armed: number | null; mud: Map<number, number>; singers: Set<number> };

/** Lower goes first; the first two also cut off what is being said. */
export const PRIORITY: Record<Kind, number> = { missile: 0, threat: 1, merged: 2, tripwire: 3, bogey: 3, declare: 3, weapon: 3, splash: 3, sam: 2, picture: 4, ground: 4, checkin: 3, tower: 3, mine: 3, bingo: 3, winchester: 3, mayday: 1, mud: 3, singer: 3, drop: 1, new: 5, faded: 6, sunrise: 2.5, sunset: 2.5, test: 3, home: 3, again: 3 };

/** Where a call stands in the queue: your own mayday goes with the answer to it, ahead of the rest. The handoff and
 * check-in come before anything the controller tells, save a missile. */
export const rank = (call: Call) => (call.step === 'mayday' ? PRIORITY.mayday : call.step === 'up' || call.step === 'handoff' ? 0.5 : call.step === 'asked' ? PRIORITY.mine : PRIORITY[call.kind]);

/** Whether a call also stands as text in the cockpit; say again goes by the line it repeats. */
export const inCockpit = (call: Call, chosen: Kind[], repeated?: Kind) => {
  const kind = call.kind !== 'again' ? call.kind : call.text ? repeated : undefined;
  return kind !== undefined && chosen.includes(kind);
};

/** Miles, unless the setup says otherwise. */
export const THREAT = 15;
const POPUP = 20;
export const MERGE = 3;
/** What the warning receiver knows about a missile, and so how to defend. */
const GUIDANCE: Record<string, string> = { IR: 'Heat seeker', ARH: 'Active radar', SARH: 'Semi active radar', ARAD: 'Anti radar', Optical: 'Optical', Laser: 'Laser guided' };
/** Metres above the ground that count as airborne. */
const AIRBORNE = 15;
// shortcut: air defences reaching less than this are left out as guns, not missiles; set it from a flight that shows the real values.
const SAM_REACH = 4000;
// shortcut: miles within which a radar and its launchers count as one site; set it from a flight.
const SITE = 3;

export const newMemory = (mission = 0): Memory => ({ mission, time: 0, started: false, pictured: 0, roll: 0, known: new Set(), threats: new Set(), merged: new Set(), tripped: new Set(), missiles: new Set(), shots: new Map(), fired: [], firedAt: 0, hits: new Map(), splashed: new Set(), sams: new Set(), greeted: null, checked: null, tower: null, grounded: false, gearWasUp: false, landed: null, mayday: null, bingo: null, armed: null, mud: new Map(), singers: new Set() });

/** Seconds a call may wait its turn before it no longer makes sense; those not named keep, or are checked against the picture. */
const SHELF: Partial<Record<Kind, number>> = { home: 30, again: 30, weapon: 15, splash: 20, merged: 15, new: 30, faded: 30, tripwire: 30, sam: 30, bogey: 30, declare: 30, picture: 60, checkin: 60, tower: 60, mine: 60, bingo: 60, winchester: 60, mud: 20, singer: 15 };

const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
const SMALL = [...DIGITS.slice(0, 9), 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const digits = (n: number, width = 1) => [...String(n).padStart(width, '0')].map((d) => DIGITS[Number(d)]).join(' ');
const number = (n: number) => (n < 20 ? SMALL[n] : n < 100 ? [TENS[Math.floor(n / 10)], n % 10 ? SMALL[n % 10] : ''].join(' ').trim() : digits(n));
const heading = (degrees: number) => digits(Math.round(degrees) % 360 || 360, 3);
const THREE = new RegExp(`\\b(?:${DIGITS.join('|')})(?: (?:${DIGITS.join('|')})){2,}\\b`, 'g');
/** A call as it is shown: what is said figure by figure, a bearing above all, stands there as 030. */
export const written = (text: string) => text.replace(THREE, (said) => said.split(' ').map((word) => DIGITS.indexOf(word)).join(''));
const cardinal = (degrees: number) => ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west'][Math.round(degrees / 45) % 8];
/** A distance in miles, in the unit of the calls. */
const inUnit = (distance: number, setup: Setup) => (setup.metric ? distance * 1.852 : distance);
const unit = (setup: Setup, count: number) => `${setup.metric ? 'kilometre' : 'mile'}${count > 1 ? 's' : ''}`;
function height(metres: number, setup: Setup) {
  if (setup.metric) {
    // Hundreds close to the ground, half thousands higher up: about as fine as thousands of feet.
    const low = Math.round(metres / 100);
    if (low < 10) return low < 1 ? 'low' : `low, ${SMALL[low]} hundred metres`;
    const halves = Math.round(metres / 500);
    return `altitude ${number(Math.floor(halves / 2))} thousand${halves % 2 ? ' five hundred' : ''}`;
  }
  const thousands = Math.round(metres / 304.8);
  return thousands < 1 ? 'low' : `${thousands < 10 ? DIGITS[thousands].replace('niner', 'nine') : digits(thousands)} thousand`;
}

const position = (from: Point, to: Point, setup: Setup) => {
  const p = braa(from, to);
  return `${heading(p.bearing)}, ${number(Math.round(inUnit(p.miles, setup)))}`;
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

/** Enemy vehicles and ships in groups, nearest first. */
function ground(picture: Picture, setup: Setup): Track[][] {
  const from = meOf(picture) ?? setup.bullseye;
  if (!from) return [];
  const units = [...picture.tracks.values()].filter((t) => t.side === 'hostile' && (t.kind === 'vehicle' || t.kind === 'ship') && t.removedAt === undefined);
  // groups() only takes aircraft that are seen; a unit on the ground is grouped by distance just the same.
  return groups(units.map((t) => ({ ...t, kind: 'air' as const, seen: true })), 1)
    .map((g) => g.sort((a, b) => miles(from, a) - miles(from, b)))
    .sort((a, b) => miles(from, a[0]) - miles(from, b[0]));
}

/** A position without altitude or aspect, for what stands on the ground. */
const spot = (picture: Picture, setup: Setup, t: Track) => (setup.bullseye ? `bullseye ${position(setup.bullseye, t, setup)}` : `bra ${position(meOf(picture)!, t, setup)}`);

/** The brevity word for one of your weapons. */
function release(picture: Picture, t: Track): string {
  if (t.weapon === 'surface') return picture.tracks.get(t.target!)?.kind === 'ship' ? 'bruiser' : 'rifle';
  return { bomb: 'pickle', antiradar: 'magnum', heat: 'fox two', radar: 'fox three', semiradar: 'fox one' }[t.weapon!];
}

const gone = (picture: Picture, id: number) => picture.tracks.get(id)?.removedAt !== undefined || !picture.tracks.has(id);

/** Miles, not rounded, to stay away from a ground target: what the air defences at it reach, counted from the target. A radar
 * does not shoot, its launchers beside it do. */
function keepOut(picture: Picture, target: Track): number {
  let out = 0;
  for (const t of picture.tracks.values()) {
    if (t.side !== 'hostile' || t.removedAt !== undefined || (t.reach ?? 0) < SAM_REACH) continue;
    const apart = miles(target, t);
    if (apart <= SITE) out = Math.max(out, apart + t.reach! / 1852);
  }
  return out;
}

/** A target you asked about: whose it is, what it is, and unless jammed where and how it goes. */
function describe(picture: Picture, t: Track, setup: Setup): string {
  const me = meOf(picture)!;
  const what = `${t.side === 'own' ? 'friendly' : t.side}, ${t.name}`;
  if (picture.jam > 0) return what;
  const flies = isAir(t) || t.kind === 'missile';
  const moving = t.heading !== undefined && (t.speed ?? 0) > 5;
  const turn = flies && moving ? `, ${aspect(t.heading!, t, me)}` : '';
  const out = t.side === 'hostile' && !flies ? Math.ceil(inUnit(keepOut(picture, t), setup) - 0.01) : 0;
  const way = moving ? `, heading ${heading(t.heading!)}, speed ${number(Math.round((t.speed! * 3600) / (setup.metric ? 10000 : 18520)) * 10)}` : '';
  return `${what}, bra ${position(me, t, setup)}${flies ? `, ${height(t.alt, setup)}` : ''}${turn}${way}${t.lost ? ', last known' : ''}${out ? `, stay outside ${number(out)} ${unit(setup, out)}` : ''}`;
}

/** Where a group is: from the bullseye, or bra from you with altitude and aspect. */
function where(picture: Picture, setup: Setup, t: Track, direct = false): string {
  const me = meOf(picture);
  const many = groups(hostiles(picture)).find((g) => g.some((x) => x.id === t.id))?.length;
  const size = many ? `, ${number(many)} contacts` : '';
  if (setup.bullseye && !(direct && me)) return `bullseye ${position(setup.bullseye, t, setup)}, ${height(t.alt, setup)}, hostile${size}`;
  const turn = t.heading === undefined || !me ? '' : aspect(t.heading, t, me);
  const way = turn && turn !== 'hot' ? ` ${cardinal(t.heading!)}` : '';
  return `bra ${position(me!, t, setup)}, ${height(t.alt, setup)}${turn ? `, ${turn}${way}` : ''}, hostile${size}`;
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

const runwayName = (degrees: number) => digits(Math.round(degrees / 10) % 36 || 36, 2);

/** About to land: low near your base and lined up with a runway ahead, or all but on it. */
function approaching(picture: Picture) {
  const me = meOf(picture)!;
  const home = field(picture, 'landing');
  if (!home) return false;
  const agl = picture.agl ?? Infinity;
  // All but over it: a helicopter comes from any side, and not every base has a runway.
  if (agl <= 150 && (home.far <= 1.5 || (home.end && miles(me, home.end.start) <= 1.5))) return true;
  if (picture.hdg === undefined || agl > 600) return false;
  return home.ends.some(({ start, end }) => {
    const off = (to: number) => Math.abs(((picture.hdg! - to + 540) % 360) - 180);
    return miles(me, start) <= 5 && off(bearing(start, end)) <= 45 && off(bearing(me, start)) <= 45;
  });
}

/** The airbase within reach of you, and of its runways the end you would use: the nearer one. */
function field(picture: Picture, use: 'takeoff' | 'landing') {
  const me = meOf(picture);
  if (!me) return null;
  const [base] = (picture.bases ?? []).map((b) => ({ b, far: miles(me, b) })).sort((a, b) => a.far - b.far);
  if (!base || base.far > 10) return null;
  const ends = base.b.runways
    .filter((r) => (use === 'takeoff' ? r[5] : r[6]))
    .flatMap(([x1, z1, x2, z2, reversible]) => {
      const start = { x: x1, z: z1 };
      const end = { x: x2, z: z2 };
      return reversible ? [{ start, end }, { start: end, end: start }] : [{ start, end }];
    })
    .sort((a, b) => miles(me, a.start) - miles(me, b.start));
  return { ...base, ends, end: ends[0], runway: ends[0] && runwayName(bearing(ends[0].start, ends[0].end)) };
}

/** On the runway and pointed along it. */
function linedUp(picture: Picture) {
  const me = meOf(picture);
  const end = field(picture, 'takeoff')?.end;
  if (!me || !end || picture.hdg === undefined || (me.speed ?? 0) > 15) return false;
  const length = Math.hypot(end.end.x - end.start.x, end.end.z - end.start.z);
  const [ux, uz] = [(end.end.x - end.start.x) / length, (end.end.z - end.start.z) / length];
  const along = (me.x - end.start.x) * ux + (me.z - end.start.z) * uz;
  const beside = Math.abs((me.x - end.start.x) * uz - (me.z - end.start.z) * ux);
  const off = Math.abs(((picture.hdg - bearing(end.start, end.end) + 540) % 360) - 180);
  return along > -50 && along < length && beside < 40 && off < 20;
}

/** Your line of an exchange and the answer to it. */
function exchange(call: Call, picture: Picture, setup: Setup): string | null {
  const me = meOf(picture);
  const mine = call.kind === 'mine';
  if (call.step === 'mayday') {
    if (mine) return `Mayday, mayday, mayday, ${setup.you}, ejecting.`;
    const t = picture.tracks.get(call.ids[0]);
    const at = !setup.hold && setup.bullseye && t && picture.jam === 0 ? ` bullseye ${position(setup.bullseye, t, setup)},` : '';
    return `${setup.you}, ${setup.us}, copy mayday,${at} search and rescue notified.`;
  }
  if (setup.hold || !me || me.id !== call.ids[0]) return null;
  // Overtaken while it waited: nothing about landing once you are down, or about departing once you are off.
  const up = (picture.agl ?? Infinity) > AIRBORNE;
  if (up ? call.step === 'taxi' || call.step === 'takeoff' : call.step === 'rtb' || call.step === 'inbound') return null;
  /** The field your aircraft can land at, told from where you are. */
  const home = () => (picture.home && picture.jam === 0 ? `, home plate ${position(me, picture.home, setup)}` : '');
  const open = `${setup.you}, ${call.kind === 'tower' ? 'Tower' : setup.us},`;
  const to = (whom: string) => `${whom}, ${setup.you},`;
  const hello = greeting(setup);
  switch (call.step) {
    case 'bogey':
      return `${to(setup.us)} bogey dope.`;
    case 'declare':
      return `${to(setup.us)} declare.`;
    case 'picture':
      return `${to(setup.us)} request picture.`;
    case 'home':
      return `${to(setup.us)} request vector home.`;
    case 'again':
      return `${to(setup.us)} say again.`;
    case 'radio':
      return mine
        ? `${to(setup.us)} ${one(setup, 'radio', 'radio check.', 'how do you read?', `${hello}, radio check.`)}`
        : `${open} ${one(setup, 'radio reply', 'loud and clear.', 'read you five by five.', `${hello}, loud and clear.`)}`;
    case 'up': {
      const angels = setup.metric ? height(me.alt, setup) : `angels ${digits(Math.max(1, Math.round(me.alt / 304.8)))}`;
      if (mine) return `${to(setup.us)} ${one(setup, 'up', `checking in, airborne, ${angels}.`, `checking in, ${angels}.`, `${hello}, checking in, airborne, ${angels}.`)}`;
      const from = setup.bullseye && picture.jam === 0 ? `, bullseye ${position(setup.bullseye, me, setup)}` : '';
      return `${open} ${one(setup, 'up reply', `radar contact${from}.`, `copy, radar contact${from}.`, `${hello}, radar contact${from}.`)}`;
    }
    case 'taxi': {
      const runway = field(picture, 'takeoff')?.runway;
      return mine ? `${to('Tower')} ${one(setup, 'taxi', 'ready for taxi.', 'request taxi.', `${hello}, ready for taxi.`)}` : runway ? `${open} taxi to runway ${runway}.` : `${open} taxi at your discretion.`;
    }
    case 'takeoff': {
      const runway = field(picture, 'takeoff')?.runway;
      if (picture.vtol) return mine ? `${to('Tower')} ready to lift.` : `${open} cleared for takeoff.`;
      return mine ? `${to('Tower')} ready for departure.` : `${open} ${runway ? `runway ${runway}, ` : ''}cleared for takeoff.`;
    }
    case 'handoff':
      return mine
        ? one(setup, 'handoff', `Contact ${setup.us}, ${setup.you}.`, `Going to ${setup.us}, ${setup.you}.`, `Over to ${setup.us}, ${setup.you}.`)
        : `${open} ${one(setup, 'handoff reply', `airborne, contact ${setup.us}.`, `airborne, contact ${setup.us}, good hunting.`, `contact ${setup.us}, have a good one.`)}`;
    case 'rtb':
      return mine
        ? `${to(setup.us)} ${one(setup, 'rtb', 'returning to base.', 'heading home.', 'coming home.')}`
        : `${open} ${one(setup, 'rtb reply', 'copy, contact Tower.', 'roger, contact Tower.', 'nice work, contact Tower.')}`;
    case 'inbound': {
      if (picture.vtol) {
        if (!picture.home) return null;
        if (!mine) return `${open} cleared to land.`;
        const out = Math.max(1, Math.round(inUnit(miles(me, picture.home), setup)));
        return `${to('Tower')} ${number(out)} ${unit(setup, out)} ${cardinal(bearing(picture.home, me))}, request landing.`;
      }
      const home = field(picture, 'landing');
      if (!home) return null;
      if (!mine) return `${open} ${home.runway ? `runway ${home.runway}, ` : ''}cleared to land.`;
      const out = Math.max(1, Math.round(inUnit(home.far, setup)));
      return `${to('Tower')} ${number(out)} ${unit(setup, out)} ${cardinal(bearing(home.b, me))}, gear down, full stop.`;
    }
    case 'parked':
      if (picture.vtol) return mine ? null : `${open} ${one(setup, 'parked', 'welcome back.', 'welcome home.', `${hello}, welcome back.`)}`;
      return mine ? null : `${open} ${one(setup, 'parked', 'welcome back, taxi to parking.', 'welcome home, taxi to parking.', `${hello}, welcome back, taxi to parking.`)}`;
    case 'bingo':
    case 'winchester':
      return mine
        ? `${to(setup.us)} ${call.step}.`
        : `${open} ${one(setup, call.step, `copy ${call.step}, return to base`, `roger, ${call.step}, return to base`, `copy ${call.step}, head for home`)}${home()}.`;
    case 'mud': {
      const ping = picture.mud?.find((p) => p.id === call.ids[1]);
      return ping ? (mine ? `${to(setup.us)} mud, ${heading(ping.bearing)}.` : `${open} copy mud, ${heading(ping.bearing)}.`) : null;
    }
    case 'singer': {
      const t = picture.tracks.get(call.ids[1]);
      if (!t || !picture.incoming.includes(t.id)) return null;
      return mine ? `${to(setup.us)} singer${picture.jam ? '' : `, ${heading(bearing(me, t))}`}.` : `${open} copy singer.`;
    }
    default:
      return null;
  }
}

/** Picks which wording of a line to say, at random, never the one it picked last time for it. */
export function picker(random = Math.random) {
  const last = new Map<string, number>();
  return (line: string, count: number) => {
    const before = last.get(line);
    let picked = Math.floor(random() * (before === undefined ? count : count - 1));
    if (before !== undefined && picked >= before) picked++;
    last.set(line, picked);
    return picked;
  };
}
/** One of the wordings of a line; the first is the standard one. */
const one = (setup: Setup, line: string, ...options: string[]) => options[setup.vary?.(line, options.length) ?? 0];
const greeting = (setup: Setup) => {
  const hour = setup.hour ?? new Date().getHours();
  return hour >= 5 && hour < 12 ? 'good morning' : hour >= 12 && hour < 18 ? 'good afternoon' : 'good evening';
};

/** The words for a call from the picture as it is now, or null when it is no longer true. Call it right before speaking. */
export function say(call: Call, picture: Picture, setup: Setup): string | null {
  const me = meOf(picture);
  const open = `${setup.you}, ${setup.us},`;
  if (call.at !== undefined && picture.time - call.at > (SHELF[call.kind] ?? Infinity)) return null;
  if (call.kind === 'test') return `${open} radio check, how do you read?`;
  // On and off station: the controller says so whatever else holds or jams it.
  if (call.kind === 'sunrise' || call.kind === 'sunset') return `All players, ${setup.us}, ${call.kind}.`;
  const asked = call.step === 'asked';
  if (call.step && !asked) return exchange(call, picture, setup);
  // Repeated as it was said, whatever has happened since.
  if (call.kind === 'again') return call.text ? `${open} I say again, ${call.text.startsWith(`${open} `) ? call.text.slice(open.length + 1) : call.text}` : `${open} nothing to repeat.`;
  if (setup.hold) return null;
  if (call.kind === 'missile') {
    const t = picture.tracks.get(call.ids[0]);
    if (!me || !picture.incoming.includes(call.ids[0])) return null;
    const how = GUIDANCE[picture.seekers?.[call.ids[0]] ?? ''];
    return `${setup.you}! Missile!${how ? ` ${how}!` : ''}${t && !picture.jam ? ` ${capital(cardinal(bearing(me, t)))}!` : ''}`;
  }
  if (asked && call.kind === 'declare') {
    const found = call.ids.flatMap((id) => picture.tracks.get(id) ?? []).slice(0, 3);
    if (!me || !found.length) return `${open} unable, no target.`;
    if (found.length === 1) return `${open} ${describe(picture, found[0], setup)}.`;
    return `${open} ${number(found.length)} targets. ${found.map((t, i) => `Target ${number(i + 1)}, ${describe(picture, t, setup)}.`).join(' ')}`;
  }
  if (call.kind === 'declare') {
    const t = picture.tracks.get(call.ids[0]);
    return t ? `${open} ${t.side === 'own' ? 'friendly' : t.side}.` : null;
  }
  if (call.kind === 'weapon') {
    const t = picture.tracks.get(call.ids[0]);
    return t?.weapon && !gone(picture, t.id) ? `${open} copy, ${release(picture, t)}${call.ids.length > 1 ? `, ${number(call.ids.length)}` : ''}.` : null;
  }
  if (call.kind === 'splash') {
    const splash = `splash ${number(call.ids.length)}`;
    return `${open} ${one(setup, 'splash', `${splash}.`, `${splash}, nice work.`, `${splash}, good kill.`)}`;
  }
  // Everything below tells positions, which a jammed scope does not have.
  if (picture.jam > 0) return asked ? `${open} unable, we are being jammed.` : null;
  if (call.kind === 'home') {
    if (!me) return null;
    return picture.home ? `${open} home plate, bra ${position(me, picture.home, setup)}.` : `${open} unable, no airfield.`;
  }
  if (call.kind === 'faded') {
    const t = picture.tracks.get(call.ids[0]);
    const from = setup.bullseye ?? me;
    return t?.lost && from ? `${setup.us}, group faded, ${setup.bullseye ? 'bullseye' : 'bra'} ${position(from, t, setup)}.` : null;
  }
  if (call.kind === 'sam') {
    const t = picture.tracks.get(call.ids[0]);
    return t && t.removedAt === undefined && (setup.bullseye || me) ? `${open} SAM, ${spot(picture, setup, t)}, threatening.` : null;
  }
  if (call.kind === 'ground') {
    const found = ground(picture, setup);
    const told = found.slice(0, 3).map((g, i) => `Group ${number(i + 1)}, ${spot(picture, setup, g[0])}.`);
    return found.length ? `${open} ground picture, ${number(found.length)} group${found.length > 1 ? 's' : ''}. ${told.join(' ')}` : null;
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
  const { threat = THREAT, merge = MERGE } = setup;
  if (call.kind === 'merged') return range <= merge + 1 ? `${setup.you}! Merged!${group.length > 1 ? ` ${capital(number(group.length))} contacts!` : ''}` : null;
  // Gone far again while it waited its turn: no threat any more.
  if (call.kind === 'threat') return me && range <= threat + 5 ? `${setup.you}! ${setup.us}! Threat! Group ${where(picture, setup, group[0], true)}!` : null;
  if (call.kind === 'tripwire') return setup.tripwire && me && range <= setup.tripwire + 5 ? `${open} tripwire. Group ${where(picture, setup, group[0], true)}.` : null;
  return `${open} ${range <= POPUP ? 'pop up group' : 'new group'}, ${where(picture, setup, group[0])}.`;
}

/** With the check-in on, the controller tells you nothing before it. */
const waiting = (memory: Memory, setup: Setup, me: Track | undefined) => !!setup.checkin && !setup.off?.includes('checkin') && memory.checked !== me?.id;

/** Your request and the answer to come, or nothing while the controller does not talk to you yet. */
export function ask(memory: Memory, picture: Picture, setup: Setup, what: Ask): Call[] {
  const me = meOf(picture);
  if (!picture.mission || !me || waiting(memory, setup, me)) return [];
  // A picture you asked for counts as the regular one.
  if (what === 'picture') (memory.started = true), (memory.pictured = picture.time);
  return [
    { kind: 'mine', ids: [me.id], step: what },
    { kind: what, ids: what === 'declare' ? picture.targets : [], step: 'asked', ...(what === 'again' && { text: memory.said }) },
  ];
}

/** The calls the latest picture gives reason for. Each reason is reported once. */
export function watch(memory: Memory, picture: Picture, setup: Setup, random = Math.random): Call[] {
  if (!picture.mission) return [];
  // Start over while held, so that spawning (again) brings a fresh picture, told from you.
  // The mayday comes first: with the bullseye off, losing your aircraft holds everything else.
  const mayday: Call[] = [];
  if (picture.ejected !== undefined && memory.mayday !== picture.ejected) {
    memory.mayday = picture.ejected;
    // Ejecting once landed is how a sortie ends in this game: nobody needs rescuing.
    if (memory.landed !== picture.ejected && !setup.off?.includes('mayday')) {
      if (!setup.off?.includes('mine')) mayday.push({ kind: 'mine', ids: [picture.ejected], step: 'mayday' });
      mayday.push({ kind: 'mayday', ids: [picture.ejected], step: 'mayday' });
    }
  }
  const flown = meOf(picture);
  if (flown && flown.id !== picture.ejected) memory.landed = (picture.agl ?? Infinity) <= 3 && (flown.speed ?? 0) < 15 ? flown.id : null;
  if (setup.hold) {
    Object.assign(memory, newMemory(), { mayday: memory.mayday, landed: memory.landed });
    return mayday;
  }
  // Another mission, or time running backwards: the game was restarted or a recording plays again.
  if (memory.mission !== picture.mission || picture.time < memory.time) Object.assign(memory, newMemory(picture.mission), { landed: memory.landed });
  memory.time = picture.time;
  const me = meOf(picture);
  const calls: Call[] = [...mayday];
  const made = (kind: Kind) => !setup.off?.includes(kind);
  // Spawning, taking off and coming home: your line and the answer. A new aircraft starts over.
  // A recording without the height counts as airborne.
  if (me && (setup.checkin || setup.tower)) {
    const up = (picture.agl ?? Infinity) > AIRBORNE;
    const say_ = (kind: 'checkin' | 'tower', step: Step, answerOnly = false) => {
      if (!made(kind)) return;
      const lines: Call[] = [{ kind: 'mine', ids: [me.id], step }, { kind, ids: [me.id], step }];
      // You call first, except at the handoff, which you acknowledge.
      if (step === 'handoff') lines.reverse();
      calls.push(...lines.filter((line) => line.kind !== 'mine' || (!answerOnly && made('mine'))));
    };
    const towered = setup.tower && made('tower');
    if (memory.greeted !== me.id) {
      Object.assign(memory, { greeted: me.id, checked: null, tower: null, grounded: !up, gearWasUp: false });
      if (!up) {
        if (setup.checkin) say_('checkin', 'radio');
        // A vertical lifter takes off where it stands: no taxi, no line-up.
        const first = picture.vtol ? 'takeoff' : 'taxi';
        if (towered && field(picture, 'takeoff')) say_('tower', first), (memory.tower = first);
      }
    }
    if (!up && towered && memory.tower === 'taxi' && linedUp(picture)) say_('tower', 'takeoff'), (memory.tower = 'takeoff');
    if (up && memory.checked !== me.id) {
      if (towered && memory.grounded && memory.tower) say_('tower', 'handoff');
      memory.tower = null;
      memory.checked = me.id;
      // The picture follows the check-in.
      if (setup.checkin && made('checkin')) say_('checkin', 'up'), (memory.started = false);
    }
    // Home again: the gear comes down near a base of yours. Gear up again is a go-around. A vertical lifter's gear tells
    // nothing, so for it: back from further out, low and slow over its field. gearWasUp: it has been away.
    const far = picture.vtol && picture.home ? miles(me, picture.home) : undefined;
    const back = picture.vtol
      ? far !== undefined && far <= 1 && (picture.agl ?? Infinity) <= 150 && (me.speed ?? Infinity) < 50
      : picture.gear && approaching(picture);
    if (towered && up && memory.tower === null && memory.gearWasUp && back) {
      if (setup.checkin) say_('checkin', 'rtb');
      say_('tower', 'inbound');
      memory.tower = 'inbound';
    }
    if (up && (picture.vtol ? (far ?? 0) > 2 : picture.gear === false)) (memory.gearWasUp = true), (memory.tower = null);
    if (memory.tower === 'inbound' && (picture.agl ?? Infinity) <= 3 && (me.speed ?? Infinity) < 60) say_('tower', 'parked', true), (memory.tower = 'parked');
  }
  // With the check-in on, the controller says nothing before it: only you and the tower are heard. What happens
  // meanwhile is not marked as told, so it is called afterwards.
  if (waiting(memory, setup, me)) return calls.filter((call) => made(call.kind)).sort((a, b) => rank(a) - rank(b));
  for (const id of picture.incoming) {
    if (!memory.missiles.has(id)) calls.push({ kind: 'missile', ids: [id] });
    memory.missiles.add(id);
  }

  // Your weapons. A new one is held back until no other has left for a moment, so a salvo is one call.
  for (const t of picture.tracks.values()) {
    if (!t.weapon || t.removedAt !== undefined) continue;
    if (!memory.shots.has(t.id)) memory.fired.push(t.id), (memory.firedAt = picture.time);
    memory.shots.set(t.id, t.target ?? memory.shots.get(t.id));
  }
  if (memory.fired.length && picture.time - memory.firedAt >= 1.5) {
    const words = new Map<string, number[]>();
    for (const id of memory.fired) {
      const t = picture.tracks.get(id);
      if (!t?.weapon) continue;
      const word = release(picture, t);
      words.set(word, [...(words.get(word) ?? []), id]);
    }
    for (const ids of words.values()) calls.push({ kind: 'weapon', ids });
    memory.fired = [];
  }
  // A target may take a while to die after the hit, so it gets some seconds.
  for (const [id, target] of memory.shots) {
    if (!gone(picture, id)) continue;
    memory.shots.delete(id);
    if (target !== undefined && picture.tracks.has(target) && picture.tracks.get(target)!.side !== 'own') memory.hits.set(target, picture.time + 8);
  }
  const splashed: number[] = [];
  for (const [target, until] of memory.hits) {
    // Only a death you saw: a contact that was already lost leaves the scope without a word.
    if (gone(picture, target) && picture.tracks.get(target)?.sawEnd && picture.time <= until && !memory.splashed.has(target)) splashed.push(target), memory.splashed.add(target);
    if (gone(picture, target) || picture.time > until) memory.hits.delete(target);
  }
  if (splashed.length) calls.push({ kind: 'splash', ids: splashed });

  // What you report yourself once airborne: fuel, weapons and what the warning receiver shows.
  if (me && (picture.agl ?? Infinity) > AIRBORNE) {
    const report = (kind: 'bingo' | 'winchester' | 'mud' | 'singer', ...ids: number[]) => {
      if (!made(kind)) return;
      if (made('mine')) calls.push({ kind: 'mine', ids: [me.id, ...ids], step: kind });
      calls.push({ kind, ids: [me.id, ...ids], step: kind });
    };
    if (setup.bingo !== undefined && picture.fuel !== undefined) {
      if (picture.fuel <= setup.bingo && memory.bingo !== me.id) report('bingo'), (memory.bingo = me.id);
      // Refuelled: the next time counts again.
      if (picture.fuel > setup.bingo + 0.1) memory.bingo = null;
    }
    if (picture.ammo !== undefined) {
      if (picture.ammo > 0) memory.armed = me.id;
      else if (memory.armed === me.id) report('winchester'), (memory.armed = null);
    }
    for (const ping of picture.mud ?? []) {
      // Again only after it has been quiet for a minute.
      if (picture.time - (memory.mud.get(ping.id) ?? -Infinity) > 60) report('mud', ping.id);
      memory.mud.set(ping.id, picture.time);
    }
    for (const id of picture.singer ?? []) {
      if (!memory.singers.has(id)) report('singer', id);
      memory.singers.add(id);
    }
  }

  // Jammed positions are not to be trusted: wait with everything else, and warn again of what is still close afterwards.
  if (picture.jam > 0) {
    memory.threats.clear();
    memory.merged.clear();
    return calls.filter((call) => made(call.kind)).sort((a, b) => rank(a) - rank(b));
  }
  // Spread so the calls do not come like clockwork. Worked out each time, so a changed setting applies at once.
  const first = !memory.started;
  memory.started ||= first;
  const due = setup.every && picture.time >= memory.pictured + Math.max(0.5, setup.every.minutes + memory.roll * setup.every.spread) * 60;
  if (first || due) {
    calls.push({ kind: 'picture', ids: [] });
    if (setup.ground) calls.push({ kind: 'ground', ids: [] });
    memory.pictured = picture.time;
    memory.roll = random() * 2 - 1;
  }

  const { threat = THREAT, merge = MERGE } = setup;
  for (const group of clusters(picture, setup)) {
    const ids = group.map((t) => t.id);
    const isNew = !first && ids.every((id) => !memory.known.has(id));
    const range = me ? miles(me, group[0]) : Infinity;
    let urgent = false;
    if (range <= merge) {
      if (ids.every((id) => !memory.merged.has(id))) calls.push({ kind: 'merged', ids }), (urgent = made('merged'));
      ids.forEach((id) => (memory.merged.add(id), memory.threats.add(id)));
    } else if (range <= threat && !ids.some((id) => picture.targets.includes(id))) {
      if (ids.every((id) => !memory.threats.has(id))) calls.push({ kind: 'threat', ids }), (urgent = made('threat'));
      ids.forEach((id) => memory.threats.add(id));
    }
    // Your own line, once per group. What is inside it at the first look is in the picture already.
    if (me && setup.tripwire && range <= setup.tripwire) {
      if (!first && !urgent && ids.every((id) => !memory.tripped.has(id))) calls.push({ kind: 'tripwire', ids }), (urgent = made('tripwire'));
      ids.forEach((id) => memory.tripped.add(id));
    }
    // Far enough out again, the next time counts anew.
    if (range > merge + 2) ids.forEach((id) => memory.merged.delete(id));
    if (range > threat + 5) ids.forEach((id) => memory.threats.delete(id));
    if (range > (setup.tripwire ?? 0) + 5) ids.forEach((id) => memory.tripped.delete(id));
    if (isNew && !urgent) calls.push({ kind: 'new', ids });
    ids.forEach((id) => memory.known.add(id));
  }

  // An air defence you have come within reach of: once, until you are well out again. Its neighbours count as the same site.
  if (me)
    for (const t of picture.tracks.values()) {
      if (t.side !== 'hostile' || t.removedAt !== undefined || (t.reach ?? 0) < SAM_REACH) continue;
      const far = Math.hypot(t.x - me.x, t.z - me.z);
      if (far > t.reach! * 1.1 + 1000) memory.sams.delete(t.id);
      else if (far <= t.reach! && !memory.sams.has(t.id)) {
        const known = [...memory.sams].some((id) => picture.tracks.has(id) && miles(t, picture.tracks.get(id)!) <= SITE);
        if (!known) calls.push({ kind: 'sam', ids: [t.id] });
        memory.sams.add(t.id);
      }
    }

  // Lost for a while, not only out of sight for a moment.
  const faded = [...picture.tracks.values()].filter((t) => memory.known.has(t.id) && t.lost && (t.age > 15 || (t.removedAt !== undefined && picture.time - t.removedAt > 10)));
  for (const group of groups(faded.map((t) => ({ ...t, seen: true })), 1)) calls.push({ kind: 'faded', ids: group.map((t) => t.id) });
  // Forgotten, so it is called afresh should it come back; so is whatever left the scope altogether.
  for (const id of memory.known) if (!picture.tracks.has(id)) memory.known.delete(id), memory.threats.delete(id), memory.merged.delete(id), memory.tripped.delete(id);
  faded.forEach((t) => (memory.known.delete(t.id), memory.threats.delete(t.id), memory.merged.delete(t.id), memory.tripped.delete(t.id)));
  return calls.filter((call) => made(call.kind)).sort((a, b) => rank(a) - rank(b));
}
