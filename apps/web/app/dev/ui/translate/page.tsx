import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SAMPLE_EXTRAS } from "@/components/command-center/sample";
import { AppShell } from "@/components/shell/app-shell";
import type { ShellWorkspace } from "@/components/shell/types";
import { NewTranslation } from "@/components/translate/new-translation";
import { HOME_SAMPLE, NEW_SAMPLE, SCRIPT_SAMPLE, VERSIONS_SAMPLE } from "@/components/translate/sample";
import { ScriptReview, ScriptReviewLoading } from "@/components/translate/script-review";
import { TranslateHome, TranslateHomeLoading } from "@/components/translate/translate-home";
import { Versions, VersionsLoading } from "@/components/translate/versions";
import { devUiEnabled } from "@/lib/dev-ui";

export const metadata: Metadata = { title: "TR preview", robots: { index: false } };
const WS: ShellWorkspace = { workspaceId: "ws_ada", slug: "ada-studio", name: "Ada Studio", kind: "primary", accountType: "creator", orgSlug: "ada-studio", orgName: "Ada Studio" };
const BASE = "/dev/ui/translate";

/**
 * Development-only previews of Translate (subtitles). ?screen=home|new|script|versions and ?state=:
 * home: filled|empty|loading · new: filled|estimate|novideo · script: filled|editing|toolong|translating|failed|loading ·
 * versions: filled|rendering|failed|loading.
 */
export default async function TranslatePreview({ searchParams }: { searchParams: Promise<{ screen?: string; state?: string }> }) {
  if (!devUiEnabled()) notFound();
  const sp = await searchParams;
  const screen = sp.screen ?? "home";
  const state = sp.state ?? "filled";
  let body;
  if (screen === "new") {
    body = <NewTranslation key={state} d={state === "novideo" ? { ...NEW_SAMPLE, video: null, videos: [] } : NEW_SAMPLE} base={BASE} preview={{ estimate: state === "estimate" }} />;
  } else if (screen === "script") {
    const d = state === "translating" ? { ...SCRIPT_SAMPLE, tracks: SCRIPT_SAMPLE.tracks.map((t, i) => (i === 0 ? { ...t, state: "translating" as const, lines: t.lines.map((l) => ({ ...l, target: "" })) } : t)) }
      : state === "failed" ? { ...SCRIPT_SAMPLE, tracks: SCRIPT_SAMPLE.tracks.map((t, i) => (i === 0 ? { ...t, state: "failed" as const, reason: "Nelio AI was busy and the translation stopped." } : t)) }
      : SCRIPT_SAMPLE;
    body = state === "loading" ? <ScriptReviewLoading /> : <ScriptReview key={state} d={d} base={BASE} preview={{ editing: state === "editing", toolong: state === "toolong" }} />;
  } else if (screen === "versions") {
    const d = state === "rendering" ? { ...VERSIONS_SAMPLE, tracks: VERSIONS_SAMPLE.tracks.map((t, i) => (i === 2 ? { ...t, state: "rendering" as const, label: "Rendering 64%", progress: 64, downloadUrl: null } : t)) }
      : state === "failed" ? { ...VERSIONS_SAMPLE, tracks: VERSIONS_SAMPLE.tracks.map((t, i) => (i === 1 ? { ...t, state: "render_failed" as const, label: "Failed · refunded", reason: "A clip’s source file is missing.", downloadUrl: null } : t)) }
      : VERSIONS_SAMPLE;
    body = state === "loading" ? <VersionsLoading /> : <Versions key={state} d={d} base={BASE} editorBase="/dev/ui/editor" />;
  } else {
    body = state === "loading" ? <TranslateHomeLoading /> : <TranslateHome jobs={state === "empty" ? [] : HOME_SAMPLE.jobs} languagesReady={HOME_SAMPLE.languagesReady} base={BASE} />;
  }
  return (
    <AppShell current={WS} workspaces={[WS]} account={{ fullName: "Ada Okafor", email: "ada@adastudio.ng", surfaces: ["operator"] }} role="CR" extras={SAMPLE_EXTRAS} showUnbuilt active="TR-01" preview>
      {body}
    </AppShell>
  );
}
