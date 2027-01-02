// The order the calls are spoken in. No DOM, so node tests it.
import { PRIORITY, rank, type Call } from './calls.ts';

/** Asks again each second while nothing answers, for a minute. An answer of any kind ends it, as does the signal. */
export async function retry<T>(ask: () => Promise<T>, signal: AbortSignal, tries = 60, wait = 1000): Promise<T> {
  for (;;) {
    try {
      return await ask();
    } catch (problem) {
      if (signal.aborted || --tries <= 0) throw problem;
      await new Promise((done) => setTimeout(done, wait));
    }
  }
}

/** What the controller does now: comes on with the voice and the game, leaves with the mission; 'off' is without a word, the game being gone. */
export function duty({ on, there, station, was, mission }: { on: boolean; there: boolean; station: boolean; was: number; mission: number }): 'sunrise' | 'sunset' | 'off' | null {
  if (!there) return station ? 'off' : null;
  if (!on) return null;
  if (was && !mission) return station ? 'sunset' : null;
  return station ? null : 'sunrise';
}

/**
 * Speaks one call at a time, most urgent first. A missile or threat cuts off anything less urgent.
 * `speak` asks for the words only when it is the call's turn, and stops when the signal says so.
 */
export function speaker(speak: (call: Call, signal: AbortSignal) => Promise<void>) {
  let queue: Call[] = [];
  let current: { call: Call; abort: AbortController } | null = null;
  const next = () => {
    if (current) return;
    const call = queue.shift();
    if (!call) return;
    const mine = (current = { call, abort: new AbortController() });
    void speak(call, mine.abort.signal)
      .catch(() => {})
      .finally(() => {
        if (current !== mine) return;
        current = null;
        next();
      });
  };
  const stop = () => {
    current?.abort.abort();
    current = null;
  };
  return {
    add(calls: Call[]) {
      for (const call of calls) {
        // What you asked for stands for the same thing still waiting.
        if (call.step === 'asked') queue = queue.filter((q) => q.kind !== call.kind || q.step === 'asked');
        if (!queue.some((q) => q.kind === call.kind && q.step === call.step && q.ids.join() === call.ids.join())) queue.push(call);
      }
      queue.sort((a, b) => rank(a) - rank(b));
      // The check-in and handoff only jump the queue: nothing is cut off for them.
      const urgent = queue.length && queue[0].step !== 'up' && queue[0].step !== 'handoff' && rank(queue[0]) <= PRIORITY.threat;
      if (current && urgent && rank(queue[0]) < rank(current.call)) {
        // What was cut off is said afterwards; it is dropped then if no longer true.
        const cut = current.call;
        stop();
        // Ahead of its equals, so an answer is not said before what it answers.
        queue.unshift(cut);
        queue.sort((a, b) => rank(a) - rank(b));
      }
      next();
    },
    /** Cuts off the call being spoken if it matches. Only an answer you asked for is said again. */
    cut(which: (call: Call) => boolean) {
      if (!current || !which(current.call)) return;
      if (current.call.step === 'asked') queue.unshift(current.call);
      stop();
      next();
    },
    clear() {
      queue = [];
      stop();
    },
  };
}
