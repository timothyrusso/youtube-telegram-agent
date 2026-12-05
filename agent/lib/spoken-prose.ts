// Tells a script written as sentences from one written as notes ("Kafka failure: local buffer,
// retry, replay from disk"). Asked to keep a lot of substance, a model can slide into notes,
// usually towards the end, and a voice reading them aloud is hard to follow. Spoken Italian is
// held together by articles, prepositions, conjunctions and common verbs; notes drop them.

const functionWords = new Set(
  ('il lo la i gli le un uno una di a da in con su per tra fra del dello della dei degli delle al allo alla ai agli ' +
    'alle dal dallo dalla dai dagli dalle nel nello nella nei negli nelle sul sullo sulla sui sugli sulle e ed o ma ' +
    'se che chi cui non più come anche è sono era erano ha hanno si ci ne questo questa questi queste quello quella ' +
    'quelli quelle suo sua suoi sue loro quando perché mentre dove così poi quindi però cioè ogni può possono deve ' +
    'devono viene vengono essere avere fa l dell all nell sull dall c d').split(' '),
);

// The saved scripts of real audios never fall below 0.35 in any third; scripts in note form sit
// between 0.10 and 0.30. English technical terms lower the share a little, hence the margin.
const minimumShare = 0.3;

// Below this many words a third is too small a sample, so a short script is judged as a whole.
const minimumWordsPerPart = 150;

const partNames = ['first', 'middle', 'last'] as const;

function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-zàèéìòù']+/g) ?? []).flatMap((word) => word.split("'")).filter(Boolean);
}

function share(sample: string[]): number {
  return sample.filter((word) => functionWords.has(word)).length / sample.length;
}

/** Which part of the script reads as notes instead of sentences, or null when all of it is prose. */
export function noteFormPart(script: string): 'first third' | 'middle third' | 'last third' | 'whole script' | null {
  const all = words(script);
  if (all.length < 50) return null;
  const size = Math.floor(all.length / 3);
  if (size < minimumWordsPerPart) return share(all) < minimumShare ? 'whole script' : null;
  for (const [index, name] of partNames.entries()) {
    const part = index === 2 ? all.slice(2 * size) : all.slice(index * size, (index + 1) * size);
    if (share(part) < minimumShare) return `${name} third`;
  }
  return null;
}
