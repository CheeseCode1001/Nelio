import type { LikenessData } from "@/lib/likeness";

/** ST-11 board sample (Likeness, Likeness-Mobile): Ada's likeness and voice, shared with Tobi and BrightReach. */
export const SAMPLE_LIKENESS: LikenessData = {
  likeness: { kind: "likeness", status: "verified", line: "Verified 10 Nov · live selfie check", uses: 6 },
  voice: { kind: "voice", status: "verified", line: "Cloned 12 Nov · consent line matched", uses: 14 },
  grants: [
    { id: "g1", name: "Tobi Ade", initials: "TA", color: "#59D8FF", canUse: "Voice", purpose: "Dubbing Ada Studio videos", until: "31 Dec 2026", state: "active", what: "your voice", holdIfRevoked: 2 },
    { id: "g2", name: "BrightReach", initials: "BR", color: "#FF7A2F", canUse: "Likeness and voice", purpose: "Acme Foods campaign", until: "15 Jan 2027", state: "active", what: "your likeness and voice", holdIfRevoked: 0 },
  ],
  incoming: null,
  workspaces: [{ id: "00000000-0000-4000-8000-000000000001", name: "Ada Studio" }],
  gates: { verify: false, clone: false },
};

export const SAMPLE_INCOMING = { id: "r1", title: "Chef Kemi asks to use your voice", text: "For: French dubs of “Ep 4”, until 31 Jan 2027. You can say yes, no, or change the terms." };
