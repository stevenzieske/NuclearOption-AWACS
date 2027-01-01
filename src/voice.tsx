import { useEffect, useRef, useState } from 'preact/hooks';
import { ask, inCockpit, MERGE, newMemory, picker, say, THREAT, watch, written, type Ask, type Call, type Kind, type Setup } from './calls.ts';
import { LEVELS, record, SOUNDS, transmit, type Levels, type Room } from './radio.ts';
import { report, type Command } from './remote.ts';
import { chatter, LINES, mentions, SEATS } from './room.ts';
import { dropLine, dropTexts, newDropMemory } from './drop.ts';
import type { Picture } from './scope.ts';
import { speaker, retry } from './speaker.ts';
import { useStored } from './stored.ts';

const PORT = 42681;
// How long the game keeps showing a call after it has been said.
const TEXT_STAYS = 20_000;
const VOICES = [
  ['mary', 'Female: Mary'],
  ['eve', 'Female: Eve'],
  ['michael', 'Male: Michael'],
  ['george', 'Male: George'],
];
// Each with what it does, shown when the mouse rests on it.
const CALLS: [Kind, string, string][] = [
  ['missile', 'Missile', 'Warns you of a missile coming at you, with how it guides and where it comes from.'],
  ['threat', 'Threat', 'Warns you when a hostile group comes inside the threat distance and you are not yet engaging it.'],
  ['merged', 'Merged', 'Tells you that a hostile group is inside the merged distance: the fight is close in.'],
  ['new', 'New and pop-up group', 'Reports a hostile group when it appears. Within 20 nm it is a pop-up group.'],
  ['faded', 'Faded', 'Says where a hostile group was when contact with it is lost.'],
  ['picture', 'Picture', 'The overview of the hostile air groups, after your check-in and then regularly.'],
  ['weapon', 'Weapon release', 'The controller repeats what you fire, such as fox three or rifle.'],
  ['splash', 'Splash', 'Confirms that the target of your weapon went down.'],
  ['sam', 'SAM', 'Warns you when you come within reach of an air defence shown on your map.'],
  ['checkin', 'Check-in', 'The radio check when you spawn and the check-in once airborne. With it on, the controller tells you nothing before you checked in.'],
  ['tower', 'Tower and handoffs', 'Taxi, takeoff and landing calls at your airbases, and the handoffs to and from the controller.'],
  ['bingo', 'Bingo', 'You report that your fuel is down to the bingo level, and the controller answers.'],
  ['winchester', 'Winchester', 'You report that your last missile, bomb or rocket is gone.'],
  ['mayday', 'Mayday', 'Your mayday when you eject in the air, and the answer to it.'],
  ['mud', 'Mud', 'You report an enemy ground radar targeting you.'],
  ['singer', 'Singer', 'You report a radar-guided missile launched at you from the surface.'],
  ['drop', 'Loadmaster', 'Calls your air drop from the flight plan mod: one minute, open the ramp, ten seconds, green light.'],
  ['mine', 'My side of the radio', 'Speaks your own lines, such as the check-in and your reports. Without it you only hear the answers.'],
  ['sunrise', 'Sunrise', 'Said when the controller comes on station.'],
  ['sunset', 'Sunset', 'Said when the controller leaves: voice stopped, scope closed or mission over.'],
];

// Every call that can stand as text in the cockpit: those above, and the ones that have no switch of their own there.
const TEXTS: [Kind, string, string][] = [
  // The loadmaster speaks on the intercom, and the flight plan mod shows the drop itself.
  ...CALLS.filter(([kind]) => kind !== 'drop'),
  ['ground', 'Ground picture', 'The groups of hostile ground units.'],
  ['tripwire', 'Tripwire', 'The early warning at the tripwire distance.'],
  ['bogey', 'Bogey dope', 'The answer to your bogey dope.'],
  ['declare', 'Declare', 'Whose side a target is on.'],
  ['home', 'Vector home', 'The way to the nearest field you can land at.'],
];

const SOUND_HELP: Record<string, string> = {
  volume: 'How loud the radio is.',
  hiss: 'The hiss of an open radio channel under each call.',
  cabin: 'The drone of the AWACS cabin behind the controller.',
  chatter: 'Muffled voices of the other controllers in the background.',
  click: 'The click as the transmit key is pressed and released.',
};

// When each came up, so that one that waited too long is left unsaid.
const stamped = (calls: Call[], at: number) => calls.map((call) => ({ ...call, at }));

/** You and the tower get voices that are clearly not the controller's, or each other's. */
function speakerOf(kind: Kind, controller: string) {
  const female = controller === 'mary' || controller === 'eve';
  if (kind === 'mine') return female ? 'michael' : 'eve';
  if (kind === 'drop') return female ? 'george' : 'mary';
  return kind === 'tower' ? (female ? 'george' : 'mary') : controller;
}

/** The controller: its settings menu and the calls it makes. */
/** feed changes when the scope is cleared for another source: a recording, or live again. */
export function Voice({ picture, request, command, live, beat, feed, bullseye, hold, token }: { picture: Picture; request?: { what: Ask }; command?: Command; live: boolean; beat: number; feed: number; bullseye: Setup['bullseye']; hold: boolean; token: string }) {
  const [on, setOn] = useState(false);
  const [wanted, setWanted] = useStored('awacs.on', false);
  const [voice, setVoice] = useStored('awacs.voice', 'mary');
  const [you, setYou] = useStored('awacs.you', 'Viper one one');
  const [us, setUs] = useStored('awacs.us', 'Magic');
  const [levels, setLevels] = useStored<Levels>('awacs.levels', LEVELS);
  const [urgency, setUrgency] = useStored('awacs.urgency', true);
  const [off, setOff] = useStored<Kind[]>('awacs.off', []);
  const [texts, setTexts] = useStored<Kind[]>('awacs.texts', ['picture']);
  const [every, setEvery] = useStored('awacs.every', { minutes: 5, spread: 1 });
  const [ground, setGround] = useStored('awacs.ground', false);
  const [tripwire, setTripwire] = useStored('awacs.tripwire', { on: false, miles: 40 });
  const [bingo, setBingo] = useStored('awacs.bingo', 25);
  const [threat, setThreat] = useStored('awacs.threat', THREAT);
  const [merge, setMerge] = useStored('awacs.merge', MERGE);
  const [varied, setVaried] = useStored('awacs.varied', true);
  const [metric, setMetric] = useStored('awacs.callsMetric', false);
  const pick = useRef(picker()).current;
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  // The last call chosen for it, which the game shows as text while it is said and for a while after.
  const [told, setTold] = useState('');
  const expiry = useRef<ReturnType<typeof setTimeout>>(undefined);
  // What kind of call say again repeats.
  const saidKind = useRef<Kind>(undefined);
  const memory = useRef(newMemory());
  const audio = useRef<AudioContext | null>(null);
  // The other controllers' lines as far as they are made, and those last heard.
  const cabin = useRef(new Map<number, AudioBuffer>());
  const heard = useRef<number[]>([]);
  // What the queue reads when a call's turn comes, which may be after this render.
  const setup: Setup = { metric, you, us, bullseye, off, every, hold, ground, checkin: true, tower: true, bingo: bingo / 100, tripwire: tripwire.on ? tripwire.miles : undefined, threat, merge, vary: varied ? pick : undefined };
  const now = useRef({ picture, setup, voice, token, levels, urgency, texts });
  now.current = { picture, setup, voice, token, levels, urgency, texts };

  const room: Room = (seconds) => {
    const { you, us } = now.current.setup;
    const length = (line: number) => (mentions(LINES[line], [you, us]) ? undefined : cabin.current.get(line)?.duration);
    return chatter(seconds, length, heard.current).map((h) => ({ ...h, buffer: cabin.current.get(h.line)! }));
  };

  // Speaks a queue's calls into one audio output: the radio's, or the one for trying the voice.
  const into = (output: { current: AudioContext | null }) => async (call: Call, signal: AbortSignal) => {
    const context = output.current;
    if (!context) return;
    try {
      let text: string, buffer: AudioBuffer, levels: Levels;
      for (;;) {
        const { picture, setup, voice, token, urgency } = now.current;
        // Switched off while it waited its turn.
        // Not so what you asked for: a picture switched off is still one you can ask for.
        if (call.step !== 'asked' && setup.off?.includes(call.kind)) return;
        const made = say(call, picture, setup);
        if (!made) return;
        // Without urgency every call is read like routine: no exclamations, the calm delivery.
        const words = urgency ? made : made.replace(/!/g, '.');
        // Text/plain, so the browser asks without a preflight.
        const ask = () => fetch(`http://127.0.0.1:${PORT}/${token}`, { method: 'POST', body: JSON.stringify({ text: words, voice: speakerOf(call.kind, voice), kind: !urgency ? 'picture' : call.step === 'mayday' ? 'missile' : call.kind }), signal });
        // Sunrise comes as the game starts, when the voice service is still loading: it waits for it.
        const reply = await (call.kind === 'sunrise' ? retry(ask, signal) : ask());
        if (!reply.ok) throw new Error(String(reply.status));
        buffer = await context.decodeAudioData(await reply.arrayBuffer());
        if (signal.aborted) return;
        // Jammed while the voice was being made: the words may tell what the scope no longer does, so make them again.
        if (picture.jam > 0 || now.current.picture.jam === 0 || ['test', 'weapon', 'splash', 'mine', 'tower', 'bingo', 'winchester', 'mud', 'singer', 'sunrise', 'sunset'].includes(call.kind)) {
          text = words;
          levels = now.current.levels;
          break;
        }
      }
      setProblem('');
      setSaid(written(text));
      // What say again repeats: the controller's own lines, but no missile warning, which is stale a moment later.
      if (!['mine', 'tower', 'test', 'missile', 'sunrise', 'sunset', 'again'].includes(call.kind)) (memory.current.said = text), (saidKind.current = call.kind);
      const shown = inCockpit(call, now.current.texts, saidKind.current);
      if (shown) {
        clearTimeout(expiry.current);
        setTold(written(text));
      }
      try {
        // The cabin is behind the controller, not behind you or the tower.
        const behind = speakerOf(call.kind, now.current.voice) === now.current.voice ? room : null;
        await transmit(context, buffer, behind, levels, signal);
      } finally {
        // Also where something more urgent cut it off.
        if (shown) expiry.current = setTimeout(() => setTold(''), TEXT_STAYS);
      }
    } catch {
      if (!signal.aborted) setProblem('No voice: is the voice service running?');
    }
  };
  const queue = useRef<ReturnType<typeof speaker> | null>(null);
  queue.current ??= speaker(into(audio));
  // A paused game holds the radio, and that is when the voice gets picked: the try-out then has its own output.
  const spare = useRef<AudioContext | null>(null);
  const trial = useRef<ReturnType<typeof speaker> | null>(null);
  trial.current ??= speaker(into(spare));
  const tryVoice = () => {
    const call: Call = { kind: 'test', ids: [] };
    setProblem('');
    trial.current!.clear();
    // While the radio is live it waits its turn there, so nothing talks over it.
    if (on && !picture.paused) return queue.current!.add([call]);
    spare.current ??= new AudioContext();
    void spare.current.resume();
    trial.current!.add([call]);
  };

  // The loadmaster: on the intercom, beside the radio's queue, as a release can not wait its turn.
  const drop = picture.drop;
  const loadmaster = on && !off.includes('drop');
  const dropped = useRef(newDropMemory());
  const lines = useRef(new Map<string, Promise<AudioBuffer>>());
  const line = (text: string) => {
    const speaker_ = speakerOf('drop', voice);
    const key = `${speaker_} ${text}`;
    let made = lines.current.get(key);
    if (!made) {
      made = fetch(`http://127.0.0.1:${PORT}/${token}`, { method: 'POST', body: JSON.stringify({ text, voice: speaker_, kind: 'picture' }) }).then(async (reply) => {
        if (!reply.ok) throw new Error(String(reply.status));
        return audio.current!.decodeAudioData(await reply.arrayBuffer());
      });
      // One that failed is asked for again.
      made.catch(() => lines.current.delete(key));
      lines.current.set(key, made);
    }
    return made;
  };
  useEffect(() => {
    if (loadmaster && token && drop) for (const text of dropTexts(drop.point)) void line(text).catch(() => {});
  }, [loadmaster, token, voice, drop?.point]);
  const playing = useRef<AudioBufferSourceNode | null>(null);
  useEffect(() => {
    if (!loadmaster || !drop || picture.paused) return;
    // Between two pictures the clock runs on by itself.
    const at = performance.now();
    const tick = () => {
      const text = dropLine(dropped.current, drop, picture.time + Math.min(1, (performance.now() - at) / 1000));
      if (!text) return;
      void line(text)
        .then((buffer) => {
          const context = audio.current!;
          const source = context.createBufferSource();
          const gain = context.createGain();
          source.buffer = buffer;
          gain.gain.value = levels.volume / 100;
          source.connect(gain).connect(context.destination);
          playing.current?.stop();
          (playing.current = source).start();
        })
        .catch(() => setProblem('No voice: is the voice service running?'));
    };
    tick();
    const clock = setInterval(tick, 100);
    return () => clearInterval(clock);
  }, [loadmaster, picture, voice, levels.volume]);

  // The other controllers are made one line at a time while the voice is on. The service keeps them on disk and
  // turns a line away while it has a call to make.
  const noisy = levels.chatter > 0;
  useEffect(() => {
    const context = audio.current;
    if (!on || !noisy || !token || !context) return;
    const stop = new AbortController();
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    void (async () => {
      const todo = [...LINES.keys()].filter((line) => !cabin.current.has(line));
      while (todo.length && !stop.signal.aborted) {
        const line = todo.shift()!;
        const began = performance.now();
        try {
          const body = JSON.stringify({ text: LINES[line], voice: SEATS[line % SEATS.length].voice, kind: 'room' });
          const reply = await fetch(`http://127.0.0.1:${PORT}/${token}`, { method: 'POST', body, signal: stop.signal });
          if (!reply.ok) throw new Error(String(reply.status));
          cabin.current.set(line, await context.decodeAudioData(await reply.arrayBuffer()));
          // One that took long was made just now, not read from disk: the game gets the processor in between.
          await wait(performance.now() - began > 300 ? 3000 : 20);
        } catch {
          todo.push(line);
          await wait(5000);
        }
      }
    })();
    return () => stop.abort();
  }, [on, noisy, token]);

  // Another feed, or no mission, starts the story over. What waits from before the first mission, a sunrise, stays.
  const flying = useRef(0);
  useEffect(() => {
    memory.current = newMemory();
    setTold('');
    if (flying.current) queue.current!.clear();
  }, [feed, picture.mission]);
  // One controller at a time: a scope opened later takes the radio, so two pages never talk over each other.
  const page = useRef(String(Math.random()));
  useEffect(() => {
    if (on) localStorage.setItem('awacs.speaker', page.current);
  }, [on]);
  useEffect(() => {
    const taken = (e: StorageEvent) => {
      if (e.key !== 'awacs.speaker' || e.newValue === page.current) return;
      station.current = false;
      setOnStation(false);
      queue.current!.clear();
      setOn(false);
    };
    addEventListener('storage', taken);
    return () => removeEventListener('storage', taken);
  }, []);
  // Sunrise when the controller comes on station, sunset when it leaves: the voice stopped, or the mission over.
  const station = useRef(false);
  const [onStation, setOnStation] = useState(false);
  const announce = (kind: 'sunrise' | 'sunset') => {
    station.current = kind === 'sunrise';
    setOnStation(station.current);
    queue.current!.add([{ kind, ids: [] }]);
  };
  useEffect(() => {
    const was = flying.current;
    flying.current = picture.mission;
    if (!on) return;
    if (was && !picture.mission) {
      if (station.current) announce('sunset');
    } else if (!station.current) announce('sunrise');
  }, [on, picture.mission]);
  // A closed tab can play nothing, so while on station the page makes the sunset in advance, hands it to the
  // voice service and holds a line there: the service plays it when the line drops. Leaving on purpose releases it.
  useEffect(() => {
    const context = audio.current;
    if (!onStation || !context || !token || setup.off?.includes('sunset')) return;
    const id = String(Math.random());
    const url = `http://127.0.0.1:${PORT}/${token}`;
    const line = new AbortController();
    let over = false;
    const post = (body: object) => fetch(url, { method: 'POST', body: JSON.stringify(body), signal: line.signal });
    const hold = async () => {
      const text = say({ kind: 'sunset', ids: [] }, now.current.picture, setup);
      const reply = await retry(() => post({ text, voice, kind: 'sunset' }), line.signal);
      if (!reply.ok) return;
      const sound = await record(await context.decodeAudioData(await reply.arrayBuffer()), room, levels);
      if (!over) await (await post({ watch: id, sound })).text();
    };
    void hold().catch(() => {});
    return () => {
      over = true;
      void fetch(url, { method: 'POST', body: JSON.stringify({ release: id }) })
        .catch(() => {})
        .finally(() => line.abort());
    };
  }, [onStation, token, voice, JSON.stringify(levels), setup.us, setup.off?.includes('sunset')]);
  useEffect(() => {
    if (on && picture.mission) queue.current!.add(stamped(watch(memory.current, picture, setup), picture.time));
  }, [picture, on]);
  const request_ = (what: Ask) => {
    if (!on) return setProblem('Start the voice first.');
    const calls = ask(memory.current, now.current.picture, now.current.setup, what);
    setProblem(calls.length ? '' : 'No answer before you are spawned and checked in.');
    queue.current!.add(stamped(calls, now.current.picture.time));
  };
  // A key in the game.
  useEffect(() => {
    if (request) request_(request.what);
  }, [request]);
  // What the wheel sets. Its values come from outside, so each is checked.
  useEffect(() => {
    if (!command) return;
    const { set, value, kind } = command;
    const flag = typeof value === 'boolean';
    if (set === 'voiceOn' && flag && value !== on) {
      if (!value) return toggle();
      // Without a click on the page the browser may not let it play.
      const context = (audio.current ??= new AudioContext());
      void context.resume();
      setTimeout(() => (context.state === 'running' ? toggle() : setProblem('Click the scope once, so it may play sound.')), 500);
    } else if (set === 'voice' && VOICES.some(([id]) => id === value)) setVoice(value as string);
    else if (set === 'volume' && typeof value === 'number') setLevels({ ...levels, volume: Math.min(100, Math.max(0, value)) });
    else if (set === 'urgency' && flag) setUrgency(value);
    else if (set === 'varied' && flag) setVaried(value);
    else if (set === 'ground' && flag) setGround(value);
    else if (set === 'tripwire' && flag) setTripwire({ ...tripwire, on: value });
    else if (set === 'call' && flag && Array.isArray(kind)) {
      const meant = CALLS.map(([k]) => k).filter((k) => kind.includes(k));
      setOff([...off.filter((k) => !meant.includes(k)), ...(value ? [] : meant)]);
    }
  }, [command]);
  useEffect(() => {
    if (live) report(token, { voiceOn: on, voice, volume: levels.volume, urgency, varied, off, ground, tripwire: tripwire.on, picture: on ? told : '', problem });
  }, [live, beat, token, on, voice, levels.volume, urgency, varied, off.join(), ground, tripwire.on, told, problem]);
  // Positions stop being told the moment the jamming starts.
  const jammed = picture.jam > 0;
  useEffect(() => {
    if (jammed) queue.current!.cut((call) => !['missile', 'test', 'weapon', 'splash', 'mine', 'tower', 'bingo', 'winchester', 'mayday', 'mud', 'singer', 'sunrise', 'sunset'].includes(call.kind));
  }, [jammed]);
  useEffect(() => () => (queue.current!.clear(), trial.current!.clear()), []);

  // A paused game holds the radio too: a call stops mid-word and carries on afterwards.
  useEffect(() => {
    if (!picture.paused) trial.current!.clear();
    if (on) void (picture.paused ? audio.current?.suspend() : audio.current?.resume());
  }, [picture.paused, on]);

  // The voice was on last time: start it again, if the browser lets a page play sound without a click.
  useEffect(() => {
    if (!wanted || !token) return;
    const context = (audio.current ??= new AudioContext());
    const start = () => context.state === 'running' && setOn(true);
    void context.resume().then(start);
  }, [token]);

  const toggle = () => {
    // Browsers only allow sound after a click, so the voice starts with one.
    audio.current ??= new AudioContext();
    void audio.current.resume();
    memory.current = newMemory();
    queue.current!.clear();
    setProblem('');
    if (on && station.current) announce('sunset');
    setOn(!on);
    setWanted(!on);
  };
  // Typed fields take defaultValue: a bound value is written back on every update from the game, over what you type.
  const range = (key: keyof Levels, label: string) => (
    <label class="field">
      <span class="field-label" title={SOUND_HELP[key]}>
        {label} <span class="num">{levels[key]}</span>
      </span>
      <input type="range" min="0" max="100" value={levels[key]} onInput={(e) => setLevels({ ...levels, [key]: Number(e.currentTarget.value) })} />
    </label>
  );
  const minutes = (key: 'minutes' | 'spread', label: string, min: number, help: string) => (
    <label class="field">
      <span class="field-label" title={help}>
        {label}
      </span>
      <input
        class="input"
        type="number"
        min={min}
        max="60"
        step="0.5"
        defaultValue={every[key]}
        disabled={off.includes('picture')}
        onChange={(e) => {
          const value = e.currentTarget.valueAsNumber;
          const kept = Number.isFinite(value) ? Math.min(60, Math.max(min, value)) : every[key];
          e.currentTarget.value = String(kept);
          setEvery({ ...every, [key]: kept });
        }}
      />
    </label>
  );
  // A distance in miles; anything else typed is put back to what it was.
  const distance = (label: string, help: string, value: number, min: number, max: number, unused: boolean, set: (miles: number) => void) => (
    <label class="field">
      <span class="field-label" title={help}>
        {label}
      </span>
      <input
        class="input"
        type="number"
        min={min}
        max={max}
        step="1"
        defaultValue={value}
        disabled={unused}
        onChange={(e) => {
          const typed = e.currentTarget.valueAsNumber;
          const kept = Number.isFinite(typed) ? Math.min(max, Math.max(min, typed)) : value;
          e.currentTarget.value = String(kept);
          set(kept);
        }}
      />
    </label>
  );
  const check = (label: string, help: string, checked: boolean, set: (checked: boolean) => void) => (
    <label class="checkbox" title={help}>
      <input type="checkbox" checked={checked} onChange={(e) => set(e.currentTarget.checked)} /> {label}
    </label>
  );

  return (
    <section class="card voice">
      <h2 class="panel-title">Controller</h2>
      <button class="btn btn-sm btn-primary btn-block" aria-pressed={on} disabled={!token} onClick={toggle}>
        {on ? 'Stop voice' : 'Start voice'}
      </button>
      <button class="btn btn-sm btn-outline btn-block" popovertarget="voice-settings">
        Settings
      </button>
      <p class="field-hint said" aria-live="polite">
        {problem || said || 'Nothing said yet.'}
      </p>

      <div id="voice-settings" class="modal" popover="auto" role="dialog" aria-labelledby="voice-settings-title">
        <div class="modal-header">
          <h2 id="voice-settings-title" class="modal-title">
            Controller settings
          </h2>
        </div>
        <div class="modal-body">
          <div class="field">
            <label class="field-label" for="voice-pick" title="Who the controller sounds like. You and the tower get other voices.">
              Voice
            </label>
            <div class="pick">
              <select id="voice-pick" class="input" value={voice} onChange={(e) => setVoice(e.currentTarget.value)}>
                {VOICES.map(([value, label]) => (
                  <option value={value}>{label}</option>
                ))}
              </select>
              <button class="btn btn-outline" disabled={!token} onClick={tryVoice}>
                Play
              </button>
            </div>
            <span class="field-hint" aria-live="polite">
              {problem || (token ? 'Plays a radio check in this voice.' : 'Connect to the game to try the voices.')}
            </span>
          </div>
          {check('Vary the small talk', 'Check-in, tower and reply lines are worded a little differently each time, with greetings by your clock. Tactical calls stay the same.', varied, setVaried)}
          {check('Sound more urgent on urgent calls', 'Threat, missile and merged calls are spoken faster and with more energy. Off, every call sounds calm.', urgency, setUrgency)}
          {check('Metric units in calls', 'Calls in kilometres, metres and km/h, as on a metric HUD. Off, nautical miles, feet and knots. The distances set below stay in nautical miles.', metric, setMetric)}
          <label class="field">
            <span class="field-label" title="How the controller addresses you.">Your callsign</span>
            <input class="input" defaultValue={you} maxLength={30} onChange={(e) => setYou((e.currentTarget.value = e.currentTarget.value.trim() || 'Viper one one'))} />
          </label>
          <label class="field">
            <span class="field-label" title="What the controller calls itself.">AWACS callsign</span>
            <input class="input" defaultValue={us} maxLength={30} onChange={(e) => setUs((e.currentTarget.value = e.currentTarget.value.trim() || 'Magic'))} />
          </label>

          <h3 class="panel-title">Calls</h3>
          <div class="checks">{CALLS.map(([kind, label, help]) => check(label, help, !off.includes(kind), (made) => setOff(made ? off.filter((k) => k !== kind) : [...off, kind])))}
            {check('Ground picture', 'With each picture, also the groups of hostile ground units on your map.', ground, setGround)}
            {check('Tripwire', 'An early warning when a hostile group crosses the tripwire distance.', tripwire.on, (made) => setTripwire({ ...tripwire, on: made }))}
          </div>
          <h3 class="panel-title" title="Which calls also stand as text under the weapon boxes of the HUD.">
            Show in the cockpit
          </h3>
          <div class="checks">{TEXTS.map(([kind, label, help]) => check(label, help, texts.includes(kind), (shown) => setTexts(shown ? [...texts, kind] : texts.filter((k) => k !== kind))))}</div>
          <div class="interval">
            {minutes('minutes', 'Picture every (min)', 1, 'How often the picture is repeated.')}
            {minutes('spread', 'Give or take (min)', 0, 'How much earlier or later the next picture may come, by chance.')}
          </div>

          <div class="interval">
            {distance('Threat distance (nm)', 'A hostile group this close to you is called as a threat.', threat, 2, 200, off.includes('threat'), setThreat)}
            {distance('Merged distance (nm)', 'A hostile group this close to you is called as merged.', merge, 1, 20, off.includes('merged'), setMerge)}
          </div>
          {distance('Tripwire distance (nm)', 'A hostile group crossing this distance from you is called once.', tripwire.miles, 2, 200, !tripwire.on, (miles) => setTripwire({ ...tripwire, miles }))}

          <label class="field">
            <span class="field-label" title="The fuel left at which you report bingo: time to go home.">Bingo fuel (%)</span>
            <input
              class="input"
              type="number"
              min="5"
              max="90"
              step="5"
              defaultValue={bingo}
              disabled={off.includes('bingo')}
              onChange={(e) => {
                const value = e.currentTarget.valueAsNumber;
                const kept = Number.isFinite(value) ? Math.min(90, Math.max(5, value)) : bingo;
                e.currentTarget.value = String(kept);
                setBingo(kept);
              }}
            />
          </label>

          <h3 class="panel-title">Sound</h3>
          {range('volume', 'Volume')}
          {SOUNDS.map(([key, label]) => range(key, label))}
        </div>
        <div class="modal-footer">
          <button class="btn btn-sm btn-primary" popovertarget="voice-settings" popovertargetaction="hide">
            Close
          </button>
        </div>
      </div>
    </section>
  );
}
