import { db, glossary as loadGlossary } from "@nelio/db";
import { LANGUAGES, glossaryTarget, languageName, translateEstimate, type GlossaryEntry, type TranslationLine } from "@nelio/domain";
import { z } from "zod";
import { NELIO_AI_MODEL, NelioAiDeclined, NelioAiUnavailable, ai, isRetryableAiError } from "./nelio-ai";
import { RetryableStepError, type StepHandler } from "./step-types";

/**
 * Translate subtitles with Nelio AI (B-17: the primary translator). Lines go in batches with their timing, the
 * speaker and the glossary; the reply keeps every key. Each line is written to read within its slot.
 */

const Out = z.object({ lines: z.array(z.object({ key: z.string(), text: z.string().max(400) })) });
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["lines"],
  properties: { lines: { type: "array", items: { type: "object", additionalProperties: false, required: ["key", "text"], properties: { key: { type: "string" }, text: { type: "string" } } } } },
} as const;

export interface Usage { input: number; output: number }

function glossaryRules(g: GlossaryEntry[], language: string): string {
  if (!g.length) return "No glossary.";
  return g.map((x) => (x.mode === "keep" ? `- "${x.term}": never translate, write it exactly as "${x.term}".` : `- "${x.term}": always translate as "${glossaryTarget(x, language)}".`)).join("\n");
}

/** Translates subtitle lines into `language`. Returns the text per key and the model use. */
export async function translateLines(args: { lines: Pick<TranslationLine, "key" | "start" | "end" | "speaker" | "source">[]; from: string; to: string; glossary: GlossaryEntry[]; signal?: AbortSignal }): Promise<{ texts: Record<string, string>; usage: Usage }> {
  const cps = LANGUAGES[args.to]?.cps ?? 17;
  const texts: Record<string, string> = {};
  const usage: Usage = { input: 0, output: 0 };
  for (let i = 0; i < args.lines.length; i += 60) {
    const batch = args.lines.slice(i, i + 60);
    const content = [
      `Translate these subtitle lines from ${languageName(args.from)} into ${languageName(args.to)}.`,
      `Each line must be readable in its time slot: at most about ${cps} characters per second of its slot. If needed, say the same thing more briefly, but never drop meaning that matters.`,
      `Glossary:\n${glossaryRules(args.glossary, args.to)}`,
      "Lines (key | seconds | speaker | text):",
      ...batch.map((l) => `${l.key} | ${((l.end - l.start) / 1000).toFixed(1)} s | S${l.speaker + 1} | ${l.source}`),
    ].join("\n");
    const res = await ai().beta.messages.create(
      {
        model: NELIO_AI_MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
        system: "You are Nelio AI, translating subtitles for short social videos. Keep the speaker's voice and tone, keep names, numbers and currencies as said, and use natural everyday language for the audience. Return every key exactly once.",
        messages: [{ role: "user", content }],
      },
      { signal: args.signal },
    );
    usage.input += res.usage.input_tokens;
    usage.output += res.usage.output_tokens;
    if (res.stop_reason === "refusal") throw new NelioAiDeclined("Nelio AI couldn’t translate this video.");
    const block = res.content.find((b) => b.type === "text");
    if (!block || block.type !== "text") throw new Error("Nelio AI returned no translation.");
    for (const l of Out.parse(JSON.parse(block.text)).lines) texts[l.key] = l.text.trim();
  }
  return { texts, usage };
}

const translateStep: StepHandler = async (ctx) => {
  const client = db();
  const track = await client.translationTrack.findUnique({ where: { stepId: ctx.stepId }, select: { id: true, jobId: true, workspaceId: true, language: true, lines: true } });
  if (!track) return { status: "blocked", reason: "missing", text: "This translation was deleted." };
  const job = await client.translationJob.findUnique({ where: { id: track.jobId }, select: { sourceLanguage: true, deletedAt: true, assetId: true } });
  if (!job || job.deletedAt) return { status: "blocked", reason: "missing", text: "This translation was deleted." };
  const asset = await client.mediaAsset.findUnique({ where: { id: job.assetId }, select: { durationSec: true, deletedAt: true } });
  if (!asset || asset.deletedAt) return { status: "blocked", reason: "source", text: "The video was deleted." };
  await client.translationTrack.update({ where: { id: track.id }, data: { status: "translating", statusText: null } });
  const lines = track.lines as unknown as TranslationLine[];
  try {
    const { texts } = await translateLines({ lines, from: job.sourceLanguage, to: track.language, glossary: await loadGlossary(client, track.workspaceId), signal: ctx.signal });
    const missing = lines.filter((l) => !texts[l.key]).length;
    if (missing > Math.max(1, lines.length * 0.05)) throw new RetryableStepError(`${missing} lines came back empty`);
    const next = lines.map((l) => ({ ...l, target: texts[l.key] ?? l.target, edited: false }));
    await client.translationTrack.update({ where: { id: track.id }, data: { lines: next as object, status: "ready", statusText: null } });
    return { status: "done", actualCredits: translateEstimate(Math.round((asset.durationSec ?? 0) * 1000), 1), detail: `${languageName(track.language)} · ${next.length} lines` };
  } catch (e) {
    if (e instanceof NelioAiUnavailable) return { status: "blocked", reason: "not_available", text: e.message };
    if (e instanceof NelioAiDeclined) return { status: "blocked", reason: "declined", text: e.message };
    if (isRetryableAiError(e)) throw new RetryableStepError("Nelio AI is busy");
    throw e;
  }
};

export const TRANSLATE_HANDLERS: Record<string, StepHandler> = { translate_lines: translateStep };
