"use server";

import { createGrant, db, deleteIdentity, endGrant, likenessUsage, setIdentityPaused } from "@nelio/db";
import { CONSENT_KINDS, type ConsentKind } from "@nelio/domain";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession, type Session } from "../auth";
import { dayLabel } from "../likeness";

/** ST-11 Likeness and voice actions (D-5S-3). Everything here acts on the signed-in person's own records. */

type Fail = { ok: false; error: string; field?: string };
const PAGE = "/account/likeness";

async function me(): Promise<Session | Fail> {
  const session = await getSession();
  if (!session || session.user.needsMfa) return { ok: false, error: "Please sign in again." };
  return session;
}

const GrantInput = z.object({
  to: z.discriminatedUnion("type", [z.object({ type: z.literal("person"), email: z.string().trim().email("Enter an email address.") }), z.object({ type: z.literal("workspace"), workspaceId: z.string().uuid() })]),
  kinds: z.array(z.enum(CONSENT_KINDS)).min(1, "Choose a likeness, a voice or both.").max(2),
  purpose: z.string(),
  /** yyyy-mm-dd, the last day access lasts (inclusive). */
  until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick an end date."),
});

/** "Grant access": to a Nelio account by email, or to one of the person's workspaces. */
export async function grantAccessAction(input: z.input<typeof GrantInput>): Promise<{ ok: true } | Fail> {
  const s = await me();
  if ("ok" in s) return s;
  const v = GrantInput.safeParse(input);
  if (!v.success) {
    const issue = v.error.issues[0]!;
    return { ok: false, error: issue.message, field: String(issue.path[0] === "to" ? "email" : issue.path[0]) };
  }
  // Access lasts to the end of the chosen day.
  const expiresAt = new Date(`${v.data.until}T23:59:59Z`);
  const r = await db().$transaction((tx) => createGrant(tx, { ownerUserId: s.user.id, to: v.data.to.type === "person" ? { email: v.data.to.email } : { workspaceId: v.data.to.workspaceId }, kinds: v.data.kinds, purpose: v.data.purpose, expiresAt }));
  if (!r.ok) return "problems" in r ? { ok: false, error: r.problems[0]!.message, field: r.problems[0]!.field === "expiresAt" ? "until" : r.problems[0]!.field } : { ok: false, error: r.error, field: "email" };
  revalidatePath(PAGE);
  return { ok: true };
}

/** "Revoke access": stops new use now; scheduled posts that used it are held for review. */
export async function revokeGrantAction(grantId: string): Promise<{ ok: true; held: number } | Fail> {
  const s = await me();
  if ("ok" in s) return s;
  if (!z.string().uuid().safeParse(grantId).success) return { ok: false, error: "That access isn’t there any more." };
  const r = await db().$transaction((tx) => endGrant(tx, { grantId, ownerUserId: s.user.id, why: "revoked" }));
  if (!r) return { ok: false, error: "That access already ended." };
  revalidatePath(PAGE);
  return { ok: true, held: r.held };
}

const Kind = z.enum(CONSENT_KINDS);

export async function setPausedAction(kind: ConsentKind, paused: boolean): Promise<{ ok: true } | Fail> {
  const s = await me();
  if ("ok" in s) return s;
  if (!Kind.safeParse(kind).success) return { ok: false, error: "Something went wrong." };
  const done = await db().$transaction((tx) => setIdentityPaused(tx, { userId: s.user.id, kind, paused }));
  if (!done) return { ok: false, error: paused ? "It’s already paused." : "It isn’t paused." };
  revalidatePath(PAGE);
  return { ok: true };
}

export async function deleteIdentityAction(kind: ConsentKind): Promise<{ ok: true; grantsEnded: number } | Fail> {
  const s = await me();
  if ("ok" in s) return s;
  if (!Kind.safeParse(kind).success) return { ok: false, error: "Something went wrong." };
  const r = await db().$transaction((tx) => deleteIdentity(tx, { userId: s.user.id, kind }));
  if (!r.deleted) return { ok: false, error: "There’s nothing to delete." };
  revalidatePath(PAGE);
  return { ok: true, grantsEnded: r.grantsEnded };
}

const TOOL: Record<string, string> = { voice_lab: "Voice Lab", translate: "Translate", transform: "Transform", generate: "Generate" };

/** "Usage": every output the likeness or voice went into. */
export async function usageAction(kind: ConsentKind): Promise<{ ok: true; rows: { id: string; output: string; where: string; when: string }[] } | Fail> {
  const s = await me();
  if ("ok" in s) return s;
  if (!Kind.safeParse(kind).success) return { ok: false, error: "Something went wrong." };
  const [rows, user] = await Promise.all([likenessUsage(db(), s.user.id, kind), db().user.findUniqueOrThrow({ where: { id: s.user.id }, select: { timezone: true } })]);
  return { ok: true, rows: rows.map((r) => ({ id: r.id, output: r.outputLabel, where: `${TOOL[r.tool] ?? r.tool} · ${r.workspaceName}`, when: dayLabel(r.at, user.timezone, true) })) };
}
