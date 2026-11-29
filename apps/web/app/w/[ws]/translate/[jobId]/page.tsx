import { isBuilt, screen, studioToolEnabled } from "@nelio/config";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NotBuiltYet } from "@/components/system/not-built";
import { Versions } from "@/components/translate/versions";
import { requireWorkspace } from "@/lib/auth";
import { hrefForWorkspace } from "@/lib/hrefs";
import { loadVersions } from "@/lib/translate";

export const metadata: Metadata = { title: "Translate", robots: { index: false } };

/** TR-04 Language versions. A translation from another workspace is Not found. */
export default async function VersionsRoute({ params }: { params: Promise<{ ws: string; jobId: string }> }) {
  const { ws, jobId } = await params;
  const { workspace } = await requireWorkspace(ws);
  if (!studioToolEnabled("translate")) return <NotBuiltYet title="Translate" screen="TR-04 Language versions" milestone={5.1} />;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) notFound();
  const href = hrefForWorkspace(workspace);
  const base = href("TR-01");
  const d = await loadVersions(workspace.workspaceId, jobId, base);
  if (!d) notFound();
  return <Versions slug={workspace.slug} d={d} base={base} editorBase={isBuilt(screen("ED-01")) ? href("ED-01") : undefined} />;
}
