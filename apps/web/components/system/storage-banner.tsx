import type { StorageLevel } from "@nelio/domain";
import { Banner, ButtonLink } from "@nelio/ui";

/**
 * "Storage almost full" / "Storage full" (CL-01 Storage and ED-01 Storage boards). "Manage storage" opens
 * Billing & usage once it exists (Milestone 8); until then the banner shows no button rather than a dead one.
 */
export function StorageBanner({ storage, full, near, manageHref }: { storage: { label: string; level: StorageLevel }; full: string; near: string; manageHref?: string }) {
  if (storage.level === "ok") return null;
  return (
    <Banner
      tone="warn"
      title={`${storage.level === "full" ? "Storage full" : "Storage almost full"} · ${storage.label}`}
      text={storage.level === "full" ? full : near}
      action={manageHref ? <ButtonLink href={manageHref} variant="secondary" size="sm" className="min-h-11">Manage storage</ButtonLink> : undefined}
    />
  );
}
