import { describe, expect, it } from "vitest";
import { EDITOR_TEMPLATES, buildEditorAss, editorExportEstimate, exportSize, isExportResolution, templateFor, templateTimeline } from "./editor-export";
import { addClip, duration, timelineFrom, timelineWords, video } from "./editor";
import type { Word } from "./clips";

const A = "11111111-1111-4111-8111-111111111111";
const w = (word: string, s: number, e: number): Word => ({ w: word, s, e, sp: 0 });
const WORDS = [w("Okay,", 0, 400), w("stop", 500, 800), w("budgeting", 850, 1300), w("like", 1350, 1600), w("this.", 1650, 2000), w("Everyone", 5_000, 5_500), w("budgets", 5_600, 6_000), w("badly.", 6_100, 6_600)];

describe("export settings", () => {
  it("sizes and estimate", () => {
    expect(exportSize("9:16", "1080p")).toEqual({ width: 1080, height: 1920 });
    expect(exportSize("9:16", "720p")).toEqual({ width: 720, height: 1280 });
    expect(exportSize("16:9", "720p")).toEqual({ width: 1280, height: 720 });
    expect(isExportResolution("4k")).toBe(false);
    expect(isExportResolution("720p")).toBe(true);
    expect(editorExportEstimate(42_000)).toBe(19);
  });
});

describe("burn-in file", () => {
  const t = timelineFrom(A, 0, 10_000, "9:16", "Stop budgeting like this");
  const withText = addClip(t, "text", { id: "t1", kind: "text", text: "Pay yourself first", style: "lower_third", atMs: 4_000, durMs: 3_000, color: "#B6F24A" });
  const words = timelineWords(withText, { [A]: WORDS });

  it("has the hook, captions after the hook and the text clip with its colour", () => {
    const ass = buildEditorAss(withText, words, { font: "F", burnCaptions: true });
    expect(ass).toContain("Hook,,0,0,0,,STOP BUDGETING LIKE THIS");
    expect(ass).toMatch(/Dialogue: 0,0:00:05\.00,0:00:06\.60,Caption,,0,0,0,,EVERYONE BUDGETS BADLY\./);
    expect(ass).not.toMatch(/Caption,,0,0,0,,OKAY/); // under the hook card
    expect(ass).toContain("Dialogue: 2,0:00:04.00,0:00:07.00,Lower,,0,0,0,,{\\an1\\pos(65,1267)\\c&H004AF2B6}Pay yourself first");
  });

  it("captions can be left out; karaoke times each word; keywords are coloured", () => {
    expect(buildEditorAss(withText, words, { font: "F", burnCaptions: false })).not.toContain(",Caption,,");
    const k = structuredClone(withText);
    k.captions.style = "karaoke";
    k.hook = "";
    expect(buildEditorAss(k, words, { font: "F", burnCaptions: true })).toContain("{\\kf");
    const h = structuredClone(withText);
    h.captions.highlightKeywords = true;
    expect(buildEditorAss(h, words, { font: "F", burnCaptions: true })).toContain("{\\c&H003BD4FF}BUDGETS{\\r}");
  });
});

describe("templates", () => {
  it("lay out the video, captions, text and hook", () => {
    const tpl = templateFor("top_5")!;
    const t = templateTimeline(tpl, { assetId: A, durationMs: 40_000, words: WORDS }, { colour: "#FFD43B", hook: "Five money rules" });
    expect(t.captions.style).toBe("bold_pop");
    expect(t.hook).toBe("Five money rules");
    expect(duration(t)).toBeLessThan(40_000); // the long pause was cut
    const text = t.tracks.find((x) => x.kind === "text")!.clips;
    expect(text.map((c) => (c.kind === "text" ? c.text : ""))).toEqual(["#5", "#4", "#3", "#2", "#1"]);
    expect(text.every((c) => c.kind === "text" && c.color === "#FFD43B")).toBe(true);
  });

  it("keeps the first 30 s for the recipe, goes square for podcasts and works without a video", () => {
    expect(duration(templateTimeline(templateFor("recipe_30")!, { assetId: A, durationMs: 90_000 }))).toBe(30_000);
    expect(templateTimeline(templateFor("podcast")!, { assetId: A, durationMs: 20_000 }).format).toBe("1:1");
    const blank = templateTimeline(templateFor("product_reveal")!, null);
    expect(video(blank).clips).toHaveLength(0);
    expect(blank.tracks.find((x) => x.kind === "text")!.clips.map((c) => c.atMs)).toEqual([0, 12_000]);
    expect(EDITOR_TEMPLATES).toHaveLength(6);
  });
});
