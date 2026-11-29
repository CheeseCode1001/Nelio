/**
 * Consent registry (Milestone 5S, ST-11 and VL-01 to VL-05; D-5S-3). A real person's face or voice is used only
 * with that person's verified, revocable consent:
 *   - the owner verifies it live (a selfie check for a likeness, a live reading with the consent line for a voice);
 *   - the owner grants it to a person or a workspace, for a written purpose, until a date;
 *   - every use is checked here, and logged with the output it went into.
 * Revoking or expiring a grant stops future use at once; scheduled posts that used it are held for review.
 */

export const CONSENT_KINDS = ["likeness", "voice"] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];
export const CONSENT_KIND_LABEL: Record<ConsentKind, string> = { likeness: "Likeness", voice: "Voice" };

export type IdentityStatus = "unverified" | "verified" | "paused" | "deleted";
export type GrantStatus = "active" | "revoked" | "expired";
export type RequestStatus = "sent" | "accepted" | "declined" | "expired" | "canceled";

/** Tools that can use a likeness or voice (the usage log names them). */
export const CONSENT_TOOLS = ["voice_lab", "translate", "transform", "generate"] as const;
export type ConsentTool = (typeof CONSENT_TOOLS)[number];

/** A grant runs for at most a year; an invite link stays open for two weeks. */
export const MAX_GRANT_DAYS = 366;
export const REQUEST_OPEN_DAYS = 14;
export const PURPOSE_MAX = 120;
const DAY = 86_400_000;

export type Identity = { userId: string; kind: ConsentKind; status: IdentityStatus };
export type Grant = {
  id: string;
  ownerUserId: string;
  granteeUserId: string | null;
  granteeWorkspaceId: string | null;
  kinds: ConsentKind[];
  status: GrantStatus;
  expiresAt: Date;
};

export type Blocked = "unverified" | "paused" | "deleted" | "no_grant" | "revoked" | "expired" | "kind";
export type ConsentCheck = { ok: true; via: "own" | "grant"; grantId: string | null } | { ok: false; reason: Blocked };

/** Why a likeness or voice can't be used, in the words the blocked states use. */
export const BLOCKED_TEXT: Record<Blocked, string> = {
  unverified: "They haven’t verified it yet.",
  paused: "They’ve paused it for now.",
  deleted: "They deleted it.",
  no_grant: "They haven’t shared it with you.",
  revoked: "They took back your access.",
  expired: "Your access has ended.",
  kind: "Your access doesn’t cover this.",
};

/** The state a grant is really in: an active grant past its end date counts as expired. */
export function grantState(g: Pick<Grant, "status" | "expiresAt">, now = new Date()): GrantStatus {
  return g.status === "active" && g.expiresAt.getTime() <= now.getTime() ? "expired" : g.status;
}

function identityBlock(identity: Identity | null | undefined): Blocked | null {
  if (!identity || identity.status === "unverified") return "unverified";
  if (identity.status === "paused") return "paused";
  if (identity.status === "deleted") return "deleted";
  return null;
}

/**
 * May `actor` use `ownerUserId`'s likeness or voice right now? The owner may use their own once verified; anyone
 * else needs an active grant to them or to the workspace they're working in, covering that kind.
 */
export function checkConsent(args: {
  kind: ConsentKind;
  ownerUserId: string;
  actor: { userId: string; workspaceId: string };
  identity: Identity | null | undefined;
  grants: Grant[];
  now?: Date;
}): ConsentCheck {
  const now = args.now ?? new Date();
  const blocked = identityBlock(args.identity);
  if (args.actor.userId === args.ownerUserId) return blocked ? { ok: false, reason: blocked } : { ok: true, via: "own", grantId: null };
  const mine = args.grants.filter((g) => g.ownerUserId === args.ownerUserId && (g.granteeUserId === args.actor.userId || g.granteeWorkspaceId === args.actor.workspaceId));
  if (!mine.length) return { ok: false, reason: "no_grant" };
  const live = mine.filter((g) => grantState(g, now) === "active");
  const covering = live.find((g) => g.kinds.includes(args.kind));
  if (!covering) {
    if (live.length) return { ok: false, reason: "kind" };
    return { ok: false, reason: mine.some((g) => grantState(g, now) === "expired") ? "expired" : "revoked" };
  }
  return blocked ? { ok: false, reason: blocked } : { ok: true, via: "grant", grantId: covering.id };
}

export type GrantInput = { kinds: ConsentKind[]; purpose: string; expiresAt: Date };
export type GrantProblem = { field: "kinds" | "purpose" | "expiresAt"; message: string };

/** Checks what the owner typed in "Grant access" or a request (VL-05) before it's saved. */
export function validateGrant(v: GrantInput, now = new Date()): GrantProblem[] {
  const out: GrantProblem[] = [];
  if (!v.kinds.length) out.push({ field: "kinds", message: "Choose a likeness, a voice or both." });
  const purpose = v.purpose.trim();
  if (!purpose) out.push({ field: "purpose", message: "Say what it may be used for." });
  else if (purpose.length > PURPOSE_MAX) out.push({ field: "purpose", message: `Keep it under ${PURPOSE_MAX} characters.` });
  const t = v.expiresAt.getTime();
  if (Number.isNaN(t) || t <= now.getTime()) out.push({ field: "expiresAt", message: "Pick a date in the future." });
  else if (t > now.getTime() + MAX_GRANT_DAYS * DAY) out.push({ field: "expiresAt", message: "Access can last a year at most." });
  return out;
}

/** The state a request is really in: a sent request past its link expiry counts as expired. */
export function requestState(r: { status: RequestStatus; expiresAt: Date }, now = new Date()): RequestStatus {
  return r.status === "sent" && r.expiresAt.getTime() <= now.getTime() ? "expired" : r.status;
}

export const requestExpiry = (now = new Date()) => new Date(now.getTime() + REQUEST_OPEN_DAYS * DAY);

/** "Voice", "Likeness and voice" (ST-11 "Can use"). */
export function kindsLabel(kinds: ConsentKind[]): string {
  const ks = CONSENT_KINDS.filter((k) => kinds.includes(k));
  return ks.length === 2 ? "Likeness and voice" : ks.length ? CONSENT_KIND_LABEL[ks[0]!] : "";
}

/** The spoken consent line on VL-02, read first when cloning a voice. Placeholder wording until B-25. */
export function consentLine(fullName: string): string {
  return `I’m ${fullName.trim()}, and I agree to Nelio making a copy of my voice for my own use.`;
}

const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);

/**
 * Did the reading include the consent line? Compares words in order, so a reading that says the line with small
 * slips (a dropped "and") still matches, but one that skips it or only says the name doesn't. Needs at least 85%
 * of the line's words, in order, within the first part of the reading.
 */
export function consentLineMatches(transcript: string, line: string): boolean {
  const want = words(line);
  const heard = words(transcript).slice(0, want.length * 2 + 4);
  if (!want.length || !heard.length) return false;
  // Longest common subsequence of the two word lists.
  const dp: number[] = new Array(heard.length + 1).fill(0);
  for (const w of want) {
    let prev = 0;
    for (let j = 1; j <= heard.length; j++) {
      const tmp = dp[j]!;
      dp[j] = w === heard[j - 1] ? prev + 1 : Math.max(dp[j]!, dp[j - 1]!);
      prev = tmp;
    }
  }
  return dp[heard.length]! / want.length >= 0.85;
}

/**
 * Outputs that change a face or voice, or show a generated person, carry the AI-changed label, content credentials
 * and an invisible watermark (B-23). Until both are applied the file can't leave Nelio: no download, export or post.
 */
export type CredentialsStatus = "none" | "pending" | "applied";
export type Release = { ok: true } | { ok: false; reason: string };

export function canRelease(o: { aiChanged: boolean; credentials: CredentialsStatus }): Release {
  if (!o.aiChanged || o.credentials === "applied") return { ok: true };
  return { ok: false, reason: "This file changes a face or voice. It can leave Nelio once its content credentials and watermark are added, which isn’t set up yet." };
}
