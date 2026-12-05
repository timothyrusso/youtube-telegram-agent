// How long an audio script should be for a source of a given size. The default audio is a lesson
// meant to keep most of the source's substance, so its length follows the source instead of
// settling on the same few minutes for a 15-minute video and a 3-hour course.

/** About 35 minutes of speech: bounds the TTS cost and keeps the MP3 under Telegram's 50 MB limit. */
export const maxScriptCharacters = 30_000;

// Well under the hard limit: written out in full sentences, a long lesson runs over its target
// by a quarter or more, and a target close to the limit leaves the model nowhere to land.
const maxTargetCharacters = 22_000;

// A fifth of the source plus a fixed base: short sources keep a larger share because they hold
// less filler. Roughly 6 minutes for a 15-minute video, 9 for 30, 15 for an hour, and 24 from
// about 1 hour 40 upwards, where the target stops growing.
const baseCharacters = 2_500;
const sourceShare = 0.2;

// A script under this share of its target is a recap, not the lesson, and is sent back.
const minimumShare = 0.7;

/** The script length to aim for, in characters, for a source of `sourceCharacters`. */
export function targetScriptCharacters(sourceCharacters: number): number {
  const source = Math.max(0, Math.floor(sourceCharacters));
  const target = Math.min(maxTargetCharacters, baseCharacters + sourceShare * source, source);
  return Math.round(target / 100) * 100;
}

/** True when the source is too long to keep most of its substance in a single audio. */
export function targetIsCapped(sourceCharacters: number): boolean {
  return baseCharacters + sourceShare * sourceCharacters > maxTargetCharacters;
}

/** The shortest script accepted for this source unless the caller gives a reason to be shorter. */
export function minimumScriptCharacters(sourceCharacters: number): number {
  return Math.floor(targetScriptCharacters(sourceCharacters) * minimumShare);
}

// A spoken paragraph of five or six sentences. Models judge a count of paragraphs far better
// than a count of characters, so the target is given both ways.
const paragraphCharacters = 650;

/** What the fetch tools tell the model about the length to write. */
export function scriptLengthGuide(sourceCharacters: number) {
  const target = targetScriptCharacters(sourceCharacters);
  return {
    sourceCharacters,
    targetScriptCharacters: target,
    targetParagraphs: Math.max(1, Math.round(target / paragraphCharacters)),
    // Set only when true, so the model sees it exactly when it has to say so in the audio.
    ...(targetIsCapped(sourceCharacters) ? { condensed: true } : {}),
  };
}
