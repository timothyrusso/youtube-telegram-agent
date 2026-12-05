import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptProblem } from '../agent/lib/audio-steps.ts';
import { noteFormPart } from '../agent/lib/spoken-prose.ts';

const prose =
  'Per prima cosa, il sistema riceve la richiesta e controlla se la stanza è ancora libera. ' +
  'Se due persone prenotano nello stesso momento, la seconda transazione aspetta che la prima sia finita, ' +
  'perché le righe dell\'inventario sono bloccate. In questo modo la stessa stanza non viene venduta due volte. ';
const notes =
  'Kafka cluster failure: broker multipli, topic partizioni leader replica. Mitigazione: local buffer chat server. ' +
  'Publish message try Kafka publish, catch error: log, push buffer, retry. Feature flags gradual rollout: store key-value. ';

test('a script of full sentences is accepted', () => {
  assert.equal(noteFormPart(prose.repeat(12)), null);
});

test('a script written as notes is caught', () => {
  assert.equal(noteFormPart(notes.repeat(4)), 'whole script');
  assert.equal(noteFormPart(notes.repeat(40)), 'first third');
});

test('a script that slides into notes at the end names that part', () => {
  assert.equal(noteFormPart(prose.repeat(20) + notes.repeat(16)), 'last third');
});

test('a few words are not judged', () => {
  assert.equal(noteFormPart('Kafka failure: buffer, retry.'), null);
});

test('the script is sent back for notes only after its length is right', () => {
  assert.match(scriptProblem(notes.repeat(40)) ?? '', /first third of the script is written as notes/);
  assert.match(scriptProblem(notes.repeat(4), { sourceCharacters: 58_000 }) ?? '', /it is a recap/);
  assert.equal(scriptProblem(prose.repeat(12)), null);
});
