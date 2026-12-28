import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outdated } from '../src/fresh.ts';

test('an open page reloads once for a newer build, and never in a loop', () => {
  assert.ok(outdated('1', '2', null));
  assert.ok(!outdated('1', '1', null));
  // No build.js, as under the dev server.
  assert.ok(!outdated('1', undefined, null));
  // Reloaded for it already and still not it: a half-copied build must not spin the page.
  assert.ok(!outdated('1', '2', '2'));
  assert.ok(outdated('1', '3', '2'));
});
