# Milestone 4S plan: Studio Editor and Translate subtitles

Branch `feat/milestone-4s-studio-editor` (from `main` after Milestones 4 and 5 merged) · started 28 Nov 2026

Scope from Master Prompt 2 §"Implementation sequence" 4S and `DESIGN_TRACEABILITY.md` §2 section 14: ED-01 to ED-04, TR-01 to TR-04 (subtitles), the "Open in Editor" and "Translate" entry points, and the translation benchmark (B-17).

## Slices

| # | Slice | Done when |
|---|---|---|
| 1 | Foundations: per-tool flags (`studio.editor`, `studio.translate`), screen milestones (4S, 5S; hardening 11, release 12), the timeline model in `@nelio/domain` with unit tests, database tables and migration | Types, tests and migration pass; nothing visible changes |
| 2 | ED-01 Editor projects: Filled, Empty, Loading, Storage full, Mobile; new project from a video, a clip, an export or blank; "Open in Editor" on CL-03, CS-01 and CL-05 | Real pages and previews match the boards at 375–1440 |
| 3 | ED-02 Editor workspace: timeline (video, overlay, text, voice, music), manual tools, captions panel, versions, Nelio AI edits as previews you accept or undo, unsaved and offline states, mobile editor | Edits save as numbered versions; AI edits verified end to end on a fixture |
| 4 | ED-03 Export through the existing render queue (estimate, rendering, done, failed and refunded); ED-04 Templates | An exported file plays with the edits, captions and text burned in |
| 5 | Translate subtitles: TR-01 to TR-04, glossary, the per-language benchmark, subtitle versions (burned in or a separate file) | One language pair passes the benchmark end to end |
| 6 | End-of-milestone check over both canvases and every screen built so far | As every milestone |

## Decisions for this milestone (D-4S)

**D-4S-1: what is real in 4S and what shows its gated state.** The Editor ships the tools that the existing pipeline can run and verify: FFmpeg in the Node worker, the Milestone 4 transcript, and Nelio AI. Everything else on the boards is drawn but shows an honest "Coming soon" chip until its pipeline is verified.

| Real in 4S | Gated (reason) |
|---|---|
| Split, trim, ripple delete, reorder, constant speed, volume and fades | Speed ramps, freeze frame, reverse (a later slice) |
| Text and titles in brand kit fonts and colours; picture in picture on the overlay track | Masks, keyframed zoom and pan (a later slice) |
| Captions from the transcript: the four drawn styles, highlight keywords, edit a line | Emoji suggestions (a later slice) |
| Brightness, contrast and saturation; crossfade transitions | LUTs, chroma key, remove background, enhance video, upscale, colour match (provider, B-24) |
| Remove silences, remove filler words, find the strongest moments, tighten captions, "Ask Nelio AI" plain-language edits | Auto reframe tracking the speaker, stabilise, beat sync (tracking and beat detection, B-21 and B-24) |
| Enhance voice as noise reduction and loudness levelling | Voiceover recording, the music and sound-effect library (rights for a library; uploads of your own audio are real) |
| Templates as saved layouts (format, caption style, title and lower third) | |
| Versions | Comments (needs the approvals threads of Milestone 7) |
| Export 720p and 1080p in 9:16, 1:1 and 16:9 | 4K (plan gate and B-24) |

"Enhance voice" says what it does ("Reduces background noise and evens out loudness") rather than the board's "Removes room echo and hiss", which the current processing can't promise.

**D-4S-2: milestone numbering in code.** The screen registry stores milestones as numbers and treats a screen as built when its number is at or below the current milestone. 4S and 5S run after Milestone 5, so they are `5.1` and `5.2` in `packages/config/src/screens.ts`. Hardening and release move from 9 and 10 to 11 and 12. Studio screens also carry a tool flag (`studioToolEnabled`).

**D-4S-3: one render queue.** Editor exports are rows in `renders` with an `editor_project_id` (a render belongs to a clip project or an editor project, never both), so CL-05 Exports, credits, refunds, cancel and the licence gate work the same for both.

**D-4S-5: storage allowance per plan (provisional).** The boards draw "Storage: 38 of 100 GB" and a "Storage full" state on ED-01 and CL-01, but no plan had a storage figure. Provisional allowances until the cost benchmark: Free and Trial 5 GB, Starter 50, Creator Pro 100, Business 250, Agency 1,000, Enterprise custom (`PLANS.storageGb`). Storage counts the organization's uploads that weren't deleted plus finished exports, across all its workspaces. From 90% both libraries warn ("Storage almost full"); at the allowance new uploads are refused, and Editor exports will be paused in slice 4. "Manage storage" opens Billing & usage once it exists (Milestone 8); until then the banner has no button. This also closes the Milestone 4 gap where CL-01 showed "X used" with no allowance and no Storage state.

**D-4S-6: entry points and copy in slice 2.**
- "New project" starts a blank 9:16 edit and opens it. "Open in Editor" starts one from a video or saved clip (CL-03 header) or a finished export (CL-05). The main canvas doesn't draw these buttons; they follow the Studio plan and only show while the Editor is switched on.
- ED-01 Empty leaves out "record with Transform" until Transform is built (Milestone 10).
- "Shared with me" stays empty with an honest note until teammate sharing arrives with approvals (Milestone 7).
- ED-02 (a project) and ED-04 (Templates) were development stand-ins (T-5) until slices 3 and 4.

**D-4S-7: ED-02 Editor workspace (slice 3).**
- Every save is a numbered version (`editor_revisions`). A save made on an older version is refused as a conflict ("Saved somewhere else", with Refresh); the edits stay on the device. Unsaved edits are also kept on the device, so a closed tab or a lost connection doesn't lose them; offline edits sync by themselves when the connection is back. Ctrl/Cmd+S saves.
- Nelio AI edits are previews to accept or undo (`editor_ai_edits`). Accept makes the next version, noted "Nelio AI: …"; a preview made on an older version can't be applied. Remove silences, Remove filler words and Enhance voice are worked out from the transcript and settings, so they're instant and free. "Ask Nelio AI" runs as a worker run (kind `edit`, one `ai_edit` step) that reserves the estimate (1 credit per started minute, provisional), settles what was used and refunds the rest; nothing is charged when Nelio AI can't do the request or the project moved on. It can keep a part ("the strongest 30 seconds"), cut ranges, remove pauses and filler words, change the hook and caption look, tighten caption lines and switch Enhance voice; anything else is declined with its reason. An edit whose run ended without a result (for example on a worker that doesn't know the step yet) shows as failed rather than waiting forever.
- Auto reframe and Beat-sync show "Soon" (D-4S-1). Comments open an honest note (reviews and approvals, Milestone 7). Translate shows "Translate · soon" until slice 5. Export opens the ED-03 stand-in until slice 4.
- ED-02 Empty says "Add a clip from your videos." instead of "Add a clip, a recording or a Generate result.", because recording and Generate aren't built yet. The empty state opens the Media panel.
- Overlay clips preview as the video's poster in the picture-in-picture box; the export (slice 4) renders the real picture. Board icons missing from the set (captions, layers, mic, split, undo) were added to the generator's icon list.
- Run kind `edit` needed the `agent_runs_kind_check` constraint widened (migration `20261129090000_editor_ai_runs`).

**D-4S-8: ED-03 Export and ED-04 Templates (slice 4).**
- Export is a dialog over the workspace (bottom sheet on phones), as the boards draw it. Rendering and Export ready are a notice in the corner (above the tab bar on phones) while you keep editing; Failed, refunded is a dialog whose "Fix and retry" reopens Export. The former ED-03 stand-in route is gone.
- The export renders the saved version through the shared render queue (`render_edit` step): cuts, constant speed, picture adjustments, a fade through black between clips, picture in picture, voice and music with volume and fades, track mutes, Enhance voice (noise reduction and loudness levelling), and the hook, captions (the four styles, highlight keywords, karaoke timing, edited lines) and text burned in with the bundled font. Unsaved edits are saved as a version first. The estimate uses the Clipping Studio render rate by length; credits are settled when it finishes and refunded if it fails.
- Exports stop with the reason when storage is full (D-4S-5), the trial's two exports are used, a source video is missing or a licence no longer allows it.
- Quality offers 720p and 1080p; 4K stays "coming soon" (D-4S-1). "After this" (the balance after the export) is left out until the wallet exists (Milestone 8), as on CL-03. "Add content credentials" is shown off and disabled: nothing in the Editor changes a face or voice yet; it arrives with Transform and Voice Lab. Schedule on "Export ready" shows "soon" until publishing (Milestone 6).
- Dissolve joins Slide and Wipe as "soon"; Fade is labelled "Fade through black", which is what the export renders.
- CL-05 Exports lists Editor exports too (source "Editor"); their "Open in Editor" opens the project, and a failed one offers "Fix and retry" in the project.
- Templates are saved layouts: format, caption style, hook, titles, lower third or sticker text in the brand kit's first colour, and for some, keeping the first 30 seconds or cutting pauses. Picking one asks which video to place in it (or none). Card subtitles say what each really does, so three differ from the board: "Fast cuts on the beat" is "30 seconds, step titles", "Split screen reveal" is "Before and after titles", "Two speakers, waveform" is "Square, clean captions, name card", and "Zoom, flash, logo end card" is "Big title, end card". Beat sync, split screen, waveforms and zoom effects aren't built.

**D-4S-9: Translate subtitles (slice 5).**
- Subtitles are real in 4S; dubbing (preset voice, original voice, lip sync) stays "Soon" until the consent registry and voice provider (5S, B-18, B-19). TR-01 and TR-02 copy says so; "Set up my voice" and the "Likeness and voice" button are left out until ST-11 and Voice Lab exist. The Speakers card lists the speakers found, without voice consent (that is for dubbing).
- A translation is one job per video, one track per language, and one run (kind `translate`) with one step per language. Credits: 1 per started minute per language (provisional), reserved and settled like every run; a language that fails is not charged and can be tried again.
- Nelio AI is the translator (B-17). It gets the lines with their timing, the speaker and the glossary (keep, or always translate one way), and writes each line to read within its slot. TR-03 marks lines that run past their slot at the language's reading speed and offers "Shorten for me" (Nelio AI; the board's "speed that line up slightly" applies to dubs only). Lines that lost a glossary term are marked.
- A language version is an Editor project (origin "translation") holding the whole video with the translated lines as fixed captions (`captions.lines`), rendered through the Editor export. So credits, refunds, Exports (CL-05), ED-01's "Translated" status and "Open in Editor" all work as for any edit. Each language can also be downloaded as a subtitle file (.srt). Publishing per language and the AI-translated label arrive with publishing (Milestone 6); the Publish card shows them as "Coming soon".
- Licensed videos can't be translated until the "Translations" licence use exists (5S); TR-02 says so.
- The benchmark (B-17, `pnpm --filter @nelio/worker-node bench:translate`) ran on the fixture talk on 29 Nov 2026: all 19 pairs from English met the automated bar (back-translation ≥ 80, every glossary term kept, ≥ 90% of lines fit their timing). The same model translates, back-translates and grades, so errors can cancel out; spot checks found "Ó dàbọ̀" ("goodbye") for "Okay" in Yoruba and a dropped "stop" in Swahili. So the first wave (Spanish, French, Portuguese, Arabic, Mandarin Chinese, Hindi, German, Japanese, Russian) is open, and the second wave (Indonesian, Bengali, Turkish, Korean, Italian, Swahili, Nigerian Pidgin, Yoruba, Hausa, Igbo) stays "Coming soon" until a native speaker reviews its samples (`humanReviewed` in `translation-benchmark.json`). The specialist cross-check service named in B-17 isn't set up; adding it would strengthen the check. Results, scores and samples are in `packages/domain/src/translation-benchmark.json`.
- The board's launch set ("English, French, Spanish, Portuguese, Arabic, Nigerian Pidgin, Yoruba, Hausa, Igbo") differs from B-17's decided waves; TR-02 lists the languages that are actually open and names the rest as coming soon.
- Entry points: "Translate" in the Editor's Captions panel and in the CL-03 header open TR-02 with that video.

**D-4S-10: Canvas sync at the end of 4S (slice 6, 29 Nov 2026).**
- The Studio canvas matched `docs/design/E_hifi/canvas-studio/` exactly. The main canvas had 18 changed boards and 2 new ones (NotFound-Public and its mobile board); all are copied into `docs/design/E_hifi/canvas/` and built:
  - A new public footer on every public page: a lime panel with pill links (Navigation, Studio, Legal), "Product updates", the large wordmark and the copyright lines.
  - Home: a new hero (mascot tile, headline, upload pill, five upright phones; three on phones), a new "You stay in control" section with three cards, and the "Flexible plans" teaser removed.
  - Product, Pricing, Licensing and Use cases: a split hero (title on ink, photo beside it). Product's photo carries "Clip scored 82 · Top pick" and a "Start free" button; Pricing's carries "Spend cap reached · Hard limit". The panels sit side by side from 1024 px (the text panel is 46% wide up to 1280 px, 41% above, so the longest button fits) and stack below.
  - Licensing: "How it works / You stay in control of every clip." with four photo step cards; they scroll sideways on phones.
  - Page not found: a big "404" with the mascot in front and "Oops, I think we’re lost". The public and signed-in boards are the same page.
- Honest states where the boards draw things that don't exist yet:
  - "Product updates" has no mailing service, so the card says "Sign-ups open soon" and its field and button are disabled ("Coming soon").
  - "Follow us" shows only the accounts whose addresses are configured (`NEXT_PUBLIC_NELIO_INSTAGRAM_URL`, `…_YOUTUBE_URL`, `…_TIKTOK_URL`); with none set it is hidden.
  - "Help centre & support" opens the support email when `NEXT_PUBLIC_SUPPORT_EMAIL` is set, and the FAQ otherwise.
  - Use cases still leaves out the segment tabs (no Creators or Businesses copy, B-16) and "Book a demo" (no sales contact, B-15).
- The mascot's cut-out mask now has one id per size, so a page that shows a mark twice (one copy hidden by CSS) keeps its face.
- `CURRENT_MILESTONE` is 5.1 (4S). The Editor and Translate screens still need their Studio tool flag in production (`NEXT_PUBLIC_STUDIO_TOOLS`).
