import { describe, expect, it } from "vitest";
import {
  addClip, applyCaptionRewrites, applyEditPlan, captionLines, cleanupEdit, cutTimelineRanges, describePlanResult, describeTimelineChanges, duration,
  keepTimelineRange, mainPositions, mediaClip, parseTimeline, planSteps, timelineFrom, trim, updateClip, video, type EditPlan, type Timeline,
} from "./editor";
import type { Word } from "./clips";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const w = (word: string, s: number, e: number): Word => ({ w: word, s, e, sp: 0 });

function twoClips(): Timeline {
  const t = timelineFrom(A, 0, 10_000, "9:16");
  video(t).clips.push(mediaClip(B, 5_000, 9_000));
  return t;
}
const plan = (p: Partial<EditPlan>): EditPlan => ({
  understood: true, summary: "x", keep: null, cuts: [], removeSilences: false, removeFillers: false, tightenCaptions: false,
  hook: null, captionStyle: null, captionSizePct: null, highlightKeywords: null, enhanceVoice: null, ...p,
});

describe("cutting by timeline time", () => {
  it("cuts across two clips and closes the gap", () => {
    const r = cutTimelineRanges(twoClips(), [{ s: 8_000, e: 11_000 }]);
    expect(r.cuts).toBe(2);
    expect(r.savedMs).toBe(3_000);
    expect(duration(r.timeline)).toBe(11_000);
    expect(mainPositions(r.timeline).map((p) => [p.clip.assetId, p.clip.inMs, p.clip.outMs])).toEqual([[A, 0, 8_000], [B, 6_000, 9_000]]);
  });

  it("respects clip speed", () => {
    const t = timelineFrom(A, 0, 10_000, "9:16");
    const fast = updateClip(t, video(t).clips[0]!.id, { speed: 2 });
    const r = cutTimelineRanges(fast, [{ s: 1_000, e: 2_000 }]);
    expect(video(r.timeline).clips.map((c) => (c.kind === "media" ? [c.inMs, c.outMs] : null))).toEqual([[0, 2_000], [4_000, 10_000]]);
    expect(duration(r.timeline)).toBe(4_000);
  });

  it("keeping a range shifts text to fit and drops what falls outside", () => {
    let t = twoClips();
    t = addClip(t, "text", { id: "t1", kind: "text", text: "Hook", style: "title", atMs: 0, durMs: 3_000 });
    t = addClip(t, "text", { id: "t2", kind: "text", text: "Middle", style: "body", atMs: 9_000, durMs: 2_000 });
    const kept = keepTimelineRange(t, 8_000, 12_000);
    expect(duration(kept)).toBe(4_000);
    const text = kept.tracks.find((x) => x.kind === "text")!.clips;
    expect(text.map((c) => [c.id, c.atMs, c.kind === "text" ? c.durMs : 0])).toEqual([["t2", 1_000, 2_000]]);
    expect(parseTimeline(kept).ok).toBe(true);
  });
});

describe("unsaved changes", () => {
  it("names what changed, as the board does", () => {
    const saved = timelineFrom(A, 0, 42_000, "9:16");
    const now = trim(saved, video(saved).clips[0]!.id, 0, 40_000);
    now.captions.sizePct = 120;
    expect(describeTimelineChanges(saved, now)).toBe("Trim and caption size changed since your last save.");
    expect(describeTimelineChanges(saved, saved)).toBe("");
  });

  it("lists several changes in order", () => {
    const saved = twoClips();
    const now = structuredClone(saved);
    now.hook = "New";
    now.enhanceVoice = true;
    now.format = "1:1";
    expect(describeTimelineChanges(saved, now)).toBe("Audio, hook and format changed since your last save.");
  });
});

describe("Nelio AI edits", () => {
  const words = [w("Okay,", 0, 400), w("um,", 500, 800), w("stop", 2_000, 2_300), w("budgeting", 2_350, 2_900), w("like", 3_000, 3_200), w("this.", 3_250, 3_600)];

  it("removes silences and filler words for every video on the timeline", () => {
    const t = timelineFrom(A, 0, 4_000, "9:16");
    const s = cleanupEdit(t, { [A]: words }, "silences");
    expect(s.cuts).toBe(1);
    expect(duration(s.timeline)).toBeLessThan(4_000);
    const f = cleanupEdit(t, { [A]: words }, "fillers");
    expect(f.cuts).toBe(1);
    expect(f.savedMs).toBe(300);
    expect(cleanupEdit(t, {}, "fillers").cuts).toBe(0);
  });

  it("applies a plan: keep, cuts, hook, caption style and voice", () => {
    const t = timelineFrom(A, 0, 42_000, "9:16");
    t.captions.overrides = { "0": "OLD" };
    const p = plan({ keep: { s: 2_000, e: 32_000 }, cuts: [{ s: 5_000, e: 6_000 }], hook: "Stop budgeting like this", captionStyle: "clean", captionSizePct: 117, enhanceVoice: true });
    const r = applyEditPlan(t, p, {});
    expect(duration(r.timeline)).toBe(29_000);
    expect(r.cuts).toBe(1);
    expect(r.timeline.hook).toBe("Stop budgeting like this");
    expect(r.timeline.captions.style).toBe("clean");
    expect(r.timeline.captions.sizePct).toBe(120);
    expect(r.timeline.enhanceVoice).toBe(true);
    expect(r.timeline.captions.overrides).toEqual({});
    expect(planSteps(p)).toEqual(["Find the strongest 30 seconds", "Make the cuts", "Write the hook", "Restyle captions", "Enhance voice"]);
    expect(describePlanResult(t, r.timeline, { cuts: r.cuts, captions: 0 })).toBe("1 cut, new hook at the start, captions restyled, voice enhanced.");
    // The original timeline is untouched.
    expect(duration(t)).toBe(42_000);
  });

  it("tightened captions only land on lines that exist", () => {
    const t = timelineFrom(A, 0, 4_000, "9:16");
    const lines = captionLines(t, words);
    const r = applyCaptionRewrites(t, words, [{ key: lines[0]!.key, text: "Stop." }, { key: "99999", text: "ghost" }]);
    expect(r.changed).toBe(1);
    expect(captionLines(r.timeline, words)[0]!.text).toBe("Stop.");
  });

  it("a plan that changes nothing says so", () => {
    const t = timelineFrom(A, 0, 4_000, "9:16");
    expect(describePlanResult(t, applyEditPlan(t, plan({ understood: false }), {}).timeline, { cuts: 0, captions: 0 })).toBe("No changes.");
  });
});
