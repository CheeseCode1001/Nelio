import { studioToolEnabled } from "@nelio/config";
import { db } from "@nelio/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Likeness } from "@/components/consent/likeness";
import { requireSession } from "@/lib/auth";
import { loadLikeness } from "@/lib/likeness";

export const metadata: Metadata = { title: "Likeness and voice" };

/** ST-11 Likeness and voice (consent registry, Milestone 5S). Behind the `studio.consent` tool flag. */
export default async function LikenessPage() {
  if (!studioToolEnabled("consent")) notFound();
  const session = await requireSession("/account/likeness");
  const user = await db().user.findUniqueOrThrow({ where: { id: session.user.id }, select: { timezone: true } });
  const d = await loadLikeness(session, user.timezone);
  return <Likeness d={d} requestBase="/account/likeness/requests" />;
}
