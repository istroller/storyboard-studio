/**
 * Closed captions from a voice-over script and its audio duration.
 *
 * A recorded .mp3 carries no timing, and the author has no .vtt. Captivate
 * solves this by making you drag every cue against a waveform by hand; this
 * does the same job by estimating, then letting the author correct what drifts.
 *
 * The estimate works because narration is read at a roughly constant rate, so
 * a cue's share of the audio is close to its share of the characters. It is not
 * exact — a pause for effect or a list read slowly will push later cues early —
 * which is why every cue stays editable rather than being treated as final.
 */

export interface Caption {
  id: string;
  /** Seconds from the start of the audio. */
  start: number;
  end: number;
  text: string;
}

/**
 * Two lines at roughly 42 characters is the broadcast convention, and the
 * ceiling most caption styleguides use. Longer cues force the reader to choose
 * between the captions and the screen.
 */
const MAX_CUE_CHARS = 84;

/** Below this a cue is gone before it can be read, however short its text. */
const MIN_CUE_SECONDS = 1.2;

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Break a script into readable cues.
 *
 * Sentences first, because that is where a listener hears a break. Sentences
 * too long to read in one cue are split at clause boundaries, and only at word
 * boundaries as a last resort — a cue that breaks mid-word reads as a fault.
 */
export function splitCues(script: string): string[] {
  const text = normalize(script);
  if (!text) return [];

  const sentences = text
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const cues: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= MAX_CUE_CHARS) {
      cues.push(sentence);
      continue;
    }
    // Prefer clause boundaries; they are where the reader would draw breath.
    let remainder = sentence;
    while (remainder.length > MAX_CUE_CHARS) {
      const window = remainder.slice(0, MAX_CUE_CHARS + 1);
      const clause = Math.max(
        window.lastIndexOf('; '),
        window.lastIndexOf(', '),
        window.lastIndexOf(' — '),
        window.lastIndexOf(' – '),
      );
      const cut = clause > MAX_CUE_CHARS * 0.4 ? clause + 1 : window.lastIndexOf(' ');
      if (cut <= 0) break;
      cues.push(remainder.slice(0, cut).trim());
      remainder = remainder.slice(cut).trim();
    }
    if (remainder) cues.push(remainder);
  }

  // Fold a stub onto its neighbour — "Right." alone on screen is a flicker.
  // Either side may be the stub: a script often opens with one ("Right." /
  // "So.") and folding only backwards would leave exactly that case on screen.
  const STUB = 25;
  const merged: string[] = [];
  for (const cue of cues) {
    const previous = merged[merged.length - 1];
    const fits = previous !== undefined && previous.length + cue.length + 1 <= MAX_CUE_CHARS;
    if (fits && (cue.length < STUB || previous.length < STUB)) {
      merged[merged.length - 1] = `${previous} ${cue}`;
    } else {
      merged.push(cue);
    }
  }
  return merged;
}

/**
 * Spread cues across the audio, proportional to their length.
 *
 * Every cue is given at least MIN_CUE_SECONDS, and the whole run is then scaled
 * to end exactly with the audio. Where the minimum cannot be honoured — many
 * cues over a short recording — fitting the audio wins, because captions that
 * outlast their own soundtrack are worse than fast ones.
 */
export function autoTime(cues: string[], durationSeconds: number, idPrefix = 'cc'): Caption[] {
  if (cues.length === 0) return [];
  const duration = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0;
  if (duration === 0) return [];

  const weights = cues.map((c) => Math.max(c.length, 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  let spans = weights.map((w) => Math.max((w / totalWeight) * duration, MIN_CUE_SECONDS));
  const totalSpan = spans.reduce((a, b) => a + b, 0);
  if (totalSpan > duration) {
    const scale = duration / totalSpan;
    spans = spans.map((s) => s * scale);
  }

  const out: Caption[] = [];
  let at = 0;
  for (let i = 0; i < cues.length; i++) {
    const start = at;
    // The last cue is pinned to the audio's end so rounding cannot leave a
    // silent tail with no caption on screen.
    const end = i === cues.length - 1 ? duration : Math.min(at + spans[i], duration);
    out.push({
      id: `${idPrefix}-${i + 1}`,
      start: round(start),
      end: round(Math.max(end, start + 0.1)),
      text: cues[i],
    });
    at = end;
  }
  return out;
}

/** Build captions for a script in one step. */
export function buildCaptions(script: string, durationSeconds: number, idPrefix = 'cc'): Caption[] {
  return autoTime(splitCues(script), durationSeconds, idPrefix);
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function vttTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(sec)}.${p(ms, 3)}`;
}

/**
 * WebVTT, so the captions survive outside this player — dropped into a video
 * editor, an LMS media player, or a future build that uses a <track> element.
 */
export function toVtt(captions: Caption[]): string {
  const cues = captions
    .filter((c) => c.text.trim())
    .map(
      (c, i) =>
        `${i + 1}\n${vttTime(c.start)} --> ${vttTime(c.end)}\n${c.text.replace(/-->/g, '->')}\n`,
    );
  return `WEBVTT\n\n${cues.join('\n')}`;
}
