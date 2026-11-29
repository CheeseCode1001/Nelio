import { checkConsent, grantState, kindsLabel, validateGrant, type ConsentKind, type ConsentTool, type Grant, type GrantProblem, type IdentityStatus } from "@nelio/domain";
import type { Db, Tx } from "./client";
import { cancelRenderRun, notify, recordActivity, workspaceWatchers } from "./jobs";

/**
 * Consent registry (Milestone 5S, ST-11; D-5S-3). Records, grants, revocation and the usage log. Verifying a
 * likeness or voice needs the live checks (B-22), which aren't set up, so nothing here marks a record verified.
 */

type Client = Db | Tx;

export interface IdentityRow { kind: ConsentKind; status: IdentityStatus; method: string | null; verifiedAt: Date | null; pausedAt: Date | null; uses: number }
export interface GrantRow {
  id: string;
  granteeName: string;
  granteeKind: "person" | "workspace";
  kinds: ConsentKind[];
  purpose: string;
  expiresAt: Date;
  status: "active" | "revoked" | "expired";
  /** Scheduled or waiting posts made with this grant: they go on hold if it's revoked. */
  holdIfRevoked: number;
}
export interface IncomingRow { id: string; fromName: string; workspaceName: string; kinds: ConsentKind[]; purpose: string; until: Date; expiresAt: Date }

const POSTS_TO_HOLD = ["scheduled", "needs_approval"] as const;

/** Posts that a grant's outputs went into and that would be held if it ended. */
async function postsUsing(client: Client, grantIds: string[]): Promise<{ id: string; workspaceId: string; grantId: string }[]> {
  if (!grantIds.length) return [];
  const uses = await client.consentUse.findMany({ where: { grantId: { in: grantIds }, renderId: { not: null } }, select: { grantId: true, renderId: true } });
  if (!uses.length) return [];
  const posts = await client.post.findMany({ where: { renderId: { in: uses.map((u) => u.renderId!) }, state: { in: [...POSTS_TO_HOLD] } }, select: { id: true, workspaceId: true, renderId: true } });
  return posts.flatMap((p) => {
    const g = uses.find((u) => u.renderId === p.renderId);
    return g?.grantId ? [{ id: p.id, workspaceId: p.workspaceId, grantId: g.grantId }] : [];
  });
}

/** Everything ST-11 shows for one person. */
export async function getLikeness(client: Client, userId: string, now = new Date()): Promise<{ identities: IdentityRow[]; grants: GrantRow[]; incoming: IncomingRow[] }> {
  const [ids, grants, incoming] = await Promise.all([
    client.consentIdentity.findMany({ where: { userId, status: { not: "deleted" } }, select: { id: true, kind: true, status: true, method: true, verifiedAt: true, pausedAt: true, _count: { select: { uses: true } } } }),
    client.consentGrant.findMany({
      where: { ownerUserId: userId, OR: [{ status: "active" }, { updatedAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } }] },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 50,
      select: { id: true, kinds: true, purpose: true, expiresAt: true, status: true, grantee: { select: { fullName: true } }, workspace: { select: { name: true } } },
    }),
    client.consentRequest.findMany({
      where: { recipientUserId: userId, status: "sent", expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, kinds: true, purpose: true, until: true, expiresAt: true, sender: { select: { fullName: true } }, workspace: { select: { name: true } } },
    }),
  ]);
  const held = await postsUsing(client, grants.filter((g) => grantState({ status: g.status as Grant["status"], expiresAt: g.expiresAt }, now) === "active").map((g) => g.id));
  return {
    identities: ids.map((i) => ({ kind: i.kind as ConsentKind, status: i.status as IdentityStatus, method: i.method, verifiedAt: i.verifiedAt, pausedAt: i.pausedAt, uses: i._count.uses })),
    grants: grants.map((g) => ({
      id: g.id,
      granteeName: g.grantee?.fullName ?? g.workspace?.name ?? "Removed",
      granteeKind: g.grantee ? "person" : "workspace",
      kinds: g.kinds as ConsentKind[],
      purpose: g.purpose,
      expiresAt: g.expiresAt,
      status: grantState({ status: g.status as Grant["status"], expiresAt: g.expiresAt }, now),
      holdIfRevoked: held.filter((h) => h.grantId === g.id).length,
    })),
    incoming: incoming.map((r) => ({ id: r.id, fromName: r.sender.fullName, workspaceName: r.workspace.name, kinds: r.kinds as ConsentKind[], purpose: r.purpose, until: r.until, expiresAt: r.expiresAt })),
  };
}

/** The usage log of one of a person's records, newest first (ST-11 "Usage"). */
export async function likenessUsage(client: Client, userId: string, kind: ConsentKind): Promise<{ id: string; tool: string; outputLabel: string; workspaceName: string; at: Date }[]> {
  const identity = await client.consentIdentity.findUnique({ where: { userId_kind: { userId, kind } }, select: { id: true } });
  if (!identity) return [];
  const uses = await client.consentUse.findMany({ where: { identityId: identity.id }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, tool: true, outputLabel: true, workspaceId: true, createdAt: true } });
  const ws = await client.workspace.findMany({ where: { id: { in: [...new Set(uses.map((u) => u.workspaceId))] } }, select: { id: true, name: true } });
  return uses.map((u) => ({ id: u.id, tool: u.tool, outputLabel: u.outputLabel, workspaceName: ws.find((w) => w.id === u.workspaceId)?.name ?? "A deleted workspace", at: u.createdAt }));
}

export type GrantResult = { ok: true; grantId: string } | { ok: false; problems: GrantProblem[] } | { ok: false; error: string };

/**
 * "Grant access" (ST-11): to a Nelio account by email, or to one of the owner's own workspaces. A grant made
 * before the owner verifies is kept but can't be used until they do (`checkConsent`).
 */
export async function createGrant(tx: Tx, args: { ownerUserId: string; to: { email: string } | { workspaceId: string }; kinds: ConsentKind[]; purpose: string; expiresAt: Date; requestId?: string | null; now?: Date }): Promise<GrantResult> {
  const now = args.now ?? new Date();
  const problems = validateGrant({ kinds: args.kinds, purpose: args.purpose, expiresAt: args.expiresAt }, now);
  if (problems.length) return { ok: false, problems };
  const owner = await tx.user.findUniqueOrThrow({ where: { id: args.ownerUserId }, select: { fullName: true } });
  let grantee: { granteeUserId: string } | { granteeWorkspaceId: string; granteeOrgId: string };
  let notifyIds: string[];
  let workspace: { id: string; orgId: string } | null = null;
  if ("email" in args.to) {
    const user = await tx.user.findFirst({ where: { email: args.to.email.trim(), deletedAt: null }, select: { id: true } });
    if (!user) return { ok: false, error: "There’s no Nelio account with that email. Ask them to sign up first." };
    if (user.id === args.ownerUserId) return { ok: false, error: "That’s your own account. You can already use your own likeness and voice." };
    grantee = { granteeUserId: user.id };
    notifyIds = [user.id];
  } else {
    const ws = await tx.workspace.findFirst({ where: { id: args.to.workspaceId, OR: [{ memberships: { some: { userId: args.ownerUserId, role: { not: "client_approver" } } } }, { org: { memberships: { some: { userId: args.ownerUserId } } } }] }, select: { id: true, orgId: true } });
    if (!ws) return { ok: false, error: "You can only grant access to a workspace you’re in." };
    grantee = { granteeWorkspaceId: ws.id, granteeOrgId: ws.orgId };
    workspace = ws;
    notifyIds = (await workspaceWatchers(tx, ws.id)).filter((id) => id !== args.ownerUserId);
  }
  const g = await tx.consentGrant.create({ data: { ownerUserId: args.ownerUserId, ...grantee, kinds: args.kinds, purpose: args.purpose.trim(), expiresAt: args.expiresAt, requestId: args.requestId ?? null }, select: { id: true } });
  await tx.auditEvent.create({ data: { actorUserId: args.ownerUserId, action: "consent.granted", targetType: "consent_grant", targetId: g.id, orgId: workspace?.orgId ?? null, workspaceId: workspace?.id ?? null, metadata: { kinds: args.kinds, purpose: args.purpose.trim(), expiresAt: args.expiresAt.toISOString() } } });
  for (const userId of notifyIds) {
    await notify(tx, { userId, category: "security", title: `${owner.fullName} shared their ${kindsLabel(args.kinds).toLowerCase()} with you`, body: `For: ${args.purpose.trim()}. Until ${args.expiresAt.toISOString().slice(0, 10)}.`, dedupeKey: `consent:${g.id}:granted:${userId}`, ...(workspace ? { orgId: workspace.orgId, workspaceId: workspace.id } : {}) });
  }
  return { ok: true, grantId: g.id };
}

/**
 * Ends a grant (revoked by its owner, or expired) and applies the same recheck as a licence: queued renders that
 * used it are canceled (nothing charged), scheduled and waiting posts that used it go on hold, and the grantee is
 * told. Idempotent: a grant that already ended is left alone.
 */
export async function endGrant(tx: Tx, args: { grantId: string; ownerUserId?: string; why: "revoked" | "expired"; now?: Date }): Promise<{ held: number; canceled: number } | null> {
  const now = args.now ?? new Date();
  const g = await tx.consentGrant.findFirst({ where: { id: args.grantId, status: "active", ...(args.ownerUserId ? { ownerUserId: args.ownerUserId } : {}) }, select: { id: true, ownerUserId: true, kinds: true, granteeUserId: true, granteeWorkspaceId: true, owner: { select: { fullName: true } } } });
  if (!g) return null;
  const claimed = await tx.consentGrant.updateMany({ where: { id: g.id, status: "active" }, data: args.why === "revoked" ? { status: "revoked", revokedAt: now } : { status: "expired" } });
  if (!claimed.count) return null;
  const posts = await postsUsing(tx, [g.id]);
  let held = 0;
  if (posts.length) held = (await tx.post.updateMany({ where: { id: { in: posts.map((p) => p.id) }, state: { in: [...POSTS_TO_HOLD] } }, data: { state: "on_hold" } })).count;
  const uses = await tx.consentUse.findMany({ where: { grantId: g.id, renderId: { not: null } }, select: { renderId: true, workspaceId: true } });
  let canceled = 0;
  const who = g.owner.fullName;
  for (const u of uses) if (await cancelRenderRun(tx, { renderId: u.renderId!, workspaceId: u.workspaceId, byUserName: args.why === "revoked" ? `${who} (access revoked)` : "Nelio (access ended)", now })) canceled++;
  const what = kindsLabel(g.kinds as ConsentKind[]).toLowerCase();
  await tx.auditEvent.create({ data: { actorUserId: args.why === "revoked" ? g.ownerUserId : null, actorType: args.why === "revoked" ? "user" : "system", action: args.why === "revoked" ? "consent.revoked" : "consent.expired", targetType: "consent_grant", targetId: g.id, workspaceId: g.granteeWorkspaceId, metadata: { held, rendersCanceled: canceled } } });
  const workspaces = new Set([...(g.granteeWorkspaceId ? [g.granteeWorkspaceId] : []), ...uses.map((u) => u.workspaceId), ...posts.map((p) => p.workspaceId)]);
  const title = args.why === "revoked" ? `${who} took back access to their ${what}` : `Your access to ${who}’s ${what} ended`;
  const detail = held ? `${held} post${held === 1 ? "" : "s"} on hold for review` : "New uses are stopped";
  const people = new Set<string>(g.granteeUserId ? [g.granteeUserId] : []);
  for (const wsId of workspaces) {
    const ws = await tx.workspace.findUnique({ where: { id: wsId }, select: { orgId: true } });
    if (!ws) continue;
    await recordActivity(tx, { orgId: ws.orgId, workspaceId: wsId, type: args.why === "revoked" ? "consent.revoked" : "consent.expired", status: "blocked", title, detail });
    for (const u of await workspaceWatchers(tx, wsId)) people.add(u);
  }
  people.delete(g.ownerUserId);
  for (const userId of people) {
    await notify(tx, { userId, category: "security", title, body: held ? `${held} scheduled post${held === 1 ? " that uses" : "s that use"} it ${held === 1 ? "is" : "are"} on hold for review.` : "New uses are stopped.", dedupeKey: `consent:${g.id}:${args.why}:${userId}` });
  }
  return { held, canceled };
}

/** Pause or resume a verified record (ST-11 "Pause"): while paused nobody, the owner included, can use it. */
export async function setIdentityPaused(tx: Tx, args: { userId: string; kind: ConsentKind; paused: boolean; now?: Date }): Promise<boolean> {
  const now = args.now ?? new Date();
  const r = await tx.consentIdentity.updateMany({ where: { userId: args.userId, kind: args.kind, status: args.paused ? "verified" : "paused" }, data: args.paused ? { status: "paused", pausedAt: now } : { status: "verified", pausedAt: null } });
  if (r.count) await tx.auditEvent.create({ data: { actorUserId: args.userId, action: args.paused ? "consent.paused" : "consent.resumed", targetType: "consent_identity", metadata: { kind: args.kind } } });
  return r.count > 0;
}

/**
 * Delete a likeness or voice (ST-11 "Delete"): the record is closed, its stored model is dropped at the provider
 * (none is stored until B-18 and B-22), and every grant that covers it ends as if revoked.
 */
export async function deleteIdentity(tx: Tx, args: { userId: string; kind: ConsentKind; now?: Date }): Promise<{ deleted: boolean; grantsEnded: number }> {
  const now = args.now ?? new Date();
  const r = await tx.consentIdentity.updateMany({ where: { userId: args.userId, kind: args.kind, status: { not: "deleted" } }, data: { status: "deleted", deletedAt: now, providerRef: null, pausedAt: null } });
  if (!r.count) return { deleted: false, grantsEnded: 0 };
  const grants = await tx.consentGrant.findMany({ where: { ownerUserId: args.userId, status: "active", kinds: { has: args.kind } }, select: { id: true } });
  let grantsEnded = 0;
  for (const g of grants) if (await endGrant(tx, { grantId: g.id, why: "revoked", now })) grantsEnded++;
  await tx.auditEvent.create({ data: { actorUserId: args.userId, action: "consent.deleted", targetType: "consent_identity", metadata: { kind: args.kind, grantsEnded } } });
  return { deleted: true, grantsEnded };
}

export type ConsentUseResult = { ok: true; useId: string } | { ok: false; reason: string };

/**
 * Checks consent and logs one use of a likeness or voice in an output. Every tool that uses one (Voice Lab,
 * Translate dubs, Transform, Generate) calls this inside the transaction that makes the output.
 */
export async function useConsent(tx: Tx, args: { kind: ConsentKind; ownerUserId: string; actor: { userId: string; workspaceId: string; orgId: string; agentId?: string | null }; tool: ConsentTool; output: { label: string; renderId?: string | null; assetId?: string | null }; now?: Date }): Promise<ConsentUseResult> {
  const now = args.now ?? new Date();
  const identity = await tx.consentIdentity.findUnique({ where: { userId_kind: { userId: args.ownerUserId, kind: args.kind } }, select: { id: true, userId: true, kind: true, status: true } });
  const grants = await tx.consentGrant.findMany({ where: { ownerUserId: args.ownerUserId, OR: [{ granteeUserId: args.actor.userId }, { granteeWorkspaceId: args.actor.workspaceId }] }, select: { id: true, ownerUserId: true, granteeUserId: true, granteeWorkspaceId: true, kinds: true, status: true, expiresAt: true } });
  const check = checkConsent({ kind: args.kind, ownerUserId: args.ownerUserId, actor: args.actor, identity: identity ? { userId: identity.userId, kind: identity.kind as ConsentKind, status: identity.status as IdentityStatus } : null, grants: grants.map((g) => ({ ...g, kinds: g.kinds as ConsentKind[], status: g.status as Grant["status"] })), now });
  if (!check.ok) return { ok: false, reason: check.reason };
  const use = await tx.consentUse.create({ data: { identityId: identity!.id, grantId: check.grantId, kind: args.kind, orgId: args.actor.orgId, workspaceId: args.actor.workspaceId, usedById: args.actor.userId, agentId: args.actor.agentId ?? null, tool: args.tool, renderId: args.output.renderId ?? null, assetId: args.output.assetId ?? null, outputLabel: args.output.label }, select: { id: true } });
  await tx.auditEvent.create({ data: { orgId: args.actor.orgId, workspaceId: args.actor.workspaceId, actorUserId: args.actor.userId, action: "consent.used", targetType: "consent_use", targetId: use.id, metadata: { kind: args.kind, ownerUserId: args.ownerUserId, grantId: check.grantId, tool: args.tool, output: args.output.label } } });
  return { ok: true, useId: use.id };
}

/** Expiry sweep (worker): ends grants whose date passed, and closes invite links that ran out. */
export async function sweepConsent(client: Db, now = new Date()): Promise<number> {
  const due = await client.consentGrant.findMany({ where: { status: "active", expiresAt: { lte: now } }, select: { id: true }, take: 20 });
  let n = 0;
  for (const d of due) if (await client.$transaction((tx) => endGrant(tx, { grantId: d.id, why: "expired", now }))) n++;
  n += (await client.consentRequest.updateMany({ where: { status: "sent", expiresAt: { lte: now } }, data: { status: "expired" } })).count;
  return n;
}
