import type { Ask } from './calls.ts';
import { readRequest, type Command } from './remote.ts';
import type { MapPicture, Point, Snapshot } from './scope.ts';

export type Event = { at: number; e: 'map'; d: MapPicture | null } | { at: number; e: 'state'; d: Snapshot | null };

export const PORT = 42680;

/** A recording is a file of the user's choice: never let it make the page load something from elsewhere. */
export const safeMap = (map: MapPicture | null) => (map?.image.startsWith('data:image/') ? map : null);

export function parseRecording(text: string): Event[] {
  return text.split('\n').flatMap((line) => {
    try {
      const event = JSON.parse(line) as Event;
      return event.e === 'map' || event.e === 'state' ? [event] : [];
    } catch {
      return [];
    }
  });
}

/** Listens to the mod, or on a phone to the share service that passes its stream on; `open` says whether the
 * connection stands, and `gone` that it stayed down: the game was closed. Returns a function that closes it. */
export function connect(token: string, on: (event: Event) => void, open: (up: boolean) => void, base = `http://127.0.0.1:${PORT}/`, bullseye?: (eyes: Record<string, Point>) => void, request?: (what: Ask | Command) => void, settings?: (data: unknown) => void, gone?: () => void): () => void {
  let source: EventSource;
  let again: ReturnType<typeof setTimeout>;
  let missing: ReturnType<typeof setTimeout> | undefined;
  const start = () => {
    source = new EventSource(base + encodeURIComponent(token));
    for (const e of ['map', 'state'] as const)
      source.addEventListener(e, (message) => on({ at: Date.now(), e, d: JSON.parse((message as MessageEvent<string>).data) }));
    // Only the share service says this: the bullseye of each map, as set on the computer.
    if (bullseye) source.addEventListener('bullseye', (message) => bullseye(JSON.parse((message as MessageEvent<string>).data)));
    // A key or the wheel in the game. Never recorded: a replay asks nothing.
    if (request)
      source.addEventListener('ask', (message) => {
        const what = readRequest(JSON.parse((message as MessageEvent<string>).data));
        if (what) request(what);
      });
    // The controller's settings, which the mod owns. Never recorded either.
    if (settings) source.addEventListener('settings', (message) => settings(JSON.parse((message as MessageEvent<string>).data)));
    source.onopen = () => {
      clearTimeout(missing);
      missing = undefined;
      open(true);
    };
    source.onerror = () => {
      // Once per loss, and later than a browser tries again (Firefox: 5 s), so that a short drop forgets nothing.
      missing ??= setTimeout(() => gone?.(), 8000);
      open(false);
      // A browser may give up for good, when the game is not running yet: the page is often there first.
      if (source.readyState === EventSource.CLOSED) again = setTimeout(start, 2000);
    };
  };
  start();
  return () => {
    clearTimeout(again);
    clearTimeout(missing);
    source.close();
  };
}
