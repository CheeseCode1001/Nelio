# Milestone 5S plan: consent registry, Voice Lab and dubbing

Branch `feat/milestone-5s-consent-voice` (from `main` after Milestone 4S merged) · started 29 Nov 2026

Scope from Master Prompt 2 §"Implementation sequence" 5S and `DESIGN_TRACEABILITY.md` §2 section 14:
- ST-11 Likeness and voice (the consent registry).
- VL-01 to VL-05 Voice Lab.
- The TR-02 and TR-04 dub levels.
- The "Translations" licence use.
- The AI-changed label, content credentials and invisible watermark on outputs that change a face or voice.

## Providers (D-5S-1)

None of the providers 5S depends on is chosen or configured:
- voice clone, change and text to voice (B-18);
- lip sync (B-19);
- the live selfie and live-reading checks (B-22);
- the content-credentials certificate and the watermark (B-23).

The legal copy for consent (B-25) is waiting on the owner.

The owner chose on 29 Nov 2026 to build everything that doesn't need a provider now, and to show every provider-backed step in its honest gated state. Providers plug in later through env setup. So in this milestone:
- Nobody can verify a likeness or voice yet. A grant to someone else only becomes usable once its owner is verified.
- No voice is cloned, changed or generated. No dub is rendered.
- Nothing produces an AI-changed file yet. The rules that label one, and block its download, export and publishing until credentials and the watermark are applied, are built and tested anyway.

## Invites (D-5S-2)

No email service is configured (B-03). The owner chose in-app delivery plus a copy link for voice requests (VL-05):
- If the person already has a Nelio account, the request appears in their notifications and on ST-11 ("Incoming").
- The requester can always copy a private invite link to send themselves.
- Email is added when a provider is set.

## Slices

| # | Slice | Done when |
|---|---|---|
| 1 | Foundations: tables and migration for likeness and voice records, grants, requests and the usage log. Rules in `@nelio/domain` with unit tests (who may use what, for which purpose, until when). The "Translations" licence use. AI-changed and credentials fields on outputs. Screen and flag registrations. | Types, tests and migration pass; nothing visible changes |
| 2 | ST-11 Likeness and voice: Filled, Empty, Loading, Verify (gated), Revoke, Incoming, Mobile. Grant access, revoke (holds scheduled posts and stops renders that use it), pause, delete, and the usage list. | Revoking a grant holds a linked scheduled post, verified by a check script |
| 3 | Voice requests (VL-05): the request dialog from TR-02, the invite in notifications and ST-11, the private link, accept (pending until the person is verified), decline, expiry. | A request goes from sent to accepted or declined end to end |
| 4 | Voice Lab VL-01 to VL-04: home, clone, change and text to voice, each with all its board states and the gated state on real pages | Real pages show the gated state; previews match the boards at 375 to 1440 |
| 5 | Translate dub levels on TR-02 and TR-04 (preset voice, original voice, lip sync) with the no-consent speaker state. The "Translations" use on LI-07, LI-02 and LI-03, and Translate accepts licensed videos that allow it. | Licensed translation verified end to end; dub levels show their gates |
| 6 | AI-changed chip on CL-01, the Editor and post previews. The rule that an AI-changed file can't be downloaded, exported or published until credentials and the watermark are applied, plus the file details panel. | Rule covered by checks on a fixture output |
| 7 | End-of-milestone check over both canvases and every screen built so far | As every milestone |

## Decisions for this milestone (D-5S)

**D-5S-1: Providers.** Described above.

**D-5S-2: Invites.** Described above.

**D-5S-3: Consent model.**
- A person has at most one likeness and one voice record. Each is `unverified`, `verified`, `paused` or `deleted`.
- Verifying needs the live check (B-22), so every record stays `unverified` for now. ST-11 shows "Verify likeness" and "Clone my voice" with the gated explanation.
- A grant gives a person or a workspace use of the likeness, the voice or both, for a written purpose, until an end date (at most a year ahead).
- A grant can be used only while all of these hold:
  - the grant is active and not past its end date;
  - the record it covers is verified and not paused.
- Revoking or expiring a grant does three things, the same as licence revocation:
  - stops future use at once;
  - cancels queued renders that use it;
  - puts scheduled and waiting posts that use it on hold.
- Every use is logged with the output it went into, and each use also writes an audit event.
- The spoken consent line on the clone screen is kept as text on the voice record, alongside the time it matched.
- Legal wording is placeholder copy until B-25 is signed off.

**D-5S-4: "Translations" licence use (slice 1).**
- `LICENSE_USES` gains `translations`. Licence summaries name it, for example "Clips, compilations and translations".
- Creators choose it on LI-07 in slice 5. Agreements already signed keep the uses they snapshot, so none of them covers translation until the creator offers it and the workspace asks again.

**D-5S-5: Data (slice 1).**
- Migration `20261129160000_consent_registry` adds four tables:
  - `consent_identities`: one likeness and one voice per person. A verified record must say how and when it was verified.
  - `consent_grants`: exactly one grantee (a person or a workspace), 1 to 2 kinds, a purpose of up to 120 characters, and an end date. A person can't grant to themselves.
  - `consent_requests`: only a hash of the invite token is kept.
  - `consent_uses`: append-only, with no foreign key to the workspace, so deleting a workspace never rewrites the log.
- Renders and media files gain `ai_changed` and `credentials` (none, pending or applied). Media files also gain `made_with`, the Studio tool that made them.
- Every new table has row-level security with no policies, as before.

**D-5S-6: ST-11 Likeness and voice (slice 2).**
- The page is at `/account/likeness`, a new "Likeness and voice" tab in Account settings, behind the `studio.consent` flag. It shows Filled, Empty, Loading, Verify, Revoke and Incoming, on desktop and mobile. The dev preview is `/dev/ui/likeness?state=`.
- Working now:
  - **Grant access:** to a Nelio account by email, or to one of your own workspaces. You choose likeness, voice or both, a purpose, and an end date up to a year away.
  - **Revoke:** the dialog says how many scheduled posts will be held. The owner's own posts are never touched.
  - **Pause and resume** a likeness. While paused, nobody can use it, the owner included.
  - **Delete** a voice. It ends every grant that covers it.
  - **Usage:** every output a likeness or voice went into.
  - **The incoming-request banner:** "Review request" opens the request page built in slice 3.
- Gated, as D-5S-1 says:
  - "Verify likeness" opens the board's dialog with "Live checks aren't set up yet" in place of the camera (B-22).
  - "Clone my voice" explains that voice cloning isn't set up (B-18).
  - Until then everyone's page is the Empty state. A grant made before verifying is kept and labelled "Starts once you verify".
- The board has no design for the "Grant access" dialog. It uses the standard dialog, fields and pill checkboxes, and is marked as placeholder wording pending legal review (B-25).
- The revoke dialog uses the person's first name instead of "He" ("Tobi stops being able to use it now").
- The Empty board's two stickers are the camera (likeness) and headphones (voice). The headphones sticker was copied from the Studio canvas into `public/stickers`.
- Revoking or expiring a grant does the following, as a licence does:
  - holds the scheduled and waiting posts made with it;
  - cancels its queued renders;
  - writes an audit event;
  - posts to the activity feed of each affected workspace;
  - sends a "security" notification to the grantee and that workspace's managers.
- The worker sweeps grants past their date, and invite links that ran out, every minute.
- Two kit changes:
  - `RowCardList` accepts `columns` when its rows are wrapped in components.
  - `Banner` wraps its button under the text on narrow screens (handoff §6.9). This applies to every banner with a button.
- `check:consent` runs 41 checks on the real database: the database rules, grants, use before and after verification, the append-only log, pause, revoke (held post, untouched draft, canceled render, audit, feed, notification), workspace grants, the expiry sweep and delete. It marks its own test voice verified in place of the live check.
