import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NotBuiltYet } from "@/components/system/not-built";
import { requireWorkspace } from "@/lib/auth";
import { db } from "@nelio/db";

export const metadata: Metadata = { title: "Editor", robots: { index: false } };

/**
 * ED-02 Editor workspace. Development stand-in (decision T-5) until Milestone 4S slice 3 builds it; a project
 * that doesn't exist in this workspace is a real Not found.
 */
export default async function EditorProjectRoute({ params }: { params: Promise<{ ws: string; projectId: string }> }) {
  const { ws, projectId } = await params;
  const { workspace } = await requireWorkspace(ws);
  const ok = /^[0-9a-f-]{36}$/i.test(projectId) && (await db().editorProject.findFirst({ where: { id: projectId, workspaceId: workspace.workspaceId, deletedAt: null }, select: { id: true } }));
  if (!ok) notFound();
  return <NotBuiltYet title="Editor" screen="ED-02 Editor workspace" milestone={5.1} />;
}
