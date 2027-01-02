// The loadmaster's calls for an air drop of the flight plan mod. No DOM, so node tests it.

/** What the flight plan mod tells about the drop being flown; release is in mission time. With auto it opens the door and drops by itself, unless cancel says why not. */
export type DropCue = { point: string; cargo: string; items: number; dropped: number; release: number; door: boolean; doorLead: number; offTrack: boolean; targets: boolean; done: boolean; run?: number; auto?: boolean; cancel?: string | null;
  /** What there is to say after a drop, for a few seconds: the ramp is closed, or where the load came down. Way is on, short, long, left, right or reach, miss in metres. */
  note?: { number: number; what: string; way?: string | null; miss?: number } };

export type DropMemory = { point: string; run?: number; /** Items out when the run began: a later run at the same point drops the rest. */ before: number; said: Set<string>; /** Items called away, and the last note told. */ away: number; note?: number };
export const newDropMemory = (): DropMemory => ({ point: '', before: 0, said: new Set(), away: 0 });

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

const CLOSED = 'Ramp closed.';
const ON_TARGET = 'Load down, on target.';
const REACH = "Load down, out of the ship's reach.";
const AWAY = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'].map((count) => `${count} away.`);

/** Not urgent: it is said after the line that is being spoken, where any other cuts that off. */
export const waits = (text: string) => AWAY.includes(text) || text === CLOSED || text.startsWith('Load down');

/** Made ahead of the run, as the release can not wait for the voice. How far off a load came down is made when it is known. */
export const dropTexts = (point: string, items: number) => [ONE(point), RAMP, RAMP_AUTO, TEN, GREEN, DROPPING, NO, CLEAR, ...[15, 20, 25, 30, 35, 40, 45].map(LATE), CLOSED, ON_TARGET, REACH, ...AWAY.slice(0, Math.max(0, items - 2))];

/** The line due at this moment: of the run, or else what there is to say after a drop. */
export function dropLine(memory: DropMemory, cue: DropCue, now: number, metric = false): string | undefined {
  const due = runLine(memory, cue, now);
  if (due || !cue.note || cue.note.number === memory.note) return due;
  memory.note = cue.note.number;
  return noteLine(cue.note, metric);
}

function noteLine({ what, way, miss = 0 }: NonNullable<DropCue['note']>, metric: boolean): string | undefined {
  if (what === 'closed') return CLOSED;
  if (what !== 'down') return;
  if (way === 'on') return ON_TARGET;
  if (way === 'reach') return REACH;
  if (!way || !['short', 'long', 'left', 'right'].includes(way)) return;
  const step = metric ? 50 : 100;
  return `Load down, ${Math.max(1, Math.round((metric ? miss : miss * 3.28084) / step)) * step} ${metric ? 'metres' : 'feet'} ${way}.`;
}

/** Each line once per pass. One whose moment is over is left unsaid. */
function runLine(memory: DropMemory, cue: DropCue, now: number): string | undefined {
  const left = cue.release - now;
  // Another point, or back ahead of the release after its moment: a new pass.
  if (cue.point !== memory.point || (memory.said.has('go') && left > 10)) {
    memory.said = new Set();
    memory.before = memory.away = cue.dropped;
  }
  memory.point = cue.point;
  // The flight plan mod sends a cue only during a run and counts them: a rejoined one says again what is due.
  if (cue.run !== memory.run) {
    for (const key of ['one', 'ramp', 'ten', 'go', 'clear', 'cancel']) memory.said.delete(key);
    memory.before = cue.dropped;
    memory.away = 0;
  }
  // A new load at the same point.
  if (cue.dropped < memory.away) memory.away = 0;
  memory.run = cue.run;
  const once = (key: string, text: string) => (memory.said.has(key) ? undefined : (memory.said.add(key), text));
  if (cue.done) return once('clear', CLEAR);
  if (cue.cancel) return once('cancel', `Drop cancelled, ${cue.cancel}.`);
  memory.said.delete('cancel');
  if (cue.targets && !memory.said.has('targets')) return once('targets', 'Deselect your targets.');
  // Only once something is out: until then it can still be cancelled.
  if (cue.auto && cue.dropped > memory.before && !memory.said.has('go')) return once('go', DROPPING);
  // The last one is "load clear".
  if (cue.dropped > memory.before + 1 && cue.dropped < cue.items && cue.dropped > memory.away) {
    memory.away = cue.dropped;
    return AWAY[cue.dropped - 2];
  }
  if (cue.auto && left <= 0.3) return;
  if (left < -2) return;
  if (left <= 0.3) return once('go', cue.door && !cue.offTrack ? GREEN : NO);
  // A later call ends the chance for an earlier one.
  if (left <= 10 && left > 7) return memory.said.add('one'), once('ten', TEN);
  // The automatic ramp call is done before "Ten seconds"; yours is the moment to open it.
  const rampAt = cue.auto ? cue.doorLead + 4 : cue.doorLead;
  if (!cue.door && left <= rampAt && left > 3) return memory.said.add('one'), once('ramp', cue.auto ? RAMP_AUTO : RAMP);
  if (left <= 60 && left > 45) return once('one', ONE(cue.point));
  // Without runs (an older flight plan mod) the release time sweeps through here mid-turn.
  if (cue.run !== undefined && left <= 45 && left > 13 && (cue.door || left > rampAt + 3)) return once('one', LATE(Math.floor((left + 2.5) / 5) * 5));
}
