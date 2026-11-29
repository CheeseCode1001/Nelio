import { studioToolEnabled } from "@nelio/config";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NotBuiltYet } from "@/components/system/not-built";
import { ScriptReview } from "@/components/translate/script-review";
import { requireWorkspace } from "@/lib/auth";
import { hrefForWorkspace } from "@/lib/hrefs";
import { loadScript } from "@/lib/translate";

export const metadata: Metadata = { title: "Review script", robots: { index: false } };

/** TR-03 Script review. */
export default async function ScriptRoute({ params }: { params: Promise<{ ws: string; jobId: string }> }) {
  const { ws, jobId } = await params;
  const { workspace } = await requireWorkspace(ws);
  if (!studioToolEnabled("translate")) return <NotBuiltYet title="Translate" screen="TR-03 Script review" milestone={5.1} />;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) notFound();
  const d = await loadScript(workspace.workspaceId, jobId);
  if (!d) notFound();
  // A new key when a language finishes or the glossary changes, so the page picks up the new lines.
  const key = `${d.tracks.map((t) => `${t.language}:${t.state}:${t.lines.filter((l) => l.edited).length}`).join(",")}|${d.glossary.length}`;
  return <ScriptReview key={key} slug={workspace.slug} d={d} base={hrefForWorkspace(workspace)("TR-01")} />;
}
