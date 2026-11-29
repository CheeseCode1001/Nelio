import { describe, expect, it } from "vitest";
import {
  addClip, captionLines, cleanupSummary, describeEdit, duration, emptyTimeline, fillerRanges, mainPositions, mediaClip, parseTimeline, removeSourceRanges,
  reorder, rippleDelete, silenceRanges, split, timelineFrom, timelineWords, trim, updateClip, video, type Timeline,
  editedAgo,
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

describe("timeline basics", () => {
  it("a new project holds the source on the video track and five tracks", () => {
    const t = timelineFrom(A, 2_000, 12_000, "9:16", "Stop budgeting like this");
    expect(t.tracks.map((x) => x.kind)).toEqual(["video", "overlay", "text", "voice", "music"]);
    expect(duration(t)).toBe(10_000);
    expect(t.hook).toBe("Stop budgeting like this");
    expect(parseTimeline(t).ok).toBe(true);
  });

  it("the video track is magnetic", () => {
    const pos = mainPositions(twoClips());
    expect(pos.map((p) => [p.startMs, p.endMs])).toEqual([[0, 10_000], [10_000, 14_000]]);
  });

  it("speed changes a clip's length on the timeline", () => {
    const t = twoClips();
    const fast = updateClip(t, video(t).clips[0]!.id, { speed: 2 });
    expect(duration(fast)).toBe(9_000);
    expect(updateClip(t, video(t).clips[0]!.id, { speed: 9 }).tracks[0]!.clips[0]).toMatchObject({ speed: 4 });
  });

  it("overlay, text and music clips extend the project past the video", () => {
    const t = addClip(twoClips(), "text", { id: "t1", kind: "text", text: "Hi", style: "title", atMs: 13_000, durMs: 3_000 });
    expect(duration(t)).toBe(16_000);
  });

  it("rejects a timeline without exactly one video track, or over 30 minutes", () => {
    const t = emptyTimeline();
    expect(parseTimeline({ ...t, tracks: t.tracks.filter((x) => x.kind !== "video") }).ok).toBe(false);
    const long = timelineFrom(A, 0, 31 * 60_000, "16:9");
    expect(parseTimeline(long)).toEqual({ ok: false, error: "Projects can be up to 30 minutes long." });
  });

  it("refuses a clip shorter than 0.2 seconds with a friendly message", () => {
    const t = timelineFrom(A, 0, 100, "9:16");
    expect(parseTimeline(t)).toEqual({ ok: false, error: "A clip must be at least 0.2 seconds long" });
  });
});

describe("manual edits", () => {
  it("split cuts a clip in two at the playhead", () => {
    const t = twoClips();
    const s = split(t, video(t).clips[1]!.id, 12_000);
    expect(video(s).clips.map((c) => (c.kind === "media" ? [c.inMs, c.outMs] : null))).toEqual([[0, 10_000], [5_000, 7_000], [7_000, 9_000]]);
    expect(duration(s)).toBe(duration(t));
    expect(video(t).clips).toHaveLength(2); // the input is never changed
  });

  it("split respects speed", () => {
    const t = updateClip(timelineFrom(A, 0, 10_000, "9:16"), "", {});
    const id = video(t).clips[0]!.id;
    const s = split(updateClip(t, id, { speed: 2 }), id, 2_000);
    expect(video(s).clips.map((c) => (c.kind === "media" ? c.outMs : 0))[0]).toBe(4_000);
  });

  it("split ignores a point at the very edge", () => {
    const t = twoClips();
    expect(split(t, video(t).clips[0]!.id, 50)).toBe(t);
  });

  it("ripple delete closes the gap", () => {
    const t = twoClips();
    const d = rippleDelete(t, video(t).clips[0]!.id);
    expect(mainPositions(d)[0]).toMatchObject({ startMs: 0, endMs: 4_000 });
  });

  it("trim keeps at least the minimum length", () => {
    const t = twoClips();
    const r = trim(t, video(t).clips[0]!.id, 3_000, 3_050);
    expect(video(r).clips[0]).toMatchObject({ inMs: 3_000, outMs: 3_200 });
  });

  it("reorder moves a clip in the sequence", () => {
    const t = twoClips();
    const r = reorder(t, video(t).clips[1]!.id, 0);
    expect(video(r).clips.map((c) => (c.kind === "media" ? c.assetId : ""))).toEqual([B, A]);
  });
});

describe("cleanup from the transcript", () => {
  const words = [w("Okay,", 0, 400), w("um", 500, 700), w("stop", 1_800, 2_100), w("budgeting", 2_150, 2_700), w("so,", 2_800, 3_000), w("like,", 3_050, 3_300), w("I", 3_400, 3_500), w("like", 3_550, 3_800), w("it.", 3_850, 4_100)];

  it("finds pauses longer than 0.7 s with padding", () => {
    expect(silenceRanges(words)).toEqual([{ s: 850, e: 1_650 }]);
  });

  it("finds um, and like only when set off by commas", () => {
    expect(fillerRanges(words)).toEqual([{ s: 500, e: 700 }, { s: 3_050, e: 3_300 }]);
  });

  it("finds 'you know,' as one filler", () => {
    expect(fillerRanges([w("you", 0, 100), w("know,", 120, 300), w("right", 400, 600)])).toEqual([{ s: 0, e: 300 }]);
  });

  it("uses the language's own fillers", () => {
    expect(fillerRanges([w("euh", 0, 200), w("um", 300, 400)], "fr")).toEqual([{ s: 0, e: 200 }]);
  });

  it("summarises for the tool rows", () => {
    expect(cleanupSummary(words)).toEqual({ pauses: 1, pauseMs: 800, fillers: 2, fillerWords: ["um", "like"] });
  });

  it("removing ranges splits clips and reports the cuts", () => {
    const t = timelineFrom(A, 0, 4_100, "9:16");
    const { timeline, cuts, savedMs } = removeSourceRanges(t, A, [...silenceRanges(words), ...fillerRanges(words)]);
    expect(cuts).toBe(3);
    expect(savedMs).toBe(1_250);
    expect(video(timeline).clips.map((c) => (c.kind === "media" ? [c.inMs, c.outMs] : null))).toEqual([[0, 500], [1_650, 3_050], [3_300, 4_100]]);
    expect(duration(timeline)).toBe(4_100 - 1_250 - 150); // the 0.15 s sliver between "um" and the pause is dropped
  });

  it("leaves other sources alone", () => {
    const t = twoClips();
    const { timeline } = removeSourceRanges(t, A, [{ s: 1_000, e: 2_000 }]);
    expect(video(timeline).clips.filter((c) => c.kind === "media" && c.assetId === B)).toHaveLength(1);
  });
});

describe("captions", () => {
  it("map source words to timeline time across clips", () => {
    const t = twoClips();
    const words = timelineWords(t, { [A]: [w("a", 9_000, 9_500)], [B]: [w("b", 6_000, 6_400), w("gone", 100, 200)] });
    expect(words.map((x) => [x.w, x.s, x.e])).toEqual([["a", 9_000, 9_500], ["b", 11_000, 11_400]]);
  });

  it("build lines in the chosen style and apply edits", () => {
    const t = timelineFrom(A, 0, 5_000, "9:16");
    const words = [w("okay", 0, 300), w("stop", 350, 600), w("budgeting.", 650, 1_000), w("everyone", 1_100, 1_500)];
    expect(captionLines(t, words).map((l) => l.text)).toEqual(["OKAY STOP BUDGETING.", "EVERYONE"]);
    t.captions.overrides["0"] = "Okay, stop budgeting like this.";
    t.captions.style = "clean";
    expect(captionLines(t, words)[0]).toMatchObject({ text: "Okay, stop budgeting like this.", edited: true });
  });
});

describe("describing an edit", () => {
  it("reports the new length and the cuts", () => {
    const t = timelineFrom(A, 0, 42_000, "9:16");
    const { timeline } = removeSourceRanges(t, A, [{ s: 10_000, e: 22_000 }]);
    expect(describeEdit(t, timeline)).toEqual({ from: "00:42", to: "00:30", cuts: 1 });
  });
});

describe("editedAgo", () => {
  const now = new Date("2026-11-28T12:00:00Z");
  const ago = (ms: number) => editedAgo(new Date(now.getTime() - ms), now, "Africa/Lagos");
  it("writes times as the ED-01 board does", () => {
    expect(ago(20_000)).toBe("edited just now");
    expect(ago(2 * 60_000)).toBe("edited 2 min ago");
    expect(ago(3 * 3_600_000)).toBe("edited 3 h ago");
    expect(ago(24 * 3_600_000)).toBe("yesterday");
    expect(ago(2 * 86_400_000)).toBe("2 days ago");
    expect(ago(8 * 86_400_000)).toBe("last week");
    expect(ago(30 * 86_400_000)).toBe("29 Oct");
  });
});
