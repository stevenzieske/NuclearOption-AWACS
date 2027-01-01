// How a call sounds in the headset: the radio effect and the background sounds, all made here.

/** A colleague in the cabin, as chatter() in room.ts placed them. */
export type Colleague = { buffer: AudioBuffer; at: number; from: number; seat: { rate: number; gain: number; lowpass: number } };
/** The colleagues heard during a transmission of so many seconds. */
export type Room = (seconds: number) => Colleague[];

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
 * `room` has the other controllers, heard muffled through the controller's open microphone.
 */
export function transmit(ctx: BaseAudioContext, voice: AudioBuffer, room: Room | null, levels: Levels, signal: AbortSignal): Promise<void> {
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
  if (levels.chatter && room)
    for (const { buffer, seat, at: late, from } of room(end - at)) {
      const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: seat.rate });
      chain(source, filter('highpass', 300), filter('lowpass', seat.lowpass), new GainNode(ctx, { gain: levels.chatter * 0.0032 * seat.gain }));
      source.start(at + late, from);
      source.stop(end);
      sources.push(source);
    }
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

/** A transmission as a 16-bit WAV in base64, radio effects and volume included, for someone else to play later. */
export async function record(voice: AudioBuffer, room: Room | null, levels: Levels): Promise<string> {
  const ctx = new OfflineAudioContext(1, Math.ceil((voice.duration + 0.5) * voice.sampleRate), voice.sampleRate);
  void transmit(ctx, voice, room, levels, new AbortController().signal);
  const samples = (await ctx.startRendering()).getChannelData(0);
  const wav = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  wav.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  // PCM, one channel.
  [16, 0x10001, ctx.sampleRate, ctx.sampleRate * 2, 0x100002].forEach((n, i) => wav.setUint32(16 + i * 4, n, true));
  text(36, 'data');
  wav.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => wav.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  let binary = '';
  for (const byte of new Uint8Array(wav.buffer)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
