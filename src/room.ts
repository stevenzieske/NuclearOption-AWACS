// The other controllers in the AWACS cabin: what they say, who they are, and when. No DOM, so node tests it.
// Made up and unintelligible at their level, and nothing about the enemy: the room tells you nothing (PLAN.md, "Visibility rule").

/** Line i is always said by seat i % SEATS.length, so each is made once. */
export const LINES = [
  'Colt one one, radar contact, proceed on course.',
  'Dodge two one, say state.',
  'Texaco is on station, angels two two.',
  'Uzi, cleared to the tanker, report visual.',
  'Enfield three one, copy, angels one five.',
  'Springfield, push to tower frequency.',
  'Copy all, Chevy. Check in when established.',
  'Pontiac one two, radio check, how do you read?',
  'Loud and clear, Ford.',
  'Hawg one one, you are cleared off station.',
  'Arco, say offload remaining.',
  'Twelve thousand pounds available, Arco.',
  'Colt, squawk three two one four.',
  'Negative contact, say again your altitude.',
  'Dodge, climb and maintain angels two eight.',
  'Roger, angels two eight, Dodge.',
  'Sting two, confirm mode four.',
  'Supervisor, link sixteen is back up.',
  'Radar two, go to long range.',
  'Copy, switching to backup radio.',
  'Enfield, your tanker is zero three zero for forty.',
  'Uzi one one, playtime two zero minutes.',
  'Wilco, Springfield.',
  'Chevy flight, cleared direct home plate.',
  'Weather at home plate, ceiling four thousand, visibility good.',
  'Boar one one, as fragged, proceed to station.',
  'Standby, Pontiac, I have two calling.',
  'Go ahead, Hawg.',
  'Ford one one, relief is ten minutes out.',
  'Tanker track is clear, Texaco, turn at your discretion.',
  'Mission commander, second wave is airborne.',
  'Timberwolf, say fuel state and souls on board.',
  'Four point two, two souls, Timberwolf.',
  'Sting, contact approach, good day.',
  'Check, check. Net two is scratchy.',
  'I read you three by five, try another channel.',
  'Colt two one, identified, ten miles north of the field.',
  'Dodge, report leaving angels one zero.',
  'Arco will be late, push the next receiver back.',
  'Copy that, I will pass it on.',
  'Boar, hold present position, expect further clearance.',
  'Lobo one one, authenticate alpha kilo.',
  'Lobo authenticates, response is tango.',
  'Who has the Chevy flight? I have them.',
  'Handing Enfield over to you now.',
  'Got them, thanks. Enfield, radar contact.',
  'Uzi, say intentions after the tanker.',
  'Back to station, angels two zero, Uzi.',
];

/** Near to far: pace (and with it pitch), level and how much of the high end gets across the cabin. */
export const SEATS = [
  { voice: 'anna', rate: 1.04, gain: 1, lowpass: 1600 },
  { voice: 'charles', rate: 0.96, gain: 0.85, lowpass: 1400 },
  { voice: 'vera', rate: 1.09, gain: 0.7, lowpass: 1200 },
  { voice: 'paul', rate: 0.92, gain: 0.55, lowpass: 1000 },
  { voice: 'jane', rate: 1, gain: 0.42, lowpass: 900 },
  { voice: 'stuart_bell', rate: 1.13, gain: 0.32, lowpass: 750 },
];
export type Seat = (typeof SEATS)[number];

/** Whether a line has a word of one of your callsigns in it: that one the room does not say. */
export const mentions = (line: string, callsigns: string[]) => {
  const words = new Set(line.toLowerCase().match(/[a-z]+/g));
  // The figures of a callsign are no giveaway: "one one" is in half of all calls.
  return callsigns.some((sign) => words.has(sign.trim().split(/\s+/)[0].toLowerCase()));
};

/** at: seconds after the key is pressed; from: seconds into the clip, for someone already talking then. */
export type Heard = { line: number; seat: Seat; at: number; from: number };

/** Below this the same few lines would come round again and again. */
const FEW = 6;

/**
 * Who says what during one transmission. length: seconds of a line, undefined while it is not ready.
 * recent holds the lines last said, over transmissions, and is kept up to date here.
 */
export function chatter(seconds: number, length: (line: number) => number | undefined, recent: number[], random = Math.random): Heard[] {
  const ready = [...LINES.keys()].filter((line) => length(line) !== undefined);
  if (ready.length < FEW) return [];
  const free = new Map<Seat, number>();
  const heard: Heard[] = [];
  // The next one starts irregularly: mostly into the one before, now and then after a pause.
  for (let at = 0; at < seconds; at += random() < 0.15 ? 2 + random() * 2 : 0.4 + random() * 1.6) {
    const open = ready.filter((line) => !recent.includes(line) && (free.get(SEATS[line % SEATS.length]) ?? 0) <= at);
    if (!open.length) continue;
    const line = open[Math.floor(random() * open.length)];
    const seat = SEATS[line % SEATS.length];
    const from = heard.length ? 0 : random() * length(line)! * 0.6;
    heard.push({ line, seat, at, from });
    free.set(seat, at + (length(line)! - from) / seat.rate);
    recent.push(line);
    while (recent.length > ready.length / 2) recent.shift();
  }
  return heard;
}
