"use server";

import { createEditorProject, db, findWorkspaceFor, type WorkspaceSummary } from "@nelio/db";
import { EDITOR_FORMATS, can, type EditorFormat } from "@nelio/domain";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession, type Session } from "../auth";

type Fail = { ok: false; error: string };

async function authorize(slug: string): Promise<{ session: Session; ws: WorkspaceSummary } | Fail> {
  const session = await getSession();
  if (!session || session.user.needsMfa) return { ok: false, error: "Please sign in again." };
  const ws = await findWorkspaceFor(db(), session.actor, slug);
  if (!ws) return { ok: false, error: "You don’t have permission to do that here." };
  const d = can(session.actor, "content.edit", ws);
  if (!d.allowed || d.access === "R" || d.access === "V") return { ok: false, error: "You don’t have permission to edit here." };
  return { session, ws };
}

const formatSchema = z.enum(Object.keys(EDITOR_FORMATS) as [EditorFormat, ...EditorFormat[]]);
const sourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("blank"), format: formatSchema.default("9:16") }),
  z.object({ kind: z.literal("asset"), assetId: z.string().uuid() }),
  z.object({ kind: z.literal("clip"), projectId: z.string().uuid() }),
  z.object({ kind: z.literal("export"), renderId: z.string().uuid() }),
]);
export type EditorSource = z.input<typeof sourceSchema>;

/** ED-01 "New project" and the "Open in Editor" entry points: creates the project and its first version. */
export async function createEditorProjectAction(slug: string, source: EditorSource): Promise<{ ok: true; projectId: string } | Fail> {
  const a = await authorize(slug);
  if ("ok" in a) return a;
  const parsed = sourceSchema.safeParse(source);
  if (!parsed.success) return { ok: false, error: "Choose what to edit and try again." };
  const r = await createEditorProject(db(), { orgId: a.ws.orgId, workspaceId: a.ws.workspaceId, userId: a.session.user.id, userName: a.session.user.fullName, source: parsed.data });
  if (!r.ok) return r;
  revalidatePath(`/w/${slug}/editor`);
  return r;
}
