// The AWACS wheel in the game: what it asks of this page, and what the page reports back so it can show it.
import type { Ask } from './calls.ts';
import { PORT } from './link.ts';

/** This page, so that a second scope does not act on what was meant for the one the wheel shows. */
export const PAGE = Math.random().toString(36).slice(2);

/** set: the name of a setting; kind: the calls it is about. The one who acts on it checks the value. */
export type Command = { page: string; set: string; value: unknown; kind?: unknown };

export function readRequest(data: unknown): Ask | Command | null {
  if (data === 'bogey' || data === 'declare' || data === 'picture' || data === 'home' || data === 'again') return data;
  const command = data as Command | null;
  return typeof command === 'object' && command?.page === PAGE && typeof command.set === 'string' ? command : null;
}

/** Tells the mod what stands here now. A mod without the wheel refuses it, which does no harm. */
export function report(token: string, part: object) {
  void fetch(`http://127.0.0.1:${PORT}/${encodeURIComponent(token)}`, { method: 'POST', body: JSON.stringify({ page: PAGE, ...part }) }).catch(() => {});
}
