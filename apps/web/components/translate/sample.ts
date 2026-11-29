import { photoSrc } from "@nelio/ui";
import type { JobCard, NewTranslationData, ScriptData, TrackRow, VersionsData } from "@/lib/translate";

/** Sample data for TR-01 to TR-04 previews and loading states (the boards' "Budget myths"). */

const row = (language: string, name: string, state: TrackRow["state"], label: string, extra: Partial<TrackRow> = {}): TrackRow => ({ language, name, state, label, reason: null, progress: null, credits: 19, editorProjectId: "p", downloadUrl: state === "rendered" ? "#download" : null, ...extra });

export const HOME_SAMPLE: { jobs: JobCard[]; languagesReady: number } = {
  languagesReady: 9,
  jobs: [
    { id: "1", name: "Budget myths", mode: "subtitles", posterUrl: photoSrc("p1"), status: "Rendering Spanish", tracks: [row("fr", "French", "rendered", "Ready"), row("de", "German", "rendered", "Ready"), row("es", "Spanish", "rendering", "Rendering 64%", { progress: 64 })] },
    { id: "2", name: "Jollof on a budget", mode: "subtitles", posterUrl: photoSrc("p3"), status: "Done", tracks: [row("fr", "French", "rendered", "Ready"), row("pt", "Portuguese", "rendered", "Ready")] },
    { id: "3", name: "Chef Kemi · Ep 4", mode: "subtitles", posterUrl: photoSrc("p4"), status: "Ready to review", tracks: [row("fr", "French", "ready", "Ready to review")] },
  ],
};

export const NEW_SAMPLE: NewTranslationData = {
  videos: [{ id: "a", title: "Budget myths", durationMs: 42_000, posterUrl: photoSrc("p1") }, { id: "b", title: "Jollof on a budget", durationMs: 58_000, posterUrl: photoSrc("p3") }],
  video: { id: "a", name: "Budget myths", durationMs: 42_000, language: "en", speakers: 2, posterUrl: photoSrc("p1") },
  videoError: null,
  languages: [
    ...["es", "fr", "pt", "ar", "zh", "hi", "de", "ja", "ru"].map((code) => ({ code, name: { es: "Spanish", fr: "French", pt: "Portuguese", ar: "Arabic", zh: "Mandarin Chinese", hi: "Hindi", de: "German", ja: "Japanese", ru: "Russian" }[code]!, ready: true })),
    ...[["yo", "Yoruba"], ["ha", "Hausa"], ["ig", "Igbo"], ["pcm", "Nigerian Pidgin"]].map(([code, name]) => ({ code: code!, name: name!, ready: false })),
  ],
};

const L = (key: number, start: number, end: number, speaker: number, source: string, fr: string, es: string, de: string) => ({ key: String(key), start, end, speaker, source, fr, es, de });
const LINES = [
  L(0, 0, 2800, 0, "Okay, stop budgeting like this. Seriously.", "Bon, arrête de faire ton budget comme ça. Sérieux.", "Vale, deja de hacer tu presupuesto así. En serio.", "Okay, hör auf, so zu budgetieren. Im Ernst."),
  L(3000, 3000, 6800, 0, "Everyone tells you to write down every naira you spend.", "Tout le monde te dit de noter chaque naira que tu dépenses.", "Todos te dicen que anotes cada naira que gastas.", "Alle sagen dir, du sollst jeden Naira aufschreiben."),
  L(7000, 7000, 8900, 1, "And nobody actually does that.", "Et personne ne le fait vraiment.", "Y nadie lo hace de verdad.", "Und niemand macht das wirklich."),
  L(9000, 9000, 11_000, 0, "Pay yourself first, then spend the rest guilt-free.", "Paie-toi d’abord, puis dépense le reste sans culpabiliser.", "Págate primero y gasta el resto sin culpa.", "Zahl dich zuerst, dann gib den Rest ohne Reue aus."),
];

export const SCRIPT_SAMPLE: ScriptData = {
  job: { id: "1", name: "Budget myths", sourceLanguage: "en", durationMs: 42_000 },
  tracks: (["fr", "es", "de"] as const).map((language) => ({
    language, name: { fr: "French", es: "Spanish", de: "German" }[language], state: "ready" as const, reason: null,
    lines: LINES.map((l) => ({ key: l.key, start: l.start, end: l.end, speaker: l.speaker, source: l.source, target: l[language], edited: false })),
  })),
  glossary: [
    { id: "g1", term: "Nelio", mode: "keep", translations: {} },
    { id: "g2", term: "naira", mode: "keep", translations: {} },
    { id: "g3", term: "budget", mode: "fixed", translations: { fr: "budget" } },
  ],
  renderEstimate: 19,
};

export const VERSIONS_SAMPLE: VersionsData = {
  job: { id: "1", name: "Budget myths", assetId: "a", sourceLanguage: "en", durationMs: 42_000, posterUrl: photoSrc("p1") },
  renderEstimate: 19,
  tracks: [
    { ...row("fr", "French", "rendered", "Ready"), firstLine: "Bon, arrête de faire ton budget comme ça.", srtHref: "#srt" },
    { ...row("es", "Spanish", "rendered", "Ready"), firstLine: "Vale, deja de hacer tu presupuesto así.", srtHref: "#srt" },
    { ...row("de", "German", "rendered", "Ready"), firstLine: "Okay, hör auf, so zu budgetieren.", srtHref: "#srt" },
  ],
};
