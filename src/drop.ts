// The loadmaster's calls for an air drop of the flight plan mod. No DOM, so node tests it.

/** What the flight plan mod tells about the drop being flown; release is in mission time. */
export type DropCue = { point: string; cargo: string; items: number; dropped: number; release: number; door: boolean; doorLead: number; offTrack: boolean; targets: boolean; done: boolean };

export type DropMemory = { point: string; said: Set<string> };
export const newDropMemory = (): DropMemory => ({ point: '', said: new Set() });

const ONE = (point: string) => `One minute, ${point}.`;
const RAMP = 'Open the ramp.';
const TEN = 'Ten seconds.';
const GREEN = 'Green light!';
const NO = 'No drop, no drop.';
const CLEAR = 'Load clear.';

/** Made ahead of the run, as the release can not wait for the voice. */
export const dropTexts = (point: string) => [ONE(point), RAMP, TEN, GREEN, NO, CLEAR];

/** The line due at this moment, each once per pass. A line whose moment is over is left unsaid. */
export function dropLine(memory: DropMemory, cue: DropCue, now: number): string | undefined {
  const left = cue.release - now;
  // Another point, or back ahead of the release after its moment: a new pass.
  if (cue.point !== memory.point || (memory.said.has('go') && left > 10)) memory.said = new Set();
  memory.point = cue.point;
  const once = (key: string, text: string) => (memory.said.has(key) ? undefined : (memory.said.add(key), text));
  if (cue.done) return once('clear', CLEAR);
  if (cue.targets && !memory.said.has('targets')) return once('targets', 'Deselect your targets.');
  if (left < -2) return;
  if (left <= 0.3) return once('go', cue.door && !cue.offTrack ? GREEN : NO);
  if (left <= 10 && left > 7) return once('ten', TEN);
  if (!cue.door && left <= cue.doorLead && left > 3) return once('ramp', RAMP);
  if (left <= 60 && left > 45) return once('one', ONE(cue.point));
}
