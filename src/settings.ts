// The controller's settings. The mod owns them and sends them as the "settings" event; the page keeps the last ones.
import type { Kind } from './calls.ts';
import { LEVELS, type Levels } from './radio.ts';

export const VOICES = ['mary', 'eve', 'michael', 'george'];
/** The calls that can be switched off. */
export const CALLS: Kind[] = ['missile', 'threat', 'merged', 'new', 'faded', 'picture', 'weapon', 'splash', 'sam', 'checkin', 'tower', 'bingo', 'winchester', 'mayday', 'mud', 'singer', 'drop', 'mine', 'sunrise', 'sunset'];
/** Those that can stand as text in the cockpit. */
const TEXTS: Kind[] = [...CALLS.filter((kind) => kind !== 'drop'), 'ground', 'tripwire', 'bogey', 'declare', 'home'];

export type Settings = {
  voice: string; you: string; us: string; varied: boolean; urgency: boolean; metric: boolean; levels: Levels; off: Kind[]; texts: Kind[];
  ground: boolean; tripwire: { on: boolean; miles: number }; every: { minutes: number; spread: number }; threat: number; merge: number; bingo: number;
};

const flag = (value: unknown) => typeof value === 'boolean';
const within = (value: unknown, min: number, max: number) => typeof value === 'number' && value >= min && value <= max;
const callsign = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 30 && !/\p{Cc}/u.test(value);
const part = (value: unknown, key: string) => (value as Record<string, unknown> | null | undefined)?.[key];

const VALID: Record<keyof Settings, (value: unknown) => boolean> = {
  voice: (value) => VOICES.includes(value as string),
  you: callsign,
  us: callsign,
  varied: flag,
  urgency: flag,
  metric: flag,
  ground: flag,
  levels: (value) => Object.keys(LEVELS).every((key) => within(part(value, key), 0, 100)),
  off: Array.isArray,
  texts: Array.isArray,
  tripwire: (value) => flag(part(value, 'on')) && within(part(value, 'miles'), 2, 200),
  every: (value) => within(part(value, 'minutes'), 1, 60) && within(part(value, 'spread'), 0, 60),
  threat: (value) => within(value, 2, 200),
  merge: (value) => within(value, 1, 20),
  bingo: (value) => within(value, 5, 90),
};

/** What of it is fit to use; a setting that is missing or wrong is left out, and the page keeps what it has. */
export function readSettings(data: unknown): Partial<Settings> {
  const good = Object.fromEntries((Object.keys(VALID) as (keyof Settings)[]).filter((key) => VALID[key](part(data, key))).map((key) => [key, part(data, key)])) as Partial<Settings>;
  if (good.off) good.off = good.off.filter((kind) => CALLS.includes(kind));
  if (good.texts) good.texts = good.texts.filter((kind) => TEXTS.includes(kind));
  return good;
}
