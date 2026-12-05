import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  maxScriptCharacters,
  minimumScriptCharacters,
  scriptLengthGuide,
  targetIsCapped,
  targetScriptCharacters,
} from '../agent/lib/script-length.ts';

test('the target grows with the source', () => {
  // About 15 minutes, 1 hour, 1.5 hours and 2 hours of captions.
  assert.equal(targetScriptCharacters(14_000), 5_300);
  assert.equal(targetScriptCharacters(58_000), 14_100);
  assert.equal(targetScriptCharacters(90_000), 20_500);
  assert.equal(targetScriptCharacters(115_000), 22_000);
});

test('a short source keeps a larger share than a long one', () => {
  assert.ok(targetScriptCharacters(14_000) / 14_000 > targetScriptCharacters(58_000) / 58_000);
});

test('the target never exceeds the source or the audio limit', () => {
  assert.equal(targetScriptCharacters(1_200), 1_200);
  assert.equal(targetScriptCharacters(0), 0);
  assert.ok(targetScriptCharacters(500_000) < maxScriptCharacters);
});

test('only a source too long for one audio is marked as condensed', () => {
  assert.equal(targetIsCapped(58_000), false);
  assert.equal(targetIsCapped(180_000), true);
  assert.equal('condensed' in scriptLengthGuide(58_000), false);
  assert.equal(scriptLengthGuide(180_000).condensed, true);
  assert.equal(scriptLengthGuide(58_000).targetParagraphs, 22);
});

test('the minimum leaves room below the target', () => {
  assert.equal(minimumScriptCharacters(58_000), 9_870);
  assert.ok(minimumScriptCharacters(58_000) < targetScriptCharacters(58_000));
});

test('a recap of a long source is sent back, with the length it should reach', async () => {
  const { tooShort } = await import('../agent/lib/audio-steps.ts');
  const message = tooShort(5_000, { sourceCharacters: 58_000 });
  assert.match(message ?? '', /about 14100 \(at least 9870\), roughly 14 more paragraphs/);
  assert.equal(tooShort(10_000, { sourceCharacters: 58_000 }), null);
});

test('a short script passes when there is a reason, or no source size to compare with', async () => {
  const { tooShort } = await import('../agent/lib/audio-steps.ts');
  assert.equal(tooShort(2_000, { sourceCharacters: 58_000, shorter: 'user-asked' }), null);
  assert.equal(tooShort(2_000, { sourceCharacters: 58_000, shorter: 'little-content' }), null);
  assert.equal(tooShort(2_000, {}), null);
});
