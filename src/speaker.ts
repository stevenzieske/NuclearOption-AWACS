// The order the calls are spoken in. No DOM, so node tests it.
import { PRIORITY, type Call } from './calls.ts';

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
        if (!queue.some((q) => q.kind === call.kind && q.step === call.step && q.ids.join() === call.ids.join())) queue.push(call);
      }
      queue.sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind]);
      if (current && queue.length && PRIORITY[queue[0].kind] <= PRIORITY.threat && PRIORITY[queue[0].kind] < PRIORITY[current.call.kind]) {
        // What was cut off is said afterwards; it is dropped then if no longer true.
        const cut = current.call;
        stop();
        // Ahead of its equals, so an answer is not said before what it answers.
        queue.unshift(cut);
        queue.sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind]);
      }
      next();
    },
    /** Cuts off the call being spoken if it matches, without saying it again. */
    cut(which: (call: Call) => boolean) {
      if (!current || !which(current.call)) return;
      stop();
      next();
    },
    clear() {
      queue = [];
      stop();
    },
  };
}
