import { Ghost } from "@nelio/ui";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SAMPLE_EXTRAS } from "@/components/command-center/sample";
import { EditorWorkspace, type WorkspacePreview } from "@/components/editor/workspace/editor-workspace";
import { AI_PREVIEW, AI_RUNNING, EMPTY_TIMELINE, WORKSPACE_SAMPLE as SAMPLE } from "@/components/editor/workspace/sample";
import { AppShell } from "@/components/shell/app-shell";
import type { ShellWorkspace } from "@/components/shell/types";
import { devUiEnabled } from "@/lib/dev-ui";

export const metadata: Metadata = { title: "ED-02 preview", robots: { index: false } };
const WS: ShellWorkspace = { workspaceId: "ws_ada", slug: "ada-studio", name: "Ada Studio", kind: "primary", accountType: "creator", orgSlug: "ada-studio", orgName: "Ada Studio" };

/** Development-only preview of ED-02: ?state=filled|ai|preview|captions|empty|loading|offline|unsaved|readonly. */
export default async function EditorWorkspacePreview({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (!devUiEnabled()) notFound();
  const state = (await searchParams).state ?? "filled";
  const d =
    state === "ai" ? { ...SAMPLE, aiEdit: AI_RUNNING }
    : state === "preview" ? { ...SAMPLE, aiEdit: AI_PREVIEW }
    : state === "empty" ? { ...SAMPLE, project: { ...SAMPLE.project, timeline: EMPTY_TIMELINE } }
    : state === "readonly" ? { ...SAMPLE, canEdit: false }
    : SAMPLE;
  const preview: WorkspacePreview = { tool: state === "captions" ? "captions" : state === "empty" ? "media" : "ai", unsaved: state === "unsaved", offline: state === "offline" };
  const hrefs = { list: "/dev/ui/editor", export: "#ED-03", upload: "#CL-01" };
  return (
    <AppShell current={WS} workspaces={[WS]} account={{ fullName: "Ada Okafor", email: "ada@adastudio.ng", surfaces: ["operator"] }} role="CR" extras={SAMPLE_EXTRAS} showUnbuilt active="ED-01" preview>
      {state === "loading" ? <Ghost><EditorWorkspace d={SAMPLE} hrefs={hrefs} /></Ghost> : <EditorWorkspace key={state} d={d} hrefs={hrefs} preview={preview} />}
    </AppShell>
  );
}
