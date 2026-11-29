import { describe, expect, it } from "vitest";
import { canRelease, checkConsent, consentLine, consentLineMatches, grantState, kindsLabel, requestState, validateGrant, type Grant, type Identity } from "./consent";
import { termsSummary, type TermsSnapshot } from "./licensing";

const now = new Date("2026-12-01T12:00:00Z");
const day = 86_400_000;
const verified: Identity = { userId: "ada", kind: "voice", status: "verified" };
const grant = (g: Partial<Grant> = {}): Grant => ({ id: "g1", ownerUserId: "ada", granteeUserId: "tobi", granteeWorkspaceId: null, kinds: ["voice"], status: "active", expiresAt: new Date(now.getTime() + 30 * day), ...g });
const tobi = { userId: "tobi", workspaceId: "ws-t" };

describe("checkConsent", () => {
  it("lets the owner use their own verified voice", () => {
    expect(checkConsent({ kind: "voice", ownerUserId: "ada", actor: { userId: "ada", workspaceId: "ws-a" }, identity: verified, grants: [], now })).toEqual({ ok: true, via: "own", grantId: null });
  });

  it("blocks the owner until they verify, and while paused or deleted", () => {
    for (const status of ["unverified", "paused", "deleted"] as const) {
      const r = checkConsent({ kind: "voice", ownerUserId: "ada", actor: { userId: "ada", workspaceId: "ws-a" }, identity: { ...verified, status }, grants: [], now });
      expect(r).toEqual({ ok: false, reason: status });
    }
    expect(checkConsent({ kind: "voice", ownerUserId: "ada", actor: { userId: "ada", workspaceId: "ws-a" }, identity: null, grants: [], now })).toEqual({ ok: false, reason: "unverified" });
  });

  it("needs a grant for anyone else", () => {
    expect(checkConsent({ kind: "voice", ownerUserId: "ada", actor: tobi, identity: verified, grants: [], now })).toEqual({ ok: false, reason: "no_grant" });
    expect(checkConsent({ kind: "voice", ownerUserId: "ada", actor: tobi, identity: verified, grants: [grant()], now })).toEqual({ ok: true, via: "grant", grantId: "g1" });
  });

  it("accepts a grant to the workspace the person is working in", () => {
    const g = grant({ granteeUserId: null, granteeWorkspaceId: "ws-t" });
    expect(checkConsent({ kind: "voice", ownerUserId: "ada", actor: tobi, identity: verified, grants: [g], now }).ok).toBe(true);
    expect(checkConsent({ kind: "voice", ownerUserId: "ada", actor: { userId: "tobi", workspaceId: "other" }, identity: verified, grants: [g], now })).toEqual({ ok: false, reason: "no_grant" });
  });

  it("tells revoked, expired and wrong-kind grants apart", () => {
    expect(checkConsent({ kind: "voice", ownerUserId: "ada", actor: tobi, identity: verified, grants: [grant({ status: "revoked" })], now })).toEqual({ ok: false, reason: "revoked" });
    expect(checkConsent({ kind: "voice", ownerUserId: "ada", actor: tobi, identity: verified, grants: [grant({ expiresAt: new Date(now.getTime() - 1) })], now })).toEqual({ ok: false, reason: "expired" });
    expect(checkConsent({ kind: "likeness", ownerUserId: "ada", actor: tobi, identity: { ...verified, kind: "likeness" }, grants: [grant()], now })).toEqual({ ok: false, reason: "kind" });
  });

  it("still blocks a granted voice the owner hasn't verified or has paused", () => {
    expect(checkConsent({ kind: "voice", ownerUserId: "ada", actor: tobi, identity: { ...verified, status: "unverified" }, grants: [grant()], now })).toEqual({ ok: false, reason: "unverified" });
    expect(checkConsent({ kind: "voice", ownerUserId: "ada", actor: tobi, identity: { ...verified, status: "paused" }, grants: [grant()], now })).toEqual({ ok: false, reason: "paused" });
  });

  it("ignores grants from other owners", () => {
    expect(checkConsent({ kind: "voice", ownerUserId: "ada", actor: tobi, identity: verified, grants: [grant({ ownerUserId: "kemi" })], now })).toEqual({ ok: false, reason: "no_grant" });
  });
});

describe("states and validation", () => {
  it("treats an active grant past its date as expired", () => {
    expect(grantState({ status: "active", expiresAt: new Date(now.getTime() - 1) }, now)).toBe("expired");
    expect(grantState({ status: "revoked", expiresAt: new Date(now.getTime() + day) }, now)).toBe("revoked");
    expect(requestState({ status: "sent", expiresAt: new Date(now.getTime() - 1) }, now)).toBe("expired");
    expect(requestState({ status: "declined", expiresAt: new Date(now.getTime() - 1) }, now)).toBe("declined");
  });

  it("checks kinds, purpose and the end date", () => {
    expect(validateGrant({ kinds: ["voice"], purpose: "Dubbing Ada Studio videos", expiresAt: new Date(now.getTime() + 30 * day) }, now)).toEqual([]);
    const f = validateGrant({ kinds: [], purpose: "  ", expiresAt: new Date(now.getTime() - day) }, now).map((p) => p.field);
    expect(f).toEqual(["kinds", "purpose", "expiresAt"]);
    expect(validateGrant({ kinds: ["voice"], purpose: "x".repeat(121), expiresAt: new Date(now.getTime() + 400 * day) }, now).map((p) => p.field)).toEqual(["purpose", "expiresAt"]);
  });

  it("labels kinds the way ST-11 does", () => {
    expect(kindsLabel(["voice"])).toBe("Voice");
    expect(kindsLabel(["voice", "likeness"])).toBe("Likeness and voice");
  });
});

describe("consent line", () => {
  const line = consentLine("Ada Okafor");
  it("matches a reading that starts with the line, with small slips", () => {
    expect(line).toBe("I’m Ada Okafor, and I agree to Nelio making a copy of my voice for my own use.");
    expect(consentLineMatches(`${line} Money is a tool, not a scoreboard.`, line)).toBe(true);
    expect(consentLineMatches("Im Ada Okafor I agree to Nelio making a copy of my voice for my own use. Money is a tool", line)).toBe(true);
  });

  it("doesn't match a reading that skips it or only says the name", () => {
    expect(consentLineMatches("Money is a tool, not a scoreboard. Pay yourself first.", line)).toBe(false);
    expect(consentLineMatches("I'm Ada Okafor. Money is a tool, not a scoreboard.", line)).toBe(false);
    expect(consentLineMatches("", line)).toBe(false);
  });

  it("doesn't count the line when it only comes at the very end of a long reading", () => {
    const filler = "Money is a tool, not a scoreboard. Pay yourself first, then spend the rest with a clear head. ".repeat(3);
    expect(consentLineMatches(filler + line, line)).toBe(false);
  });
});

describe("AI-changed outputs", () => {
  it("only leave Nelio with credentials applied", () => {
    expect(canRelease({ aiChanged: false, credentials: "none" }).ok).toBe(true);
    expect(canRelease({ aiChanged: true, credentials: "pending" }).ok).toBe(false);
    expect(canRelease({ aiChanged: true, credentials: "none" }).ok).toBe(false);
    expect(canRelease({ aiChanged: true, credentials: "applied" }).ok).toBe(true);
  });
});

describe("translations licence use", () => {
  const base: TermsSnapshot = { licenseType: "free", allowedUses: ["clips"], platforms: ["instagram"], commercial: false, attribution: "", edits: ["captions"], expiresMonths: null, excludedCount: 0 };
  it("is named in the terms summary", () => {
    expect(termsSummary(base).uses).toBe("Clips");
    expect(termsSummary({ ...base, allowedUses: ["clips", "compilations"] }).uses).toBe("Clips and compilations");
    expect(termsSummary({ ...base, allowedUses: ["translations", "clips", "compilations"] }).uses).toBe("Clips, compilations and translations");
  });
});
