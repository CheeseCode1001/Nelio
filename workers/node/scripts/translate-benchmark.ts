/**
 * B-17 translation benchmark (Milestone 4S slice 5). For each language pair, on the fixture talk
 * (fixtures/script.txt, laid out at its spoken pace of about 150 words a minute):
 *   - back-translation score: translate, translate back, and Nelio AI rates how much meaning survived (0–100);
 *   - glossary: share of glossary terms written exactly as required;
 *   - fit: share of lines readable within their slot at the language's reading speed;
 *   - credits per minute and measured model use per minute.
 * A pair passes when it meets BENCHMARK_BAR. Results go to packages/domain/src/translation-benchmark.json, which
 * TR-02 reads: only passed pairs can be picked. Samples are kept for a person to spot-check.
 * Usage: pnpm --filter @nelio/worker-node bench:translate [--wave 1|2] [--langs fr,es]
 */
import { readFile, writeFile } from "node:fs/promises";
import { BENCHMARK_BAR, LANGUAGES, benchmarkPasses, languageName, lineFit, sourceLines, translateEstimate, type BenchmarkResult, type GlossaryEntry, type Word } from "@nelio/domain";
import { z } from "zod";
import { NELIO_AI_MODEL, ai } from "../src/nelio-ai";
import { translateLines } from "../src/translate";

const args = process.argv.slice(2);
const wave = Number(args[args.indexOf("--wave") + 1] ?? 1) === 2 ? 2 : 1;
const only = args.includes("--langs") ? args[args.indexOf("--langs") + 1]!.split(",") : null;
const FROM = "en";
const targets = only ?? Object.entries(LANGUAGES).filter(([k, v]) => k !== FROM && v.wave === wave).map(([k]) => k);
const GLOSSARY: GlossaryEntry[] = [{ term: "naira", mode: "keep", translations: {} }];

const script = (await readFile(new URL("../fixtures/script.txt", import.meta.url), "utf8")).split(/\s+/).filter(Boolean);
const DURATION = 76_000;
const words: Word[] = script.map((w, i) => ({ w, s: Math.round((i * DURATION) / script.length), e: Math.round(((i + 0.85) * DURATION) / script.length), sp: 0 }));
const lines = sourceLines(words);

const Scores = z.object({ scores: z.array(z.object({ key: z.string(), score: z.number().min(0).max(100) })) });
async function judge(pairs: { key: string; original: string; back: string }[]): Promise<{ avg: number; tokens: number }> {
  const res = await ai().beta.messages.create({
    model: NELIO_AI_MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: { type: "object", additionalProperties: false, required: ["scores"], properties: { scores: { type: "array", items: { type: "object", additionalProperties: false, required: ["key", "score"], properties: { key: { type: "string" }, score: { type: "number" } } } } } } } },
    system: "You grade translation quality by back-translation. For each pair, score 0–100 how much of the ORIGINAL's meaning, facts (numbers, currencies, names) and tone survive in the BACK-TRANSLATION. Wording differences don't matter; lost or changed meaning does. 100 = same meaning, 70 = minor loss, 40 = important loss, 0 = unrelated.",
    messages: [{ role: "user", content: pairs.map((p) => `${p.key}\nORIGINAL: ${p.original}\nBACK-TRANSLATION: ${p.back}`).join("\n\n") }],
  });
  const block = res.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("no scores");
  const s = Scores.parse(JSON.parse(block.text)).scores;
  return { avg: s.reduce((a, x) => a + x.score, 0) / Math.max(1, s.length), tokens: res.usage.input_tokens + res.usage.output_tokens };
}

const file = new URL("../../../packages/domain/src/translation-benchmark.json", import.meta.url);
const store = JSON.parse(await readFile(file, "utf8")) as { fixture: string; results: Record<string, BenchmarkResult> };
store.fixture = `workers/node/fixtures/script.txt (${script.length} words, ${lines.length} lines, ${DURATION / 1000} s); glossary: naira (keep); model ${NELIO_AI_MODEL}`;

console.log(`Benchmark ${FROM} → ${targets.join(", ")} on ${lines.length} lines. Bar: back-translation ≥ ${BENCHMARK_BAR.backTranslation}, glossary ≥ ${BENCHMARK_BAR.glossary * 100}%, fit ≥ ${BENCHMARK_BAR.fit * 100}%.\n`);
let failed = 0;
for (const to of targets) {
  const t0 = Date.now();
  try {
    const fwd = await translateLines({ lines, from: FROM, to, glossary: GLOSSARY });
    const translated = lines.map((l) => ({ ...l, source: fwd.texts[l.key] ?? "" }));
    const back = await translateLines({ lines: translated, from: to, to: FROM, glossary: GLOSSARY });
    const j = await judge(lines.map((l) => ({ key: l.key, original: l.source, back: back.texts[l.key] ?? "" })));
    const withTerm = lines.filter((l) => /naira/i.test(l.source));
    const kept = withTerm.filter((l) => (fwd.texts[l.key] ?? "").toLowerCase().includes("naira")).length;
    const fits = lines.filter((l) => lineFit({ start: l.start, end: l.end, target: fwd.texts[l.key] ?? "" }, to).overMs <= 300).length;
    const tokens = fwd.usage.input + fwd.usage.output;
    const r: BenchmarkResult = {
      pair: `${FROM}-${to}`,
      backTranslation: Math.round(j.avg),
      glossary: withTerm.length ? kept / withTerm.length : 1,
      fit: Math.round((fits / lines.length) * 100) / 100,
      creditsPerMinute: translateEstimate(60_000, 1),
      tokensPerMinute: Math.round(tokens / (DURATION / 60_000)),
      passed: false,
      measuredAt: new Date().toISOString(),
      samples: lines.slice(0, 3).map((l) => ({ source: l.source, target: fwd.texts[l.key] ?? "", back: back.texts[l.key] ?? "" })),
    };
    // The same model translates, back-translates and grades, so errors can cancel out. Second-wave languages
    // open only after a native speaker reviews the samples (D-4S-9); a recorded review is kept between runs.
    const reviewed = Boolean(store.results[`${FROM}-${to}`]?.humanReviewed);
    r.automatedPass = benchmarkPasses(r);
    r.humanReviewed = reviewed;
    r.passed = r.automatedPass && (LANGUAGES[to]!.wave === 1 || reviewed);
    if (r.automatedPass && !r.passed) r.note = "Passed the automated check; opens after a native speaker reviews the samples (the self-graded back-translation can miss errors in these languages).";
    if (!r.automatedPass) failed++;
    store.results[r.pair] = r;
    console.log(`${r.passed ? "PASS" : r.automatedPass ? "HOLD" : "FAIL"}  ${FROM}→${to} ${languageName(to).padEnd(16)} back ${r.backTranslation}  glossary ${Math.round(r.glossary * 100)}%  fit ${Math.round(r.fit * 100)}%  ${r.tokensPerMinute} tokens/min  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    console.log(`      “${r.samples[0]!.source}” → “${r.samples[0]!.target}” → “${r.samples[0]!.back}”`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${FROM}→${to} error: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
  }
  await writeFile(file, `${JSON.stringify(store, null, 2)}\n`, "utf8");
}
console.log(`\n${targets.length - failed} of ${targets.length} pairs passed. Results written to packages/domain/src/translation-benchmark.json`);
process.exit(0);
