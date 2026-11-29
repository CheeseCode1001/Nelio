"use client";

import { CLIP_FORMATS, EXPORT_RESOLUTIONS, type EditorFormat, type ExportResolution, type ExportSettings } from "@nelio/domain";
import { Banner, Button, ButtonLink, Icon, KeyValues, ResponsiveDialog, SelectField, Switch, cn } from "@nelio/ui";
import type { EditorExportView } from "@/lib/actions/editor";

/** ED-03 Export: format, quality, captions and the estimate, then Export. */
export function ExportDialog({ open, onOpenChange, name, length, settings, setSettings, estimate, balance, block, unsaved, busy, onExport }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  name: string;
  length: string;
  settings: ExportSettings;
  setSettings: (s: ExportSettings) => void;
  estimate: number | null;
  /** The wallet arrives with Milestone 8; until then there's no "After this". */
  balance: number | null;
  /** Why it can't export now (storage full, trial used, a missing source). */
  block: string | null;
  unsaved: boolean;
  busy: boolean;
  onExport: () => void;
}) {
  const pairs: [string, string][] = [["Estimated", estimate === null ? "…" : `≈ ${estimate} credits`]];
  if (balance !== null && estimate !== null) pairs.push(["After this", `≈ ${(balance - estimate).toLocaleString("en-US")} credits`]);
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title="Export video" maxWidth={460} hideTitle>
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="inline-flex size-12 items-center justify-center rounded-[16px] bg-accent-tint text-accent-text"><Icon name="download" size={22} /></span>
        <h2 className="m-0 font-display text-[26px] font-extrabold leading-[1.08] tracking-[-0.03em] text-text">Export video</h2>
        <p className="m-0 text-sm text-muted">{name} · {length}</p>
      </div>
      {block ? <Banner tone="warn" title="Can’t export yet" text={block} /> : null}
      <SelectField label="Format" name="format" value={settings.format} onChange={(e) => setSettings({ ...settings, format: e.target.value as EditorFormat })} options={Object.entries(CLIP_FORMATS).map(([value, f]) => ({ value, label: `${f.label} · MP4` }))} />
      <SelectField
        label="Quality"
        name="resolution"
        value={settings.resolution}
        onChange={(e) => setSettings({ ...settings, resolution: e.target.value as ExportResolution })}
        options={(Object.keys(EXPORT_RESOLUTIONS) as ExportResolution[]).filter((r) => !EXPORT_RESOLUTIONS[r].gated).map((r) => ({ value: r, label: r === "1080p" ? "1080p (4K coming soon)" : EXPORT_RESOLUTIONS[r].label }))}
      />
      <Switch id="exp-captions" label="Burn in captions" checked={settings.burnCaptions} onChange={(v) => setSettings({ ...settings, burnCaptions: v })} />
      <Switch id="exp-credentials" label="Add content credentials" sub="Needed when a face or voice was changed. This edit changes neither; credentials arrive with Transform and Voice Lab." checked={false} disabled />
      <div className={cn("grid gap-2.5", pairs.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
        {pairs.map(([k, v]) => (
          <div key={k} className="flex flex-col items-center gap-0.5 rounded-2xl bg-surface-2 p-3 text-center">
            <span className="text-[12.5px] font-medium text-muted">{k}</span>
            <span className="font-display text-[17px] font-extrabold text-text">{v}</span>
          </div>
        ))}
      </div>
      <p className="m-0 text-center text-[13px] text-muted">{unsaved ? "Your unsaved edits are saved as a new version first. " : ""}You’ll see the actual cost when it’s done; if it fails, credits are refunded.</p>
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button variant="cta" arrow onClick={onExport} loading={busy} disabled={Boolean(block) || estimate === null}>Export</Button>
      </div>
    </ResponsiveDialog>
  );
}

/** ED-03 Failed, refunded. */
export function ExportFailedDialog({ open, onOpenChange, r, onRetry }: { open: boolean; onOpenChange: (v: boolean) => void; r: EditorExportView | null; onRetry: () => void }) {
  const credits = r?.estimatedCredits ?? 0;
  const pct = r?.progress;
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title="Export failed" maxWidth={460} hideTitle>
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="inline-flex size-12 items-center justify-center rounded-[16px] bg-err-tint text-err-text"><Icon name="alert" size={22} /></span>
        <h2 className="m-0 font-display text-[26px] font-extrabold leading-[1.08] tracking-[-0.03em] text-text">Export failed</h2>
        <p className="m-0 text-sm text-muted">The render stopped{pct ? ` at ${pct}%` : ""}. Your {credits} credit{credits === 1 ? " is" : "s are"} back.</p>
      </div>
      <KeyValues pairs={[["Reason", r?.reason ?? "The render didn’t finish."], ["Refunded", `${credits} credit${credits === 1 ? "" : "s"}`]]} />
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        <Button variant="ghost" onClick={() => onOpenChange(false)}>Close</Button>
        <Button variant="cta" arrow onClick={onRetry}>Fix and retry</Button>
      </div>
    </ResponsiveDialog>
  );
}

/** ED-03 Rendering and Done: a notice in the corner (above the tab bar on phones) while you keep editing. */
export function ExportNotice({ r, name, onClose, scheduleHref }: { r: EditorExportView; name: string; onClose: () => void; scheduleHref?: string }) {
  const done = r.status === "ready";
  const left = r.progress ? Math.max(1, Math.round(((100 - r.progress) / 100) * 2)) : null;
  return (
    <div role="status" className="fixed inset-x-4 bottom-[88px] z-40 flex flex-col gap-2.5 rounded-[20px] border border-border bg-surface-1 p-4 shadow-[0_12px_40px_rgba(0,0,0,0.35)] md:bottom-auto md:left-auto md:right-6 md:top-[84px] md:w-[360px]">
      <div className="flex items-start gap-3">
        <span className={cn("inline-flex size-9 flex-none items-center justify-center rounded-[14px]", done ? "bg-ok-tint text-ok-text" : "bg-accent-tint text-accent-text")}>
          <Icon name={done ? "check" : "refresh"} size={17} className={done ? undefined : "motion-safe:animate-spin"} />
        </span>
        <div className="flex min-w-0 grow flex-col gap-0.5">
          <span className="truncate text-sm font-bold text-text">{done ? "Export ready" : `Exporting ${name}`}</span>
          <span className="text-[12.5px] text-muted">
            {done ? `${name} · ${r.resolution} · ${r.actualCredits} credit${r.actualCredits === 1 ? "" : "s"}` : `${r.resolution} · ${r.status === "queued" ? "waiting to start" : left ? `about ${left} min left` : "starting"}`}
          </span>
        </div>
        <span className="flex-none text-xs text-muted">just now</span>
        <button type="button" aria-label="Close" onClick={onClose} className="inline-flex size-8 flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-muted"><Icon name="x" size={15} /></button>
      </div>
      {!done && r.progress !== null ? <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(4, r.progress)}%` }} /></div> : null}
      {done ? (
        <div className="flex flex-wrap gap-2">
          {r.downloadUrl ? <ButtonLink href={r.downloadUrl} download size="sm" icon="download">Download</ButtonLink> : <Button size="sm" icon="download" disabled>Download</Button>}
          {scheduleHref ? <ButtonLink href={scheduleHref} variant="secondary" size="sm" icon="calendar">Schedule</ButtonLink> : <Button variant="secondary" size="sm" icon="calendar" disabled title="Scheduling arrives with publishing">Schedule · soon</Button>}
        </div>
      ) : null}
    </div>
  );
}
