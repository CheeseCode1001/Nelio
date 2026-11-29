import { studioToolEnabled } from "@nelio/config";
import { db, isStorageConfigured, signedGetUrl, storageKeys } from "@nelio/db";
import type { Metadata } from "next";
import { TemplatesPage } from "@/components/editor/templates-page";
import { NotBuiltYet } from "@/components/system/not-built";
import { requireWorkspace } from "@/lib/auth";
import { hrefForWorkspace } from "@/lib/hrefs";

export const metadata: Metadata = { title: "Templates" };

/** ED-04 Templates. Behind the `editor` Studio tool flag (D-4S-2). */
export default async function EditorTemplatesRoute({ params }: { params: Promise<{ ws: string }> }) {
  const { workspace } = await requireWorkspace((await params).ws);
  if (!studioToolEnabled("editor")) return <NotBuiltYet title="Templates" screen="ED-04 Templates" milestone={5.1} />;
  const rows = await db().mediaAsset.findMany({ where: { workspaceId: workspace.workspaceId, deletedAt: null, status: "ready", contentType: { startsWith: "video/" } }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, filename: true, durationSec: true } });
  const storage = isStorageConfigured();
  const videos = await Promise.all(rows.map(async (a) => ({
    id: a.id,
    title: a.filename.replace(/\.[^.]+$/, ""),
    durationMs: Math.round((a.durationSec ?? 0) * 1000),
    posterUrl: storage ? await signedGetUrl(storageKeys.poster(workspace.workspaceId, a.id), { expiresIn: 3600 }).catch(() => null) : null,
  })));
  return <TemplatesPage slug={workspace.slug} base={hrefForWorkspace(workspace)("ED-01")} videos={videos} />;
}
