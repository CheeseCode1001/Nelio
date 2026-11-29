import type { Word } from "./clips";
import BENCHMARK_RESULTS from "./translation-benchmark.json";

/**
 * Nelio Studio Translate, subtitles (TR-01 to TR-04, Milestone 4S). Languages follow B-17: a first wave of ten
 * major languages, then a second wave. A language can only be picked once its pair has passed the benchmark
 * (`translation-benchmark.json`, written by the worker's benchmark script).
 */

export interface LanguageInfo { name: string; wave: 1 | 2; rtl?: boolean; /** Reading speed in characters per second for subtitles. */ cps: number }

export const LANGUAGES: Record<string, LanguageInfo> = {
  en: { name: "English", wave: 1, cps: 17 },
  es: { name: "Spanish", wave: 1, cps: 17 },
  fr: { name: "French", wave: 1, cps: 17 },
  pt: { name: "Portuguese", wave: 1, cps: 17 },
  ar: { name: "Arabic", wave: 1, rtl: true, cps: 15 },
  zh: { name: "Mandarin Chinese", wave: 1, cps: 9 },
  hi: { name: "Hindi", wave: 1, cps: 15 },
  de: { name: "German", wave: 1, cps: 17 },
  ja: { name: "Japanese", wave: 1, cps: 9 },
  ru: { name: "Russian", wave: 1, cps: 17 },
  id: { name: "Indonesian", wave: 2, cps: 17 },
  bn: { name: "Bengali", wave: 2, cps: 15 },
  tr: { name: "Turkish", wave: 2, cps: 17 },
  ko: { name: "Korean", wave: 2, cps: 10 },
  it: { name: "Italian", wave: 2, cps: 17 },
  sw: { name: "Swahili", wave: 2, cps: 17 },
  pcm: { name: "Nigerian Pidgin", wave: 2, cps: 17 },
  yo: { name: "Yoruba", wave: 2, cps: 15 },
  ha: { name: "Hausa", wave: 2, cps: 15 },
  ig: { name: "Igbo", wave: 2, cps: 15 },
};
export const languageName = (code: string): string => LANGUAGES[code]?.name ?? LANGUAGES[code.slice(0, 2)]?.name ?? code.toUpperCase();
/** The two- or three-letter badge on the boards ("FR", "YO"). */
export const languageBadge = (code: string): string => code.toUpperCase();

// ------------------------------------------------------------------ the benchmark gate (B-17)

/** Pass marks for a language pair. */
export const BENCHMARK_BAR = {
  /** Meaning kept, judged by translating back and comparing (0–100). */
  backTranslation: 80,
  /** Share of glossary terms kept exactly. */
  glossary: 1,
  /** Share of lines that fit their timing at the language's reading speed. */
  fit: 0.9,
} as const;

export interface BenchmarkResult {
  pair: string;
  backTranslation: number;
  glossary: number;
  fit: number;
  /** Credits per minute of video at the current estimate, and the measured model use. */
  creditsPerMinute: number;
  tokensPerMinute: number;
  /** Open for use: the automated bar met and, for second-wave languages, a native speaker reviewed the samples. */
  passed: boolean;
  /** The automated bar alone. */
  automatedPass?: boolean;
  /** A native speaker checked the samples (needed for second-wave languages, D-4S-9). */
  humanReviewed?: boolean;
  note?: string;
  measuredAt: string;
  samples: { source: string; target: string; back: string }[];
}

export const BENCHMARK = BENCHMARK_RESULTS as unknown as { fixture: string; results: Record<string, BenchmarkResult> };

export function benchmarkPasses(r: Pick<BenchmarkResult, "backTranslation" | "glossary" | "fit">): boolean {
  return r.backTranslation >= BENCHMARK_BAR.backTranslation && r.glossary >= BENCHMARK_BAR.glossary && r.fit >= BENCHMARK_BAR.fit;
}

/** Whether `from → to` passed the benchmark, so the language can be picked in TR-02. */
export function pairReady(from: string, to: string): boolean {
  return Boolean(BENCHMARK.results[`${from.slice(0, 2)}-${to}`]?.passed);
}

// ------------------------------------------------------------------ lines

/** One subtitle line: timing in source time, the speaker, the source text and the translation. */
export interface TranslationLine {
  key: string;
  start: number;
  end: number;
  speaker: number;
  source: string;
  target: string;
  /** The person changed the translation by hand. */
  edited: boolean;
}

/**
 * Splits transcript words into subtitle lines: a new line at a sentence end, a speaker change, a pause, or when a
 * line would pass about 6 seconds or 84 characters.
 */
export function sourceLines(words: Word[]): Omit<TranslationLine, "target" | "edited">[] {
  const out: Omit<TranslationLine, "target" | "edited">[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    out.push({ key: String(cur[0]!.s), start: cur[0]!.s, end: cur[cur.length - 1]!.e, speaker: cur[0]!.sp, source: cur.map((w) => w.w).join(" ") });
    cur = [];
  };
  for (const w of words) {
    const prev = cur[cur.length - 1];
    const text = cur.map((x) => x.w).join(" ");
    if (prev && (/[.?!]$/.test(prev.w) || w.sp !== prev.sp || w.s - prev.e > 700 || w.e - cur[0]!.s > 6000 || text.length + w.w.length > 84)) flush();
    cur.push(w);
  }
  flush();
  return out;
}

/** How a line fits its slot at the language's reading speed. `overMs` > 0 is the TR-03 "too long" state. */
export function lineFit(line: Pick<TranslationLine, "start" | "end" | "target">, language: string): { needMs: number; slotMs: number; overMs: number } {
  const cps = LANGUAGES[language]?.cps ?? 17;
  const chars = [...line.target.replace(/\s+/g, " ").trim()].length;
  const needMs = Math.round((chars / cps) * 1000);
  const slotMs = line.end - line.start;
  return { needMs, slotMs, overMs: Math.max(0, needMs - slotMs) };
}
/** Lines that run past their slot by more than a short grace. */
export const tooLong = (line: Pick<TranslationLine, "start" | "end" | "target">, language: string): boolean => lineFit(line, language).overMs > 300;

// ------------------------------------------------------------------ glossary

export interface GlossaryEntry { term: string; mode: "keep" | "fixed"; translations: Record<string, string> }

/** What a term must appear as in the translation: itself (keep) or its fixed translation. */
export function glossaryTarget(g: GlossaryEntry, language: string): string {
  return g.mode === "fixed" ? g.translations[language] ?? g.term : g.term;
}

const has = (text: string, term: string) => text.toLocaleLowerCase().includes(term.toLocaleLowerCase());

/** Terms used in the source line that are missing from its translation. */
export function glossaryMisses(line: Pick<TranslationLine, "source" | "target">, glossary: GlossaryEntry[], language: string): string[] {
  return glossary.filter((g) => has(line.source, g.term) && !has(line.target, glossaryTarget(g, language))).map((g) => g.term);
}

// ------------------------------------------------------------------ estimate and files

/** Credits to translate subtitles: per started minute, per language (provisional, as the Editor's AI edits). */
export function translateEstimate(durationMs: number, languages: number): number {
  return Math.max(1, Math.ceil(durationMs / 60_000)) * Math.max(0, languages);
}

const srtTime = (ms: number) => {
  const t = Math.max(0, Math.round(ms));
  const h = Math.floor(t / 3_600_000), m = Math.floor((t % 3_600_000) / 60_000), s = Math.floor((t % 60_000) / 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(t % 1000).padStart(3, "0")}`;
};

/** A subtitle file (SubRip) of the translated lines, for "Download subtitles". */
export function buildSrt(lines: Pick<TranslationLine, "start" | "end" | "target">[]): string {
  return lines
    .filter((l) => l.target.trim() && l.end > l.start)
    .map((l, i) => `${i + 1}\n${srtTime(l.start)} --> ${srtTime(l.end)}\n${l.target.trim()}\n`)
    .join("\n");
}
