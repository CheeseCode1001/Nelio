import { isBuilt, screen, studioToolEnabled } from "@nelio/config";
import { can } from "@nelio/domain";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EditorWorkspace } from "@/components/editor/workspace/editor-workspace";
import { NotBuiltYet } from "@/components/system/not-built";
import { requireWorkspace } from "@/lib/auth";
import { loadEditorWorkspace } from "@/lib/editor-workspace";
import { hrefForWorkspace } from "@/lib/hrefs";

export const metadata: Metadata = { title: "Editor", robots: { index: false } };

/** ED-02 Editor workspace. Behind the `editor` Studio tool flag (D-4S-2); a project from another workspace is Not found. */
export default async function EditorProjectRoute({ params }: { params: Promise<{ ws: string; projectId: string }> }) {
  const { ws, projectId } = await params;
  const { session, workspace } = await requireWorkspace(ws);
  if (!studioToolEnabled("editor")) return <NotBuiltYet title="Editor" screen="ED-02 Editor workspace" milestone={5.1} />;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const access = can(session.actor, "content.edit", workspace);
  const d = await loadEditorWorkspace(workspace.workspaceId, projectId, access.allowed && access.access !== "R" && access.access !== "V");
  if (!d) notFound();
  const href = hrefForWorkspace(workspace);
  const list = href("ED-01");
  // Captions › Translate opens TR-02 with the project's first video (D-4S-9).
  const firstVideo = d.project.timeline.tracks.find((x) => x.kind === "video")?.clips.find((c) => c.kind === "media");
  const translateHref = studioToolEnabled("translate") && firstVideo?.kind === "media" ? `${href("TR-01")}/new?asset=${firstVideo.assetId}` : undefined;
  return (
    <EditorWorkspace
      key={`${d.project.id}:${d.project.version}`}
      slug={workspace.slug}
      d={d}
      hrefs={{ list, upload: isBuilt(screen("CL-01")) ? href("CL-01") : undefined, translate: translateHref }}
    />
  );
}
