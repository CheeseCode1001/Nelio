/**
 * End-to-end check of the Milestone 5S consent registry (ST-11) against the real database. No provider calls.
 * Two test people and a test workspace: grants, the usage log, pause, revoke (holds a scheduled post and cancels a
 * queued render), workspace grants, expiry and delete. The live checks that verify a likeness or voice need a
 * provider (B-22), so this script marks its own test records verified directly, as that check would.
 * Usage: pnpm --filter @nelio/worker-node check:consent
 */
import { randomUUID } from "node:crypto";
import { createGrant, db, deleteIdentity, endGrant, getLikeness, likenessUsage, setIdentityPaused, sweepConsent, useConsent, type Tx } from "@nelio/db";

let failures = 0;
const check = (label: string, ok: boolean, got?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `  (got ${JSON.stringify(got)})`}`);
  if (!ok) failures++;
};
const rejects = async (label: string, fn: () => Promise<unknown>) => {
  try { await fn(); check(label, false, "accepted"); } catch { check(label, true); }
};
const tag = `zz-consent-${Date.now().toString(36)}`;
const client = db();
const ada = randomUUID();
const tobi = randomUUID();
let orgId = "";
const day = 86_400_000;
const tx = <T>(fn: (t: Tx) => Promise<T>) => client.$transaction(fn);

try {
  await client.user.create({ data: { id: ada, email: `${tag}-ada@nelio-test.invalid`, fullName: "Ada Check" } });
  await client.user.create({ data: { id: tobi, email: `${tag}-tobi@nelio-test.invalid`, fullName: "Tobi Check" } });
  const org = await client.organization.create({ data: { name: tag, slug: tag, accountType: "business", plan: "business" } });
  orgId = org.id;
  await client.organizationMembership.create({ data: { orgId, userId: tobi, role: "owner" } });
  const ws = await client.workspace.create({ data: { orgId, name: `Check Studio ${tag}`, slug: tag } });
  const other = await client.workspace.create({ data: { orgId, name: `Other ${tag}`, slug: `${tag}-b` } });
  const tobiActor = { userId: tobi, workspaceId: ws.id, orgId };

  // --- Database rules.
  await rejects("a grant to yourself is refused", () => client.consentGrant.create({ data: { ownerUserId: ada, granteeUserId: ada, kinds: ["voice"], purpose: "x", expiresAt: new Date(Date.now() + day) } }));
  await rejects("a grant needs exactly one grantee", () => client.consentGrant.create({ data: { ownerUserId: ada, granteeUserId: tobi, granteeWorkspaceId: ws.id, granteeOrgId: orgId, kinds: ["voice"], purpose: "x", expiresAt: new Date(Date.now() + day) } }));
  await rejects("only likeness and voice can be granted", () => client.consentGrant.create({ data: { ownerUserId: ada, granteeUserId: tobi, kinds: ["face"], purpose: "x", expiresAt: new Date(Date.now() + day) } }));
  await rejects("a verified record must say how it was verified", () => client.consentIdentity.create({ data: { userId: ada, kind: "likeness", status: "verified" } }));

  // --- Grants (createGrant): validation, unknown and own email, then a real grant before Ada verifies.
  let r = await tx((t) => createGrant(t, { ownerUserId: ada, to: { email: `${tag}-tobi@nelio-test.invalid` }, kinds: ["voice"], purpose: "Dubbing", expiresAt: new Date(Date.now() - day) }));
  check("a past end date is refused", !r.ok && "problems" in r && r.problems[0]?.field === "expiresAt", r);
  r = await tx((t) => createGrant(t, { ownerUserId: ada, to: { email: `${tag}-nobody@nelio-test.invalid` }, kinds: ["voice"], purpose: "Dubbing", expiresAt: new Date(Date.now() + 30 * day) }));
  check("an email with no account is refused", !r.ok && "error" in r, r);
  r = await tx((t) => createGrant(t, { ownerUserId: ada, to: { email: `${tag}-ada@nelio-test.invalid` }, kinds: ["voice"], purpose: "Dubbing", expiresAt: new Date(Date.now() + 30 * day) }));
  check("granting to your own account is refused", !r.ok && "error" in r, r);
  r = await tx((t) => createGrant(t, { ownerUserId: ada, to: { email: `${tag}-tobi@nelio-test.invalid` }, kinds: ["voice"], purpose: "Dubbing Check Studio videos", expiresAt: new Date(Date.now() + 30 * day) }));
  check("a grant to a person is saved", r.ok, r);
  const grantId = r.ok ? r.grantId : "";
  check("the grantee is notified", (await client.notification.count({ where: { userId: tobi, category: "security" } })) === 1);

  // --- Use before verification is refused and not logged.
  const out = { label: "French dub of Check video" };
  let u = await tx((t) => useConsent(t, { kind: "voice", ownerUserId: ada, actor: tobiActor, tool: "translate", output: out }));
  check("a granted voice can't be used before its owner verifies", !u.ok && u.reason === "unverified", u);

  // Stand-in for the live-reading check (B-22): mark Ada's test voice verified.
  await client.consentIdentity.create({ data: { userId: ada, kind: "voice", status: "verified", method: "live_reading", verifiedAt: new Date(), consentLine: "I’m Ada Check, and I agree to Nelio making a copy of my voice for my own use.", consentMatchedAt: new Date() } });

  // --- A render and posts made with Tobi's grant.
  const asset = await client.mediaAsset.create({ data: { orgId, workspaceId: ws.id, filename: "check.mp4", contentType: "video/mp4", sizeBytes: 1n, durationSec: 40, storageKey: `pending/${randomUUID()}`, status: "ready", rights: "own", rightsRef: "r-951", uploadedByUserId: tobi } });
  const project = await client.clipProject.create({ data: { orgId, workspaceId: ws.id, assetId: asset.id, name: "Check dub", startMs: 0, endMs: 20_000, hook: "Check", createdById: tobi } });
  const ready = await client.render.create({ data: { orgId, workspaceId: ws.id, projectId: project.id, revision: 1, hook: "Check", captionStyle: "bold_pop", format: "9:16", status: "ready", estimatedCredits: 9, createdById: tobi, aiChanged: true } });
  const queued = await client.render.create({ data: { orgId, workspaceId: ws.id, projectId: project.id, revision: 2, hook: "Check", captionStyle: "bold_pop", format: "9:16", status: "queued", estimatedCredits: 9, createdById: tobi, aiChanged: true } });
  const scheduled = await client.post.create({ data: { orgId, workspaceId: ws.id, renderId: ready.id, title: "Scheduled", platforms: ["instagram"], state: "scheduled", createdById: tobi } });
  const draft = await client.post.create({ data: { orgId, workspaceId: ws.id, renderId: ready.id, title: "Draft", platforms: ["instagram"], state: "draft", createdById: tobi } });

  u = await tx((t) => useConsent(t, { kind: "voice", ownerUserId: ada, actor: tobiActor, tool: "translate", output: { ...out, renderId: ready.id } }));
  check("the grantee can use a verified, granted voice", u.ok, u);
  const u2 = await tx((t) => useConsent(t, { kind: "voice", ownerUserId: ada, actor: tobiActor, tool: "translate", output: { label: "Second dub", renderId: queued.id } }));
  check("a second use is logged", u2.ok, u2);
  check("each use writes an audit event", (await client.auditEvent.count({ where: { action: "consent.used", actorUserId: tobi } })) === 2);
  u = await tx((t) => useConsent(t, { kind: "likeness", ownerUserId: ada, actor: tobiActor, tool: "transform", output: out }));
  check("a voice grant doesn't cover the likeness", !u.ok, u);
  if (u2.ok) await rejects("the usage log can't be edited", () => client.consentUse.update({ where: { id: u2.useId }, data: { outputLabel: "changed" } }));
  if (u2.ok) await rejects("the usage log can't be deleted", () => client.consentUse.delete({ where: { id: u2.useId } }));
  const usage = await likenessUsage(client, ada, "voice");
  check("Ada sees both uses with their workspace", usage.length === 2 && usage.every((x) => x.workspaceName.startsWith("Check Studio")), usage.length);

  let page = await getLikeness(client, ada);
  check("ST-11 lists the grant with 1 post that would be held", page.grants.length === 1 && page.grants[0]?.holdIfRevoked === 1, page.grants);
  check("ST-11 counts the voice's uses", page.identities.find((i) => i.kind === "voice")?.uses === 2, page.identities);

  // --- Pause stops everyone, the owner included.
  check("pausing works", await tx((t) => setIdentityPaused(t, { userId: ada, kind: "voice", paused: true })));
  u = await tx((t) => useConsent(t, { kind: "voice", ownerUserId: ada, actor: tobiActor, tool: "translate", output: out }));
  check("a paused voice can't be used by the grantee", !u.ok && u.reason === "paused", u);
  u = await tx((t) => useConsent(t, { kind: "voice", ownerUserId: ada, actor: { userId: ada, workspaceId: ws.id, orgId }, tool: "voice_lab", output: out }));
  check("a paused voice can't be used by its owner", !u.ok && u.reason === "paused", u);
  check("resuming works", await tx((t) => setIdentityPaused(t, { userId: ada, kind: "voice", paused: false })));

  // --- Revoke: the scheduled post is held, the draft isn't, the queued render is canceled.
  const ended = await tx((t) => endGrant(t, { grantId, ownerUserId: ada, why: "revoked" }));
  check("revoking reports 1 held post and 1 canceled render", ended?.held === 1 && ended?.canceled === 1, ended);
  check("the scheduled post is on hold", (await client.post.findUniqueOrThrow({ where: { id: scheduled.id } })).state === "on_hold");
  check("the draft is untouched", (await client.post.findUniqueOrThrow({ where: { id: draft.id } })).state === "draft");
  check("the queued render is canceled", (await client.render.findUniqueOrThrow({ where: { id: queued.id } })).status === "canceled");
  check("the revoke is in the audit log", (await client.auditEvent.count({ where: { action: "consent.revoked", targetId: grantId } })) === 1);
  check("the workspace feed shows it", (await client.activityEvent.count({ where: { workspaceId: ws.id, type: "consent.revoked" } })) === 1);
  check("Tobi is told", (await client.notification.count({ where: { userId: tobi, category: "security" } })) === 2);
  check("revoking twice does nothing", (await tx((t) => endGrant(t, { grantId, ownerUserId: ada, why: "revoked" }))) === null);
  u = await tx((t) => useConsent(t, { kind: "voice", ownerUserId: ada, actor: tobiActor, tool: "translate", output: out }));
  check("after revoking, the voice can't be used", !u.ok && u.reason === "revoked", u);

  // --- A grant to a workspace covers whoever works there, and only there.
  r = await tx((t) => createGrant(t, { ownerUserId: ada, to: { workspaceId: ws.id }, kinds: ["voice"], purpose: "Team dubs", expiresAt: new Date(Date.now() + 10 * day) }));
  check("Ada can't grant to a workspace she isn't in", !r.ok, r);
  await client.workspaceMembership.create({ data: { workspaceId: ws.id, orgId, userId: ada, role: "editor" } });
  r = await tx((t) => createGrant(t, { ownerUserId: ada, to: { workspaceId: ws.id }, kinds: ["voice"], purpose: "Team dubs", expiresAt: new Date(Date.now() + 10 * day) }));
  check("a grant to her workspace is saved", r.ok, r);
  const wsGrant = r.ok ? r.grantId : "";
  u = await tx((t) => useConsent(t, { kind: "voice", ownerUserId: ada, actor: tobiActor, tool: "translate", output: out }));
  check("someone working in that workspace can use it", u.ok, u);
  u = await tx((t) => useConsent(t, { kind: "voice", ownerUserId: ada, actor: { ...tobiActor, workspaceId: other.id }, tool: "translate", output: out }));
  check("the same person in another workspace can’t (their own grant was revoked)", !u.ok && u.reason === "revoked", u);

  // --- Expiry sweep ends grants past their date and closes stale invite links.
  await client.consentGrant.update({ where: { id: wsGrant }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const req = await client.consentRequest.create({ data: { orgId, workspaceId: ws.id, requestedById: tobi, recipientName: "Ada", kinds: ["voice"], purpose: "Dubs", until: new Date(Date.now() + 30 * day), tokenHash: `${tag}-hash`, expiresAt: new Date(Date.now() - 1000) } });
  await sweepConsent(client);
  check("the sweep ends a grant past its date", (await client.consentGrant.findUniqueOrThrow({ where: { id: wsGrant } })).status === "expired");
  check("the sweep closes an invite link that ran out", (await client.consentRequest.findUniqueOrThrow({ where: { id: req.id } })).status === "expired");

  // --- Delete: the voice closes and every grant covering it ends.
  r = await tx((t) => createGrant(t, { ownerUserId: ada, to: { email: `${tag}-tobi@nelio-test.invalid` }, kinds: ["voice", "likeness"], purpose: "Campaign", expiresAt: new Date(Date.now() + 10 * day) }));
  const del = await tx((t) => deleteIdentity(t, { userId: ada, kind: "voice" }));
  check("deleting the voice ends the grant that covers it", del.deleted && del.grantsEnded === 1, del);
  page = await getLikeness(client, ada);
  check("ST-11 no longer shows the deleted voice", !page.identities.some((i) => i.kind === "voice"), page.identities);
  u = await tx((t) => useConsent(t, { kind: "voice", ownerUserId: ada, actor: { userId: ada, workspaceId: ws.id, orgId }, tool: "voice_lab", output: out }));
  check("a deleted voice can't be used, even by its owner", !u.ok && u.reason === "deleted", u);
} catch (e) {
  failures++;
  console.log("FAIL  unexpected error:", e instanceof Error ? e.message.replace(/(postgres(ql)?|rediss?|https?):\/\/\S+/g, "[url]") : e);
} finally {
  // Test records: grants end, the workspace and org are hidden. The usage log stays (append-only).
  await client.consentGrant.updateMany({ where: { ownerUserId: ada, status: "active" }, data: { status: "revoked", revokedAt: new Date() } }).catch(() => {});
  if (orgId) {
    await client.workspace.updateMany({ where: { orgId }, data: { deletedAt: new Date() } }).catch(() => {});
    await client.organization.update({ where: { id: orgId }, data: { deletedAt: new Date() } }).catch(() => {});
  }
  await client.user.updateMany({ where: { id: { in: [ada, tobi] } }, data: { deletedAt: new Date() } }).catch(() => {});
  console.log(failures ? `\n${failures} check(s) failed` : "\nAll consent checks passed");
  await client.$disconnect();
  process.exit(failures ? 1 : 0);
}
