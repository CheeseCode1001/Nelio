import "server-only";
import { db, orgStorageBytes } from "@nelio/db";
import { storageStatus, type StorageStatus } from "@nelio/domain";

/** Storage the organization uses against its plan (D-4S-5); the plan belongs to the organization. */
export async function orgStorage(orgId: string): Promise<StorageStatus> {
  const client = db();
  const [org, used] = await Promise.all([client.organization.findUniqueOrThrow({ where: { id: orgId }, select: { plan: true } }), orgStorageBytes(client, orgId)]);
  return storageStatus(org.plan, used);
}
