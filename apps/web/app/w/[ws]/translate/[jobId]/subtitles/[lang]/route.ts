import { db, findWorkspaceFor, translationJob } from "@nelio/db";
import { LANGUAGES, buildSrt } from "@nelio/domain";
import { getSession } from "@/lib/auth";

/** TR-04 "Subtitles": the translated lines as a SubRip (.srt) file, for platforms that take a separate file. */
export async function GET(_req: Request, { params }: { params: Promise<{ ws: string; jobId: string; lang: string }> }) {
  const { ws, jobId, lang } = await params;
  const session = await getSession();
  if (!session || session.user.needsMfa) return new Response("Please sign in again.", { status: 401 });
  const workspace = await findWorkspaceFor(db(), session.actor, ws);
  if (!workspace || !/^[0-9a-f-]{36}$/i.test(jobId) || !(lang in LANGUAGES)) return new Response("Not found", { status: 404 });
  const job = await translationJob(db(), workspace.workspaceId, jobId);
  const track = job?.tracks.find((t) => t.language === lang && t.status === "ready");
  if (!job || !track) return new Response("Not found", { status: 404 });
  const name = `${job.name.replace(/[^A-Za-z0-9_ -]+/g, "").trim().replace(/ +/g, "_").slice(0, 50) || "video"}_${lang}.srt`;
  return new Response(`﻿${buildSrt(track.lines)}`, {
    headers: { "Content-Type": "application/x-subrip; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" },
  });
}
