import type { DropCue } from './drop.ts';
// What the scope knows, worked out only from the snapshots it received. No DOM, so node tests it.

export type Side = 'own' | 'neutral' | 'hostile';
export type Kind = 'air' | 'heli' | 'missile' | 'ship' | 'vehicle' | 'building' | 'other';
export type Unit = { id: number; side: Side; kind: Kind; name: string; x: number; z: number; alt: number; seen: boolean; age: number;
  /** On your own missiles and bombs: what it is, and what it goes for. */
  weapon?: 'bomb' | 'antiradar' | 'surface' | 'heat' | 'radar' | 'semiradar';
  target?: number;
  /** On an enemy vehicle, ship or building with air defences: how far they reach, in metres. */
  reach?: number;
};
/** An airbase of your side; a runway is [x1, z1, x2, z2, reversible, takeoff, landing]. */
export type Base = Point & { runways: [number, number, number, number, boolean, boolean, boolean][] };
export type Snapshot = { drop?: DropCue | null; fuel?: number | null; ammo?: number | null; ejected?: number | null; mud?: Ping[]; singer?: number[]; seekers?: Record<string, string>; hdg?: number | null; gear?: boolean; vtol?: boolean; bases?: Base[]; home?: Point | null; mission: number; time: number; paused?: boolean; agl?: number | null; jam: number; me: number | null; targets: number[]; incoming: number[]; units: Unit[] };
export type MapPicture = { name: string; width: number; height: number; image: string };
export type Point = { x: number; z: number };

type Sample = Point & { t: number };
export type Track = Unit & {
  lost: boolean;
  /** True degrees and metres per second, once two positions far enough apart were received. */
  heading?: number;
  speed?: number;
  history: Sample[];
  samples: Sample[];
  removedAt?: number;
  /** Whether you still saw it when it left the stream. */
  sawEnd?: boolean;
};
/** A surface radar that has you: only the bearing, as the warning receiver shows it. */
export type Ping = { id: number; bearing: number };
export type Picture = { drop?: DropCue; fuel?: number; ammo?: number; ejected?: number; mud?: Ping[]; singer?: number[]; seekers?: Record<string, string>; hdg?: number; gear?: boolean; vtol?: boolean; bases?: Base[]; home?: Point; mission: number; time: number; paused: boolean; agl?: number; jam: number; me: number | null; targets: number[]; incoming: number[]; tracks: Map<number, Track> };

export const NM = 1852;

export const newPicture = (): Picture => ({ mission: 0, time: 0, paused: false, jam: 0, me: null, targets: [], incoming: [], tracks: new Map() });

export const isAir = (u: { kind: Kind }) => u.kind === 'air' || u.kind === 'heli';

export function step(picture: Picture, snap: Snapshot): Picture {
  const before = snap.mission === picture.mission && snap.time >= picture.time ? picture.tracks : new Map<number, Track>();
  const tracks = new Map<number, Track>();
  for (const unit of snap.units) {
    const old = before.get(unit.id);
    const track: Track = { ...unit, lost: !unit.seen, history: old?.history ?? [], samples: [] };
    if (unit.seen) move(track, old, snap.time);
    tracks.set(unit.id, track);
  }
  // Gone from the stream: keep it a while, or the scope would tell of a kill you did not see.
  for (const old of before.values()) {
    if (tracks.has(old.id)) continue;
    const removedAt = old.removedAt ?? snap.time;
    tracks.set(old.id, { ...old, lost: true, speed: undefined, seen: false, removedAt, sawEnd: old.sawEnd ?? old.seen });
  }
  for (const track of tracks.values()) {
    const flies = isAir(track) || track.kind === 'missile';
    const gone = track.removedAt !== undefined && snap.time - track.removedAt > (track.kind === 'missile' ? 5 : 30);
    if (gone || (track.lost && flies && track.age > 60)) tracks.delete(track.id);
  }
  return { drop: snap.drop ?? undefined, fuel: snap.fuel ?? undefined, ammo: snap.ammo ?? undefined, ejected: snap.ejected ?? undefined, mud: snap.mud, singer: snap.singer, seekers: snap.seekers, hdg: snap.hdg ?? undefined, gear: snap.gear, vtol: snap.vtol, bases: snap.bases, home: snap.home ?? undefined, mission: snap.mission, time: snap.time, paused: snap.paused ?? false, agl: snap.agl ?? undefined, jam: snap.jam, me: snap.me, targets: snap.targets, incoming: snap.incoming, tracks };
}

function move(track: Track, old: Track | undefined, time: number) {
  const here = { x: track.x, z: track.z, t: time };
  track.samples = [...(old?.samples ?? []).filter((s) => time - s.t <= 3 && s.t < time), here];
  const first = track.samples[0];
  const seconds = time - first.t;
  if (seconds >= 1.5) {
    track.speed = Math.hypot(here.x - first.x, here.z - first.z) / seconds;
    track.heading = track.speed > 1 ? bearing(first, here) : old?.heading;
  } else {
    track.speed = old?.speed;
    track.heading = old?.heading;
  }
  const last = track.history.at(-1);
  if (!last || time - last.t >= 4) track.history = [...track.history, here].slice(-6);
}

/** True degrees from one point to another; x points east, z north. */
export const bearing = (from: Point, to: Point) => ((Math.atan2(to.x - from.x, to.z - from.z) * 180) / Math.PI + 360) % 360;

export const braa = (from: Point, to: Point) => ({ bearing: Math.round(bearing(from, to)) % 360, miles: Math.hypot(to.x - from.x, to.z - from.z) / NM });

export function aspect(heading: number, target: Point, you: Point): 'hot' | 'flank' | 'beam' | 'drag' {
  const off = Math.abs(((heading - bearing(target, you) + 540) % 360) - 180);
  return off <= 30 ? 'hot' : off <= 70 ? 'flank' : off <= 110 ? 'beam' : 'drag';
}

/** Aircraft of one side, each within 3 nm of another of the group; `least` 1 also gives the lone ones. */
export function groups<T extends Unit>(units: T[], least = 2): T[][] {
  const left = units.filter((u) => isAir(u) && u.side !== 'neutral' && u.seen);
  const found: T[][] = [];
  while (left.length) {
    const group = [left.shift()!];
    for (let i = 0; i < group.length; i++)
      for (let j = left.length - 1; j >= 0; j--)
        if (left[j].side === group[i].side && Math.hypot(left[j].x - group[i].x, left[j].z - group[i].z) <= 3 * NM) group.push(...left.splice(j, 1));
    if (group.length >= least) found.push(group.sort((a, b) => a.id - b.id));
  }
  return found;
}

/** Screen pixels a symbol is thrown off while jammed, as UnitMapIcon.JammingDistortion does: up to 10, new each update. */
export function scatter(id: number, time: number, jam: number) {
  if (jam <= 0) return { x: 0, y: 0 };
  const random = (salt: number) => {
    const n = Math.sin(id * 12.9898 + time * 78.233 + salt) * 43758.5453;
    return n - Math.floor(n);
  };
  const far = Math.min(jam, 4) * 2.5 * random(1);
  const turn = 2 * Math.PI * random(2);
  return { x: far * Math.cos(turn), y: far * Math.sin(turn) };
}

/** Where a data block of a symbol sits: 0 upper right, 1 lower right, 2 lower left, 3 upper left. */
export function blockAt(x: number, y: number, corner: number, { w, h }: { w: number; h: number }) {
  return { x: corner < 2 ? x + 12 : x - 12 - w, y: corner === 1 || corner === 2 ? y + 4 : y - 4 - h, w, h };
}

/** A corner for every block: the last one while it covers nothing placed before, else the first that is free. */
export function place(items: { id: number; x: number; y: number }[], previous: Map<number, number>, size: { w: number; h: number }): Map<number, number> {
  const taken = items.map(({ x, y }) => ({ x: x - 8, y: y - 8, w: 16, h: 16 }));
  const corners = new Map<number, number>();
  for (const { id, x, y } of items) {
    const last = previous.get(id);
    const free = (corner: number) => {
      const a = blockAt(x, y, corner, size);
      return !taken.some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h);
    };
    const corner = [...(last === undefined ? [] : [last]), 0, 1, 2, 3].find(free) ?? last ?? 0;
    corners.set(id, corner);
    taken.push(blockAt(x, y, corner, size));
  }
  return corners;
}

/** The range is the distance from the centre of the scope to its nearer edge, between these. */
export const reach = (range: number) => Math.min(120, Math.max(1, range));

/** The view after two fingers went from `from` to `to` (pixels on the scope): the ground between them stays between them. */
export function pinch<V extends Point & { range: number }>(view: V, from: Fingers, to: Fingers, { w, h }: { w: number; h: number }): V {
  const apart = ([a, b]: Fingers) => Math.hypot(a.x - b.x, a.y - b.y) || 1;
  const between = ([a, b]: Fingers) => ({ x: (a.x + b.x) / 2 - w / 2, y: (a.y + b.y) / 2 - h / 2 });
  const range = reach((view.range * apart(from)) / apart(to));
  const mpp = (r: number) => (r * NM) / (Math.min(w, h) / 2);
  const [was, is] = [between(from), between(to)];
  return { ...view, range, x: view.x + was.x * mpp(view.range) - is.x * mpp(range), z: view.z - was.y * mpp(view.range) + is.y * mpp(range) };
}
export type Fingers = readonly [{ x: number; y: number }, { x: number; y: number }];

export const altitude = (metres: number, metric: boolean) => (metric ? `${Math.round(metres)} m` : String(Math.max(0, Math.round((metres * 3.28084) / 100))).padStart(3, '0'));
export const speed = (ms: number, metric: boolean) => (metric ? `${Math.round(ms * 3.6)}` : `${Math.round(ms * 1.94384)}`);
export const distance = (miles: number, metric: boolean) => (metric ? `${(miles * 1.852).toFixed(1)} km` : `${miles.toFixed(1)} nm`);
export const degrees = (value: number) => String(Math.round(value) % 360 || 360).padStart(3, '0');
