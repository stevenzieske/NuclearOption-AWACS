import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connect, parseRecording, safeMap } from '../src/link.ts';
import { PAGE, readRequest } from '../src/remote.ts';

test('a recording is one event a line; broken lines are skipped', () => {
  const found = parseRecording('{"at":5,"e":"state","d":null}\nnot json\n{"at":9,"e":"other","d":1}\n');
  assert.deepEqual(found, [{ at: 5, e: 'state', d: null }]);
});

test('a map picture may not point anywhere else', () => {
  const map = { name: 'm', width: 10, height: 10, image: 'data:image/jpeg;base64,AA==' };
  assert.deepEqual(safeMap(map), map);
  assert.equal(safeMap({ ...map, image: 'https://example.com/x.png' }), null);
});

test('a connection the browser gave up on is opened again, until closed', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const opened: Source[] = [];
  class Source {
    static CLOSED = 2;
    readyState = 0;
    onopen?: () => void;
    onerror?: () => void;
    constructor() {
      opened.push(this);
    }
    addEventListener() {}
    close() {
      this.readyState = Source.CLOSED;
    }
  }
  t.after(() => delete (globalThis as { EventSource?: unknown }).EventSource);
  (globalThis as { EventSource?: unknown }).EventSource = Source;
  const close = connect('t', () => {}, () => {});
  // Still trying by itself: leave it be.
  opened[0].onerror!();
  t.mock.timers.tick(5000);
  assert.equal(opened.length, 1);
  // Given up, as when the game was not running yet.
  opened[0].readyState = Source.CLOSED;
  opened[0].onerror!();
  t.mock.timers.tick(2000);
  assert.equal(opened.length, 2);
  opened[1].readyState = Source.CLOSED;
  opened[1].onerror!();
  close();
  t.mock.timers.tick(5000);
  assert.equal(opened.length, 2);
});

test('the game counts as gone once the connection stays down, not for a short drop', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let source!: { readyState: number; onopen?: () => void; onerror?: () => void };
  class Source {
    static CLOSED = 2;
    readyState = 0;
    constructor() {
      source = this;
    }
    addEventListener() {}
    close() {}
  }
  t.after(() => delete (globalThis as { EventSource?: unknown }).EventSource);
  (globalThis as { EventSource?: unknown }).EventSource = Source;
  let gone = 0;
  const close = connect('t', () => {}, () => {}, undefined, undefined, undefined, undefined, () => gone++);
  source.onopen!();
  source.onerror!();
  t.mock.timers.tick(5000);
  source.onopen!();
  t.mock.timers.tick(20000);
  assert.equal(gone, 0);
  // The game was closed: the browser keeps failing, and it is said once.
  for (let i = 0; i < 5; i++) {
    source.onerror!();
    t.mock.timers.tick(5000);
  }
  assert.equal(gone, 1);
  // The next game, closed too.
  source.onopen!();
  source.onerror!();
  t.mock.timers.tick(8000);
  assert.equal(gone, 2);
  source.onopen!();
  source.onerror!();
  close();
  t.mock.timers.tick(20000);
  assert.equal(gone, 2);
});

test('a viewer listens to whoever served it', (t) => {
  const asked: string[] = [];
  (globalThis as { EventSource?: unknown }).EventSource = class {
    constructor(url: string) {
      asked.push(url);
    }
    addEventListener() {}
    close() {}
  };
  t.after(() => delete (globalThis as { EventSource?: unknown }).EventSource);
  connect('a b', () => {}, () => {}, '/events/')();
  connect('t', () => {}, () => {})();
  assert.deepEqual(asked, ['/events/a%20b', 'http://127.0.0.1:42680/t']);
});

test('the bullseye from the share service is handed on', (t) => {
  const heard = new Map<string, (message: { data: string }) => void>();
  (globalThis as { EventSource?: unknown }).EventSource = class {
    addEventListener(name: string, on: (message: { data: string }) => void) {
      heard.set(name, on);
    }
    close() {}
  };
  t.after(() => delete (globalThis as { EventSource?: unknown }).EventSource);
  const got: unknown[] = [];
  connect('t', () => {}, () => {}, '/events/', (eyes) => got.push(eyes))();
  heard.get('bullseye')!({ data: '{"M":{"x":1,"z":2}}' });
  assert.deepEqual(got, [{ M: { x: 1, z: 2 } }]);
});

test('the game may ask for a call, or set something on this very page only', () => {
  for (const ask of ['declare', 'home', 'again']) assert.equal(readRequest(ask), ask);
  const command = { page: PAGE, set: 'volume', value: 50 };
  assert.deepEqual(readRequest(command), command);
  for (const other of ['eject', { ...command, page: 'another' }, { page: PAGE, value: 1 }, null, 7]) assert.equal(readRequest(other), null);
});
