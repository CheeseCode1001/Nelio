import { z } from "zod";
import { CLIP_FORMATS, type ClipFormat, type Word } from "./clips";
import { formatDuration } from "./media";

/** Editor times as the boards write them: "0:42", "1:05:09". */
export const editorClock = (ms: number): string => formatDuration(Math.max(0, Math.floor(ms / 1000)), "clock");

/**
 * Nelio Studio Editor (ED-01 to ED-04): the project timeline and the pure edit operations on it.
 * Times are milliseconds. The video track is magnetic (clips play one after another, so cutting closes the gap);
 * overlay, text, voice and music clips sit at an absolute time (`atMs`).
 */

export const EDITOR_FORMATS = CLIP_FORMATS;
export type EditorFormat = ClipFormat;

export const TRACK_KINDS = ["video", "overlay", "text", "voice", "music"] as const;
export type TrackKind = (typeof TRACK_KINDS)[number];
export const TRACK_LABEL: Record<TrackKind, string> = { video: "Video", overlay: "Overlay", text: "Text", voice: "Voice", music: "Music" };

/** Caption looks drawn on the Captions panel (ED-02). */
export const EDITOR_CAPTION_STYLES = {
  bold_pop: { label: "Bold pop", words: 3, upper: true },
  clean: { label: "Clean", words: 6, upper: false },
  neon: { label: "Neon", words: 3, upper: true },
  karaoke: { label: "Karaoke", words: 5, upper: false },
} as const;
export type EditorCaptionStyle = keyof typeof EDITOR_CAPTION_STYLES;

export const TEXT_STYLES = ["title", "lower_third", "sticker", "body"] as const;
export type TextStyle = (typeof TEXT_STYLES)[number];

export const TRANSITIONS = ["fade", "dissolve", "slide", "wipe"] as const;

export const LIMITS_EDITOR = {
  maxDurationMs: 30 * 60_000,
  minClipMs: 200,
  maxClips: 300,
  maxTextChars: 120,
  speedMin: 0.25,
  speedMax: 4,
} as const;

const id = z.string().min(1).max(40);
const ms = z.number().int().min(0).max(LIMITS_EDITOR.maxDurationMs * 4);
const box = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0.05).max(1), h: z.number().min(0.05).max(1) });
const adjust = z.object({ brightness: z.number().min(-1).max(1), contrast: z.number().min(0).max(2), saturation: z.number().min(0).max(3) });

export const mediaClipSchema = z.object({
  id,
  kind: z.literal("media"),
  assetId: z.string().uuid(),
  inMs: ms,
  outMs: ms,
  /** Absolute start on overlay, voice and music tracks; ignored on the video track. */
  atMs: ms.default(0),
  speed: z.number().min(LIMITS_EDITOR.speedMin).max(LIMITS_EDITOR.speedMax).default(1),
  /** Percent, 0–200. */
  volume: z.number().int().min(0).max(200).default(100),
  fadeInMs: ms.default(0),
  fadeOutMs: ms.default(0),
  transitionIn: z.object({ type: z.enum(TRANSITIONS), ms: z.number().int().min(100).max(2000) }).optional(),
  adjust: adjust.optional(),
  /** Picture in picture on the overlay track (fractions of the frame). */
  box: box.optional(),
}).refine((c) => c.outMs - c.inMs >= LIMITS_EDITOR.minClipMs, { error: "A clip must be at least 0.2 seconds long" });

export const textClipSchema = z.object({
  id,
  kind: z.literal("text"),
  text: z.string().trim().min(1).max(LIMITS_EDITOR.maxTextChars),
  style: z.enum(TEXT_STYLES),
  atMs: ms,
  durMs: z.number().int().min(LIMITS_EDITOR.minClipMs).max(LIMITS_EDITOR.maxDurationMs),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  box: box.optional(),
});

export const trackSchema = z.object({
  id,
  kind: z.enum(TRACK_KINDS),
  muted: z.boolean().default(false),
  clips: z.array(z.discriminatedUnion("kind", [mediaClipSchema, textClipSchema])).max(LIMITS_EDITOR.maxClips),
});

export const captionsSchema = z.object({
  enabled: z.boolean().default(true),
  style: z.enum(Object.keys(EDITOR_CAPTION_STYLES) as [EditorCaptionStyle, ...EditorCaptionStyle[]]).default("bold_pop"),
  sizePct: z.number().int().min(80).max(140).default(100),
  highlightKeywords: z.boolean().default(false),
  language: z.string().min(2).max(10).default("en"),
  /** Edited caption lines, keyed by the line's start on the timeline ("ms"). */
  overrides: z.record(z.string(), z.string().max(200)).default({}),
  /**
   * Fixed caption lines in timeline time, used instead of the transcript (a Translate language version, TR-04).
   * Absent for ordinary projects.
   */
  lines: z.array(z.object({ s: ms, e: ms, text: z.string().max(300) })).max(4000).optional(),
});

export const timelineSchema = z.object({
  v: z.literal(1),
  format: z.enum(Object.keys(EDITOR_FORMATS) as [EditorFormat, ...EditorFormat[]]),
  tracks: z.array(trackSchema).min(1).max(12),
  captions: captionsSchema,
  /** The hook line shown at the start (the canvas "Stop budgeting like this"). */
  hook: z.string().max(120).default(""),
  /** Enhance voice (ED-02 Nelio AI): noise reduction and loudness levelling, applied when the video is exported. */
  enhanceVoice: z.boolean().default(false),
});

export type MediaClip = z.infer<typeof mediaClipSchema>;
export type TextClip = z.infer<typeof textClipSchema>;
export type EditorClip = MediaClip | TextClip;
export type Track = z.infer<typeof trackSchema>;
export type Captions = z.infer<typeof captionsSchema>;
export type Timeline = z.infer<typeof timelineSchema>;

/** Checks a timeline from the client. Returns a friendly message, never a schema dump. */
export function parseTimeline(input: unknown): { ok: true; timeline: Timeline } | { ok: false; error: string } {
  const r = timelineSchema.safeParse(input);
  if (!r.success) return { ok: false, error: r.error.issues[0]?.message.startsWith("A clip") ? r.error.issues[0].message : "This edit couldn’t be saved. Refresh and try again." };
  if (r.data.tracks.filter((t) => t.kind === "video").length !== 1) return { ok: false, error: "This edit couldn’t be saved. Refresh and try again." };
  if (duration(r.data) > LIMITS_EDITOR.maxDurationMs) return { ok: false, error: "Projects can be up to 30 minutes long." };
  return { ok: true, timeline: r.data };
}

// ------------------------------------------------------------------ building

let seq = 0;
/** Short ids for clips and tracks (unique inside a project). */
export function newId(prefix = "c"): string {
  seq = (seq + 1) % 1e6;
  return `${prefix}${Date.now().toString(36)}${seq.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function emptyTimeline(format: EditorFormat = "9:16"): Timeline {
  return {
    v: 1,
    format,
    tracks: TRACK_KINDS.map((kind) => ({ id: kind, kind, muted: false, clips: [] })),
    captions: { enabled: true, style: "bold_pop", sizePct: 100, highlightKeywords: false, language: "en", overrides: {} },
    hook: "",
    enhanceVoice: false,
  };
}

export function mediaClip(assetId: string, inMs: number, outMs: number, extra: Partial<MediaClip> = {}): MediaClip {
  return { id: newId(), kind: "media", assetId, inMs, outMs, atMs: 0, speed: 1, volume: 100, fadeInMs: 0, fadeOutMs: 0, ...extra };
}

/** A new project with one source on the video track (from a video, a clip or an export). */
export function timelineFrom(assetId: string, inMs: number, outMs: number, format: EditorFormat, hook = ""): Timeline {
  const t = emptyTimeline(format);
  video(t).clips.push(mediaClip(assetId, inMs, outMs));
  t.hook = hook;
  return t;
}

// ------------------------------------------------------------------ reading

export const video = (t: Timeline): Track => t.tracks.find((x) => x.kind === "video")!;
export const clipDuration = (c: EditorClip): number => (c.kind === "text" ? c.durMs : Math.round((c.outMs - c.inMs) / c.speed));

/** Where each video clip starts on the timeline (the track is magnetic). */
export function mainPositions(t: Timeline): { clip: MediaClip; startMs: number; endMs: number }[] {
  let at = 0;
  return video(t).clips.filter((c): c is MediaClip => c.kind === "media").map((clip) => {
    const start = at;
    at += clipDuration(clip);
    return { clip, startMs: start, endMs: at };
  });
}

export function duration(t: Timeline): number {
  const main = mainPositions(t).at(-1)?.endMs ?? 0;
  let end = main;
  for (const tr of t.tracks) if (tr.kind !== "video") for (const c of tr.clips) end = Math.max(end, c.atMs + clipDuration(c));
  return end;
}

export const assetIds = (t: Timeline): string[] => [...new Set(t.tracks.flatMap((tr) => tr.clips.flatMap((c) => (c.kind === "media" ? [c.assetId] : []))))];

function findClip(t: Timeline, clipId: string): { track: Track; index: number; clip: EditorClip } | null {
  for (const track of t.tracks) {
    const index = track.clips.findIndex((c) => c.id === clipId);
    if (index >= 0) return { track, index, clip: track.clips[index]! };
  }
  return null;
}

const clone = (t: Timeline): Timeline => structuredClone(t);

// ------------------------------------------------------------------ manual edits (each returns a new timeline)

/** Split a clip at a time on the timeline. Returns the timeline unchanged if the point isn't inside the clip. */
export function split(t: Timeline, clipId: string, atTimelineMs: number): Timeline {
  const next = clone(t);
  const f = findClip(next, clipId);
  if (!f) return t;
  const start = f.track.kind === "video" ? mainPositions(next).find((p) => p.clip.id === clipId)!.startMs : f.clip.atMs;
  const offset = atTimelineMs - start;
  if (offset < LIMITS_EDITOR.minClipMs || clipDuration(f.clip) - offset < LIMITS_EDITOR.minClipMs) return t;
  if (f.clip.kind === "text") {
    const a = { ...f.clip, durMs: offset };
    const b = { ...f.clip, id: newId(), atMs: f.clip.atMs + offset, durMs: f.clip.durMs - offset };
    f.track.clips.splice(f.index, 1, a, b);
  } else {
    const cut = f.clip.inMs + Math.round(offset * f.clip.speed);
    const a: MediaClip = { ...f.clip, outMs: cut, fadeOutMs: 0 };
    const b: MediaClip = { ...f.clip, id: newId(), inMs: cut, atMs: f.clip.atMs + offset, fadeInMs: 0, transitionIn: undefined };
    f.track.clips.splice(f.index, 1, a, b);
  }
  return next;
}

/** Trim a media clip's source in/out points (clamped to at least the minimum length). */
export function trim(t: Timeline, clipId: string, inMs: number, outMs: number): Timeline {
  const next = clone(t);
  const f = findClip(next, clipId);
  if (!f || f.clip.kind !== "media") return t;
  const a = Math.max(0, Math.round(inMs));
  const b = Math.max(a + LIMITS_EDITOR.minClipMs, Math.round(outMs));
  f.clip.inMs = a;
  f.clip.outMs = b;
  return next;
}

/** Delete a clip; on the video track the clips after it move up to close the gap. */
export function rippleDelete(t: Timeline, clipId: string): Timeline {
  const next = clone(t);
  const f = findClip(next, clipId);
  if (!f) return t;
  f.track.clips.splice(f.index, 1);
  return next;
}

/** Move a video clip to a new position in the sequence. */
export function reorder(t: Timeline, clipId: string, toIndex: number): Timeline {
  const next = clone(t);
  const f = findClip(next, clipId);
  if (!f || f.track.kind !== "video") return t;
  f.track.clips.splice(f.index, 1);
  f.track.clips.splice(Math.max(0, Math.min(toIndex, f.track.clips.length)), 0, f.clip);
  return next;
}

/** Update fields on one clip (speed, volume, fades, adjust, text, position). */
export function updateClip(t: Timeline, clipId: string, patch: Partial<MediaClip> | Partial<TextClip>): Timeline {
  const next = clone(t);
  const f = findClip(next, clipId);
  if (!f) return t;
  const { id: _id, kind: _kind, ...rest } = patch as Record<string, unknown>;
  Object.assign(f.clip, rest);
  if (f.clip.kind === "media") f.clip.speed = Math.min(LIMITS_EDITOR.speedMax, Math.max(LIMITS_EDITOR.speedMin, f.clip.speed));
  return next;
}

export function addClip(t: Timeline, kind: TrackKind, clip: EditorClip): Timeline {
  const next = clone(t);
  const track = next.tracks.find((x) => x.kind === kind);
  if (!track) return t;
  track.clips.push(clip);
  if (kind !== "video") track.clips.sort((a, b) => a.atMs - b.atMs);
  return next;
}

// ------------------------------------------------------------------ cutting source ranges (silences, filler words, AI edits)

export interface Range { s: number; e: number }

function mergeRanges(ranges: Range[]): Range[] {
  const sorted = ranges.filter((r) => r.e > r.s).sort((a, b) => a.s - b.s);
  const out: Range[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.s <= last.e) last.e = Math.max(last.e, r.e);
    else out.push({ ...r });
  }
  return out;
}

/**
 * Removes the given source ranges from every video clip of an asset, splitting clips where a range falls
 * inside them. Pieces shorter than the minimum clip length are dropped. Returns the new timeline and how many cuts it made.
 */
export function removeSourceRanges(t: Timeline, assetId: string, ranges: Range[]): { timeline: Timeline; cuts: number; savedMs: number } {
  const next = clone(t);
  const track = video(next);
  const merged = mergeRanges(ranges);
  let cuts = 0;
  let saved = 0;
  const out: EditorClip[] = [];
  for (const c of track.clips) {
    if (c.kind !== "media" || c.assetId !== assetId) { out.push(c); continue; }
    let pieces: Range[] = [{ s: c.inMs, e: c.outMs }];
    for (const r of merged) {
      if (r.e <= c.inMs || r.s >= c.outMs) continue;
      pieces = pieces.flatMap((p) => {
        if (r.e <= p.s || r.s >= p.e) return [p];
        cuts += 1;
        saved += Math.min(r.e, p.e) - Math.max(r.s, p.s);
        return [{ s: p.s, e: Math.max(p.s, r.s) }, { s: Math.min(p.e, r.e), e: p.e }].filter((x) => x.e - x.s >= LIMITS_EDITOR.minClipMs);
      });
    }
    pieces.forEach((p, i) => out.push({ ...c, id: i === 0 ? c.id : newId(), inMs: p.s, outMs: p.e, ...(i > 0 ? { transitionIn: undefined, fadeInMs: 0 } : {}), ...(i < pieces.length - 1 ? { fadeOutMs: 0 } : {}) }));
  }
  track.clips = out;
  return { timeline: next, cuts, savedMs: Math.round(saved) };
}

/** Pauses between words longer than `minGapMs`, keeping `padMs` of breathing room on each side. */
export function silenceRanges(words: Word[], minGapMs = 700, padMs = 150): Range[] {
  const out: Range[] = [];
  for (let i = 1; i < words.length; i++) {
    const gap = words[i]!.s - words[i - 1]!.e;
    if (gap >= minGapMs) out.push({ s: words[i - 1]!.e + padMs, e: words[i]!.s - padMs });
  }
  return out;
}

const FILLERS: Record<string, string[]> = {
  en: ["um", "umm", "uh", "uhh", "er", "erm", "ah", "hmm", "mm"],
  fr: ["euh", "bah", "ben", "hein"],
  es: ["eh", "este", "pues", "o sea"],
  pt: ["é", "tipo", "né", "hã"],
  de: ["äh", "ähm", "öh", "hm"],
};
const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, "");

/**
 * Filler words to cut. Always-fillers ("um", "uh") count everywhere; "like" and "you know" count only when set
 * off by commas ("so, like, …"), so a sentence like "I like it" is left alone.
 */
export function fillerRanges(words: Word[], language = "en"): Range[] {
  const always = new Set(FILLERS[language.slice(0, 2)] ?? FILLERS.en!);
  const out: Range[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const prev = words[i - 1];
    const b = bare(w.w);
    if (always.has(b)) { out.push({ s: w.s, e: w.e }); continue; }
    if (language.startsWith("en")) {
      const setOff = /,$/.test(w.w) || (prev ? /,$/.test(prev.w) : false);
      if (b === "like" && setOff) out.push({ s: w.s, e: w.e });
      const n = words[i + 1];
      if (b === "you" && n && bare(n.w) === "know" && /,$/.test(n.w)) { out.push({ s: w.s, e: n.e }); i += 1; }
    }
  }
  return out;
}

/** Counts shown on the Nelio AI tool rows ("12 pauses, saves 0:09", "“um”, “like”: 7 found"). */
export function cleanupSummary(words: Word[], language = "en"): { pauses: number; pauseMs: number; fillers: number; fillerWords: string[] } {
  const pauses = silenceRanges(words);
  const fillers = fillerRanges(words, language);
  const found = new Set<string>();
  for (const f of fillers) for (const w of words) if (w.s >= f.s && w.e <= f.e) found.add(bare(w.w));
  return { pauses: pauses.length, pauseMs: pauses.reduce((a, r) => a + r.e - r.s, 0), fillers: fillers.length, fillerWords: [...found].slice(0, 3) };
}

// ------------------------------------------------------------------ captions on the timeline

/** Transcript words of every video clip, moved to timeline time (speed applied). */
export function timelineWords(t: Timeline, wordsByAsset: Record<string, Word[] | undefined>): Word[] {
  const out: Word[] = [];
  for (const p of mainPositions(t)) {
    const words = wordsByAsset[p.clip.assetId] ?? [];
    for (const w of words) {
      if (w.e <= p.clip.inMs || w.s >= p.clip.outMs) continue;
      const s = p.startMs + Math.max(0, (w.s - p.clip.inMs) / p.clip.speed);
      const e = p.startMs + Math.min(clipDuration(p.clip), (w.e - p.clip.inMs) / p.clip.speed);
      out.push({ ...w, s: Math.round(s), e: Math.round(e) });
    }
  }
  return out;
}

export interface CaptionLine { key: string; start: number; end: number; text: string; edited: boolean }

/** Caption lines for the Captions panel and the renderer, with the user's edits applied. */
export function captionLines(t: Timeline, words: Word[]): CaptionLine[] {
  const style = EDITOR_CAPTION_STYLES[t.captions.style];
  if (t.captions.lines) {
    return t.captions.lines.filter((l) => l.e > l.s && l.text.trim()).map((l) => {
      const key = String(l.s);
      const over = t.captions.overrides[key];
      return { key, start: l.s, end: l.e, text: over ?? (style.upper ? l.text.toUpperCase() : l.text), edited: true };
    });
  }
  const lines: CaptionLine[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    const start = cur[0]!.s;
    const key = String(start);
    const raw = cur.map((w) => w.w).join(" ");
    const over = t.captions.overrides[key];
    lines.push({ key, start, end: cur[cur.length - 1]!.e, text: over ?? (style.upper ? raw.toUpperCase() : raw), edited: over !== undefined });
    cur = [];
  };
  for (const w of words) {
    const prev = cur[cur.length - 1];
    if (cur.length >= style.words || (prev && (w.s - prev.e > 600 || /[.?!]$/.test(prev.w)))) flush();
    cur.push(w);
  }
  flush();
  return lines;
}

// ------------------------------------------------------------------ describing changes and costs

/** "Preview: 0:42 → 0:30" and the cut count (ED-02 AI edit preview). */
export function describeEdit(before: Timeline, after: Timeline): { from: string; to: string; cuts: number } {
  const a = new Set(video(before).clips.map((c) => c.id));
  const added = video(after).clips.filter((c) => !a.has(c.id)).length;
  const removed = video(before).clips.length - video(after).clips.filter((c) => a.has(c.id)).length;
  return { from: editorClock(duration(before)), to: editorClock(duration(after)), cuts: Math.max(added, removed, 0) };
}

/** Credits for a Nelio AI edit: per started minute processed (Studio plan "Editor, AI tools"). Provisional. */
export function aiEditEstimate(durationMs: number): number {
  return Math.max(1, Math.ceil(durationMs / 60_000));
}

export const editorProjectStatus = (p: { exported: boolean; translatedFrom?: string | null }): "Draft" | "Exported" | "Translated" =>
  p.translatedFrom ? "Translated" : p.exported ? "Exported" : "Draft";

/** ED-01 card time, as the board writes it: "edited 2 min ago", "yesterday", "2 days ago", "last week", "12 Nov". */
export function editedAgo(at: Date, now: Date, tz = "UTC"): string {
  const s = Math.max(0, Math.round((now.getTime() - at.getTime()) / 1000));
  if (s < 60) return "edited just now";
  if (s < 3600) return `edited ${Math.floor(s / 60)} min ago`;
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
  const days = Math.round((Date.parse(day(now)) - Date.parse(day(at))) / 86_400_000);
  if (days <= 0) return `edited ${Math.floor(s / 3600)} h ago`;
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 14) return "last week";
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short" }).format(at);
}

/** Where a project came from, for the card when it has no export yet ("0:15 · Generate"). */
export const EDITOR_ORIGIN_LABEL: Record<string, string> = { generate: "Generate", transform: "Transform", template: "Template", translation: "Translate" };

// ------------------------------------------------------------------ cutting by timeline time (Nelio AI plans)

/**
 * Removes ranges given in timeline time from the video track, splitting clips where needed (speed applied).
 * Overlay, text and audio clips keep their place.
 */
export function cutTimelineRanges(t: Timeline, ranges: Range[]): { timeline: Timeline; cuts: number; savedMs: number } {
  const next = clone(t);
  const merged = mergeRanges(ranges);
  let cuts = 0;
  let saved = 0;
  const out: EditorClip[] = [];
  const positions = new Map(mainPositions(next).map((p) => [p.clip.id, p]));
  for (const c of video(next).clips) {
    const p = positions.get(c.id);
    if (c.kind !== "media" || !p) { out.push(c); continue; }
    let pieces: Range[] = [{ s: c.inMs, e: c.outMs }];
    for (const r of merged) {
      const a = Math.max(r.s, p.startMs), b = Math.min(r.e, p.endMs);
      if (b <= a) continue;
      const src = { s: c.inMs + Math.round((a - p.startMs) * c.speed), e: c.inMs + Math.round((b - p.startMs) * c.speed) };
      pieces = pieces.flatMap((x) => {
        if (src.e <= x.s || src.s >= x.e) return [x];
        cuts += 1;
        saved += (Math.min(src.e, x.e) - Math.max(src.s, x.s)) / c.speed;
        return [{ s: x.s, e: Math.max(x.s, src.s) }, { s: Math.min(x.e, src.e), e: x.e }].filter((y) => y.e - y.s >= LIMITS_EDITOR.minClipMs);
      });
    }
    pieces.forEach((x, i) => out.push({ ...c, id: i === 0 ? c.id : newId(), inMs: x.s, outMs: x.e, ...(i > 0 ? { transitionIn: undefined, fadeInMs: 0 } : {}), ...(i < pieces.length - 1 ? { fadeOutMs: 0 } : {}) }));
  }
  video(next).clips = out;
  return { timeline: next, cuts, savedMs: Math.round(saved) };
}

/**
 * Keeps only [startMs, endMs) of the timeline ("find the strongest 30 seconds"), optionally cutting more ranges
 * inside it (same timeline time). Overlay, text and audio clips move back by the start.
 */
export function keepTimelineRange(t: Timeline, startMs: number, endMs: number, alsoCut: Range[] = []): Timeline {
  const total = duration(t);
  const s = Math.max(0, Math.min(startMs, total));
  const e = Math.max(s, Math.min(endMs, total));
  if (e - s < LIMITS_EDITOR.minClipMs) return t;
  const cut = cutTimelineRanges(t, [{ s: 0, e: s }, { s: e, e: Math.max(total, e) + 1 }, ...alsoCut]).timeline;
  for (const tr of cut.tracks) {
    if (tr.kind === "video") continue;
    tr.clips = tr.clips.flatMap((c): EditorClip[] => {
      const a = Math.max(c.atMs, s), b = Math.min(c.atMs + clipDuration(c), e);
      if (b - a < LIMITS_EDITOR.minClipMs) return [];
      if (c.kind === "text") return [{ ...c, atMs: a - s, durMs: b - a }];
      const from = c.inMs + Math.round((a - c.atMs) * c.speed);
      return [{ ...c, atMs: a - s, inMs: from, outMs: from + Math.round((b - a) * c.speed) }];
    });
  }
  return cut;
}

// ------------------------------------------------------------------ what changed since the last save (ED-02 Unsaved)

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** "Trim and caption size changed since your last save." Empty when nothing changed. */
export function describeTimelineChanges(saved: Timeline, now: Timeline): string {
  const parts: string[] = [];
  const v0 = video(saved).clips, v1 = video(now).clips;
  const ids0 = v0.map((c) => c.id).join(), ids1 = v1.map((c) => c.id).join();
  const sorted = (ids: string) => ids.split(",").sort().join();
  if (v0.length !== v1.length) parts.push(v1.length > v0.length ? "Cuts" : "Clips");
  else if (ids0 !== ids1 && sorted(ids0) === sorted(ids1)) parts.push("Clip order");
  else if (v0.some((c, i) => { const d = v1[i]; return c.kind === "media" && d?.kind === "media" && (c.inMs !== d.inMs || c.outMs !== d.outMs); })) parts.push("Trim");
  const strip = (cs: EditorClip[]) => cs.map((c) => (c.kind === "media" ? { ...c, inMs: 0, outMs: 0 } : c));
  if (v0.length === v1.length && ids0 === ids1 && !sameJson(strip(v0), strip(v1))) parts.push("Clip settings");
  const track = (t: Timeline, k: TrackKind) => t.tracks.find((x) => x.kind === k);
  if (!sameJson(track(saved, "text"), track(now, "text"))) parts.push("Text");
  if (!sameJson(track(saved, "overlay"), track(now, "overlay"))) parts.push("Overlay");
  if (!sameJson(track(saved, "voice"), track(now, "voice")) || !sameJson(track(saved, "music"), track(now, "music")) || saved.enhanceVoice !== now.enhanceVoice) parts.push("Audio");
  if (saved.captions.style !== now.captions.style) parts.push("Caption style");
  if (saved.captions.sizePct !== now.captions.sizePct) parts.push("Caption size");
  if (saved.captions.enabled !== now.captions.enabled || saved.captions.highlightKeywords !== now.captions.highlightKeywords || saved.captions.language !== now.captions.language || !sameJson(saved.captions.overrides, now.captions.overrides)) parts.push("Captions");
  if (saved.hook !== now.hook) parts.push("Hook");
  if (saved.format !== now.format) parts.push("Format");
  if (!parts.length) return "";
  const named = parts.map((p, i) => (i === 0 ? p : p.charAt(0).toLowerCase() + p.slice(1)));
  const list = named.length === 1 ? named[0] : `${named.slice(0, -1).join(", ")} and ${named.at(-1)}`;
  return `${list} changed since your last save.`;
}

// ------------------------------------------------------------------ Nelio AI edits (ED-02)

/**
 * The Nelio AI rows on ED-02. Silences, filler words and Enhance voice are worked out from the transcript and
 * the settings, so they are free and instant. "Ask Nelio AI" uses the reasoning model and costs credits.
 * Reframe and beat sync need speaker tracking and beat detection (D-4S-1), so they show "Coming soon".
 */
export const AI_EDIT_ACTIONS = {
  silences: { label: "Remove silences", gated: false },
  fillers: { label: "Remove filler words", gated: false },
  reframe: { label: "Auto reframe to 9:16", gated: true },
  enhance_voice: { label: "Enhance voice", gated: false },
  beat_sync: { label: "Beat-sync cuts to music", gated: true },
  ask: { label: "Ask Nelio AI", gated: false },
} as const;
export type AiEditAction = keyof typeof AI_EDIT_ACTIONS;
export const isAiEditAction = (v: string): v is AiEditAction => v in AI_EDIT_ACTIONS;

/** Silences or filler words removed from every video on the timeline, using each one's transcript. */
export function cleanupEdit(t: Timeline, wordsByAsset: Record<string, Word[] | undefined>, kind: "silences" | "fillers", language = "en"): { timeline: Timeline; cuts: number; savedMs: number } {
  let next = t;
  let cuts = 0;
  let savedMs = 0;
  for (const assetId of new Set(video(t).clips.flatMap((c) => (c.kind === "media" ? [c.assetId] : [])))) {
    const words = wordsByAsset[assetId] ?? [];
    const ranges = kind === "silences" ? silenceRanges(words) : fillerRanges(words, language);
    if (!ranges.length) continue;
    const r = removeSourceRanges(next, assetId, ranges);
    next = r.timeline;
    cuts += r.cuts;
    savedMs += r.savedMs;
  }
  return { timeline: next, cuts, savedMs };
}

/** What "Ask Nelio AI" decided to do. Times are timeline milliseconds; null fields stay as they are. */
export interface EditPlan {
  understood: boolean;
  summary: string;
  keep: Range | null;
  cuts: Range[];
  removeSilences: boolean;
  removeFillers: boolean;
  tightenCaptions: boolean;
  hook: string | null;
  captionStyle: EditorCaptionStyle | null;
  captionSizePct: number | null;
  highlightKeywords: boolean | null;
  enhanceVoice: boolean | null;
}

/** The steps shown while an edit runs ("Find the strongest 30 seconds", "Cut pauses and filler", "Tighten captions"). */
export function planSteps(plan: EditPlan): string[] {
  const steps: string[] = [];
  if (plan.keep) steps.push(`Find the strongest ${Math.max(1, Math.round((plan.keep.e - plan.keep.s) / 1000))} seconds`);
  if (plan.cuts.length || plan.removeSilences || plan.removeFillers) {
    steps.push(plan.removeSilences && plan.removeFillers ? "Cut pauses and filler" : plan.removeSilences ? "Cut pauses" : plan.removeFillers ? "Cut filler words" : "Make the cuts");
  }
  if (plan.hook !== null) steps.push("Write the hook");
  if (plan.captionStyle || plan.captionSizePct !== null || plan.highlightKeywords !== null) steps.push("Restyle captions");
  if (plan.tightenCaptions) steps.push("Tighten captions");
  if (plan.enhanceVoice !== null) steps.push("Enhance voice");
  return steps;
}

/** One step of a running edit, stored on the edit so every open editor shows the same progress. */
export interface AiStep { label: string; state: "done" | "active" | "pending"; detail?: string }

/**
 * Applies a plan to a timeline: keep a range and cuts (original timeline time), then silences and filler words, then hook and caption
 * settings. Caption rewrites ("Tighten captions") are applied afterwards with `applyCaptionRewrites`.
 */
export function applyEditPlan(t: Timeline, plan: EditPlan, wordsByAsset: Record<string, Word[] | undefined>): { timeline: Timeline; cuts: number } {
  let next = clone(t);
  let cuts = 0;
  // Keep and cuts are both in the original timeline time, so they're applied in one pass.
  const keep = plan.keep;
  if (keep) {
    next = keepTimelineRange(next, keep.s, keep.e, plan.cuts);
    cuts += plan.cuts.filter((c) => c.e > keep.s && c.s < keep.e).length;
  } else if (plan.cuts.length) {
    const r = cutTimelineRanges(next, plan.cuts);
    next = r.timeline;
    cuts += r.cuts;
  }
  for (const kind of ["silences", "fillers"] as const) {
    if (kind === "silences" ? !plan.removeSilences : !plan.removeFillers) continue;
    const r = cleanupEdit(next, wordsByAsset, kind, next.captions.language);
    next = r.timeline;
    cuts += r.cuts;
  }
  if (plan.hook !== null) next.hook = plan.hook.trim().slice(0, 120);
  if (plan.captionStyle) next.captions.style = plan.captionStyle;
  if (plan.captionSizePct !== null) next.captions.sizePct = Math.min(140, Math.max(80, Math.round(plan.captionSizePct / 10) * 10));
  if (plan.highlightKeywords !== null) next.captions.highlightKeywords = plan.highlightKeywords;
  if (plan.enhanceVoice !== null) next.enhanceVoice = plan.enhanceVoice;
  // Cuts move caption lines, so earlier line edits no longer line up.
  if (cuts || plan.keep) next.captions.overrides = {};
  return { timeline: next, cuts };
}

/** Tightened caption lines from Nelio AI, keyed by line start. Lines that no longer exist are ignored. */
export function applyCaptionRewrites(t: Timeline, words: Word[], rewrites: { key: string; text: string }[]): { timeline: Timeline; changed: number } {
  const next = clone(t);
  const keys = new Set(captionLines(next, words).map((l) => l.key));
  let changed = 0;
  for (const r of rewrites) {
    const text = r.text.trim().slice(0, 200);
    if (!keys.has(r.key) || !text) continue;
    next.captions.overrides[r.key] = text;
    changed += 1;
  }
  return { timeline: next, changed };
}

/** The line under "Preview: 0:42 → 0:30": "9 cuts, captions tightened, new hook at the start." */
export function describePlanResult(before: Timeline, after: Timeline, extra: { cuts: number; captions: number; keptMs?: number }): string {
  const parts: string[] = [];
  if (extra.keptMs) parts.push(`kept the strongest ${Math.max(1, Math.round(extra.keptMs / 1000))} seconds`);
  if (extra.cuts) parts.push(`${extra.cuts} cut${extra.cuts === 1 ? "" : "s"}`);
  if (extra.captions) parts.push("captions tightened");
  if (before.hook !== after.hook && after.hook) parts.push("new hook at the start");
  if (before.captions.style !== after.captions.style || before.captions.sizePct !== after.captions.sizePct || before.captions.highlightKeywords !== after.captions.highlightKeywords) parts.push("captions restyled");
  if (before.enhanceVoice !== after.enhanceVoice) parts.push(after.enhanceVoice ? "voice enhanced" : "voice enhancement off");
  if (!parts.length) return "No changes.";
  const text = parts.join(", ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}
