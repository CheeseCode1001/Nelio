import { isBuilt, screen, studioToolEnabled } from "@nelio/config";
import type { Metadata } from "next";
import { EditorProjects } from "@/components/editor/editor-projects";
import { NotBuiltYet } from "@/components/system/not-built";
import { requireWorkspace } from "@/lib/auth";
import { EDITOR_FILTERS, loadEditorProjects, type EditorFilter } from "@/lib/editor";
import { hrefForWorkspace } from "@/lib/hrefs";

export const metadata: Metadata = { title: "Editor" };

/** ED-01 Editor projects. Behind the `editor` Studio tool flag (D-4S-2). */
export default async function EditorRoute({ params, searchParams }: { params: Promise<{ ws: string }>; searchParams: Promise<{ filter?: string }> }) {
  const [{ ws }, sp] = await Promise.all([params, searchParams]);
  const { workspace } = await requireWorkspace(ws);
  if (!studioToolEnabled("editor")) return <NotBuiltYet title="Editor" screen="ED-01 Editor" milestone={5.1} />;
  const href = hrefForWorkspace(workspace);
  const filter: EditorFilter = (EDITOR_FILTERS as readonly string[]).includes(sp.filter ?? "") ? (sp.filter as EditorFilter) : "all";
  const base = href("ED-01");
  const d = await loadEditorProjects(workspace.workspaceId, workspace.orgId, filter, base);
  return (
    <EditorProjects
      slug={workspace.slug}
      d={d}
      filter={filter}
      hrefs={{ base, filter: (f) => (f === "all" ? base : `${base}?filter=${f}`), templates: `${base}/templates`, storage: isBuilt(screen("BI-01")) ? href("BI-01") : undefined }}
    />
  );
}
