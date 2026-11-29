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
- ED-02 (a project) and ED-04 (Templates) are development stand-ins (T-5) until slices 3 and 4.

**D-4S-7: ED-02 Editor workspace (slice 3).**
- Every save is a numbered version (`editor_revisions`). A save made on an older version is refused as a conflict ("Saved somewhere else", with Refresh); the edits stay on the device. Unsaved edits are also kept on the device, so a closed tab or a lost connection doesn't lose them; offline edits sync by themselves when the connection is back. Ctrl/Cmd+S saves.
- Nelio AI edits are previews to accept or undo (`editor_ai_edits`). Accept makes the next version, noted "Nelio AI: …"; a preview made on an older version can't be applied. Remove silences, Remove filler words and Enhance voice are worked out from the transcript and settings, so they're instant and free. "Ask Nelio AI" runs as a worker run (kind `edit`, one `ai_edit` step) that reserves the estimate (1 credit per started minute, provisional), settles what was used and refunds the rest; nothing is charged when Nelio AI can't do the request or the project moved on. It can keep a part ("the strongest 30 seconds"), cut ranges, remove pauses and filler words, change the hook and caption look, tighten caption lines and switch Enhance voice; anything else is declined with its reason. An edit whose run ended without a result (for example on a worker that doesn't know the step yet) shows as failed rather than waiting forever.
- Auto reframe and Beat-sync show "Soon" (D-4S-1). Comments open an honest note (reviews and approvals, Milestone 7). Translate shows "Translate · soon" until slice 5. Export opens the ED-03 stand-in until slice 4.
- ED-02 Empty says "Add a clip from your videos." instead of "Add a clip, a recording or a Generate result.", because recording and Generate aren't built yet. The empty state opens the Media panel.
- Overlay clips preview as the video's poster in the picture-in-picture box; the export (slice 4) renders the real picture. Board icons missing from the set (captions, layers, mic, split, undo) were added to the generator's icon list.
- Run kind `edit` needed the `agent_runs_kind_check` constraint widened (migration `20261129090000_editor_ai_runs`).
