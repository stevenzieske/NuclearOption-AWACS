// APP-6 frames and icons, taken from SeaPower-Calculator. The frame's shape gives the side and whether it flies.
import { isAir, type Kind, type Side } from './scope.ts';

const AIR: Record<Side, string> = { own: 'M-9 8V0C-9 -13 9 -13 9 0V8', hostile: 'M-9 8V-2L0 -12L9 -2V8', neutral: 'M-9 8V-9H9V8' };

export function framePath(side: Side, kind: Kind): string {
  if (isAir({ kind }) || kind === 'missile') return AIR[side];
  if (side === 'hostile') return 'M0 -11L11 0L0 11L-11 0Z';
  if (side === 'neutral') return 'M-9 -9H9V9H-9Z';
  return kind === 'ship' ? 'M-10 0a10 10 0 1 0 20 0a10 10 0 1 0 -20 0Z' : 'M-11 -8H11V8H-11Z';
}

export const ICONS: Record<Kind, string> = {
  air: 'M0 0C-2 -4 -7 -4 -7 0S-2 4 0 0C2 -4 7 -4 7 0S2 4 0 0Z',
  heli: 'M-6 -3L6 3V-3L-6 3Z',
  missile: 'M0 -7L2 -4V2L4 5H-4L-2 2V-4Z',
  ship: 'M-6 0H6L4 4H-4ZM0 0V-5',
  vehicle: '',
  building: 'M-4 4V-2L0 -5L4 -2V4Z',
  other: '',
};
