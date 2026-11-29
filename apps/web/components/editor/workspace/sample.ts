import { addClip, keepTimelineRange, mediaClip, timelineFrom, trim, video, type Timeline } from "@nelio/domain";
import { photoSrc } from "@nelio/ui";
import type { AiEditView } from "@nelio/db";
import type { EditorWorkspaceData } from "@/lib/editor-workspace";

/** Sample data for ED-02 previews and the loading state: the board's "Budget myths · edit", 0:42. */
const A = "00000000-0000-4000-8000-00000000000a";
const VOICE = "00000000-0000-4000-8000-00000000000b";
const MUSIC = "00000000-0000-4000-8000-00000000000c";

const SENTENCES: [number, string][] = [
  [0, "Okay, stop budgeting like this."],
  [3_000, "Everyone tells you to write down every expense."],
  [7_000, "And nobody actually does that."],
  [10_500, "So, um, here is what works instead."],
  [14_000, "One, uh, automatic transfer on payday."],
  [19_500, "You move the money first, like, before you see it."],
  [25_000, "Then spend what is left, um, without guilt."],
  [31_000, "No spreadsheet. No apps. Just one rule."],
  [37_000, "Try it for a month."],
];
const WORDS: [number, number, string][] = SENTENCES.flatMap(([start, text]) => text.split(" ").map((w, i) => [start + i * 330, start + i * 330 + 280, w] as [number, number, string]));

function sampleTimeline(): Timeline {
  let t = timelineFrom(A, 0, 42_000, "9:16", "Stop budgeting like this");
  const first = video(t).clips[0]!;
  t = trim(t, first.id, 0, 16_000);
  t.tracks.find((x) => x.kind === "video")!.clips.push(mediaClip(A, 16_400, 42_400));
  t = addClip(t, "overlay", mediaClip(A, 0, 6_000, { atMs: 5_000, volume: 0, box: { x: 0.6, y: 0.06, w: 0.34, h: 0.24 } }));
  t = addClip(t, "overlay", mediaClip(A, 8_000, 15_500, { atMs: 25_000, volume: 0, box: { x: 0.6, y: 0.06, w: 0.34, h: 0.24 } }));
  const texts: [number, number, string][] = [[800, 9_000, "Stop budgeting like this"], [10_900, 8_300, "Pay yourself first"], [20_600, 9_900, "Move it before you see it"], [31_900, 9_200, "One rule"]];
  for (const [atMs, durMs, text] of texts) t = addClip(t, "text", { id: `t${atMs}`, kind: "text", text, style: "lower_third", atMs, durMs, color: "#FFD43B" });
  t = addClip(t, "voice", mediaClip(VOICE, 0, 42_000));
  t = addClip(t, "music", mediaClip(MUSIC, 0, 42_000, { volume: 30 }));
  return t;
}

const T = sampleTimeline();

export const WORKSPACE_SAMPLE: EditorWorkspaceData = {
  project: { id: "00000000-0000-4000-8000-000000000001", name: "Budget myths · edit", version: 4, savedAt: new Date(Date.now() - 120_000).toISOString(), timeline: T },
  assets: {
    [A]: { id: A, title: "budget_myths", durationMs: 46_000, videoUrl: null, posterUrl: photoSrc("p1"), words: WORDS },
    [VOICE]: { id: VOICE, title: "voiceover", durationMs: 42_000, videoUrl: null, posterUrl: null, words: [] },
    [MUSIC]: { id: MUSIC, title: "music", durationMs: 60_000, videoUrl: null, posterUrl: null, words: [] },
  },
  library: [
    { id: A, title: "budget_myths", durationMs: 46_000, posterUrl: photoSrc("p1") },
    { id: "00000000-0000-4000-8000-00000000000d", title: "jollof_on_a_budget", durationMs: 58_000, posterUrl: photoSrc("p3") },
    { id: "00000000-0000-4000-8000-00000000000e", title: "weekly_recap", durationMs: 80_000, posterUrl: photoSrc("p5") },
  ],
  revisions: [
    { number: 4, note: "Nelio AI: Remove filler words", by: "Ada Okafor", when: "29 Nov, 09:12" },
    { number: 3, note: null, by: "Ada Okafor", when: "29 Nov, 09:05" },
    { number: 2, note: null, by: "Tunde Bello", when: "28 Nov, 18:40" },
    { number: 1, note: "Created", by: "Ada Okafor", when: "28 Nov, 18:22" },
  ],
  aiEdit: null,
  aiConfigured: true,
  askEstimate: 1,
  colours: ["#FFD43B", "#FFFFFF", "#B6F24A", "#FF7CCB"],
  canEdit: true,
  timezone: "Africa/Lagos",
  exportRender: null,
};

const base = (p: Partial<AiEditView>): AiEditView => ({ id: "preview", action: "ask", prompt: "Make it 30 seconds and punchier", status: "running", baseVersion: 4, summary: null, change: null, steps: [], proposed: null, estimatedCredits: 1, actualCredits: 0, ...p });

/** ED-02 "AI edit running" (board: three steps, the second one cutting). */
export const AI_RUNNING = base({
  steps: [
    { label: "Find the strongest 30 seconds", state: "done" },
    { label: "Cut pauses and filler", state: "active", detail: "7 of 12 cuts" },
    { label: "Tighten captions", state: "pending" },
  ],
});

/** ED-02 "AI edit preview": 0:42 → 0:30. */
export const AI_PREVIEW = base({
  status: "preview",
  change: "0:42 → 0:30",
  summary: "9 cuts, captions tightened, hook moved to the start.",
  proposed: keepTimelineRange(T, 6_000, 36_000),
  actualCredits: 1,
});

export const EMPTY_TIMELINE: Timeline = { ...timelineFrom(A, 0, 1_000, "9:16"), tracks: T.tracks.map((x) => ({ ...x, clips: [] })), hook: "" };
