import { describe, expect, it } from "vitest";
import type { Word } from "./clips";
import { captionLines, timelineFrom } from "./editor";
import { benchmarkPasses, buildSrt, glossaryMisses, languageName, lineFit, pairReady, sourceLines, tooLong, translateEstimate, type GlossaryEntry } from "./translate";

const w = (word: string, s: number, e: number, sp = 0): Word => ({ w: word, s, e, sp });

describe("subtitle lines", () => {
  it("break at sentence ends, speaker changes and pauses", () => {
    const words = [w("Okay,", 0, 300), w("stop", 350, 600), w("budgeting.", 650, 1100), w("Everyone", 1200, 1500), w("tells", 1550, 1800, 0), w("you.", 1850, 2100), w("Nobody", 2200, 2600, 1), w("does.", 2650, 3000, 1), w("Pay", 4500, 4700)];
    expect(sourceLines(words).map((l) => [l.source, l.speaker])).toEqual([["Okay, stop budgeting.", 0], ["Everyone tells you.", 0], ["Nobody does.", 1], ["Pay", 0]]);
  });

  it("knows when a translation runs past its slot", () => {
    const line = { start: 0, end: 2000, target: "Paie-toi d’abord, puis dépense le reste sans culpabiliser." };
    expect(lineFit(line, "fr").overMs).toBeGreaterThan(1000);
    expect(tooLong(line, "fr")).toBe(true);
    expect(tooLong({ ...line, end: 5000 }, "fr")).toBe(false);
    expect(lineFit({ start: 0, end: 1000, target: "这是一个很长的句子测试" }, "zh").needMs).toBe(1222);
  });
});

describe("glossary", () => {
  const g: GlossaryEntry[] = [{ term: "Nelio", mode: "keep", translations: {} }, { term: "budget", mode: "fixed", translations: { fr: "budget" } }, { term: "naira", mode: "keep", translations: {} }];
  it("finds terms the translation lost", () => {
    expect(glossaryMisses({ source: "Nelio helps you budget", target: "Nelio t’aide à faire ton budget" }, g, "fr")).toEqual([]);
    expect(glossaryMisses({ source: "Every naira counts", target: "Chaque franc compte" }, g, "fr")).toEqual(["naira"]);
  });
});

describe("files, estimate and the gate", () => {
  it("writes SubRip", () => {
    expect(buildSrt([{ start: 0, end: 2500, target: "Bonjour" }, { start: 61_000, end: 62_005, target: "Salut" }, { start: 3000, end: 4000, target: " " }])).toBe("1\n00:00:00,000 --> 00:00:02,500\nBonjour\n\n2\n00:01:01,000 --> 00:01:02,005\nSalut\n");
  });
  it("estimates per started minute per language", () => {
    expect(translateEstimate(42_000, 3)).toBe(3);
    expect(translateEstimate(130_000, 2)).toBe(6);
  });
  it("passes only when every mark is met", () => {
    expect(benchmarkPasses({ backTranslation: 86, glossary: 1, fit: 0.95 })).toBe(true);
    expect(benchmarkPasses({ backTranslation: 86, glossary: 0.9, fit: 0.95 })).toBe(false);
    expect(languageName("pcm")).toBe("Nigerian Pidgin");
  });
  it("an Editor project can carry fixed caption lines (a language version)", () => {
    const t = timelineFrom("11111111-1111-4111-8111-111111111111", 0, 10_000, "9:16");
    t.captions.lines = [{ s: 0, e: 2000, text: "Bon, arrête ça." }];
    expect(captionLines(t, [w("ignored", 0, 500)]).map((l) => l.text)).toEqual(["BON, ARRÊTE ÇA."]);
  });
});

describe("the benchmark file", () => {
  it("opens the first wave and holds the second until a native speaker reviews it", () => {
    expect(pairReady("en", "fr")).toBe(true);
    expect(pairReady("en-NG", "es")).toBe(true);
    expect(pairReady("en", "yo")).toBe(false);
    expect(pairReady("fr", "en")).toBe(false);
  });
});
