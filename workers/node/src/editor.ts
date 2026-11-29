import { db, transcriptsFor } from "@nelio/db";
import {
  EDITOR_CAPTION_STYLES, aiEditEstimate, applyCaptionRewrites, applyEditPlan, assetIds, captionLines, describePlanResult, duration, parseTimeline, planSteps,
  timelineWords, type AiStep, type EditPlan, type EditorCaptionStyle, type Timeline, type Word,
} from "@nelio/domain";
import { z } from "zod";
import { NELIO_AI_MODEL, NelioAiDeclined, NelioAiUnavailable, ai, isRetryableAiError } from "./nelio-ai";
import { RetryableStepError, type StepHandler } from "./step-types";

/**
 * ED-02 "Ask Nelio AI": the creator describes an edit in plain words; Nelio AI returns a plan limited to what the
 * Editor can really do (keep a range, cut ranges, remove pauses and filler words, hook, caption style and size,
 * tighten caption lines, enhance voice). The result is stored as a preview to accept or undo; nothing is saved.
 */

const STYLES = Object.keys(EDITOR_CAPTION_STYLES) as EditorCaptionStyle[];

const PlanSchema = z.object({
  understood: z.boolean(),
  summary: z.string().min(2).max(200),
  keep_start_s: z.number(),
  keep_end_s: z.number(),
  cuts: z.array(z.object({ start_s: z.number().nonnegative(), end_s: z.number().positive() })).max(60),
  remove_silences: z.boolean(),
  remove_fillers: z.boolean(),
  tighten_captions: z.boolean(),
  hook: z.string().max(80),
  caption_style: z.enum(["unchanged", ...STYLES] as [string, ...string[]]),
  caption_size: z.number().int(),
  highlight_keywords: z.enum(["unchanged", "on", "off"]),
  enhance_voice: z.enum(["unchanged", "on", "off"]),
});

const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: Object.keys(PlanSchema.shape),
  properties: {
    understood: { type: "boolean", description: "False if the request can't be done with these tools; then change nothing and explain in summary." },
    summary: { type: "string", description: "One short sentence telling the creator what you will change, or why you can't." },
    keep_start_s: { type: "number", description: "To keep only part of the video (e.g. 'the strongest 30 seconds'), its start in timeline seconds; -1 to keep everything." },
    keep_end_s: { type: "number", description: "End of the part to keep, in timeline seconds; -1 to keep everything. Snap both ends to line boundaries." },
    cuts: { type: "array", items: { type: "object", additionalProperties: false, required: ["start_s", "end_s"], properties: { start_s: { type: "number" }, end_s: { type: "number" } } }, description: "Extra ranges to cut, in the same timeline seconds as the transcript. Usually empty." },
    remove_silences: { type: "boolean", description: "Cut pauses between words." },
    remove_fillers: { type: "boolean", description: "Cut filler words such as 'um' and 'uh'." },
    tighten_captions: { type: "boolean", description: "Shorten caption lines without changing their meaning." },
    hook: { type: "string", description: "New on-screen hook shown at the start, 2 to 6 words; empty string to leave it unchanged." },
    caption_style: { type: "string", enum: [...STYLES, "unchanged"], description: `Caption look: ${STYLES.map((s) => `${s} = ${EDITOR_CAPTION_STYLES[s].label}`).join(", ")}.` },
    caption_size: { type: "integer", description: "Caption size in percent (80 to 140); 0 to leave it unchanged." },
    highlight_keywords: { type: "string", enum: ["unchanged", "on", "off"] },
    enhance_voice: { type: "string", enum: ["unchanged", "on", "off"], description: "Noise reduction and loudness levelling of speech." },
  },
} as const;

const PLAN_SYSTEM = `You are Nelio AI inside a short-video editor. The creator describes an edit in plain words and you return a plan.
The only tools are: keep one part of the video, cut ranges, remove pauses, remove filler words, change the on-screen hook, change caption style and size, highlight keywords, tighten caption lines, and enhance voice.
Change only what was asked. "Make it punchier" usually means removing pauses and filler words and tightening captions. "The strongest N seconds" means keeping the N-second part that works best on its own, snapped to sentence boundaries.
Use the timestamped transcript to choose ranges. Never invent words for the hook that contradict what is said. If the request needs something these tools can't do (music, effects, reframing, new footage), set understood to false.`;

/** Asks Nelio AI for a plan. Times in the reply are timeline seconds. */
export async function planEdit(args: { request: string; t: Timeline; words: Word[]; signal: AbortSignal }): Promise<EditPlan> {
  const { t } = args;
  const lines = captionLines({ ...t, captions: { ...t.captions, style: "clean", overrides: {} } }, args.words);
  const content = [
    `Video length: ${(duration(t) / 1000).toFixed(1)} s. Hook: "${t.hook}". Captions: ${EDITOR_CAPTION_STYLES[t.captions.style].label} at ${t.captions.sizePct}%, keywords ${t.captions.highlightKeywords ? "highlighted" : "not highlighted"}. Enhance voice: ${t.enhanceVoice ? "on" : "off"}.`,
    lines.length ? `Transcript (timeline seconds):\n${lines.map((l) => `[${(l.start / 1000).toFixed(1)}-${(l.end / 1000).toFixed(1)}] ${l.text}`).join("\n")}` : "There is no speech in this video.",
    `Edit request: ${args.request}`,
  ].join("\n\n");
  const response = await ai().beta.messages.create(
    {
      model: NELIO_AI_MODEL,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: PLAN_SCHEMA } },
      system: PLAN_SYSTEM,
      messages: [{ role: "user", content }],
    },
    { signal: args.signal },
  );
  if (response.stop_reason === "refusal") throw new NelioAiDeclined("Nelio AI can’t make that edit.");
  const out = response.content.find((b) => b.type === "text");
  if (!out || out.type !== "text") throw new Error("Nelio AI returned no plan.");
  const r = PlanSchema.parse(JSON.parse(out.text));
  const total = duration(t);
  const keep = r.keep_start_s >= 0 && r.keep_end_s > r.keep_start_s ? { s: Math.max(0, Math.round(r.keep_start_s * 1000)), e: Math.min(total, Math.round(r.keep_end_s * 1000)) } : null;
  return {
    understood: r.understood,
    summary: r.summary.trim(),
    keep: keep && keep.e - keep.s >= 1000 && keep.e - keep.s < total ? keep : null,
    cuts: r.cuts.map((c) => ({ s: Math.round(c.start_s * 1000), e: Math.round(c.end_s * 1000) })).filter((c) => c.e > c.s),
    removeSilences: r.remove_silences,
    removeFillers: r.remove_fillers,
    tightenCaptions: r.tighten_captions && lines.length > 0,
    hook: r.hook.trim() ? r.hook.trim() : null,
    captionStyle: r.caption_style !== "unchanged" ? (r.caption_style as EditorCaptionStyle) : null,
    captionSizePct: r.caption_size >= 80 && r.caption_size <= 140 ? r.caption_size : null,
    highlightKeywords: r.highlight_keywords === "unchanged" ? null : r.highlight_keywords === "on",
    enhanceVoice: r.enhance_voice === "unchanged" ? null : r.enhance_voice === "on",
  };
}

const TightSchema = z.object({ lines: z.array(z.object({ key: z.string(), text: z.string().min(1).max(200) })).max(400) });
const TIGHT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["lines"],
  properties: { lines: { type: "array", items: { type: "object", additionalProperties: false, required: ["key", "text"], properties: { key: { type: "string" }, text: { type: "string" } } } } },
} as const;

/** "Tighten captions": shorter caption lines with the same meaning. Only changed lines come back. */
export async function tightenLines(lines: { key: string; text: string }[], signal: AbortSignal): Promise<{ key: string; text: string }[]> {
  if (!lines.length) return [];
  const response = await ai().beta.messages.create(
    {
      model: NELIO_AI_MODEL,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: TIGHT_SCHEMA } },
      system: "You tighten on-screen captions for short videos. Drop filler and repetition so each line reads faster, keep the speaker's words and meaning, never add facts. Return only lines you changed, with the same key.",
      messages: [{ role: "user", content: lines.map((l) => `${l.key}\t${l.text}`).join("\n") }],
    },
    { signal },
  );
  if (response.stop_reason === "refusal") return [];
  const out = response.content.find((b) => b.type === "text");
  if (!out || out.type !== "text") return [];
  const parsed = TightSchema.safeParse(JSON.parse(out.text));
  return parsed.success ? parsed.data.lines : [];
}

/** Exposed for the check script, which swaps the model for a fixed plan. */
export const editorAi = { planEdit, tightenLines };

const aiEdit: StepHandler = async (ctx) => {
  const client = db();
  const edit = await client.editorAiEdit.findFirst({ where: { runId: ctx.runId }, select: { id: true, projectId: true, workspaceId: true, prompt: true, status: true, baseVersion: true, estimatedCredits: true } });
  if (!edit) return { status: "blocked", reason: "missing", text: "This edit was removed." };
  if (edit.status !== "queued" && edit.status !== "running") return { status: "blocked", reason: "canceled", text: "This edit was undone." };
  const project = await client.editorProject.findFirst({ where: { id: edit.projectId, workspaceId: edit.workspaceId, deletedAt: null }, select: { version: true, timeline: true } });
  if (!project) return { status: "blocked", reason: "missing", text: "This project was deleted." };
  if (project.version !== edit.baseVersion) return { status: "blocked", reason: "changed", text: "The project was saved again while Nelio AI was working. Nothing was charged; run the edit again." };
  const parsed = parseTimeline(project.timeline);
  if (!parsed.ok) return { status: "blocked", reason: "invalid", text: parsed.error };
  const t = parsed.timeline;

  let steps: AiStep[] = [{ label: "Read your request", state: "active" }];
  const save = async (data: Record<string, unknown> = {}) => {
    await client.editorAiEdit.update({ where: { id: edit.id }, data: { statusText: JSON.stringify(steps), ...data } });
    const now = steps.find((s) => s.state === "active");
    if (now) await ctx.progress(now.label).catch(() => {});
  };
  await save({ status: "running" });

  const { words } = await transcriptsFor(client, edit.workspaceId, assetIds(t));
  const tw = timelineWords(t, words);
  try {
    const plan = await editorAi.planEdit({ request: edit.prompt ?? "Make it punchier", t, words: tw, signal: ctx.signal });
    if (!plan.understood) {
      steps = [{ label: "Read your request", state: "done" }];
      await save({ status: "declined", summary: plan.summary.slice(0, 200), actualCredits: 0 });
      return { status: "done", actualCredits: 0, detail: "Nelio AI couldn’t do that edit" };
    }
    const labels = planSteps(plan);
    steps = labels.map((label, i) => ({ label, state: i === 0 ? "active" : "pending" }));
    await save();

    const applied = applyEditPlan(t, plan, words);
    let next = applied.timeline;
    const tighten = labels.indexOf("Tighten captions");
    steps = steps.map((s, i) => (tighten >= 0 && i >= tighten ? { ...s, state: i === tighten ? "active" : "pending" } : { ...s, state: "done", ...(s.label.startsWith("Cut") || s.label === "Make the cuts" ? { detail: `${applied.cuts} cut${applied.cuts === 1 ? "" : "s"}` } : {}) }));
    await save();

    let rewritten = 0;
    if (plan.tightenCaptions) {
      const nw = timelineWords(next, words);
      const lines = captionLines({ ...next, captions: { ...next.captions, overrides: {} } }, nw).map((l) => ({ key: l.key, text: l.text }));
      const r = applyCaptionRewrites(next, nw, await editorAi.tightenLines(lines, ctx.signal));
      next = r.timeline;
      rewritten = r.changed;
      steps = steps.map((s) => (s.label === "Tighten captions" ? { ...s, state: "done", detail: `${rewritten} line${rewritten === 1 ? "" : "s"}` } : { ...s, state: "done" }));
    }

    if (JSON.stringify(next) === JSON.stringify(t)) {
      await save({ status: "declined", summary: "Nelio AI didn’t find anything to change.", actualCredits: 0 });
      return { status: "done", actualCredits: 0, detail: "Nothing to change" };
    }
    const actual = Math.min(edit.estimatedCredits, aiEditEstimate(duration(t)));
    await save({ status: "preview", proposed: next as object, summary: describePlanResult(t, next, { cuts: applied.cuts, captions: rewritten, keptMs: plan.keep ? plan.keep.e - plan.keep.s : 0 }), actualCredits: actual });
    return { status: "done", actualCredits: actual, detail: "Preview ready" };
  } catch (e) {
    if (e instanceof NelioAiUnavailable) return { status: "blocked", reason: "not_available", text: e.message };
    if (e instanceof NelioAiDeclined) {
      await save({ status: "declined", summary: e.message, actualCredits: 0 });
      return { status: "done", actualCredits: 0, detail: e.message };
    }
    if (isRetryableAiError(e)) throw new RetryableStepError("Nelio AI is busy");
    throw e;
  }
};

export const EDITOR_HANDLERS: Record<string, StepHandler> = { ai_edit: aiEdit };
