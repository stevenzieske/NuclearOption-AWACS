import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import './ds/tokens.css';
import './ds/bundle.css';
import './app.css';
import { keepFresh } from './fresh.ts';
import type { Ask } from './calls.ts';
import { report, type Command } from './remote.ts';
import { connect, parseRecording, safeMap, type Event } from './link.ts';
import { altitude, aspect, braa, degrees, distance, newPicture, speed, step, type MapPicture, type Picture, type Point, type Track } from './scope.ts';
import { Scope, shows, type Show, type View } from './Scope.tsx';
import { Share } from './share.tsx';
import { useStored } from './stored.ts';
import { Voice } from './voice.tsx';

declare const __BUILD__: string;

// The share service marks the page it serves: a viewer on a phone or tablet, with the pairing token after the #.
const SHARED = !!document.querySelector('meta[name="awacs-share"]');
const RANGES = [5, 10, 20, 40, 80];
type Tab = 'scope' | 'tracks' | 'display';
const TABS: [Tab, string][] = [['scope', 'Scope'], ['tracks', 'Tracks'], ['display', 'Display']];
const VECTORS = [0, 15, 30, 60];
const SHOW: [keyof Show, string, string][] = [
  ['blocks', 'Data blocks', 'Number, altitude and speed beside each aircraft, missile and ship.'],
  ['groups', 'Groups', 'Brackets around aircraft flying together.'],
  ['rings', 'Range rings', 'Distance circles with their bearings around the bullseye, or around you.'],
  ['neutral', 'Neutrals', 'Show contacts that belong to neither side.'],
  ['ground', 'Ground units', 'Show vehicles on the ground.'],
  ['buildings', 'Buildings', 'Show buildings.'],
];

function App() {
  const [theme, setTheme] = useStored('awacs.theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const [stored, setToken] = useStored('awacs.token', '');
  // Small screens only: which panel column is in place of the scope.
  const [tab, setTab] = useState<Tab>('scope');
  const token = SHARED ? location.hash.slice(1) : stored;
  const [metric, setMetric] = useStored('awacs.metric', false);
  const [brightness, setBrightness] = useStored('awacs.brightness', 0.45);
  const [vector, setVector] = useStored('awacs.vector', 30);
  // Off: positions come from your own aircraft, and from the bullseye only while you have none. The call engine is to read this too.
  const [bulls, setBulls] = useStored('awacs.bulls', true);
  const [show, setShow] = useStored<Show>('awacs.show', { blocks: true, groups: true, rings: true, neutral: false, ground: false, buildings: false });
  const [own, setEyes] = useStored<Record<string, Point>>('awacs.bullseye', {});
  // A viewer takes the bullseye from the computer, so that its ranges are those the voice says.
  const [told, setTold] = useState<Record<string, Point>>({});
  const eyes = SHARED ? told : own;
  const [view, setView] = useState<View>({ x: 0, z: 0, range: 20, follow: true });
  const [picture, setPicture] = useState<Picture>(newPicture);
  const [map, setMap] = useState<MapPicture | null>(null);
  const [mission, setMission] = useState(false);
  const [up, setUp] = useState(false);
  // Set while the game runs; a short drop of the connection leaves it.
  const [there, setThere] = useState(false);
  const [hooked, setHooked] = useState<number | null>(null);
  const [feed, setFeed] = useState(0);
  const [setting, setSetting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [replay, setReplay] = useState<{ name: string; events: Event[]; next: number; playing: boolean } | null>(null);
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  const record = useRef<Event[] | null>(null);
  const latest = useRef<{ map?: Event; state?: Event }>({});
  const replaying = useRef(false);
  const [request, setRequest] = useState<{ what: Ask }>();
  const [command, setCommand] = useState<Command>();
  const [given, setGiven] = useState<unknown>();
  const shownMission = useRef(0);

  // Written by start.sh next to the page, so the token need not be typed. Without it, the field does the job.
  useEffect(() => {
    if (SHARED) return;
    const script = Object.assign(document.createElement('script'), { src: 'token.js' });
    script.onload = () => {
      const given = (window as { AWACS_TOKEN?: unknown }).AWACS_TOKEN;
      if (typeof given === 'string') setToken(given);
    };
    document.head.append(script);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  // A viewer that scans again gets a new token after the #, which alone does not load the page anew.
  useEffect(() => {
    if (!SHARED) return;
    const again = () => location.reload();
    addEventListener('hashchange', again);
    return () => removeEventListener('hashchange', again);
  }, []);
  // Rebuilt since this tab loaded it: load it anew, but not in the middle of a game, a recording or its replay.
  useEffect(() => {
    if (!SHARED && !up && !recording && !replay) return keepFresh(__BUILD__);
  }, [up, recording, !replay]);
  // While the game is there or a recording runs, closing the tab asks first. Firefox only asks on a page that was clicked.
  useEffect(() => {
    if (!up && !recording) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [up, recording]);

  const apply = (event: Event) => {
    if (event.e === 'map') return setMap(safeMap(event.d));
    const snap = event.d;
    setMission(snap !== null);
    // Track numbers start again with every mission.
    if ((snap?.mission ?? 0) !== shownMission.current) setHooked(null);
    shownMission.current = snap?.mission ?? 0;
    if (!snap) return setPicture(newPicture());
    setPicture((before) => step(before, snap));
  };
  const clear = () => {
    setFeed((n) => n + 1);
    setPicture(newPicture());
    setMap(null);
    setMission(false);
    setHooked(null);
  };

  useEffect(() => {
    if (!token) return;
    return connect(
      token,
      (event) => {
        latest.current[event.e] = event as Event;
        record.current?.push(event);
        if (!replaying.current) apply(event);
      },
      (up) => {
        setUp(up);
        if (up) setThere(true);
      },
      SHARED ? '/events/' : undefined,
      SHARED ? setTold : undefined,
      (what) => {
        if (replaying.current) return;
        // A new object each time, so the same key twice counts twice.
        if (typeof what === 'string') return setRequest({ what });
        // The scope's own settings; the rest is the controller's.
        const { set, value } = what;
        if (set === 'range' && RANGES.includes(value as number)) setView((v) => ({ ...v, range: value as number }));
        else if (set === 'follow') setView((v) => ({ ...v, follow: true }));
        else if (set === 'bulls' && typeof value === 'boolean') setBulls(value);
        else setCommand(what);
      },
      SHARED ? undefined : setGiven,
      // The next game counts its missions from 1 again: nothing of this one may be left to be taken for it.
      () => {
        setThere(false);
        latest.current = {};
        if (!replaying.current) clear();
      },
    );
  }, [token, attempt]);

  // What the wheel in the game shows of this page, again every few seconds: the mod forgets a page it does not hear.
  const reports = up && !replay && !SHARED;
  // On a timer of its own: in the main menu nothing arrives that would render the page again.
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (!reports) return;
    const timer = setInterval(() => setBeat((n) => n + 1), 5000);
    return () => clearInterval(timer);
  }, [reports]);
  useEffect(() => {
    if (reports) report(token, { range: view.range, bulls });
  }, [reports, beat, token, view.range, bulls]);

  // Plays the next event of a recording after the pause that was between the two.
  useEffect(() => {
    if (!replay?.playing) return;
    const event = replay.events[replay.next];
    if (!event) return setReplay({ ...replay, playing: false });
    const wait = replay.next ? Math.min(2000, Math.max(0, event.at - replay.events[replay.next - 1].at)) : 0;
    const timer = setTimeout(() => {
      apply(event);
      setReplay({ ...replay, next: replay.next + 1 });
    }, wait);
    return () => clearTimeout(timer);
  }, [replay]);

  const toggleRecording = () => {
    if (!record.current) {
      record.current = [latest.current.map, latest.current.state].filter((e): e is Event => !!e);
      return setRecording(true);
    }
    const url = URL.createObjectURL(new Blob(record.current.map((e) => JSON.stringify(e) + '\n'), { type: 'application/x-ndjson' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `awacs-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.jsonl` });
    link.click();
    URL.revokeObjectURL(url);
    record.current = null;
    setRecording(false);
  };

  const open = async (file: File) => {
    const events = parseRecording(await file.text());
    if (!events.length) return setProblem(`${file.name} holds no recording.`);
    setProblem('');
    replaying.current = true;
    clear();
    setReplay({ name: file.name, events, next: 0, playing: true });
  };
  const live = () => {
    replaying.current = false;
    setReplay(null);
    clear();
    const { map, state } = latest.current;
    if (map) apply(map);
    if (state) apply(state);
  };

  const me = picture.me === null ? undefined : picture.tracks.get(picture.me);
  const eye = bulls || !me ? (eyes[map?.name ?? ''] ?? { x: 0, z: 0 }) : null;
  // Where positions are told from: you, else the bullseye (there is always one while you are not spawned).
  const from = me ?? eye!;
  const track = hooked === null ? undefined : picture.tracks.get(hooked);
  const listed = [...picture.tracks.values()]
    .filter((t) => t.id !== picture.me && shows(t, show))
    .map((t) => ({ t, at: braa(from, t) }))
    // By side and number, not by distance: a row must not move away from under the pointer.
    .sort((a, b) => Number(b.t.side === 'hostile') - Number(a.t.side === 'hostile') || a.t.id - b.t.id);
  const jammed = picture.jam > 0;
  const count = (side: Track['side']) => [...picture.tracks.values()].filter((t) => t.side === side && !t.lost).length;
  const incoming = picture.incoming.map((id) => picture.tracks.get(id)).filter((t): t is Track => !!t);
  const connection = replay ? `Replaying ${replay.name}` : !token ? 'Not connected' : up ? (picture.paused ? 'Game paused' : 'Connected') : 'Waiting for the game';

  return (
    <div class="shell">
      <header class="topbar">
        <span class="brand">
          <span class="brand-tile">A</span> AWACS
        </span>
        <div class="segmented" role="group" aria-label="Range">
          {RANGES.map((range) => (
            <button class="btn btn-sm btn-outline" aria-pressed={view.range === range} onClick={() => setView({ ...view, range })}>
              {metric ? Math.round(range * 1.852) : range}
            </button>
          ))}
          <span class="field-hint">{metric ? 'km' : 'nm'}</span>
        </div>
        <button class="btn btn-sm btn-outline centre" disabled={view.follow || !me} onClick={() => setView({ ...view, follow: true })}>
          Centre on me
        </button>
        <span class="spacer" />
        <button class="btn btn-sm btn-outline record" disabled={!!replay} onClick={toggleRecording}>
          {recording ? 'Save recording' : 'Record'}
        </button>
        <label class="btn btn-sm btn-outline file">
          Open recording
          <input
            class="sr-only"
            type="file"
            accept=".jsonl"
            onChange={(e) => {
              const [file] = e.currentTarget.files ?? [];
              if (file) void open(file);
              e.currentTarget.value = '';
            }}
          />
        </label>
        <button class="btn btn-sm btn-outline play" disabled={!replay} onClick={() => replay && setReplay({ ...replay, next: replay.next >= replay.events.length ? 0 : replay.next, playing: !replay.playing })}>
          {replay?.playing ? 'Pause' : 'Play'}
        </button>
        <button class="btn btn-sm btn-outline" disabled={!replay} onClick={live}>
          Back to live
        </button>
        <button class="btn btn-sm btn-ghost btn-icon theme-toggle" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            {theme === 'dark' ? (
              <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            ) : (
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
            )}
          </svg>
        </button>
      </header>
      <div class={`body show-${tab}`}>
        <aside class="left">
          <section class="card hooked">
            <h2 class="panel-title">Hooked track</h2>
            {track ? <Readout track={track} me={me} eye={eye} metric={metric} jammed={jammed} /> : <p class="field-hint">Click a track on the scope or in the list.</p>}
          </section>
          <section class="list">
            <h2 class="panel-title">
              Tracks <span class="num">{listed.length}</span>
            </h2>
            <ul class="stock">
              {listed.map(({ t, at }) => (
                <li key={t.id} class={t.lost ? 'lost' : ''}>
                  <button class="link" aria-current={t.id === hooked} onClick={() => (setHooked(t.id), setTab('scope'))}>
                    <span class={`dot ${t.side}`} /> {t.id} {t.name}
                  </button>
                  <strong class="num">
                    {jammed ? 'jammed' : `${degrees(at.bearing)} / ${distance(at.miles, metric)}`}
                  </strong>
                </li>
              ))}
            </ul>
          </section>
        </aside>
        <main>
          <Scope
            picture={picture}
            map={map}
            view={view}
            onView={setView}
            show={show}
            brightness={brightness}
            vector={vector}
            metric={metric}
            bullseye={eye}
            hooked={hooked}
            onPick={(id, at) => {
              // No bullseye to set once you have spawned with it switched off.
              if (!setting || !eye) return setHooked(id);
              setEyes({ ...eyes, [map?.name ?? '']: at });
              setSetting(false);
            }}
          />
          {/* The top bar's button, over the map where a thumb reaches it. */}
          <button class="btn btn-outline btn-icon centre-float" aria-label="Centre on me" disabled={view.follow || !me} onClick={() => setView({ ...view, follow: true })}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM12 2v5M12 17v5M2 12h5M17 12h5" />
            </svg>
          </button>
          {/* A small screen has no column for the hooked track: it goes over the scope, until you tap beside it. */}
          {track && (
            <section class="card peek">
              <Readout track={track} me={me} eye={eye} metric={metric} jammed={jammed} />
            </section>
          )}
          <div class="notes" aria-live="assertive">
            {incoming.map((t) => (
              <p class="note note-danger">
                Missile inbound{jammed ? '' : `: ${degrees(braa(from, t).bearing)}, ${distance(braa(from, t).miles, metric)}`}
              </p>
            ))}
            {picture.jam > 0 && <p class="note">Jammed: positions are scattered, bearings and ranges are withheld.</p>}
            {!mission && <p class="note">{up || replay ? 'No mission running.' : SHARED ? 'Waiting for the game. Scan the address again if this stays.' : token ? 'Waiting for the game. This tab connects by itself once it runs.' : 'Paste the token into the panel and fly a mission.'}</p>}
            {problem && <p class="note note-danger">{problem}</p>}
            {picture.paused && <p class="note">Game paused. The controller waits.</p>}
          </div>
        </main>
        <aside class="right">
          {/* A viewer has no token to type, and the voice stays on the computer. */}
          {!SHARED && (
            <form
              class="row"
              onSubmit={(e) => {
                e.preventDefault();
                setToken(String(new FormData(e.currentTarget).get('token')).trim());
                setAttempt(attempt + 1);
              }}
            >
              <input key={token} class="input" name="token" type="password" aria-label="Token" placeholder="Token" defaultValue={token} autocomplete="off" />
              <button class="btn btn-sm btn-primary">Connect</button>
            </form>
          )}
          {!SHARED && <Voice picture={picture} request={request} command={command} given={given} live={reports} there={there || !!replay} beat={beat} feed={feed} bullseye={eye} hold={!bulls && !me} token={token} />}
          <section class="card">
            <h2 class="panel-title">Display</h2>
            <div class="checks">
              {SHOW.map(([key, label, help]) => (
                <label class="checkbox" title={help}>
                  <input type="checkbox" checked={show[key]} onChange={(e) => setShow({ ...show, [key]: e.currentTarget.checked })} /> {label}
                </label>
              ))}
              <label class="checkbox" title="Positions from a fixed reference point, the bullseye. Off, from your own aircraft.">
                <input
                  type="checkbox"
                  checked={bulls}
                  onChange={(e) => {
                    setBulls(e.currentTarget.checked);
                    setSetting(false);
                  }}
                />{' '}
                Bullseye
              </label>
              <label class="checkbox" title="Kilometres, metres and km/h on the scope. The units of the radio calls are set in the game, under MODS.">
                <input type="checkbox" checked={metric} onChange={(e) => setMetric(e.currentTarget.checked)} /> Metric units
              </label>
            </div>
            <div class="field">
              <span class="field-label" title="The line ahead of a contact shows how far it flies in this time.">
                Vector length
              </span>
              <div class="segmented" role="group" aria-label="Vector length">
                {VECTORS.map((seconds) => (
                  <button class="btn btn-sm btn-outline" aria-pressed={vector === seconds} onClick={() => setVector(seconds)}>
                    {seconds ? `${seconds} s` : 'Off'}
                  </button>
                ))}
              </div>
            </div>
            <label class="field">
              <span class="field-label" title="How strongly the game map shows behind the contacts.">
                Map brightness
              </span>
              <input type="range" min="0" max="1" step="0.05" value={brightness} onInput={(e) => setBrightness(Number(e.currentTarget.value))} />
            </label>
            {!SHARED && (
              <button class="btn btn-sm btn-outline btn-block" title="Then click the scope where the bullseye should be. It is kept per map." aria-pressed={setting && !!eye} disabled={!eye} onClick={() => (setSetting(!setting), setTab('scope'))}>
                {setting && eye ? 'Click the scope' : 'Set bullseye'}
              </button>
            )}
            {!SHARED && <Share token={token} eyes={own} />}
          </section>
        </aside>
      </div>
      <nav class="segments segments-block tabs" aria-label="View">
        {TABS.map(([key, label]) => (
          <button class="segment" aria-pressed={tab === key} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>
      <footer class="statusbar">
        <span>{connection}</span>
        <span class="num">
          {count('own')} own · {count('hostile')} hostile · {count('neutral')} neutral
        </span>
        <span>{me ? 'Ranges from you' : 'Ranges from bullseye'}</span>
      </footer>
    </div>
  );
}

function Readout({ track, me, eye, metric, jammed }: { track: Track; me: Track | undefined; eye: Point | null; metric: boolean; jammed: boolean }) {
  const from = me && me.id !== track.id ? braa(me, track) : null;
  const bulls = eye && braa(eye, track);
  const rows: [string, string][] = [
    ['Track', `${track.id} ${track.name}`],
    ['Side', track.side],
    [
      'BRAA',
      from ? `${degrees(from.bearing)} / ${distance(from.miles, metric)}, ${altitude(track.alt, metric)}${track.heading === undefined || track.lost ? '' : `, ${aspect(track.heading, track, me!)}`}` : '—',
    ],
    ['Bullseye', bulls ? `${degrees(bulls.bearing)} / ${distance(bulls.miles, metric)}` : '—'],
    ['Heading', track.heading === undefined ? '—' : degrees(track.heading)],
    ['Speed', track.speed === undefined ? '—' : `${speed(track.speed, metric)} ${metric ? 'km/h' : 'kt'}`],
    ['Contact', track.lost ? `lost ${Math.max(0, Math.round(track.age))} s` : 'held'],
  ];
  const positional = ['BRAA', 'Bullseye', 'Heading', 'Speed'];
  return (
    <ul class="stock">
      {rows.map(([name, value]) => (
        <li>
          <span>{name}</span>
          <strong class="num">{jammed && positional.includes(name) ? 'jammed' : value}</strong>
        </li>
      ))}
    </ul>
  );
}

render(<App />, document.getElementById('app')!);
