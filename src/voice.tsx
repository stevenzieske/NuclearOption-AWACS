import { useEffect, useRef, useState } from 'preact/hooks';
import { newMemory, say, watch, type Call, type Setup } from './calls.ts';
import { LEVELS, SOUNDS, transmit, type Levels } from './radio.ts';
import type { Picture } from './scope.ts';
import { speaker } from './speaker.ts';
import { useStored } from './stored.ts';

const PORT = 42681;
const VOICES = [
  ['mary', 'Female: Mary'],
  ['eve', 'Female: Eve'],
  ['michael', 'Male: Michael'],
  ['george', 'Male: George'],
];

/** The controller: its settings, the request buttons, and the calls it makes on its own. */
/** feed changes when the scope is cleared for another source: a recording, or live again. */
export function Voice({ picture, feed, bullseye, hooked, token }: { picture: Picture; feed: number; bullseye: Setup['bullseye']; hooked: number | null; token: string }) {
  const [on, setOn] = useState(false);
  const [voice, setVoice] = useStored('awacs.voice', 'mary');
  const [you, setYou] = useStored('awacs.you', 'Viper one one');
  const [us, setUs] = useStored('awacs.us', 'Magic');
  const [levels, setLevels] = useStored<Levels>('awacs.levels', LEVELS);
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  const memory = useRef(newMemory());
  const audio = useRef<AudioContext | null>(null);
  const last = useRef<AudioBuffer | null>(null);
  // What the queue reads when a call's turn comes, which may be after this render.
  const now = useRef({ picture, setup: { you, us, bullseye }, voice, token, levels });
  now.current = { picture, setup: { you, us, bullseye }, voice, token, levels };

  const queue = useRef<ReturnType<typeof speaker> | null>(null);
  queue.current ??= speaker(async (call, signal) => {
    if (!audio.current) return;
    try {
      let text: string, buffer: AudioBuffer, levels: Levels;
      for (;;) {
        const { picture, setup, voice, token } = now.current;
        const words = say(call, picture, setup);
        if (!words) return;
        // Text/plain, so the browser asks without a preflight.
        const reply = await fetch(`http://127.0.0.1:${PORT}/${token}`, { method: 'POST', body: JSON.stringify({ text: words, voice, kind: call.kind }), signal });
        if (!reply.ok) throw new Error(String(reply.status));
        buffer = await audio.current.decodeAudioData(await reply.arrayBuffer());
        if (signal.aborted) return;
        // Jammed while the voice was being made: the words may tell what the scope no longer does, so make them again.
        if (picture.jam > 0 || now.current.picture.jam === 0 || call.kind === 'declare') {
          text = words;
          levels = now.current.levels;
          break;
        }
      }
      setProblem('');
      setSaid(text);
      const other = last.current;
      last.current = buffer;
      await transmit(audio.current, buffer, other, levels, signal);
    } catch {
      if (!signal.aborted) setProblem('No voice: is the voice service running?');
    }
  });

  // Another feed, or no mission, starts the story over.
  useEffect(() => {
    memory.current = newMemory();
    queue.current!.clear();
  }, [feed, picture.mission]);
  useEffect(() => {
    if (on && picture.mission) queue.current!.add(watch(memory.current, picture, { you, us, bullseye }));
  }, [picture, on]);
  // Positions stop being told the moment the jamming starts.
  const jammed = picture.jam > 0;
  useEffect(() => {
    if (jammed) queue.current!.cut((call) => call.kind !== 'declare' && call.kind !== 'missile');
  }, [jammed]);
  useEffect(() => () => queue.current!.clear(), []);

  const toggle = () => {
    // Browsers only allow sound after a click, so the voice starts with one.
    audio.current ??= new AudioContext();
    void audio.current.resume();
    memory.current = newMemory();
    queue.current!.clear();
    setProblem('');
    setOn(!on);
  };
  const ask = (call: Call) => queue.current!.add([call]);

  return (
    <section class="card voice">
      <h2 class="panel-title">Controller</h2>
      <button class="btn btn-sm btn-primary btn-block" aria-pressed={on} disabled={!token} onClick={toggle}>
        {on ? 'Stop voice' : 'Start voice'}
      </button>
      <div class="row requests">
        <button class="btn btn-sm btn-outline" disabled={!on || !picture.mission} onClick={() => ask({ kind: 'picture', ids: [] })}>
          Picture
        </button>
        <button class="btn btn-sm btn-outline" disabled={!on || picture.me === null} onClick={() => ask({ kind: 'bogey', ids: [] })}>
          Bogey dope
        </button>
        <button class="btn btn-sm btn-outline" disabled={!on || hooked === null} onClick={() => hooked !== null && ask({ kind: 'declare', ids: [hooked] })}>
          Declare
        </button>
      </div>
      <p class="field-hint said" aria-live="polite">
        {problem || said || 'Nothing said yet.'}
      </p>
      <label class="field">
        <span class="field-label">Voice</span>
        <select class="input" value={voice} onChange={(e) => setVoice(e.currentTarget.value)}>
          {VOICES.map(([value, label]) => (
            <option value={value}>{label}</option>
          ))}
        </select>
      </label>
      <label class="field">
        <span class="field-label">Your callsign</span>
        <input class="input" value={you} maxLength={30} onChange={(e) => setYou(e.currentTarget.value.trim() || 'Viper one one')} />
      </label>
      <label class="field">
        <span class="field-label">AWACS callsign</span>
        <input class="input" value={us} maxLength={30} onChange={(e) => setUs(e.currentTarget.value.trim() || 'Magic')} />
      </label>
      {[['volume', 'Volume'] as const, ...SOUNDS].map(([key, label]) => (
        <label class="field">
          <span class="field-label">{label}</span>
          <input type="range" min="0" max="100" value={levels[key]} onInput={(e) => setLevels({ ...levels, [key]: Number(e.currentTarget.value) })} />
        </label>
      ))}
    </section>
  );
}
