import { CLIP_FORMATS, assColour, assText, assTime, type Word } from "./clips";
import {
  captionLines, cleanupEdit, duration, emptyTimeline, timelineFrom, video,
  type EditorCaptionStyle, type EditorFormat, type TextClip, type TextStyle, type Timeline,
} from "./editor";
import { renderEstimate } from "./media";

/**
 * Nelio Studio Editor export (ED-03) and templates (ED-04): sizes, the estimate, the burn-in file for captions,
 * hook and text, and templates as saved layouts.
 */

// ------------------------------------------------------------------ export settings

export const EXPORT_RESOLUTIONS = {
  "720p": { label: "720p", scale: 2 / 3, gated: false },
  "1080p": { label: "1080p", scale: 1, gated: false },
  /** 4K needs the plan gate and the rendering benchmark (D-4S-1). */
  "4k": { label: "4K", scale: 2, gated: true },
} as const;
export type ExportResolution = keyof typeof EXPORT_RESOLUTIONS;
export const isExportResolution = (v: string): v is ExportResolution => v in EXPORT_RESOLUTIONS && !EXPORT_RESOLUTIONS[v as ExportResolution].gated;

/** Output size in pixels (even numbers). */
export function exportSize(format: EditorFormat, resolution: ExportResolution): { width: number; height: number } {
  const f = CLIP_FORMATS[format];
  const s = EXPORT_RESOLUTIONS[resolution].scale;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(f.width * s), height: even(f.height * s) };
}

/** Credits for an Editor export: the same rate as a Clipping Studio render, by length. */
export const editorExportEstimate = (durationMs: number): number => renderEstimate(durationMs / 1000);

export interface ExportSettings { format: EditorFormat; resolution: ExportResolution; burnCaptions: boolean }

// ------------------------------------------------------------------ burn-in file (ASS)

const STOP = new Set(["about", "because", "before", "every", "everyone", "nobody", "should", "there", "their", "these", "those", "would", "could", "which", "where", "while"]);
/** "Highlight keywords": the longer content words of a line. */
const isKeyword = (w: string) => {
  const b = w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return b.length >= 6 && !STOP.has(b);
};

const TEXT_STYLE_NAME: Record<TextStyle, string> = { title: "Title", lower_third: "Lower", sticker: "Sticker", body: "Body" };

/**
 * The captions, hook and text clips of a timeline as an ASS file in the format's own size (1080 wide); the
 * renderer scales it to the export resolution. `words` are timeline words (see `timelineWords`).
 */
export function buildEditorAss(t: Timeline, words: Word[], o: { font: string; accent?: string; burnCaptions: boolean }): string {
  const { width, height } = CLIP_FORMATS[t.format];
  const base = Math.round((t.format === "16:9" ? 54 : 74) * (t.captions.sizePct / 100));
  const accent = o.accent ?? "#FFD43B";
  const ink = "#0B0B14", white = "#FFFFFF", lime = "#B6F24A", pink = "#FF7CCB";
  const capMargin = Math.round(height * (t.format === "9:16" ? 0.24 : 0.12));
  const caption = {
    bold_pop: `Style: Caption,${o.font},${base},${assColour(white)},${assColour(white)},${assColour(ink)},${assColour(ink, 0x40)},0,0,0,0,100,100,0,0,1,${Math.round(base / 10)},2,2,60,60,${capMargin},1`,
    clean: `Style: Caption,${o.font},${Math.round(base * 0.82)},${assColour(white)},${assColour(white)},${assColour(ink, 0x60)},${assColour(ink, 0x80)},0,0,0,0,100,100,0,0,1,2,3,2,80,80,${capMargin},1`,
    neon: `Style: Caption,${o.font},${base},${assColour(lime)},${assColour(lime)},${assColour(ink)},${assColour(lime, 0x90)},0,0,0,0,100,100,0,0,1,${Math.round(base / 8)},4,2,60,60,${capMargin},1`,
    // Karaoke: words start white and fill with the accent as they're spoken (\kf).
    karaoke: `Style: Caption,${o.font},${Math.round(base * 0.9)},${assColour(accent)},${assColour(white)},${assColour(ink)},${assColour(ink, 0x40)},0,0,0,0,100,100,0,0,1,${Math.round(base / 10)},2,2,60,60,${capMargin},1`,
  }[t.captions.style];
  const lines = [
    "[Script Info]", "ScriptType: v4.00+", `PlayResX: ${width}`, `PlayResY: ${height}`, "WrapStyle: 0", "ScaledBorderAndShadow: yes", "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    caption,
    `Style: Hook,${o.font},${Math.round(base * 0.78)},${assColour(ink)},${assColour(ink)},${assColour(accent)},${assColour(accent)},0,0,0,0,100,100,0,0,3,${Math.round(base / 4)},0,8,80,80,${Math.round(height * 0.12)},1`,
    `Style: Title,${o.font},${Math.round(base * 1.05)},${assColour(white)},${assColour(white)},${assColour(ink)},${assColour(ink, 0x40)},0,0,0,0,100,100,0,0,1,${Math.round(base / 9)},2,8,60,60,0,1`,
    `Style: Lower,${o.font},${Math.round(base * 0.62)},${assColour(white)},${assColour(white)},${assColour(ink, 0x50)},${assColour(ink, 0x50)},0,0,0,0,100,100,0,0,3,${Math.round(base / 5)},0,1,0,0,0,1`,
    `Style: Sticker,${o.font},${Math.round(base * 0.8)},${assColour(ink)},${assColour(ink)},${assColour(pink)},${assColour(pink)},0,0,0,0,100,100,0,0,3,${Math.round(base / 5)},0,8,0,0,0,1`,
    `Style: Body,${o.font},${Math.round(base * 0.7)},${assColour(white)},${assColour(white)},${assColour(ink)},${assColour(ink, 0x40)},0,0,0,0,100,100,0,0,1,${Math.round(base / 12)},2,5,80,80,0,1`,
    "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  const total = duration(t);
  if (t.hook.trim()) lines.push(`Dialogue: 3,${assTime(0)},${assTime(Math.min(3000, total))},Hook,,0,0,0,,${assText(t.hook.toUpperCase())}`);

  if (o.burnCaptions && t.captions.enabled) {
    for (const l of captionLines(t, words)) {
      if (l.end <= l.start) continue;
      // Captions give way to the hook card for its first 3 s.
      const start = t.hook.trim() ? Math.max(l.start, 3000) : l.start;
      if (start >= l.end) continue;
      let text = assText(l.text);
      if (t.captions.style === "karaoke" && !l.edited) {
        const ws = words.filter((w) => w.s >= l.start && w.e <= l.end);
        if (ws.length) text = ws.map((w, i) => `{\\kf${Math.max(1, Math.round(((ws[i + 1]?.s ?? l.end) - w.s) / 10))}}${assText(w.w)}`).join(" ");
      } else if (t.captions.highlightKeywords) {
        text = l.text.split(" ").map((w) => (isKeyword(w) ? `{\\c${assColour(accent)}}${assText(w)}{\\r}` : assText(w))).join(" ");
      }
      lines.push(`Dialogue: 0,${assTime(start)},${assTime(l.end)},Caption,,0,0,0,,${text}`);
    }
  }

  const text = t.tracks.find((x) => x.kind === "text")?.clips ?? [];
  for (const c of text) {
    if (c.kind !== "text") continue;
    const pos = {
      title: `\\an8\\pos(${width / 2},${Math.round(height * 0.14)})`,
      // Above the caption line (captions sit 24% up from the bottom on 9:16).
      lower_third: `\\an1\\pos(${Math.round(width * 0.06)},${Math.round(height * (t.format === "9:16" ? 0.66 : 0.72))})`,
      sticker: `\\an8\\pos(${width / 2},${Math.round(height * 0.26)})\\frz6`,
      body: `\\an5\\pos(${width / 2},${Math.round(height * 0.6)})`,
    }[c.style];
    const colour = c.color && c.style !== "sticker" ? `\\c${assColour(c.color)}` : "";
    lines.push(`Dialogue: 2,${assTime(c.atMs)},${assTime(c.atMs + c.durMs)},${TEXT_STYLE_NAME[c.style]},,0,0,0,,{${pos}${colour}}${assText(c.text)}`);
  }
  return `${lines.join("\n")}\n`;
}

// ------------------------------------------------------------------ templates (ED-04)

export const TEMPLATE_CATEGORIES = { talking_head: "Talking head", food: "Food", lists: "Lists", podcast: "Podcast", product: "Product" } as const;
export type TemplateCategory = keyof typeof TEMPLATE_CATEGORIES;

interface TemplateText { style: TextStyle; text: string; /** Fraction of the length where it starts, and how long it stays (ms). */ at: number; durMs: number }
export interface EditorTemplate {
  key: string;
  title: string;
  /** What it really does (D-4S-8): only layouts the Editor can render today. */
  sub: string;
  category: TemplateCategory;
  /** The two-word sticker on the card. */
  overlay: string;
  photo: "p1" | "p2" | "p5" | "p8" | "p10";
  format: EditorFormat;
  captions: EditorCaptionStyle;
  /** Keep only the first part of the video. */
  maxMs: number | null;
  cutSilences: boolean;
  /** The project name becomes the hook. */
  hook: boolean;
  texts: TemplateText[];
}

export const EDITOR_TEMPLATES: EditorTemplate[] = [
  { key: "talking_head", title: "Talking head + captions", sub: "Hook, cuts, bold captions", category: "talking_head", overlay: "HOOK", photo: "p5", format: "9:16", captions: "bold_pop", maxMs: null, cutSilences: true, hook: true, texts: [] },
  { key: "recipe_30", title: "Recipe in 30 seconds", sub: "30 seconds, step titles", category: "food", overlay: "COOK", photo: "p8", format: "9:16", captions: "karaoke", maxMs: 30_000, cutSilences: true, hook: true, texts: [{ style: "title", text: "Step 1", at: 0.12, durMs: 2500 }, { style: "title", text: "Step 2", at: 0.42, durMs: 2500 }, { style: "title", text: "Step 3", at: 0.72, durMs: 2500 }] },
  { key: "before_after", title: "Before and after", sub: "Before and after titles", category: "product", overlay: "BEFORE", photo: "p8", format: "9:16", captions: "clean", maxMs: null, cutSilences: false, hook: false, texts: [{ style: "sticker", text: "BEFORE", at: 0, durMs: 3000 }, { style: "sticker", text: "AFTER", at: 0.5, durMs: 3000 }] },
  { key: "top_5", title: "Top 5 list", sub: "Numbered text, quick cuts", category: "lists", overlay: "TOP 5", photo: "p2", format: "9:16", captions: "bold_pop", maxMs: null, cutSilences: true, hook: true, texts: [5, 4, 3, 2, 1].map((n, i) => ({ style: "title" as const, text: `#${n}`, at: 0.1 + i * 0.18, durMs: 2000 })) },
  { key: "podcast", title: "Podcast clip", sub: "Square, clean captions, name card", category: "podcast", overlay: "POD", photo: "p10", format: "1:1", captions: "clean", maxMs: null, cutSilences: false, hook: false, texts: [{ style: "lower_third", text: "Your name · Your show", at: 0.02, durMs: 4000 }] },
  { key: "product_reveal", title: "Product reveal", sub: "Big title, end card", category: "product", overlay: "NEW", photo: "p1", format: "9:16", captions: "neon", maxMs: null, cutSilences: false, hook: false, texts: [{ style: "sticker", text: "NEW", at: 0, durMs: 2500 }, { style: "body", text: "Available now", at: -3000, durMs: 3000 }] },
];
export const templateFor = (key: string) => EDITOR_TEMPLATES.find((x) => x.key === key) ?? null;

/**
 * A new timeline laid out by a template: the video (trimmed, pauses cut when asked), the template's format and
 * caption style, its text in the brand kit's first colour, and the hook. Without a video, the text is laid out
 * over 15 seconds and the video track stays empty.
 */
export function templateTimeline(tpl: EditorTemplate, source: { assetId: string; durationMs: number; words?: Word[] } | null, o: { colour?: string; hook?: string; language?: string } = {}): Timeline {
  let t = source && source.durationMs >= 200 ? timelineFrom(source.assetId, 0, tpl.maxMs ? Math.min(source.durationMs, tpl.maxMs) : source.durationMs, tpl.format) : emptyTimeline(tpl.format);
  if (source && tpl.cutSilences && source.words?.length) t = cleanupEdit(t, { [source.assetId]: source.words }, "silences", o.language).timeline;
  t.captions.style = tpl.captions;
  if (tpl.hook && o.hook) t.hook = o.hook.slice(0, 60);
  const len = video(t).clips.length ? duration(t) : 15_000;
  const textTrack = t.tracks.find((x) => x.kind === "text")!;
  tpl.texts.forEach((x, i) => {
    const at = Math.max(0, Math.round(x.at < 0 ? len + x.at : len * x.at));
    const dur = Math.max(500, Math.min(x.durMs, len - at));
    const clip: TextClip = { id: `tpl${i}`, kind: "text", text: x.text, style: x.style, atMs: at, durMs: dur, ...(o.colour ? { color: o.colour } : {}) };
    textTrack.clips.push(clip);
  });
  return t;
}
