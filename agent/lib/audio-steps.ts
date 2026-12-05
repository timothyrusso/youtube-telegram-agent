// The durable steps behind create_audio_summary. They live apart from the tool because the
// workflow body may not import Node.js APIs; only these step functions may.
import { audioChannelId, sendAudioToChannel } from './channel-audio.js';
import { deleteParts, loadPart, partPath, savePart } from './audio-parts.js';
import { joinMp3 } from './mp3.js';
import { plainText } from './plain-text.js';
import { maxScriptCharacters, minimumScriptCharacters, targetScriptCharacters } from './script-length.js';
import { speak, splitScript } from './speech.js';
import { noteFormPart } from './spoken-prose.js';
import { saveVaultNote } from './vault-note.js';

const narration =
  'Speak in Italian with natural Italian pronunciation, clearly and warmly, like a friendly podcast host ' +
  'explaining the episode to a curious listener. Pronounce English technical terms the way Italian ' +
  'speakers in tech do. Keep a steady pace and the same voice throughout.';

/** Leftover symbols a listener should never hear: Markdown, bullets, transcript timestamps, URLs. */
function speakable(script: string): string {
  return plainText(script)
    .replace(/\[\d{1,2}:\d{2}(?::\d{2})?\]/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^\s*•\s*/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function formatDuration(totalSeconds: number) {
  const seconds = Math.round(totalSeconds);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export interface AudioRequest {
  title: string;
  sourceUrl?: string;
  script: string;
}

/** Why a script may be shorter than its source calls for; without one, a recap is sent back. */
export type ShorterReason = 'user-asked' | 'little-content';

export interface ScriptLength {
  sourceCharacters?: number;
  shorter?: ShorterReason;
}

/** The message that sends a too-short script back to be completed, or null when its length is fine. */
export function tooShort(scriptCharacters: number, { sourceCharacters, shorter }: ScriptLength): string | null {
  if (!sourceCharacters || shorter) return null;
  const minimum = minimumScriptCharacters(sourceCharacters);
  if (scriptCharacters >= minimum) return null;
  return (
    `The script is ${scriptCharacters} characters, but this source calls for about ` +
    `${targetScriptCharacters(sourceCharacters)} (at least ${minimum}), roughly ` +
    `${Math.ceil((targetScriptCharacters(sourceCharacters) - scriptCharacters) / 650)} more paragraphs: it is a recap, and the audio must teach ` +
    'what the source contains. Go back to the source and add what was left out, section by section: how and why ' +
    'things work, the steps, the examples, the numbers, the named tools, the trade-offs. Do not pad with ' +
    'repetition, filler or commentary of your own. Then call the tool again with the complete script. Only if ' +
    'the source truly holds nothing more worth learning, call again with shorter set to "little-content".'
  );
}

/** The message that sends a script back to be corrected before any speech is paid for, or null. */
export function scriptProblem(text: string, length: ScriptLength = {}): string | null {
  if (text.length > maxScriptCharacters) {
    const over = Math.ceil((text.length - maxScriptCharacters) / 650) + 3;
    return (
      `The script is ${text.length} characters; the limit is ${maxScriptCharacters} (about 35 minutes). ` +
      `For a lesson, remove the ${over} least important paragraphs entirely and leave every other paragraph as it ` +
      'is, in full sentences; do not shorten it by turning sentences into notes. For a full reading, tell the user ' +
      'the content is too long instead.'
    );
  }
  const short = tooShort(text.length, length);
  if (short) return short;
  const notes = noteFormPart(text);
  if (notes) {
    return (
      `The ${notes} of the script is written as notes, not as sentences: a voice will read it aloud and it cannot be ` +
      'followed. Rewrite it in complete Italian sentences with their verbs and articles, keeping the same facts. If ' +
      'everything no longer fits, explain fewer points fully instead of listing them all. Then call the tool again.'
    );
  }
  return null;
}

/** Checks the configuration and the script, then cuts it into the parts to speak. */
export async function prepareParts(
  script: string,
  callId: string,
  length: ScriptLength = {},
): Promise<{ parts: string[]; pathnames: string[] }> {
  'use step';
  if (!process.env.OPENAI_API_KEY) throw new Error('Audio summaries need OPENAI_API_KEY, which is not configured.');
  if (!audioChannelId()) throw new Error('Audio summaries need EVE_AUDIO_CHANNEL_ID, which is not configured.');
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error('Audio summaries need BLOB_READ_WRITE_TOKEN, which is not configured.');
  const text = speakable(script);
  const problem = scriptProblem(text, length);
  if (problem) throw new Error(problem);
  const parts = splitScript(text);
  return { parts, pathnames: parts.map((_, index) => partPath(callId, index)) };
}

/** Speaks one part and stores its MP3 for the final step. */
export async function speakPart(pathname: string, index: number, total: number, text: string): Promise<string> {
  'use step';
  try {
    await savePart(pathname, await speak(text, { format: 'mp3', instructions: narration }));
  } catch (error) {
    throw new Error(`Speech for part ${index + 1} of ${total}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return pathname;
}

/** Joins the stored parts into one MP3, posts it to the channel and removes the parts. */
export async function joinAndPost(pathnames: string[], request: Omit<AudioRequest, 'script'>, characters: number) {
  'use step';
  const started = Date.now();
  const chunks = [];
  for (const pathname of pathnames) chunks.push(await loadPart(pathname));
  const audio = joinMp3(chunks);
  const post = await sendAudioToChannel({
    bytes: audio.bytes,
    title: request.title,
    durationSeconds: audio.durationSeconds,
    sourceUrl: request.sourceUrl,
  });
  await deleteParts(pathnames).catch((error: unknown) => console.warn('Could not delete audio parts', { error: String(error) }));
  // Usage log for personal cost monitoring; never the script itself.
  console.info('Audio summary delivered', {
    characters,
    chunks: chunks.length,
    durationSeconds: Math.round(audio.durationSeconds),
    megabytes: Number((audio.bytes.length / 1024 / 1024).toFixed(2)),
    joinAndUploadMs: Date.now() - started,
  });
  return {
    delivered: true,
    title: request.title,
    duration: formatDuration(audio.durationSeconds),
    postUrl: post.postUrl,
    messageId: post.messageId,
  };
}

/**
 * Keeps the script heard in the audio as a note in the owner's vault. The audio is already
 * delivered, so a failure here is logged and reported, never thrown.
 */
export async function saveNote(request: AudioRequest, duration: string, postUrl: string | null): Promise<string | null> {
  'use step';
  try {
    const path = await saveVaultNote({ ...request, script: speakable(request.script), duration, postUrl });
    if (path) console.info('Audio note saved to the vault', { path });
    return path;
  } catch (error) {
    console.warn('Could not save the audio note to the vault', { error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

export async function discardParts(pathnames: string[]): Promise<void> {
  'use step';
  await deleteParts(pathnames).catch(() => undefined);
}

