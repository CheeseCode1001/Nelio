/**
 * Plan entitlements from decision D-10 and the pricing page (M-04). Provisional until the cost benchmark;
 * billing (MS 8) enforces payment, these limits are enforced from MS 3 on. null = custom (Enterprise).
 */
export type PlanId = "free" | "trial" | "starter" | "creator_pro" | "business" | "agency" | "enterprise";

/**
 * `exports`: short-video exports allowed in total (the three-day trial allows two); null = no fixed cap, credits limit them.
 * `storageGb`: storage for uploads and exports across the organization (D-4S-5, provisional until the cost
 * benchmark; the boards draw "of 100 GB" for Creator Pro). null = custom (Enterprise).
 */
export const PLANS: Record<PlanId, { label: string; agents: number | null; socialAccounts: number | null; exports?: number; storageGb: number | null }> = {
  free: { label: "Free", agents: 1, socialAccounts: 1, storageGb: 5 },
  trial: { label: "Trial", agents: 1, socialAccounts: 1, exports: 2, storageGb: 5 },
  starter: { label: "Starter", agents: 2, socialAccounts: 3, storageGb: 50 },
  creator_pro: { label: "Creator Pro", agents: 5, socialAccounts: 6, storageGb: 100 },
  business: { label: "Business", agents: 10, socialAccounts: 12, storageGb: 250 },
  agency: { label: "Agency", agents: 25, socialAccounts: 40, storageGb: 1000 },
  enterprise: { label: "Enterprise", agents: null, socialAccounts: null, storageGb: null },
};

const GB = 1_000_000_000;
/** At or above this share of the allowance, the library warns ("Storage almost full", CL-01 Storage board). */
export const STORAGE_NEAR = 0.9;

export type StorageLevel = "ok" | "near" | "full";
export interface StorageStatus { usedBytes: number; capBytes: number | null; level: StorageLevel; label: string }

/** Whole gigabytes as the boards write them ("38 of 100 GB"); under 1 GB shows one decimal. */
function gbText(bytes: number): string {
  const gb = bytes / GB;
  return gb >= 1 || gb === 0 ? String(Math.floor(gb)) : gb.toFixed(1);
}

/** How full the organization's storage is against its plan. Full stops new uploads and exports. */
export function storageStatus(plan: PlanId, usedBytes: number): StorageStatus {
  const capGb = PLANS[plan].storageGb;
  if (capGb === null) return { usedBytes, capBytes: null, level: "ok", label: `${gbText(usedBytes)} GB` };
  const capBytes = capGb * GB;
  const level: StorageLevel = usedBytes >= capBytes ? "full" : usedBytes >= capBytes * STORAGE_NEAR ? "near" : "ok";
  return { usedBytes, capBytes, level, label: `${level === "full" ? capGb : gbText(usedBytes)} of ${capGb} GB` };
}

/** The next plan up that allows more agents, for "upgrade to Business for 10" copy. */
export function nextPlanForAgents(plan: PlanId): { id: PlanId; label: string; agents: number | null } | null {
  const order: PlanId[] = ["free", "starter", "creator_pro", "business", "agency", "enterprise"];
  const current = PLANS[plan].agents ?? Infinity;
  for (const id of order) {
    const a = PLANS[id].agents ?? Infinity;
    if (a > current) return { id, label: PLANS[id].label, agents: PLANS[id].agents };
  }
  return null;
}

/**
 * Agents that count toward the plan limit. Paused and stopped agents do not ("Pause one, or move to Business",
 * Agents-Limit board); resuming checks the limit again, so pausing cannot be used to exceed it.
 */
export const COUNTS_TOWARD_AGENT_LIMIT = ["active", "budget_reached"] as const;

/** How many more exports the plan allows after `used` (failed and canceled ones don’t count); null = no fixed cap. */
export function exportsLeft(plan: PlanId, used: number): number | null {
  const cap = PLANS[plan].exports;
  return cap === undefined ? null : Math.max(0, cap - used);
}
