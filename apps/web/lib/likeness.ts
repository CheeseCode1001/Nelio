import { db, getLikeness, listWorkspacesFor, type GrantRow } from "@nelio/db";
import { kindsLabel, type ConsentKind } from "@nelio/domain";
import type { Session } from "./auth";

/** ST-11 Likeness and voice: what the page shows (D-5S-3). */
export interface LikenessCard {
  kind: ConsentKind;
  status: "verified" | "paused";
  /** "Verified 10 Nov · live selfie check" */
  line: string;
  uses: number;
}

export interface GrantView {
  id: string;
  name: string;
  initials: string;
  color: string;
  canUse: string;
  purpose: string;
  until: string;
  /** "waiting": the owner hasn't verified what it covers yet, so it can't be used until they do. */
  state: "active" | "waiting" | "revoked" | "expired";
  /** "your voice", "your likeness and voice" (revoke dialog). */
  what: string;
  holdIfRevoked: number;
}

export interface LikenessData {
  likeness: LikenessCard | null;
  voice: LikenessCard | null;
  grants: GrantView[];
  incoming: { id: string; title: string; text: string } | null;
  /** The owner's workspaces, for "Grant access" to a team. */
  workspaces: { id: string; name: string }[];
  /**
   * Provider-backed steps (D-5S-1): the live selfie check (B-22) and voice cloning (B-18) aren't set up, so
   * "Verify likeness" and "Clone my voice" open their gated state.
   */
  gates: { verify: boolean; clone: boolean };
}

const COLORS = ["#59D8FF", "#FF7A2F", "#B6F24A", "#FFD43B", "#FF4FB8", "#9B7BFF"];
export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
export const colorOf = (name: string) => COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]!;

export function dayLabel(d: Date, tz: string, year = false): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) }).format(d);
}

function card(i: { kind: ConsentKind; status: string; method: string | null; verifiedAt: Date | null; uses: number } | undefined, tz: string): LikenessCard | null {
  if (!i || (i.status !== "verified" && i.status !== "paused") || !i.verifiedAt) return null;
  const when = dayLabel(i.verifiedAt, tz);
  return {
    kind: i.kind,
    status: i.status,
    line: i.kind === "likeness" ? `Verified ${when} · live selfie check` : `Cloned ${when} · consent line matched`,
    uses: i.uses,
  };
}

export function grantView(g: GrantRow, verified: Set<ConsentKind>, tz: string): GrantView {
  const canUse = kindsLabel(g.kinds);
  const waiting = g.status === "active" && g.kinds.some((k) => !verified.has(k));
  return {
    id: g.id,
    name: g.granteeName,
    initials: initialsOf(g.granteeName),
    color: colorOf(g.granteeName),
    canUse,
    purpose: g.purpose,
    until: dayLabel(g.expiresAt, tz, true),
    state: waiting ? "waiting" : g.status,
    what: `your ${canUse.toLowerCase()}`,
    holdIfRevoked: g.holdIfRevoked,
  };
}

export async function loadLikeness(session: Session, tz: string, now = new Date()): Promise<LikenessData> {
  const [d, workspaces] = await Promise.all([getLikeness(db(), session.user.id, now), listWorkspacesFor(db(), session.actor)]);
  const find = (k: ConsentKind) => d.identities.find((i) => i.kind === k);
  const verified = new Set(d.identities.filter((i) => i.status === "verified").map((i) => i.kind));
  const inc = d.incoming[0];
  return {
    likeness: card(find("likeness"), tz),
    voice: card(find("voice"), tz),
    grants: d.grants.map((g) => grantView(g, verified, tz)),
    incoming: inc ? { id: inc.id, title: `${inc.fromName} asks to use your ${kindsLabel(inc.kinds).toLowerCase()}`, text: `For: ${inc.purpose}, until ${dayLabel(inc.until, tz, true)}. You can say yes, no, or change the terms.` } : null,
    // Workspaces the person works in (not ones where they only approve as a client).
    workspaces: workspaces.filter((w) => session.actor.orgs.some((o) => o.orgId === w.orgId) || session.actor.workspaces.some((m) => m.workspaceId === w.workspaceId && m.role !== "client_approver")).map((w) => ({ id: w.workspaceId, name: w.name })),
    gates: { verify: false, clone: false },
  };
}
