// The loadmaster's calls for an air drop of the flight plan mod. No DOM, so node tests it.

/** What the flight plan mod tells about the drop being flown; release is in mission time. With auto it opens the door and drops by itself, unless cancel says why not. */
export type DropCue = { point: string; cargo: string; items: number; dropped: number; release: number; door: boolean; doorLead: number; offTrack: boolean; targets: boolean; done: boolean; run?: number; auto?: boolean; cancel?: string | null };

export type DropMemory = { point: string; run?: number; /** Items out when the run began: a later run at the same point drops the rest. */ before: number; said: Set<string> };
export const newDropMemory = (): DropMemory => ({ point: '', before: 0, said: new Set() });

const ONE = (point: string) => `One minute, ${point}.`;
const RAMP = 'Open the ramp.';
const RAMP_AUTO = 'Ramp opening.';
const TEN = 'Ten seconds.';
const GREEN = 'Green light!';
const DROPPING = 'Dropping, hold it steady.';
const NO = 'No drop, no drop.';
const CLEAR = 'Load clear.';
/** For a run joined after the minute: 15 to 45, in fives. */
const LATE = (seconds: number) => `${seconds} seconds.`;

/** Made ahead of the run, as the release can not wait for the voice. */
export const dropTexts = (point: string) => [ONE(point), RAMP, RAMP_AUTO, TEN, GREEN, DROPPING, NO, CLEAR, ...[15, 20, 25, 30, 35, 40, 45].map(LATE)];

/** The line due at this moment, each once per pass. A line whose moment is over is left unsaid. */
export function dropLine(memory: DropMemory, cue: DropCue, now: number): string | undefined {
  const left = cue.release - now;
  // Another point, or back ahead of the release after its moment: a new pass.
  if (cue.point !== memory.point || (memory.said.has('go') && left > 10)) memory.said = new Set();
  memory.point = cue.point;
  // The flight plan mod sends a cue only during a run and counts them: a rejoined one says again what is due.
  if (cue.run !== memory.run) {
    for (const key of ['one', 'ramp', 'ten', 'go', 'clear', 'cancel']) memory.said.delete(key);
    memory.before = cue.dropped;
  }
  memory.run = cue.run;
  const once = (key: string, text: string) => (memory.said.has(key) ? undefined : (memory.said.add(key), text));
  if (cue.done) return once('clear', CLEAR);
  if (cue.cancel) return once('cancel', `Drop cancelled, ${cue.cancel}.`);
  memory.said.delete('cancel');
  if (cue.targets && !memory.said.has('targets')) return once('targets', 'Deselect your targets.');
  // Only once something is out: until then it can still be cancelled.
  if (cue.auto && left <= 0.3) return cue.dropped > memory.before ? once('go', DROPPING) : undefined;
  if (left < -2) return;
  if (left <= 0.3) return once('go', cue.door && !cue.offTrack ? GREEN : NO);
  // A later call ends the chance for an earlier one.
  if (left <= 10 && left > 7) return memory.said.add('one'), once('ten', TEN);
  if (!cue.door && left <= cue.doorLead && left > 3) return memory.said.add('one'), once('ramp', cue.auto ? RAMP_AUTO : RAMP);
  if (left <= 60 && left > 45) return once('one', ONE(cue.point));
  // Without runs (an older flight plan mod) the release time sweeps through here mid-turn.
  if (cue.run !== undefined && left <= 45 && left > 13 && (cue.door || left > cue.doorLead + 3)) return once('one', LATE(Math.floor((left + 2.5) / 5) * 5));
}
