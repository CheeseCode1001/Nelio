"use client";

import { Banner, Button, Card, CardTitle, Chip, Field, Ghost, Icon, Motion, PageHead, PersonAvatar, PillCheckbox, ResponsiveDialog, RowCard, RowCardList, SelectField, StickerArt, cn, photoSrc } from "@nelio/ui";
import type { ConsentKind } from "@nelio/domain";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { AccountTabs } from "@/components/account/account-tabs";
import { toast } from "@/components/feedback/toaster";
import { deleteIdentityAction, grantAccessAction, revokeGrantAction, setPausedAction, usageAction } from "@/lib/actions/consent";
import type { GrantView, LikenessCard, LikenessData } from "@/lib/likeness";
import { SAMPLE_LIKENESS } from "./sample";

/** Board previews open a dialog straight away (Likeness-Verify, Likeness-Revoke). */
export type LikenessPreview = { dialog?: "verify" | "revoke"; /** Show the gated Verify dialog real pages show today. */ gated?: boolean };

const head = (
  <>
    <PageHead eyebrow="Settings" title="Account" />
    <AccountTabs active="ST-11" />
  </>
);

const intro = <Banner tone="blue" title="Your face and voice are yours" text="Nobody can use them in Transform, Generate or dubbing unless you verify them here and grant access. You can revoke any time." />;

function useRun(live: boolean) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = <R extends { ok: true } | { ok: false; error: string }>(fn: () => Promise<R>, done: (r: Extract<R, { ok: true }>) => string | null, after?: () => void) => {
    if (!live) { after?.(); return; }
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error("That didn’t work", { description: "error" in r ? r.error : undefined });
      else {
        const msg = done(r as Extract<R, { ok: true }>);
        if (msg) toast.success(msg);
        after?.();
        router.refresh();
      }
    });
  };
  return { pending, run };
}

/** A small centred fact in a dialog (board: two tiles under the question). */
function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1 rounded-2xl bg-surface-2 px-3.5 py-3 text-center">
      <span className="text-[12.5px] text-muted">{label}</span>
      <span className="break-words text-sm font-extrabold text-text">{value}</span>
    </div>
  );
}

const centred = "m-0 text-center text-sm leading-[1.55] text-muted";

/**
 * Verify your likeness (Likeness-Verify). The live selfie check needs a provider (B-22), so on real pages the
 * dialog explains that instead of opening the camera; the board's camera step shows in the preview only.
 */
function VerifyDialog({ open, onOpenChange, gated }: { open: boolean; onOpenChange: (o: boolean) => void; gated: boolean }) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title="Verify your likeness" maxWidth={520}>
      <div className="flex flex-col gap-4">
        <p className={centred}>Look at the camera and turn your head slowly left, then right. This proves it’s you, live.</p>
        {gated ? (
          <>
            <div aria-hidden="true" className="mx-auto flex size-[180px] items-center justify-center rounded-full border-4 border-dashed border-border bg-surface-2 text-muted md:size-[220px]"><Icon name="eye" size={44} /></div>
            <Banner tone="warn" title="Live checks aren’t set up yet" text="Nelio needs a live identity check before it can verify anyone. Until then nobody can use your likeness, and nothing is recorded." />
            <div className="flex justify-center"><Button variant="secondary" onClick={() => onOpenChange(false)}>Close</Button></div>
          </>
        ) : (
          <>
            <div className="relative mx-auto size-[180px] overflow-hidden rounded-full border-4 border-accent md:size-[220px]">
              {/* eslint-disable-next-line @next/next/no-img-element -- board photo */}
              <img src={photoSrc("p1")} alt="" aria-hidden="true" className="absolute inset-0 size-full object-cover object-top" />
            </div>
            <span className="text-center text-[12.5px] font-medium text-muted">Step 2 of 3 · turn left</span>
            <div className="flex flex-wrap justify-center gap-2.5 pt-1">
              <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button variant="cta" arrow onClick={() => onOpenChange(false)}>I’m done</Button>
            </div>
          </>
        )}
      </div>
    </ResponsiveDialog>
  );
}

/** Clone your voice: needs the voice provider (B-18) and the live-reading check (B-22). */
function CloneGatedDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title="Clone your voice" maxWidth={520}>
      <div className="flex flex-col gap-4">
        <p className={centred}>You’ll read a short script that starts with a consent line. Your voice stays private until you grant it.</p>
        <Banner tone="warn" title="Voice cloning isn’t set up yet" text="Nelio needs its voice service and a live-reading check before it can clone a voice. Nothing is recorded until then." />
        <div className="flex justify-center"><Button variant="secondary" onClick={() => onOpenChange(false)}>Close</Button></div>
      </div>
    </ResponsiveDialog>
  );
}

function UsageDialog({ kind, open, onOpenChange, live }: { kind: ConsentKind; open: boolean; onOpenChange: (o: boolean) => void; live: boolean }) {
  const [rows, setRows] = useState<{ id: string; output: string; where: string; when: string }[] | null>(null);
  const [pending, start] = useTransition();
  const load = (o: boolean) => {
    onOpenChange(o);
    if (!o || !live) return;
    start(async () => {
      const r = await usageAction(kind);
      setRows(r.ok ? r.rows : []);
      if (!r.ok) toast.error("Couldn’t load the usage", { description: r.error });
    });
  };
  const list = live ? rows : SAMPLE_USAGE;
  return (
    <>
      <Button variant="secondary" size="sm" icon="list" onClick={() => load(true)}>Usage</Button>
      <ResponsiveDialog open={open} onOpenChange={load} title={kind === "likeness" ? "Where your likeness was used" : "Where your voice was used"} maxWidth={560}>
        <div className="flex flex-col gap-3">
          {pending || !list ? <p className={centred}>Loading…</p> : list.length ? (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {list.map((u) => (
                <li key={u.id} className="flex flex-col gap-0.5 rounded-2xl bg-surface-2 px-3.5 py-3">
                  <span className="text-sm font-bold text-text">{u.output}</span>
                  <span className="text-[13px] text-muted">{u.where} · {u.when}</span>
                </li>
              ))}
            </ul>
          ) : <p className={centred}>Nothing yet. Every use shows here with the output it went into.</p>}
          <div className="flex justify-center"><Button variant="secondary" onClick={() => load(false)}>Close</Button></div>
        </div>
      </ResponsiveDialog>
    </>
  );
}

const SAMPLE_USAGE = [
  { id: "u1", output: "French dub of Budget myths", where: "Translate · Ada Studio", when: "18 Nov 2026" },
  { id: "u2", output: "Weekly recap voiceover", where: "Voice Lab · Ada Studio", when: "15 Nov 2026" },
];

function DeleteDialog({ kind, open, onOpenChange, onConfirm, pending }: { kind: ConsentKind; open: boolean; onOpenChange: (o: boolean) => void; onConfirm: () => void; pending: boolean }) {
  const what = kind === "likeness" ? "likeness" : "voice";
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title={`Delete your ${what}?`} maxWidth={500}>
      <div className="flex flex-col gap-4">
        <p className={centred}>{kind === "voice" ? "Your cloned voice is deleted for good. " : "Your verified likeness is removed. "}Everyone you shared it with loses access now, and scheduled posts that use it are held for review. You can verify again later.</p>
        <div className="flex flex-wrap justify-center gap-2.5">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="danger" loading={pending} onClick={onConfirm}>Delete {what}</Button>
        </div>
      </div>
    </ResponsiveDialog>
  );
}

function IdentityCardView({ c, live }: { c: LikenessCard; live: boolean }) {
  const [usage, setUsage] = useState(false);
  const [del, setDel] = useState(false);
  const { pending, run } = useRun(live);
  const paused = c.status === "paused";
  return (
    <Card>
      <div className="flex min-w-0 flex-wrap items-center gap-4">
        {c.kind === "likeness" ? (
          <span className="relative size-[84px] flex-none overflow-hidden rounded-[24px] border-2 border-outline bg-surface-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- the person's own verified photo (sample until B-22) */}
            <img src={photoSrc("p1")} alt="" aria-hidden="true" className="absolute inset-0 size-full object-cover object-top" />
          </span>
        ) : (
          <span aria-hidden="true" className="inline-flex size-[84px] flex-none items-center justify-center rounded-[24px] border-2 border-outline bg-yellow text-outline"><Icon name="mic" size={34} /></span>
        )}
        <div className="flex min-w-0 flex-[1_1_200px] flex-col gap-1.5">
          <CardTitle>{c.kind === "likeness" ? "My likeness" : "My voice"}</CardTitle>
          <span className="text-[12.5px] font-medium text-muted">{c.line}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {paused ? <Chip tone="warn" icon="pause">Paused</Chip> : <Chip tone="ok" icon="check">Verified</Chip>}
            <Chip tone="neutral">Used {c.uses} time{c.uses === 1 ? "" : "s"}</Chip>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <UsageDialog kind={c.kind} open={usage} onOpenChange={setUsage} live={live} />
        {c.kind === "likeness" ? (
          <Button variant="secondary" size="sm" icon={paused ? "play" : "pause"} loading={pending} onClick={() => run(() => setPausedAction(c.kind, !paused), () => (paused ? "Your likeness can be used again" : "Paused. Nobody can use it until you resume."))}>{paused ? "Resume" : "Pause"}</Button>
        ) : (
          <>
            <Button variant="danger" size="sm" icon="trash" onClick={() => setDel(true)}>Delete</Button>
            <DeleteDialog kind={c.kind} open={del} onOpenChange={setDel} pending={pending} onConfirm={() => run(() => deleteIdentityAction(c.kind), (r) => `Voice deleted${r.grantsEnded ? `, and ${r.grantsEnded} grant${r.grantsEnded === 1 ? "" : "s"} ended` : ""}`, () => setDel(false))} />
          </>
        )}
      </div>
    </Card>
  );
}

/** Likeness-Empty: verify a likeness, clone a voice. Both need providers (B-22, B-18), so they open gated dialogs. */
function EmptyCards({ d, gated, verifyOpen, setVerifyOpen }: { d: LikenessData; gated: boolean; verifyOpen: boolean; setVerifyOpen: (o: boolean) => void }) {
  const [clone, setClone] = useState(false);
  const tile = (sticker: string, title: string, text: string, cta: string, onClick: () => void) => (
    <Card>
      <StickerArt name={sticker} size={110} />
      <CardTitle>{title}</CardTitle>
      <p className="m-0 text-[13px] leading-[1.55] text-muted">{text}</p>
      <Button variant="primary" onClick={onClick}>{cta}</Button>
    </Card>
  );
  return (
    <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))]">
      {d.likeness ? null : tile("camera", "Verify your likeness", "Record a short selfie video so Nelio knows it’s really you.", "Verify likeness", () => setVerifyOpen(true))}
      {d.voice ? null : tile("headphones", "Clone your voice", "Read a short script. Your voice stays private until you grant it.", "Clone my voice", () => setClone(true))}
      <VerifyDialog open={verifyOpen} onOpenChange={setVerifyOpen} gated={gated} />
      <CloneGatedDialog open={clone} onOpenChange={setClone} />
    </div>
  );
}

function RevokeDialog({ g, open, onOpenChange, onConfirm, pending }: { g: GrantView; open: boolean; onOpenChange: (o: boolean) => void; onConfirm: () => void; pending: boolean }) {
  const first = g.name.split(" ")[0];
  const held = g.holdIfRevoked;
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title={`Revoke ${first}’s access to ${g.what}?`} maxWidth={520}>
      <div className="flex flex-col gap-4">
        <p className={centred}>{first} stops being able to use it now.{held ? ` ${held} scheduled post${held === 1 ? " that uses" : "s that use"} it will be held for review.` : ""}</p>
        <div className="grid grid-cols-2 gap-2">
          <Fact label={g.canUse} value={g.canUse === "Voice" ? "My voice" : g.canUse === "Likeness" ? "My likeness" : "Both"} />
          <Fact label="Held posts" value={held} />
        </div>
        <div className="flex flex-wrap justify-center gap-2.5 pt-1">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="danger" loading={pending} onClick={onConfirm}>Revoke access</Button>
        </div>
      </div>
    </ResponsiveDialog>
  );
}

const STATE_CHIP: Record<Exclude<GrantView["state"], "active">, { tone: "warn" | "neutral" | "err"; label: string }> = {
  waiting: { tone: "warn", label: "Starts once you verify" },
  revoked: { tone: "neutral", label: "Revoked" },
  expired: { tone: "neutral", label: "Ended" },
};

function GrantRowView({ g, live, openRevoke }: { g: GrantView; live: boolean; openRevoke: boolean }) {
  const [open, setOpen] = useState(openRevoke);
  const { pending, run } = useRun(live);
  const ended = g.state === "revoked" || g.state === "expired";
  return (
    <RowCard
      dim={ended}
      primary={<span className="flex min-w-0 items-center gap-2"><PersonAvatar initials={g.initials} color={g.color} size={32} /><span className="min-w-0 truncate">{g.name}</span></span>}
      fields={[
        { label: "Can use", value: g.canUse },
        { label: "For", value: g.purpose },
        { label: "Until", value: g.until },
      ]}
      action={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {g.state !== "active" ? <Chip tone={STATE_CHIP[g.state].tone}>{STATE_CHIP[g.state].label}</Chip> : null}
          {ended ? null : (
            <>
              <Button variant="danger" size="sm" onClick={() => setOpen(true)}>Revoke</Button>
              <RevokeDialog g={g} open={open} onOpenChange={setOpen} pending={pending} onConfirm={() => run(() => revokeGrantAction(g.id), (r) => `Access revoked${r.held ? `. ${r.held} post${r.held === 1 ? " is" : "s are"} on hold.` : ""}`, () => setOpen(false))} />
            </>
          )}
        </div>
      }
    />
  );
}

/** "Grant access": to a person (their Nelio email) or to one of your workspaces, for a purpose, until a date. */
function GrantDialog({ d, live, verified }: { d: LikenessData; live: boolean; verified: ConsentKind[] }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<"person" | "workspace">("person");
  const [email, setEmail] = useState("");
  const [workspaceId, setWorkspaceId] = useState(d.workspaces[0]?.id ?? "");
  const [kinds, setKinds] = useState<ConsentKind[]>(verified.length === 1 ? verified : ["voice"]);
  const [purpose, setPurpose] = useState("");
  const [until, setUntil] = useState("");
  const [err, setErr] = useState<{ field?: string; error: string } | null>(null);
  const { pending, run } = useRun(live);
  // Date bounds for the picker, fixed when the dialog mounts.
  const [{ today, max }] = useState(() => {
    const now = new Date();
    return { today: now.toISOString().slice(0, 10), max: new Date(now.getTime() + 365 * 86_400_000).toISOString().slice(0, 10) };
  });
  const toggle = (k: ConsentKind) => setKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]));
  const submit = () => {
    setErr(null);
    if (!live) { setOpen(false); return; }
    run(async () => {
      const r = await grantAccessAction({ to: to === "person" ? { type: "person", email } : { type: "workspace", workspaceId }, kinds, purpose, until });
      if (!r.ok) setErr({ field: r.field, error: r.error });
      return r.ok ? r : { ok: false as const, error: r.error };
    }, () => "Access granted", () => setOpen(false));
  };
  const fieldErr = (f: string) => (err?.field === f ? err.error : undefined);
  return (
    <>
      <Button variant="secondary" icon="plus" onClick={() => setOpen(true)}>Grant access</Button>
      <ResponsiveDialog open={open} onOpenChange={setOpen} title="Grant access" description="Choose who can use your likeness or voice, for what, and until when." maxWidth={560}>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div role="radiogroup" aria-label="Who" className="tab-scroll w-fit gap-0.5 self-center rounded-full border border-border bg-surface-1 p-1">
            {(["person", "workspace"] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={to === v} onClick={() => setTo(v)} className={cn("tap-target inline-flex min-h-10 cursor-pointer items-center whitespace-nowrap rounded-full border-0 px-4 text-sm font-bold", to === v ? "bg-ink text-on-ink" : "bg-transparent text-muted")}>{v === "person" ? "A person" : "A workspace"}</button>
            ))}
          </div>
          {to === "person" ? (
            <Field label="Their email" name="grant-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} hint="They need a Nelio account." error={fieldErr("email")} />
          ) : d.workspaces.length ? (
            <SelectField label="Workspace" name="grant-workspace" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)} options={d.workspaces.map((w) => ({ value: w.id, label: w.name }))} hint="Everyone working in it can use what you grant." />
          ) : <p className={centred}>You aren’t in any workspace you can grant to.</p>}
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-2 text-sm font-semibold text-text">Can use</legend>
            <div className="flex flex-wrap gap-2">
              <PillCheckbox label="Likeness" checked={kinds.includes("likeness")} onChange={() => toggle("likeness")} />
              <PillCheckbox label="Voice" checked={kinds.includes("voice")} onChange={() => toggle("voice")} />
            </div>
            {fieldErr("kinds") ? <span role="alert" className="text-[13px] text-err-text">{fieldErr("kinds")}</span> : null}
          </fieldset>
          <Field label="For" name="grant-purpose" value={purpose} maxLength={120} placeholder="Dubbing Ada Studio videos" onChange={(e) => setPurpose(e.target.value)} error={fieldErr("purpose")} />
          <Field label="Until" name="grant-until" type="date" min={today} max={max} value={until} onChange={(e) => setUntil(e.target.value)} hint="A year at most. You can revoke it any time before." error={fieldErr("until")} />
          {kinds.some((k) => !verified.includes(k)) ? <p className="m-0 text-[13px] text-muted">It starts working once you verify what you’re sharing.</p> : null}
          <p className="m-0 text-[12.5px] text-muted">Placeholder wording, pending legal review.</p>
          <div className="flex flex-wrap justify-center gap-2.5">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" loading={pending}>Grant access</Button>
          </div>
        </form>
      </ResponsiveDialog>
    </>
  );
}

/**
 * ST-11 Likeness and voice (consent registry, D-5S-3): Filled, Empty, Loading, Verify, Revoke and Incoming, desktop
 * and mobile. `live` is false in the design previews, where buttons only open and close their dialogs.
 */
export function Likeness({ d, preview, live = true, requestBase }: { d: LikenessData; preview?: LikenessPreview; live?: boolean; requestBase?: string }) {
  const [verifyOpen, setVerifyOpen] = useState(preview?.dialog === "verify");
  const has = Boolean(d.likeness || d.voice);
  const gated = Boolean(preview?.gated) || (live && !d.gates.verify);
  const verified = [d.likeness, d.voice].filter((c): c is LikenessCard => c?.status === "verified").map((c) => c.kind);
  return (
    <Motion className="flex flex-col gap-5">
      <div data-enter="" className="flex flex-col gap-5">{head}</div>
      {intro}
      {d.incoming ? (
        <Banner tone="ai" title={d.incoming.title} text={d.incoming.text} action={requestBase ? <a href={`${requestBase}/${d.incoming.id}`} className="tap-target inline-flex min-h-11 items-center whitespace-nowrap rounded-full border-2 border-border bg-surface-1 px-3.5 text-[13px] font-bold text-text no-underline hover:text-text">Review request</a> : <Button variant="secondary" size="sm">Review request</Button>} />
      ) : null}
      {has ? (
        <>
          <CardTitle>Verified</CardTitle>
          <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))]">
            {d.likeness ? <IdentityCardView c={d.likeness} live={live} /> : null}
            {d.voice ? <IdentityCardView c={d.voice} live={live} /> : null}
          </div>
          {!d.likeness || !d.voice ? <EmptyCards d={d} gated={gated} verifyOpen={verifyOpen} setVerifyOpen={setVerifyOpen} /> : <VerifyDialog open={verifyOpen} onOpenChange={setVerifyOpen} gated={gated} />}
        </>
      ) : (
        <EmptyCards d={d} gated={gated} verifyOpen={verifyOpen} setVerifyOpen={setVerifyOpen} />
      )}
      {has || d.grants.length ? (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <CardTitle>Who can use them</CardTitle>
            <span className="grow" />
            <GrantDialog d={d} live={live} verified={verified} />
          </div>
          {d.grants.length ? (
            <RowCardList label="Who can use your likeness and voice" columns={{ fields: 3, action: true }}>
              {d.grants.map((g, i) => <GrantRowView key={g.id} g={g} live={live} openRevoke={preview?.dialog === "revoke" && i === 0} />)}
            </RowCardList>
          ) : <p className="m-0 text-sm text-muted">Nobody yet. Grant access to a person or a workspace when you’re ready.</p>}
          <p className="m-0 text-[13px] text-muted">Every use is logged in the audit log with the output it went into.</p>
        </>
      ) : null}
    </Motion>
  );
}

/** ST-11 Loading: the filled page, ghosted. */
export function LikenessLoading() {
  return <Ghost><Likeness d={SAMPLE_LIKENESS} live={false} /></Ghost>;
}
