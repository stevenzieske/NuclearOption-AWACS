import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRecording, safeMap } from '../src/link.ts';

test('a recording is one event a line; broken lines are skipped', () => {
  const found = parseRecording('{"at":5,"e":"state","d":null}\nnot json\n{"at":9,"e":"other","d":1}\n');
  assert.deepEqual(found, [{ at: 5, e: 'state', d: null }]);
});

test('a map picture may not point anywhere else', () => {
  const map = { name: 'm', width: 10, height: 10, image: 'data:image/jpeg;base64,AA==' };
  assert.deepEqual(safeMap(map), map);
  assert.equal(safeMap({ ...map, image: 'https://example.com/x.png' }), null);
});
