// How a call sounds in the headset: the radio effect and the background sounds, all made here.

export const SOUNDS = [
  ['hiss', 'Radio static', 30],
  ['cabin', 'Cabin noise', 35],
  ['chatter', 'Crew chatter', 25],
  ['click', 'Squelch clicks', 50],
] as const;
export type Sound = (typeof SOUNDS)[number][0];
/** 0 to 100 each. */
export type Levels = Record<Sound, number> & { volume: number };
export const LEVELS: Levels = { volume: 80, ...(Object.fromEntries(SOUNDS.map(([key, , start]) => [key, start])) as Record<Sound, number>) };

function noise(ctx: BaseAudioContext, seconds: number, rumble = false) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    data[i] = rumble ? (last = (last + 0.02 * white) / 1.02) * 3.5 : white;
  }
  return buffer;
}

/**
 * Plays one transmission and resolves when the call is over, or the signal stops it.
 * `other` is an earlier call, heard muffled as a colleague talking behind the controller.
 */
export function transmit(ctx: AudioContext, voice: AudioBuffer, other: AudioBuffer | null, levels: Levels, signal: AbortSignal): Promise<void> {
  const master = new GainNode(ctx, { gain: levels.volume / 100 });
  master.connect(ctx.destination);
  const at = ctx.currentTime + 0.02;
  const from = at + 0.15;
  const end = from + voice.duration + 0.25;
  const filter = (type: BiquadFilterType, frequency: number, Q = 0.9) => new BiquadFilterNode(ctx, { type, frequency, Q });
  const chain = (source: AudioNode, ...nodes: AudioNode[]) => void nodes.reduce((a, b) => (a.connect(b), b), source).connect(master);
  const sources: AudioScheduledSourceNode[] = [];
  const add = (source: AudioScheduledSourceNode, gain: number, start: number, stop: number, ...filters: AudioNode[]) => {
    chain(source, ...filters, new GainNode(ctx, { gain }));
    source.start(start);
    source.stop(stop);
    sources.push(source);
  };
  const loop = (buffer: AudioBuffer) => new AudioBufferSourceNode(ctx, { buffer, loop: true });

  const call = new AudioBufferSourceNode(ctx, { buffer: voice });
  // The voice band only, squeezed hard.
  chain(call, filter('highpass', 400), filter('lowpass', 2800), new DynamicsCompressorNode(ctx, { threshold: -30, ratio: 12, attack: 0.003, release: 0.15 }), new GainNode(ctx, { gain: 1.3 }));
  call.start(from);
  sources.push(call);
  if (levels.hiss) add(loop(noise(ctx, 2)), levels.hiss * 0.0012, at, end, filter('bandpass', 1800, 0.6));
  if (levels.cabin) {
    add(loop(noise(ctx, 3, true)), levels.cabin * 0.0035, at, end, filter('lowpass', 500));
    // Aircraft run on 400 Hz power, and it can be heard.
    add(new OscillatorNode(ctx, { frequency: 400 }), levels.cabin * 0.00008, at, end);
  }
  if (levels.chatter && other) add(loop(other), levels.chatter * 0.0025, at, end, filter('highpass', 300), filter('lowpass', 1100));
  if (levels.click) for (const when of [at + 0.08, end - 0.12]) add(new AudioBufferSourceNode(ctx, { buffer: noise(ctx, 0.06) }), levels.click * 0.005, when, when + 0.06, filter('highpass', 400), filter('lowpass', 2800));

  return new Promise((resolve) => {
    const finish = () => {
      for (const source of sources) source.stop();
      master.disconnect();
      resolve();
    };
    if (signal.aborted) return finish();
    signal.addEventListener('abort', finish, { once: true });
    call.onended = () => setTimeout(finish, 300);
  });
}
