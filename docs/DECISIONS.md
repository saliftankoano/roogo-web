# Decisions

Why we made non-obvious calls — the reasoning, the trade-offs, and what we ruled
out. Newest first. For what shipped and when, see
[`CHANGELOG.md`](./CHANGELOG.md); for how things work, see
[`SYSTEM.md`](./SYSTEM.md).

### WhatsApp agent phase 1: Supabase Edge Functions, a dedicated number, a durable job table — 2026-12-06

**Decision:** Field staff voice notes arrive on a dedicated WhatsApp Cloud API test number (app « WhatsApp Agent »), not on Roogo's customer numbers, and not in a WhatsApp group. Phase 1 is two Supabase Edge Functions (`whatsapp-webhook`, `whatsapp-media-worker`) plus migration 121. Ingestion is one RPC transaction keyed on the WhatsApp message id. Audio downloads are rows in `whatsapp_media_jobs`, claimed with `FOR UPDATE SKIP LOCKED` and a lease, started at once with `EdgeRuntime.waitUntil` and recovered by a five-minute pg_cron call that is activated separately. Salif specified the architecture and approved it on 2026-12-06.

**Why:** Meta's Groups API needs an Official Business Account and caps groups at 8, so a bot in a group was not possible. Edge Functions keep the webhook next to the database and outside the Next.js deploy. A job table survives instance restarts, Meta's 5-minute media URLs and our own outages; `waitUntil` alone would lose work. Refused senders keep only last 4 digits and a reason, so strangers' content is never retained.

**Ruled out / alternatives:**
- A Next.js route on Vercel: Salif asked for Supabase; it would also share the main app's deploys and limits.
- Processing audio inside the webhook before answering Meta: slow answers trigger redeliveries.
- A Vercel cron for recovery: it would split the worker across two runtimes.
- Storing Meta's media URL: it expires after 5 minutes and carries a signature.

**Status:** Live on the test number since 2026-12-06 (functions deployed, migration 121 run, Meta webhook subscribed); permanent System User token since 2026-12-07; 5-minute retry cron on since 2026-12-07. Reopens if Roogo gets an Official Business Account (groups) or moves the number to production. How it works: [system](./SYSTEM.md#how-does-the-whatsapp-agent-receive-voice-notes-phase-1-2026-12-06).

### Ce qui marche: « part regardée » replaces the 3-second hook — 2026-12-07

**Decision:** The page shows **part regardée**, the average watch time divided by the video's length (at most 100 %), in place of the « accroche à 3 s ». Formats show their average share watched, the top 10 sorts « Par part regardée », and the curve marks where the average viewer leaves (dashed) and the biggest drop anywhere on the curve (black dot). `hook_rate` is still stored but not shown. Salif approved on 2026-12-07 (« Yes, replace it »).

**Why:** The first real read (2026-12-07) gave a median hook of 96 % on Facebook and 88 to 100 % on every YouTube Short. Facebook counts a view only after 3 seconds and draws its retention curve from those viewers, so its curve is flat until 3 s and falls at 4 s; YouTube counts every loop of a Short, so the curve passes 100 % and was capped. The hook said « great » everywhere, which was false (our top Facebook video: « 99 % » at 3 s, 5.9 s watched of 40 s). Average watch time ÷ length is measured, comparable across Facebook, Instagram and YouTube, and Instagram gains a number it never had.

**Ruled out:** keeping the hook with a warning; a Facebook-only hook from 3-second views ÷ starts (possible later as a second number, if the Graph API gives starts).

### Ce qui marche: format is ours, hook read on the curve, a missing number is never 0 — 2026-12-06

**Decision:** A video's **format** is the kind of video we made (Sketch humour, Visite POV, Appel propriétaires, Éducatif, VSL, Visite 3D, Carrousel, Autre), not the network's media type. It comes from the Studio step when the Studio posted it, else it is guessed from clear caption words (anything unclear stays « Autre »), and a format or subject the team sets is never overwritten by the nightly read. The **hook** is the share still watching at 3 seconds, read on the audience curve, so it exists only where a network gives a curve (Facebook videos, YouTube with Analytics). A format is ranked only from 3 videos. Numbers a network never gives stay NULL and read « non fourni par <réseau> »; a number a network did not give on one night keeps the previous night's value.

**Why:** Salif asked « what type of content is working best », which is about our formats, not reels versus posts. Inventing a hook from views or likes would mislead the team, and the PRD guardrail is « zero 0 shown where a network gives no data ».

**Ruled out:** a hook proxy for TikTok and Instagram; ranking formats from one or two videos; asking the team to tag every past video before anything shows.

### Ventes 3D: amounts stored in FCFA, USD only a reading; below-tier packages wait for the Fondateur — 2026-12-06

**Decision:** Every 3D sale, instalment, receipt and contract is stored and written in FCFA. USD is a display choice per device, at one team rate kept with its history (`taux_usd`, 550 by default, only the Fondateur changes it, 100 to 2 000). A package price below the tier (15 000 FCFA per space up to 5, then 10 000) waits for the Fondateur's « Accepter » before a contract can be made; a package above the tier needs no approval. Contracts are rendered on demand from saved field versions (`ventes_3d_contrats`), not stored as files; receipts are numbered `V3D-NNN-position` when an instalment is marked paid, and an instalment cannot be marked twice.

**Why:** Salif, 2026-12-06: move the Accueil to money, starting with the 3D visits, and « add the currency near numbers ». Contracts and receipts are legal records in FCFA; a converted figure would drift with the rate. The approval threshold and rate range were the PRDs' recommended answers, taken as approved when Salif said « let's build now ».

**Ruled out:** storing USD amounts; letting the Directeur approve below-tier prices; storing generated PDFs (versions of the fields are enough to re-render them exactly).

### Web speed: fix the region and Redis first, then the page weight — 2026-11-28

**Decision:** "Every click is slow" was treated as several separate causes, fixed in this order: replace the dead Redis (done 2026-11-28); run the server functions in Frankfurt (`fra1`) next to Supabase, in its own PR ([#139](https://github.com/saliftankoano/roogo-web/pull/139)) so its effect could be measured alone; then the code fixes together ([#138](https://github.com/saliftankoano/roogo-web/pull/138)). Salif first asked for everything in one PR, then chose to ship Frankfurt separately (2026-11-28). The plan was reviewed by a three-round LLM Council ([artifact](https://claude.ai/artifact/UvFwziyySwEKMayPnboDhk)).

**Why:** Supabase is in AWS eu-central-1 and the functions ran in iad1 (Virginia), so every query crossed the Atlantic (120 to 133 ms each in the Vercel logs), and admin pages make many queries in a row. Most visitors are in Burkina Faso, closer to Frankfurt than to Virginia. Shipping the region alone gave a clean before/after: Accueil 2.40 s to 0.80 s.

**Ruled out / alternatives:**
- `experimental.staleTimes`: staff would see stale tasks and goals.
- `loading.tsx` on public pages: the streamed placeholder hurts SEO, and `[slug]` pages call `notFound()` and `redirect()`.
- Removing `headers()` from the root layout: Mêbo's satellite sign-in needs it.
- Deferred, not refused: trimming listing columns, ISR, removing the `key={pathname}` remount of the admin shell, LazyMotion, converting the 32 client pages. See [ROADMAP](./ROADMAP.md#later).

**Redis must fail fast:** Redis is a cache and a rate limiter, never the source of truth. The client retries once with a 1.5 s timeout ([`lib/redis-env.ts`](../lib/redis-env.ts)), and every caller falls back to Supabase or a plain push when Redis errors. The exception is the deferred sale-notification flush, which still throws so the cron retries. Free Upstash databases are archived when unused, so this can happen again.

**Status:** Settled for the region and Redis. Reopens if Supabase moves region, or if the deferred items above become the slowest part again. How it works: [system](./SYSTEM.md#why-was-roogo-web-slow-and-what-keeps-it-fast-2026-11-28).

### Public « demandes spécifiques » form at /demande — 2026-11-28

**Decision:** Anyone can send a structured search request from roogobf.com/demande without an account. It lands in « Appels à biens » as a new status `new` (« À trier ») with `source = 'site'`, not visible to owners or agents. Staff tap « Je m’en occupe » (draft), « Pas sérieux, fermer », or complete the commission and open it as before.

**Why:** from 2026-11-29 the team (Ablassé) stops taking search requests by phone at all hours; he announces the link in a live on Sunday 29 Nov. Reusing `property_requests` keeps the Studio « Préparer dans le Studio » path, the team task list and owner/agent responses working on the same record.

**Ruled out / alternatives:** a separate intake table (a second list for the team to watch, and a copy step before the Studio or owners can use it); asking for an account (the people calling are not app users, many are in the diaspora). Spam, the reason the 2026-10-30 decision kept the form staff-only, is handled by a honeypot, rate limits per IP and per WhatsApp number, and the separate « À trier » status.

**Status:** Approved by Salif on 2026-11-28: he ran migration 114 on production the same evening. This reverses point 2 (« pas de formulaire public ») of the 2026-10-30 vault decision « Ventes sans vérifications et demandes dans le Studio ». The 5 000 FCFA search deposit mentioned on 2026-11-28 is not built: its terms are not confirmed.

### TikTok panel: no preset choices, for the audit — 2026-11-25

**Decision:** The approval panel starts empty again: no privacy level chosen, comments, duos, collages and « Contenu commercial » off. Salif picks each one on every TikTok post. This reverses the pre-filled defaults of [#125](https://github.com/saliftankoano/roogo-web/pull/125), decided the same morning.

**Why:** Salif decided to submit the app to TikTok's audit. TikTok's posting rules (content-sharing-guidelines, read 2026-11-25) say the privacy status must have "no default value" and that no interaction setting "should be checked by default", with the commercial disclosure off. The demo video must show the real site, so production itself has to follow the rule, before and after the audit.

**Ruled out / alternatives:** keeping the defaults only outside a demo mode (the reviewers see production, and showing them a different screen from the one used would be dishonest); keeping the defaults and submitting anyway (a near-certain refusal on this point alone).

**Status:** Settled while the audit is pursued. The cost is small today: TikTok is unticked by default and goes out [by hand](#tiktok-goes-out-by-hand-through-the-team-whatsapp-group--2026-11-25). Reopens only if Salif drops the audit.

### TikTok goes out by hand through the team WhatsApp group — 2026-11-25

**Decision:** Until TikTok audits the app, a Studio video reaches TikTok by hand: from « Mes vidéos », « Envoyer sur WhatsApp » opens WhatsApp with a ready message (Drive link, text and hashtags to paste), a person picks the Roogo team group and sends it, a team member posts the video in the TikTok app, then presses « C'est publié » in the Studio and pastes the video's TikTok link, which is required as the proof it is online (Salif, 2026-11-25). Salif also decided to submit the app for TikTok's audit and see (2026-11-25).

**Why:** TikTok refuses every Studio post on public @roogo.226 (`unaudited_client_can_only_post_to_private_accounts`), so the choice was between TikTok silently missing videos and a handoff the team already knows (the WhatsApp group). A person always presses send: Roogo's WhatsApp is never written to by software.

**Ruled out / alternatives:** sending to the group automatically (WhatsApp's business API is not made for ordinary groups, and it breaks the rule above); a new column or table for the manual state (it is stored as TikTok's own result, `note: "Publiée à la main"`, so no migration and the same list shows it); waiting for the audit (TikTok says it does not accept internal tools, so approval is uncertain).

A wrong link or a wrong video is corrected by the founder with « Annuler », which puts the line back as it was (2026-11-25).

**Status:** Settled as the stopgap. Reopens when TikTok answers the audit: approved means `TIKTOK_APP_AUDITED=true`, TikTok ticked by default again and this line disappears for posts the Studio sends itself. How it works: [system](./SYSTEM.md#how-does-publier-une-vidéo-work-2026-10-23).

### Studio TikTok: back to direct posting, « Moi seulement » until the audit, Salif's panel defaults — 2026-11-24 / 2026-11-25

**Decision:** Production `TIKTOK_POST_MODE` went from `draft` to `direct` on 2026-11-24 (Salif). Until `TIKTOK_APP_AUDITED=true`, the approval panel offers only « Moi seulement » and the worker sends `SELF_ONLY` even when older saved settings say « Public » ([#124](https://github.com/saliftankoano/roogo-web/pull/124)). (Superseded the same day: [no preset choices](#tiktok-panel-no-preset-choices-for-the-audit--2026-11-25).) The panel started pre-filled with Salif's defaults: « Moi seulement », comments on (when the account allows), « Contenu commercial · Votre marque » on, duos and collages off ([#125](https://github.com/saliftankoano/roogo-web/pull/125)). The team makes each video public by hand in TikTok Studio on the web.

**Why:** Draft mode never worked for this team. Checked 2026-11-24: about 10 Studio videos (3 to 15 Nov) reached `SEND_TO_USER_INBOX`, but an inbox upload is only a notification in the TikTok phone app, not Profile › Drafts nor tiktok.com, so nobody finished them; TikTok then refused one with `spam_risk_too_many_pending_share`; the Studio had published zero public TikToks. Direct posts at least land on @roogo.226 where the web shows them. On 2026-11-25 TikTok refused a direct post set to « Public » (`unaudited_client_can_only_post_to_private_accounts`): an unaudited app's post is refused, not made private, although creator info lists every privacy level. Defaults: every Roogo video promotes Roogo's own services, so « Votre marque » is the honest disclosure, and leaving it off on a sales video risks TikTok limiting it.

**Ruled out / alternatives:** keeping draft mode (invisible to the team); unticking TikTok entirely (kept as the fallback if a private API post cannot be switched to « Everyone »); the 2026-10-31 rule of no preset values (TikTok's guideline for audited apps; it stays only in the `STUDIO_TIKTOK_DEMO` panel used to film an audit video). The audit itself was never submitted (portal checked 2026-11-24) and TikTok excludes internal tools, so it is not counted on.

**Status:** Settled for now (2026-11-25). The first test failed earlier than expected: even « Moi seulement » was refused (`unaudited_client_can_only_post_to_private_accounts`, Vercel logs 12:46 and 13:03 UTC), i.e. TikTok lets an unaudited app post only to a private account, and @roogo.226 is public. Salif chose the fallback: TikTok is no longer ticked by default in Publier; the team posts TikToks in the app. Reopens only if TikTok audits the app. How it works: [system](./SYSTEM.md#how-does-the-studio-publishing-calendar-post-to-facebook-and-instagram) (TikTok and TikTok panel). Terms: [Brouillon TikTok](./DOMAIN.md#brouillon-tiktok-inbox-upload), [Moi seulement](./DOMAIN.md#moi-seulement-tiktok-privacy).

### Salif's own videos skip « Envoyer à Salif » — 2026-11-25

**Decision:** For the founder, Publier's button reads « Vérifier et publier »: it saves the post (status `a_valider`, as before) and opens the approval screen at once. Choices read « Dès que vous validez ». Staff are unchanged ([#123](https://github.com/saliftankoano/roogo-web/pull/123)).

**Why:** Salif, 2026-11-25: « I am Salif », sending a video to himself was a pointless step.

**Ruled out / alternatives:** approving directly on send. The approval screen holds the TikTok choices and the final checks, so it stays the single place where « Valider » happens. Closing it leaves the post « À valider » with « Voir et valider ».

**Status:** Settled.

### A wrong upload is removed, not hidden — 2026-11-25

**Decision:** « Changer de vidéo » / « Retirer » under the preview and « Retirer » in « Mes vidéos » delete the `studio_final_videos` row and move its Drive file to the bin (30 days), only by the uploader or the founder ([#122](https://github.com/saliftankoano/roogo-web/pull/122)). Since the same day, Salif asked to delete videos already listed for his approval too: any video not online on any network and not being sent can be removed with its post.

**Why:** Salif uploaded the wrong video and could not get rid of it; unsent uploads (« WhatsApp Video … ») were piling up in the list and in « Vidéos finales ».

**Ruled out / alternatives:** a « removed » status (needs a migration, and nothing references an unsent video); hard-deleting the Drive file (the bin keeps a way back); removing a video already online on a network (the network copy stays, so « Retirer » would lie; delete it on the network).

**Status:** Settled.

### Visites 3D calls are call notes on a new « prospect » record — 2026-11-22

**Decision:** a business called for Visites 3D is a row of a new `staff_prospects` table, and each call is a `staff_call_notes` row (subject `visite_3d`) with five structured columns. Follow-ups are ordinary `staff_tasks`. Every logged call counts toward the daily goal, whatever its result.

**Why:** the PRDs (approved by Salif 2026-11-22) ask to reuse 092 and the task system, not build a second one. Businesses are not users: putting them in `users` or `property_requests` would pollute user counts and goals (PRD open question 1). Counting every call, follow-ups included, is Salif's rule (« 20 a day, follow-ups counted »).

**Ruled out:** a separate call table (two places to read call history), a CRM pipeline (non-goal), requiring all five points (a « pas de réponse » must take two taps, PRD open question 2).

### Supabase accepts Clerk session tokens (Third-Party Auth) — 2026-11-08

**Decision:** Supabase project `txbxvpyftgpebgnuazaf` trusts Clerk production (`https://clerk.roogobf.com`) through Supabase Third-Party Auth, and Clerk's Supabase integration adds `role: authenticated` to session tokens. Clients send the normal Clerk session token; no JWT template. Salif enabled both on 2026-11-08.

**Why:** Supabase rejected Clerk tokens (`PGRST301`) and served RLS-gated reads as anonymous: the founder review count was 0, and mobile 1.20.0 profile, Mes propriétés, favourites and editing came back empty. After enabling, the founder account loaded À vérifier 9 / En ligne 45 / Expirées 3 and its profile (mobile simulator, 2026-11-08).

**Ruled out / alternatives:** A Clerk JWT template signed with the Supabase JWT secret (deprecated by Supabase; shares the secret with Clerk).

**Status:** Settled. Live since 2026-11-08. Precondition for migration 095 (see the users table entry). Mobile side: roogo `docs/DECISIONS.md`.

---

### Sale price simulator for staff and owners; NULL mandate percentages are missing, not +0 % — 2026-10-18

**Decision:** Staff get an interactive simulator in `components/admin/StaffSaleLadder.tsx`: five steps (« Prix proprio », +10 % Minimum équipe, +15 % Repère, +20 % Objectif, +30 % Prix affiché), a slider from 90 % to 140 % of the owner's price, « L'équipe décide » / « Accord de Salif » at the chosen price, and a five-colour split bar (owner green, notary blue, buyer's intermediary amber 2 %, seller's sponsor violet 1 %, Roogo orange) with switches for the two helper fees. Owners of a sale listing see `components/sale/OwnerSalePayout.tsx` on `/mes-proprietes/[id]`: their price, the online price, then Prix affiché / Objectif / Minimum with what they receive and the full split bar, with no approval wording. `GET /api/properties/[id]/owner-sale` serves it to the owner (`agent_id`) or staff only. Stored mandate percentages are read by `lib/sale-ladder-snapshot.ts`: NULL or blank means missing and an all-zero snapshot is ignored, so the live ladder config applies.

**Why:** Salif, 2026-10-18: the first panel was a wall of numbers; owners should see at a glance what they receive at each step, with colour per party and motion (vault « Design philosophy », « Color psychology »). Mobile 1.20.0 testing showed every rung at « +0 % » on VEN-023 because `Number(null)` is 0 for mandates sent before migration 075; that also made the price guard's team floor the owner's price.

**Ruled out / alternatives:** Hiding Roogo's share from owners (first draft; Salif chose the full breakdown bar with the « s'il amène l'acheteur » / « s'il vous a fait connaître Roogo » labels). Showing approval rules to owners.

**Status:** Settled. Merged as PR #76 on 2026-10-21, deployed to production, no migration. Mobile counterpart roogo PR #36.

---

### TikTok posts carry the founder's choices from a TikTok-compliant panel — 2026-10-31

**Decision:** Salif decided to submit the TikTok Content Posting API audit and approved the PRD « TikTok posting screen for the audit » (vault, 2026-10-31). In direct mode the approval screen shows TikTok's required controls (creator info, privacy with no default, interactions off by default, commercial disclosure, Music Usage Confirmation), the choices are saved at approval (`tiktok_settings`, migration 109), and the publisher posts exactly them. Consent is given at approval, also for posts scheduled later. Panel in French. « Moi seulement » is disabled when the video is branded content.

**Why:** TikTok audits the posting screen against its Content Sharing Guidelines; the Studio skipped every control and hard-coded `SELF_ONLY` with all interactions on, so the audit could not pass and nobody chose what TikTok received.

**Ruled out:** saving defaults or « last used » settings (TikTok forbids preset values); showing the panel on the staff upload screen (the founder approves and owns the TikTok connection).

**Caveat:** TikTok's guidelines exclude internal tools that post to the team's own accounts; the panel removes the screen reason for refusal, not that one. `TIKTOK_POST_MODE=draft` was set in production from 2026-10-31 to 2026-11-24; direct mode is back, with presets now on. Superseded in part by [the 2026-11-24 decision](#studio-tiktok-back-to-direct-posting--moi-seulement--until-the-audit-salifs-panel-defaults--2026-11-24--2026-11-25).

### YouTube Shorts follow the Studio time instead of staying private — 2026-10-30

**Decision:** Salif wants each Studio video to go public on YouTube at its scheduled time with nobody touching YouTube Studio. The upload asks for `public` when the post is due and for `private` + `status.publishAt` = `scheduled_at` (UTC) when the time is at least 2 minutes ahead. `YOUTUBE_PUBLIC_UPLOADS` flips meaning: unset = follow the schedule, `false` = kill switch (always private).

**Why:** Videos arrived private because the flag was never set in production, so the code itself asked for `private`. The Studio stores `scheduled_at` as timestamptz in UTC, which is also Ouagadougou time (UTC+0), so it maps to `publishAt` directly. The worker only uploads posts that are due, so today almost every upload is `public`; `publishAt` covers a run that starts before the time and any future early upload.

**Caveat:** Until the Google Cloud project passes the YouTube API Services audit, YouTube locks API uploads private whatever we send. The upload response is read and the note says « YouTube a gardé la vidéo privée » in that case, so the audit stays the last blocker if it shows up.

**Status:** PR #111, merged 2026-10-31. Existing private Shorts are not changed.

### YouTube Shorts in Publier: private until the audit, resumable across runs, quota retried next day — 2026-10-24

**Decision:** YouTube Shorts joins Facebook, Instagram and TikTok as a « Publier une vidéo » destination when the channel is connected with `youtube.upload`. Uploads are `private` unless `YOUTUBE_PUBLIC_UPLOADS=true`, which is set only after the Google Cloud project passes the YouTube API Services audit. The YouTube text keeps one field: its first line is the title (100 characters, searchable: type, place, price), the rest is the description. Uploads are streamed from the Drive copy in 8 MiB chunks with the session URL and next byte saved after each chunk. On `quotaExceeded` the network is « Échec » with a French message and the worker retries it by itself after the next quota reset (08:00 UTC), at most 3 days in a row.

**Why:** Unaudited API uploads are locked private by YouTube whatever we send, so saying it on the page avoids a « why is it not public? » surprise, and the flag makes the switch a config change. One text field with the title on the first line keeps `network_copy` (migration 105) as it is: no migration. Saving the position after every chunk is what makes a 300 s function safe for a 500 MB video; YouTube only creates the video when the last byte arrives, so restarting a dead session never double posts, and probing an existing session returns the video id if the last chunk already landed. The quota (1 600 of 10 000 units per upload, about 6 a day) is a hard daily wall: retrying the same day only burns attempts, the next day almost always works, and a cap keeps a broken channel from looping forever.

**Ruled out:** A separate title column (a migration for one line of text). Loading the whole file in memory (`uploadYouTubeShort`, kept for small files and tests). Publishing YouTube from calendar posts (only uploaded vertical videos are Shorts). Asking for a quota increase now (premature at our volume).

**Policy page:** The customer privacy policy and terms do not mention YouTube (Salif, 2026-10-24, council recommendation approved): YouTube is used only by the internal Studio on Roogo's own channel, so its audit gets a separate short note at `/studio/confidentialite` (FR, with `/en`), public but unlinked, noindex and out of the sitemap. It says tokens and cached statistics are deleted when the connection is removed and the daily subscriber count of Roogo's own channel is kept as internal goal history, which is what the code does.

**Status:** Branch `feat/publier-youtube`, not merged. No real upload made; the end-to-end Short (private) is to be checked by Salif after deploy.

### YouTube connects like TikTok: one founder connection, with upload asked up front — 2026-10-23

**Decision:** The Roogo YouTube channel is connected once by the founder from the YouTube card of Studio › Statistiques, with Google OAuth asking both `youtube.readonly` and `youtube.upload` (PRD 1.4, approved by Salif 2026-10-23), `access_type=offline` and `prompt=consent`. Tokens live in the existing `social_tokens` table (provider `youtube`, migration 106), sealed with `SOCIAL_TOKENS_KEY`, exactly like TikTok. Subscribers become the goal metric `youtube_subscribers` (« Abonnés YouTube »), read on connect, on every fresh Statistiques snapshot and nightly, with the same rule as the other networks: an automatic reading of the day is inserted or refreshed, a manual one is never overwritten. The goal itself (« 500 abonnés YouTube » by 31 December 2026) is created by the founder in the app, not by a migration.

**Why:** Asking upload now means « Publier partout » (PRD 2) can post Shorts without a second consent screen. Reusing the TikTok shape (table, sealing, card states, founder-only routes, readings) keeps one way of connecting a network. PKCE is added on top of the state cookie because Google supports it for web clients and it costs nothing.

**Details:** « Dernières publications » lists Shorts only, defined as uploads of 3 minutes or less (the Data API has no « is Short » flag; Roogo only posts vertical Shorts). The rhythm and the 28-day views count every upload. YouTube rounds subscriber counts (3 significant figures above 1 000); the card says « Arrondi par YouTube ». A Google app in « Testing » gives refresh tokens that die after 7 days: the card shows it when Google sends `refresh_token_expires_in`, and every `invalid_grant` names the 7-day limit; the real fix is publishing the OAuth app « In production ».

**Ruled out:** A separate `youtube_tokens` table. Creating the goal row in the migration (Salif creates it). Counting long videos in « Dernières publications ». Reading YouTube Analytics (non-goal in the PRD).

**Status:** Branch `feat/youtube-connexion`, not merged, migration 106 not run, no real Google call made during development.
### Publier une vidéo: one upload to Drive, every network, after Salif's OK — 2026-10-23

**Decision:** PRDs 2 and 3 of the vault note « PRD - YouTube et Publier partout (octobre 2026) », approved by Salif on 2026-10-23, built for Facebook, Instagram and TikTok (YouTube Shorts listed as « à connecter » until PRD 1). One finished vertical video (9:16, MP4/MOV, at most 3 minutes and 500 MB) is uploaded once from Studio › Publier, archived in Drive « Vidéos finales », sent to Salif as a task, and published on every ticked network right after his « Valider » (a date stays possible). One model call writes a base and one text per network; price, place, phones and roogobf.com are inserted and checked by code, never trusted from the model.

**Why the bytes go to Drive, not Supabase Storage:** the brief suggested a Supabase signed or resumable upload with a bucket allowlist, but the Supabase project refuses any object over 50 MB whatever the bucket says (measured 2026-10-12, see the video compression decision), and finished videos reach 500 MB. The field media path already sends phone footage of 100 MB to 1 GB from the browser straight to the shared Drive through a resumable session (resume after a cut, relay fallback, server check of the final file), so it is reused: the Drive copy is made on upload (PRD 2.4) and is also what Meta and TikTok download, through a 3-hour HMAC-signed stream link (the PRD's « short-lived signed link »). Consequences: no bucket change in migration 105 (the limits live in table checks and in the code), and nothing temporary to delete after publishing, because the only copy is the archive the team wants to keep.

**Other choices:**
- **Texts:** stored per network in `studio_publications.network_copy`, the base in `caption`/`hashtags` (so the calendar keeps working). Every save, the founder's edits included, runs `finalizeNetworkCopy`; « Valider » and the publisher (right before each network) run `copyProblems` again with the listing's facts. A wrong price, another phone number, a financing mention on a sale (cash only), « faux », more than 3 emoji or a text too long block; a hashtag count outside the network's range or a long TikTok hook are warnings. Rentals may quote whole months of rent (caution, avance).
- **Phone line:** « WhatsApp : 67 00 61 16 · Appel : 53 11 11 19 » on every network, as approved; `CAPTION_CONTACT` changed for the older calendar captions too, so there is one rule.
- **Founder task:** an automatic Accueil source (`studio_video_approvals` in `lib/team-tasks/sources.ts`), not a stored task: it disappears when the post leaves « À valider », and a post sent back becomes « Corriger la vidéo » for its sender. No task table change.
- **Right away:** `publish_on_approval`; « Valider » sets `scheduled_at` to that moment and starts the publisher after the answer (`after()`, same claim as the cron, so a double run is harmless). The 10-minute cron stays the safety net.
- **Per-network retry:** « Réessayer » on one network holds the other failed ones for that run (`held` in the results, cleared after), so each failure has its own retry and a success is never re-posted.
- **Facebook over 90 s:** Reels stop at 90 s through the API, the PRD allows 3 minutes, so a longer video is posted as a regular Page video (still vertical) with the note « Vidéo (plus de 90 s, pas un Reel) ».
- **No whole video in a function (2026-10-23, approved by Salif before merge):** TikTok's FILE_UPLOAD used to download the whole video into memory, which a 500 MB file could crash. It now reads 10 MB ranges one at a time and PUTs each, retrying a chunk 3 times; a run near its time budget saves the position and the next run continues (TikTok's upload URL lasts one hour). PULL_FROM_URL needs a URL prefix verified in the TikTok developer portal, which Roogo does not have yet, so it is used only when `TIKTOK_PULL_URL_PREFIX` is set. Facebook and Instagram already download the signed link themselves (`file_url`, `video_url`); our stream route passes Drive's bytes through as a stream within 300 s.
- **Drive folders:** found by name under the shared drive (Videos › « Vidéos finales » › « Publié »), with the team's folder ids as documented defaults, overridable by `STUDIO_FINAL_VIDEOS_FOLDER_ID` and `STUDIO_PUBLISHED_VIDEOS_FOLDER_ID`. Tanghin's per-property « Vidéo finales » is not at the drive's root, so it never matches.

**Ruled out:** Supabase Storage or TUS (50 MB cap). A second, temporary copy for the networks (two copies to keep in step, and the Drive copy is needed anyway). Letting the model write the phone or price. Stored founder tasks (would need cleanup when Salif validates from the calendar). Re-encoding or converting videos (the team exports them finished; HDR stays untouched).

**Skipped for now:** cover image choice (PRD 2.10, Could), learning from Salif's edits (PRD 3.7, Could), YouTube (PRD 1).

**Status:** Branch `feat/publier-partout`, not merged, not deployed. Migration 105 not run (Salif runs it before the merge; until then the calendar's queries fail because they read the new columns). No real post and no real Drive upload were made; the model call was mocked in tests.

---

### Monthly lease PDFs follow the official Burkina Faso lease template — 2026-10-21

**Decision:** The PDF generated by `POST /api/rental-agreements/[id]/generate-pdf` for a monthly agreement follows Salif's official lease template (`docs/contrat-de-bail-modele.pdf`) article by article: parties block (Bailleur, then Preneur), Articles 1 to 8, « Fait en quatre (4) exemplaires », Le Preneur and Le Bailleur signature blocks with « Lu et approuvé ». The legal wording is kept verbatim except obvious typos (listed in the PR). Every blank is atomic (Salif, 2026-10-22): one piece of information per labelled line, never two values on one label or one line (ID number, issue date and issue place are three lines; title deed number and date are two; Nom, Prénom, Lot, Parcelles, Section, Secteur, rue, porte, start and end dates, Fait à and le each have their own line). Every blank Roogo has data for is filled (names, city and quartier, usage, surface, equipment, dates, duration, rent and deposit in words and digits, phones, signature dates); every other blank prints as a dotted line to complete by hand, never « — » or « undefined ». Interdictions, owner rules, custom terms, the advance rent and the existing 7% rent-collection terms go into Article 4 III « Conditions particulières ». Daily (journalier) agreements keep the short-stay layout.

**Why:** A lease that looks like the form landlords, tenants and the tax office already know is easier to trust and to register than a Roogo-styled summary. The template is written for monthly leases (tacit renewal, deposit in months, triennial registration duties), so applying it to nightly stays would print terms that do not apply.

**How it is built:** `lib/rental-agreement-pdf/official-lease-fields.ts` maps the agreement to the template blanks (pure, tested by `official-lease-fields.test.mjs`); `official-lease.tsx` renders it; `daily-agreement.tsx` holds the former layout for daily stays. Nom and Prénom come from splitting `users.full_name` (built as « first last » from Clerk). Water and electricity are ticked OUI only when a listing amenity names them; otherwise both boxes stay empty (absence of an amenity does not prove NON).

**Signatures (2026-10-22, Salif):** each party may sign with a drawing made in the app. The PNG stays in a private bucket (`agreement-signatures`, service role only) and is drawn into the PDF under « Lu et approuvé. Signé électroniquement sur Roogo Burkina le JJ/MM/AAAA. ». Signing without a drawing stays accepted so older app versions keep working; their PDF shows the mention only.

**Ruled out:** Several fields sharing one line as in the paper form (Salif asked for atomic fields). Adding structured fields (ID number, issue date, issue place, profession, BP, lot, parcelle, section, secteur, title deed number and date) in the same change: proposed as a follow-up migration instead. Ticking NON when an amenity is missing. Translating the template for daily stays.

**Status:** Template layout merged in PR #86 on 2026-10-22. Drawn signatures on branch `feat/signature-contrat-bail`, not merged, migration 103 run by Salif on 2026-10-22. Not a legal review: wording is Salif's template, typos aside.
### Social carousels in the Studio: one source file, rendered in the browser — 2026-10-22

**Decision:** Educational social carousels (the social-carousels skill, roogo-skills) become a Studio result kind, `carousel`. The source is the skill's `carrousel.json`, kept in `studio_artifacts.meta.spec`: every slide's text, photo, framing, brightness and darkening, plus logo, colours and fonts. Photos live one by one in `content-studio` under `carousels/<id>/photos/` and can be swapped per slide; the JPEG slides are outputs, rebuilt in the browser from the source on "Enregistrer" and stored as a new version folder. A carousel is planned, sent to Salif and published exactly like a Studio video (same card, plan sheet, approval preview and worker). Salif, 2026-10-21: "ensure the images used for background and things of that nature remain modular, not fixed assets they can't change"; « let's go » on the integration the same day.

**Why:** The skill and the Studio must give the same slides from the same file, and nothing visual may be baked in. Rendering in the browser (SVG foreignObject on a canvas, photos and fonts inlined) uses the same engine as the skill's headless Chrome: the four slides compared differ by about 1/255 on average (JPEG compression), no extra dependency, nothing heavy on Vercel. Instagram takes JPEG only, so slides are JPEG.

**Ruled out:** Server-side rendering (no Chromium on Vercel functions). Storing only the flattened slides (not modular). A secret-token upload route for agents (the team imports the skill's folder with « Nouveau > Carrousel », under normal staff auth). Letting a carousel fill a planned « Visite commentée » slot (that slot waits for a video).

**Design source:** the slide CSS is copied verbatim from the skill (`CAROUSEL_CSS` in `lib/studio/carousel.ts`); change it in the skill first, then paste it here. The HTML builder is a port of `build_carrousel.py`; on 2026-10-22 its output was identical for all 10 slides of the approved carousel.

**Status:** Branch `feat/studio-carousels`, not merged. Migration `112_studio_carousels.sql` not run; importing answers « migration 112 à lancer » until then.

---

### Reply to every comment and message within 24 business hours — 2026-10-21

**Decision:** Salif (2026-10-21): the team answers ALL comments and direct messages within 24 business hours. The clock runs all 24 hours of Monday to Friday, Ouagadougou time (UTC, no daylight saving), and pauses on Saturday and Sunday. The start is the comment time, or the person's last message in a conversation. Received Tuesday 10:00 -> due Wednesday 10:00; Friday 18:00 -> Monday 18:00; Saturday 15:00 -> Tuesday 00:00. Studio > Réseaux shows the deadline on every card, the late items first, red badges with « dont N en retard », and for the Directeur and the Fondateur this week's response times.

**Why:** A buyer or an owner who writes on Facebook or Instagram and waits days is lost; a clear, visible deadline makes the inbox a daily duty rather than a when-we-can. Business hours keep the rule fair for a Monday-to-Friday team while still counting the whole working day (messages arrive in the evening).

**How it is built:** Working days are one constant (`BUSINESS_DAYS = [1, 2, 3, 4, 5]` in `lib/social/sla.ts`), so Saturday can be added in one line. The late amount is counted in business time too (a reply due Friday 20:00 is « En retard de 4 h » all weekend). The team deadline is kept separate from Meta's messaging window, which decides only whether the Page may still send. Response times use the columns of migration 101 (no schema change): one reply per item (the last), « Marquer comme répondu » counts at the time it is pressed, and replies made directly in the Meta apps are listed apart because Meta gives neither the time nor the person.

**Ruled out:** A new migration to log every round of a conversation (not needed to start; possible later if per-round times matter). Counting the weekend in the late amount (would show « En retard de 2 j » on Monday morning for a Friday-evening miss). Working hours such as 08:00 to 18:00 (Salif chose the full 24 hours of working days).

**Status:** Branch `feat/studio-reseaux`, PR #82, not merged.

---

### End-of-day report and absences in the app — 2026-10-19

**Decision:** Every staff member sends a short end-of-day report from Mon espace (from 15:00 Ouagadougou, highlighted from 17:30): what they did, 1 to 5 actions for tomorrow that become their own tasks, what did not work today, and how we could do better. Absences are declared in the same form, or by the Directeur or the Fondateur on someone’s behalf, with one of four categories and an optional private note. Design from the council recommendation, approved by Salif on 2026-10-19; the four parts were set by Salif the same day.

**Why:** On 2026-10-19 Moubarak was absent for a family emergency and the only trace was Ablassé’s phone call to Salif. Logging days and absences gives data to learn from and plan around, and the two reflection questions turn the report into a daily improvement loop rather than a check-in.

**Ruled out / alternatives:** WhatsApp or SMS reminders (in-app highlight only). Asking for medical details (the category is enough; the form says not to write any). A free-text « Demain » (actions become real tasks instead, so the next day starts from them). Altering `staff_tasks` to link back to the report (the task ids are stored in the new table). Counting Saturday in the weekly x/5 (Monday to Friday only; Saturday reports are kept).

**Status:** Branch `feat/compte-rendu-fin-de-journee`, not merged. Migration `099_staff_day_reports.sql` not run; the app shows « migration 099 à lancer » until then.

---

### One staff bar on every page, five entries with « Plus » — 2026-10-20

**Decision:** A signed-in staff member or founder sees the same bar on public pages (`/`, `/proprietes`…) and in the back office: the public Navbar renders `AdminNavbar` for them, fed by the one list in `lib/navigation/adminNav.ts` and filtered by the level's capabilities. The bar is « Accueil » (count badge), « Annonces », « Messages » (Ventes, Support), « Studio » (approvals badge), « Plus ». « Plus » holds, under small headings: Opérations (Visites, Appels à biens, Candidatures, Modifications, Identités, Documents propriété, RCCM hôtels, Événements hôtels), Pilotage (Analyses, Accès, Finances, Paramètres), Développement (Talent, Parrainage). Empty groups disappear (a Stagiaire has no Messages). Labels show from 1024 px; below that, the phone menu. Guests, renters, owners, agents and hotels keep the public list. Supersedes the six-entry bar of 2026-10-18.

**Why:** Salif (2026-10-20, production screenshots): staff saw a different bar on the home page (no Accueil, no badge, smaller labels without icons) that "expanded" on the way into the back office, and the six entries were still too many. Accueil, Annonces and Messages are daily; Opérations pages are a few times a week and Finances and Paramètres are founder-only and rare, so they move one click away.

**Ruled out:** Keeping a staff variant inside the public Navbar (two lists drift, which is how this happened); icons-only top entries (labels fit from 1024 px once there are five).

**Open:** On public pages there is no server answer for the level, so the bar uses the Clerk metadata with the levels rollout switch off (`useStaffAccess`). While `STAFF_LEVELS_ENFORCED` is off this is identical; once it is on, a staff member without a level would see the legacy items on public pages and the advisor items in the back office. API routes enforce the real level either way.

---

### Admin navbar: Accueil, five entries, avatar only — 2026-10-18

**Decision:** The first admin item is « Accueil » (was « Mon espace »). Talent and Parrainage move from « Développement » into « Pilotage » under a « Développement » heading, so the bar has Accueil, Annonces, Studio, Messages, Opérations, Pilotage. The name and email leave the bar: the avatar opens Clerk's menu, which shows both. From 1024 to 1279 px the bar shows icons with tooltips and screen-reader labels; labels appear from 1280 px.

**Why:** Salif (2026-10-18): the bar was too big, « Mon espace » wrapped and the name and email were truncated. « Accueil » is the shortest label every French speaker reads as "the home of this space", and it covers tasks, goals and demandes; « Aujourd’hui » was rejected because the page is more than today. Développement and Pilotage are the least used groups.

**Ruled out:** « Bureau » (clear but less familiar as a menu word), « Tableau de bord » (too long), « Briefing » (anglicism); a « Plus » menu (hides where things are without saving more width than the merge).

---

### Users goal counts Clerk accounts, Supabase rows are the comparison — 2026-10-18

**Decision:** The « utilisateurs » goal counts Clerk accounts minus staff, founder, admin (`publicMetadata.userType`) and test addresses (`+clerk_test`, `@example.com/.org`). Creation times are cached 10 minutes in Upstash Redis (per-instance memory without Redis). Supabase `users` rows stay as the « Fiches Roogo » line next to « Comptes Clerk » and as the fallback when Clerk does not answer.

**Why:** Salif (2026-10-18): the number did not match reality. A `users` row is created only when a Clerk user first reaches the API (`lib/user-sync.ts`), so accounts that signed up and never came back were missing. Clerk is where accounts live.

**Ruled out:** running a backfill silently (a script is provided, dry run by default, for Salif to run against production); counting Supabase rows and Clerk accounts together.

---

### TikTok followers come from TikTok's official API after one founder authorization — 2026-10-18

**Decision:** The founder connects @roogo.226 once with TikTok Login Kit (scope `user.info.stats`). Access (24 hours) and refresh (365 days) tokens are encrypted with AES-256-GCM (`SOCIAL_TOKENS_KEY`) in `social_tokens`, readable by the service role only. The nightly cron refreshes the access token when it has less than 10 minutes left, keeps TikTok's new refresh token, reads `follower_count` from `/v2/user/info/` and writes a reading with source « automatique ». Without a connection the cron answers `tiktok: "not connected"` and readings stay manual.

**Why:** Salif asked for TikTok to be read like Facebook and Instagram. TikTok's Display API is the only legitimate source; scraping the website is ruled out. Without the encryption key nothing is stored, so tokens never sit in clear in the database.

---

### Every live listing meets a quality minimum and is checked on Google daily — 2026-10-18

**Decision:** A listing goes live (`en_ligne`) only with a description of at least 60 words and at least 5 photos (`lib/listing-quality.ts`, enforced by `PATCH /api/properties/[id]/status`, code `listing_quality_minimum`; test listings exempt). A daily cron asks the Search Console URL Inspection API whether each live listing is indexed; `/admin/annonces/google` lists every live listing with its quality checklist and Google status, and flags a listing not on Google 7 days after the check first saw it live. Listing pages lead with what people search: title "Terrain à vendre à Roumtinga, Ouagadougou : 8 500 000 FCFA", the same headline as H1, and an « En résumé » paragraph built only from the listing's fields. Approved by Salif on 2026-10-18.

**Why:** On 2026-10-18 Search Console showed 12 listing and owner pages "Discovered - currently not indexed", found by chance. The discovery cause (sale listings not linked anywhere) was fixed in PR #75. The audit then showed 27 of 36 live listings under the new minimum, many with one-line descriptions ("Très belle opportunité de ça immobilier"), which Google often declines to index. Listings are the business; indexing cannot be left to chance or to someone opening Search Console.

**Ruled out / alternatives:** Blocking owners at submission (older mobile builds validate 10 characters and 3 photos, and owner acquisition is the main constraint; staff complete a listing before publishing instead). The Google Indexing API (officially for job postings and livestreams only). Manual "Request indexing" as the process (about 10 per day). Unpublishing the 27 incomplete live listings (they stay live; the staff page lists them to complete).

**Status:** Branch `feat/listing-quality-indexing`, not merged. Migration 098 not run. The cron needs `GSC_SERVICE_ACCOUNT_JSON` (a service account added as a user on the `sc-domain:roogobf.com` property); until then it returns `skipped`.

---

### The access page is /admin/acces — 2026-10-17

**Decision:** The staff levels page (invitations, access journal, setting levels) lives at `/admin/acces`, named « Accès » in the navigation. Salif chose the French word for access over `/admin/equipe/niveaux`.

**Why:** `/admin/equipe` became the L'équipe board, and a page under it would read as a part of the board rather than the place where access is given.

**Ruled out / alternatives:** `/admin/equipe/niveaux` with « Niveaux d’accès » (rejected by Salif on 2026-10-17).

**Status:** Branch `feat/team-dashboard`, not merged. The page keeps the `team.manage` guard; the API routes enforce the same rule. On `feat/fiche-visite` the page becomes one page « Accès » with two tabs: « Qui peut faire quoi » (`/admin/acces`, every staff member, default) and « Niveaux et invitations » (`/admin/acces/niveaux`, `team.manage` only, guarded on the server as before). Sub-routes rather than `?vue=` so the existing route guard protects the levels tab unchanged.

---

### The users table is private; public owner fields come only from the listing view (security) — 2026-10-17

**Decision:** No client role (anon key, Clerk-authenticated) writes `users`. Signed-in users read only their own row (`clerk_id = auth.jwt() ->> 'sub'`); the anon key reads no row. What a listing card shows about its owner (name, avatar, phone, badges) is decided by `public_property_details` alone, which now runs with its owner's rights and never returns a renter. The change ships in two migrations: 094 (writes, `staff_users`, renter fields) is safe for every app in the field; 095 (read lock) runs only after the mobile update that reads the own row with the Clerk token.

**Why:** On 2026-10-16 the public anon key, shipped in the website bundle and the app, could read all 695 users rows (695 emails, 570 phones, 116 WhatsApp numbers, 691 signup IPs, budgets, staff levels) and the staff list, and held the UPDATE privilege on `users`, so a client could likely rewrite `user_type` and pass every policy that trusts it.

**Ruled out / alternatives:** Column revokes alone (old apps `select *` on `users` and would break the same way, while every row stayed listable). A policy that shows only owners of live listings (still exposes those rows' WhatsApp, IP and preferences to anyone). A single migration (it would cut old apps off profile, favourites and "Mes propriétés" the day it runs). Moving the reads to new API routes (the authenticated Supabase client already exists and support chat already relies on it).

**Status:** Open until migration 095 runs. Merged; migration 094 run by Salif (2026-10-17). Since 2026-11-08 Supabase accepts Clerk session tokens (see the entry below), which 095 depends on. 095 is not run: on 2026-11-06, 84% of Android installs (476 of 565) were on 1.21.1 and 16% on 1.19.0 or older, which would lose their own-row reads; iPhone adoption not yet checked. Open: the anon key can still read every `properties` column, including `seller_asking_price` of sale listings, and agent contacts of non-live listings through the view; listed as follow-ups in the PR.

---

---

### Sales come from a « Vendu » listing status; follower counts are read from Meta every night — 2026-10-16

**Decision:** A sale listing is marked « Vendu » (`properties.status = 'vendu'`, migration 093) with the notary signing date (`sold_at`), the sale price (`sold_price`) and who marked it (`sold_by`). Only the Directeur or the Fondateur can set or undo it, only on a non-test sale listing, and the date cannot be in the future (`lib/property-status.ts`, enforced in `PATCH /api/properties/[id]/status`). The sales goal counts `vendu` listings whose `sold_at` falls in the goal window, any property type including land. The founder-confirmed `team_goal_sales` table and its route are removed. « Expirée » no longer means "rented or sold". Facebook and Instagram followers are read every night at 02:00 UTC from the Meta Graph API (`/api/cron/social-followers`, readings with `source = 'automatique'`); typing a reading by hand stays as the fallback and remains the only way for TikTok. The goal « 500 abonnés Instagram » for 2026 is seeded in 093 (1 follower on 2026-10-16).

**Why:** Salif (2026-10-16): "add a sold state in db so we can know for certain without manual checks", and follower goals should update without anyone typing numbers. A status on the listing is where staff already work, and it also takes a sold property off the market.

**Ruled out:** keeping founder-confirmed sales next to the status (two sources of truth that can disagree); inferring a sale from a completed notary meeting (nothing in the app marks a meeting completed today); reading followers on every page view (Meta rate limits and a slow page).

### Team goals: every number from a record, founder-only changes, sales confirmed by hand — 2026-10-16

**Decision:** « Nos objectifs » (Mon espace, now Accueil, and `/admin/objectifs`) shows goals the founder sets, each with a metric, a target and a period (`month`, `recurring_month`, `quarter`, `year`). Numbers are computed at read time from their own records: users (users rows minus staff, founder and test accounts), properties under an active rental agreement, properties put online in the period, and sales. Roogo has no "sold" status, so a sale counts only once the founder confirms it in `team_goal_sales` (property and notary signature date). Follower counts (TikTok, Facebook, Instagram) are manual readings with an optional screenshot in a private bucket, keyed by metric (the count belongs to the account, not to a goal); no server-side Meta Graph token exists, so Facebook is manual too. Status words come from the real pace against the required pace (En bonne voie at 100% or more, À suivre from 60%, Il faut agir below, Atteint, Pas atteint once the period is over); a pace is judged only after a week of measurement. Only the founder creates, archives, retargets goals, edits levers and confirms sales; founder and Directeur enter readings; a lever is ticked by its owner, the Directeur or the founder. All of it is enforced in `lib/team-goals/server.ts`.

**Why:** Approved on the design canvas with Salif (2026-10-16): "nothing on this dash is static; every number has its proof". The evidence drawer shows that proof, with counts only for users (no names, emails or phones).

**Ruled out:** a nightly counter table (the numbers are cheap to compute live and cannot drift); inferring a sale from a notary meeting or a locked listing (neither proves a signed deed).

### Call tasks need a result before they are done; demandes get three answers — 2026-10-16

**Decision:** A task can be a call (`is_call`). « Appeler et noter » records the result, notes and the next step in `staff_call_notes`; saving creates the next task (rappel, visite à confirmer, a task for the Directeur, or a demande to the founder when the Directeur is the caller) and closes the call task. The server refuses to tick a call task without a note (rule approved by Salif). Notes are visible to their author, the Directeur and the founder only. « Répondre » on a demande is replaced by « Oui, vas-y » (closed as approved), « Pas maintenant » (hidden until a date, then pending again) and « Écrire une réponse » (a thread in `staff_task_messages` that either side closes with « Réglé »); « Je m’en occupe » is unchanged. The sender sees new answers in Mon espace (« Réponse de Salif » card, count on the navbar item) until opened; no push or email.

**Why:** Designed with Salif on 2026-10-16: calls were ticked without a trace, and a single text answer could not say "go ahead" or "later".

**Ruled out:** auto-flagging automatic briefing items as calls; none of today's sources says a callback is due.

### The access page is generated from one matrix file — 2026-10-16

**Decision:** "Qui peut faire quoi" (`/admin/acces`) describes the access levels exactly as the code enforces them on this branch, from a single typed file, `lib/access/matrix.ts`. A test (`lib/access/matrix.test.mjs`) ties the file to the real helpers and fails when a staff API route is added without being described. What the vault proposal of 2026-10-11 approves but the code does not enforce is listed separately as "Prévu mais pas encore appliqué", never as current behaviour. The page is linked from the Pilotage menu (every staff member) and from L'équipe, not from a new top-level navbar item. Since 2026-10-17 it is the default tab of « Accès », next to « Niveaux et invitations » ([decision](#the-access-page-is-adminacces--2026-10-17)).

**Why:** The team needs one place to know what each title can do, and the founder needs to see where the app still allows more than the approved matrix. A hand-written page would drift from the code; a matrix checked by a test cannot drift silently.

**Ruled out / alternatives:** Deriving the page automatically from the route files (checks are written in too many styles to parse reliably). Showing the vault matrix as if it were live. A new top-level navbar item (too noisy for a reference page).

**Status:** Built on branch `feat/fiche-visite`, not deployed. Rewritten on 2026-10-17 when main brought the staff levels (PR 67): the rules now follow `STAFF_CAPABILITY_MATRIX` and the test checks them against it. See [how it works](./SYSTEM.md#how-does-staff-access-work-and-where-is-it-written-down).

### The field visit sheet moves into the app — 2026-10-15

**Decision:** The "Fiche de visite de bien" (paper sheet of 2 October 2026) is filled in Roogo, from the listing page or the briefing, following the approved canvas (phone and computer). Tick times are the device's own clock; the four time buttons notify the team inside Roogo (briefing "Sur le terrain aujourd’hui"), WhatsApp is optional. Files are uploaded only at "Retour au bureau", one button per deliverable, into `Biens / Vente|Location / <CODE> <titre> / <type>` in the shared Drive. "Photos et vidéos supprimées des appareils" can be ticked only once every deliverable has a file confirmed by Drive. Sending the sheet creates six manual tasks (source key `field-visit:<id>:<task>`, so finishing twice creates nothing new) due on business days (Monday to Friday), and stores the planned publication dates (J+1, J+2, J+4, J+5).

**Why:** The paper sheet relied on memory and WhatsApp; the tick times show the Directeur and the founder when each thing was really done, and nothing is lost when the phone has no network (autosave on the phone and on the server).

**Ruled out / alternatives:** A "Règles de publication" screen in the flow (rejected by Salif). Uploads on site at step 3 (step 3 stays a checklist; files go up on the office Wi-Fi). Sending WhatsApp messages through an API (only a share link). Creating publications in the Studio calendar now (that branch is not merged; `lib/field-visits/publications.ts` is the hook).

**Status:** Built on branch `feat/fiche-visite`, not deployed. Open points: Burkina public holidays are not skipped yet; the Drive folder name follows the canvas (`<CODE> <titre>`) while the paper sheet and the Studio's Médias du terrain panel use `Quartier - Nom du propriétaire`, so the same property can get two folders until one rule is chosen. Migrations 086 and 090 have run on Roogo (recorded 2026-10-17); needs the Google service account env vars. See [how it works](./SYSTEM.md#how-does-the-field-visit-sheet-fiche-de-visite-work).

### Staff access by job title, with invitations instead of a shared code — 2026-10-11

**Decision:** Staff access follows the job title (founder, director, assistant, advisor, intern), not individual tool permissions. Only the founder and directors give access; a director cannot name another director; nobody changes their own level. The shared `STAFF_REGISTRATION_SECRET` is replaced by invitation links, and every grant is journaled for the founder. Salif approved the matrix on 2026-10-11, with the director allowed to see the users list, validate and pay referral commissions, and read finances (read only).

**Why:** Ablassé raised the risk that someone with full access can copy the system or leave with the data. The old model gave every staff member the same rights, including deleting listings and reading identity papers, and anyone who knew the shared code could make themselves staff.

**Ruled out / alternatives:** Per-task permissions (too many settings for a team of four; the title stays the key and its tasks justify the access). A matrix with an approval for every action (it would stall a team whose founder is often asleep in another time zone). Enforcing levels on day one: unleveled staff would lose access at deploy, so `STAFF_LEVELS_ENFORCED` stays off until levels are assigned.

---

### Studio guest voices: consent for Roogo marketing without time limit — 2026-10-13

**Decision:** Staff can add the voice of a guest (an owner, a client) who is present. The guest reads the guest terms and a consent sentence that states the voice will be used for Roogo marketing without time limit. Guest voices never use the staff member's single voice slot; a founder or the staff member who recorded the guest can withdraw one.

**Why:** A staff member tried to clone an owner's voice and was told to remove their own voice first. Salif chose long-term marketing rights over limits ("helps us more in the long run").

**Ruled out / alternatives:** Lifting the one-voice limit for staff (anyone's voice from any account, no consent). The council's property limit, expiry and per-voice founder approval (not adopted by Salif). Imported real recordings instead of clones (council's first step, not chosen).

**Status:** Settled. Open risk: Burkina Faso's personal-data law (loi 001-2021) may allow withdrawal whatever the text says, so withdrawal stays available; counsel review of the guest text is pending (vault `08 Decisions/Studio voice cloning and consent.md`).

### Studio field media go straight to the shared Drive — 2026-10-12

**Decision:** Visit photos and videos dropped in the Studio are stored in the shared Google Drive "Roogo" (`Vente|Location / Quartier - Nom du propriétaire`, the field sheet rule), uploaded by the browser directly to Google through a resumable session the server opens as a service account. The Studio keeps an index (`studio_field_media`) and a signed stream route so video templates (HeyGen) can use the clips. A file is marked ready only after Drive confirms it in the right folder at the right size.

**Why:** Staff already file visits in that Drive by hand, so Drive stays the one place to look. Footage is 100 MB to 1 GB, and Supabase refuses anything over 50 MB while Vercel bodies stop near 4.5 MB, so the bytes must skip both. Opening the session with the browser's Origin is what lets Google answer the browser's chunks with CORS headers. No new dependency: the service-account token is a JWT signed with node:crypto.

**Ruled out / alternatives:** Supabase storage, including resumable TUS (50 MB project cap). Sending media through our API (body limits, cost). The `googleapis` SDK (large, not needed for four calls). Per-person OAuth (each staff member would need Drive consent; the service account works for everyone). Converting HEIC or re-encoding videos before upload (Drive is the archive of originals).

**Status:** Built on branch `feat/studio-field-media`, not deployed. Not tested against Google: the direct browser upload (CORS) and the relay fallback are unverified until the service account exists. Migration 086 has run on Roogo (recorded 2026-10-17). See [how it works](./SYSTEM.md#how-do-field-photos-and-videos-reach-the-shared-drive).

### Studio publishing calendar: founder approval and direct Meta posting — 2026-10-12

**Decision:** The Studio gets a weekly publishing calendar (`/admin/studio/calendrier`). Every post moves À faire, À valider, Validé, Publié or Échec; only a founder can set Validé, and a Vercel cron every 10 minutes publishes validated, due posts directly through the Meta Graph API (Facebook Page Reels, photos, multi-photo, text and the 3D link comment; Instagram Reels, image and carousel). "Planifier une visite" creates the five cadence posts on business days. Captions come from a deterministic template. The Page id, Instagram user id and Page token live only in Vercel environment variables, not in a table. TikTok is shown as "bientôt" and not built.

**Why:** Posting is manual today (Meta Business Suite, TikTok Studio) and the cadence after each visit is easy to miss. The rule "nothing is published without Salif's written OK" becomes a button only founders have, and any later edit removes the OK. Roogo publishes to one Page and one Instagram account and the token must be a secret anyway, so a `studio_social_accounts` table would add a migration, a settings screen and a second place to rotate for one row; ids next to the token in env vars keep rotation in one place. Each post is claimed by one conditional update and a stale claim is failed, never re-taken, because re-taking could post twice. A template caption keeps the price and phone number exact, like the Studio's speech rules.

**Ruled out / alternatives:** Meta's own scheduled publishing (`scheduled_publish_time`): it would publish without our final check and split the source of truth. Encrypted tokens in the database: not needed for one account. A third-party scheduler (Buffer, Later): cost and another login, no link to Studio media. TikTok's Content Posting API: unaudited apps can only post privately (`SELF_ONLY`); see the roadmap. Auto-retrying stale claims.

**Status:** Built on branch `feat/studio-publishing-calendar`, not deployed. Migrations 085 and 087 ran on Roogo (recorded 2026-10-17). No call to Meta was made. 2026-10-17: the env names were aligned with main's follower readings, one system user token `META_GRAPH_TOKEN` plus `META_PAGE_ID` and `META_IG_ACCOUNT_ID`; Facebook reads the Page token from it at run time, and the first names stay as fallbacks ([setup](./SYSTEM.md#setting-up-the-meta-connection-salif-once)). Founder approval is checked with the staff level helpers and listed on `/admin/acces`. Layout wireframe awaiting Salif's approval. Open: public holidays in the business-day count, default slot per cadence step.

### Studio template "Présentateur dans le coin" — 2026-10-12

**Decision:** Add a second Studio video template, **Présentateur dans le coin** (`presentateur-coin`), requested by Ablassé on 2026-10-11. The silent walkthrough filmed on site fills the frame. The presenter clip plays in a rounded window in a corner and carries the sound. The Roogo badge, optional music and the same outro come from Visite POV. The presenter clip sets the length: presenter (from 0.3 s), 0.4 s pause, then the 6 s outro. A longer walkthrough is cut where the outro covers it. A shorter one **loops** from its start. The music sits under the presenter from the first second and rises after the last word. The editor offers a template picker, two clip selectors fed by the field-media route, and a layout preview drawn from the same numbers as the render. Visite POV pages stay byte-identical (checked against saved pages before and after the change).

**Why:** The team films walkthroughs and presenter takes on site and wants one finished video without manual editing. We chose a loop over freezing the last frame: a frozen house reads as a broken video, and HyperFrames can only hold a frame with a pre-extracted still, which we cannot make for a clip only HeyGen downloads. Each loop is its own timed `<video>`, so every frame stays seekable.

**Layout defaults, awaiting Ablassé's example video:** bottom-right, 32 % of the frame width, 3:4 portrait, 36 px corners, 6 px white border, soft shadow, 48 px from the side and 300 px from the bottom (clear of captions and the post text on Reels and TikTok), face focus at 50 % 30 %. All of these are constants in `PRESENTER_LAYOUT` (`lib/studio/video-templates.ts`); a top-right window is pushed below the badge. Presenter clips over 3 minutes are refused.

**Ruled out / alternatives:** Freezing the walkthrough's last frame (see above). Taking the presenter's sound from a separate audio file (the clip already carries it). Making the walkthrough set the length (the presenter's speech must never be cut).

**Status:** Built on branch `feat/studio-presenter-corner` (2026-10-12), revived on 2026-10-22 by merging main: the field uploads (`studio_field_media`, `GET /api/admin/studio/media`, `signedFieldMediaUrl`) are now on main, so the temporary stub was dropped and the template uses the real module. No migration. Not deployed, no real render yet. Local HyperFrames snapshots with placeholder clips confirmed the layout, the loop and the outro. Open: Ablassé's example (corner, size, shape), and whether the right-hand buttons on Reels and TikTok cover a bottom-right window.

### Studio videos can be made with music only — 2026-10-11

**Decision:** A full Studio video no longer requires a voice-over: the team picks a music (for example a Roogo song) and the photos set the pace. There is no separate "music only" mode; the voice-over is simply optional and can be unticked. The team sets the music and voice levels with two sliders, kept in each browser, not in the database. With nothing to hear, the create button opens the music drawer; an empty voice lane opens the Voix off tool. The outro accepts an optional second phone number.

**Why:** Salif wants a viral variant of the walkthrough video with a Roogo song and on-screen property facts instead of a voice-over. He preferred letting the team drop the voice-over to adding a mode, and preferred volume controls to a warning when a sung song meets a voice-over. Levels are set each time, as in any editing app, so storing them was not worth a migration.

**Ruled out / alternatives:** A third "Musique seule" mode (one more concept to learn). Blocking or warning on song plus voice-over. Saving levels per project in the database. A silent video with neither voice nor music (still refused).

**Status:** Built and shown to Salif locally on 2026-10-11; PR pending.

### Sales: the team decides from +10%, below +10% needs Salif — 2026-10-17

**Decision:** Every sale is still published automatically at owner price + 30%. The team agrees any price from +10% (inclusive, exact whole FCFA) up to +30% on its own ("L'équipe décide"). Below +10% a price is allowed, no longer refused, but only for the founder or the Directeur (staff level `director`): the Directeur must tick « J'en ai discuté avec Salif ». Going below the owner's own price (the owner rethinks his price after a verbal yes) is also founder or Directeur only, with the second confirmation « Le propriétaire a accepté ce prix (accord verbal) ». Other staff get 403. Every such price is recorded in `sale_price_approvals` (migration 097: property, approver, level, new and previous public price, owner price at the time, markup, confirmations, time) in the same request; if the row cannot be written the price is not changed. The PostHog event `sale_price_founder_approved_below_team_floor` stays, without the owner's price or the markup. +15% is only a display reference ("Repère"), +20% the target ("Objectif"). Payout math and helper fees are unchanged.

Owners never see how Roogo approves prices: owner screens show only "Ce que vous recevez selon le prix de vente final" for +30%, +20%, +15%, +10% and their own price (`ownerPayoutScenarios`), with no Roogo commission per row; "Vous recevez au minimum" is gone. Staff panels show the rule and the approvals.

The rule and the +30% markup apply only to sales (`listing_type = 'vendre'`, `saleLadderApplies`): rentals, daily or monthly, keep their price exactly as set. The 075 columns keep their names: `team_floor_markup_pct` now holds the +15% reference and `hard_floor_markup_pct` the +10% team floor. In `sale_closings`, 097 replaces the +10% hard stop with "below +10% needs `approved_by` and `approved_at` before leaving draft", tying the requirement to the actual price instead of the self-reported `below_team_floor` flag.

**Why:** Salif, 2026-10-17: a hard stop at +10% could lose a real buyer, and an owner sometimes lowers his price after a verbal yes. The Directeur negotiates in the field while Salif is often in another time zone, so he can record the price once he has talked to Salif. Owners only provide their price; the internal approval rule is not their concern.

**Ruled out / alternatives:** Keeping the hard stop (2026-10-12). Founder only below +10% (first 2026-10-17 draft, replaced the same day). Log-only approvals (no audit trail). Dropping the `sale_closings` floor check entirely (would allow an unapproved closing below +10%). Renaming the 075 columns (an executed migration).

**Status:** Built on `feat/sale-listing-ladder` (web PR #74 and mobile PR), not merged, not deployed. Migrations 096 then 097 not run. Supersedes the 2026-10-12 rule.

### Sales: keep 10% + 50/50, publish at the top of the price ladder — 2026-10-11

**Decision:** Keep the v2 commission (10% of the owner's price + 50% of the surplus, migration 050) and stop publishing the owner's own price. A sale listing is published at owner price + 30% (`publishedListingPrice`, on creation and again on mandate signing). Staff may move the public price down to +15%; between +15% and +10% only a founder; below +10% nobody (`checkPublicSalePriceChange` on `PATCH /api/properties/[id]`). (Superseded: refined on 2026-10-12 to staff above +10%, founder only AT +10%, below +10% refused; replaced on 2026-10-17 by the entry above.) Owners cannot change a sale's price through a listing edit. The ladder is snapshotted onto each mandate (075 columns, on v2 mandates) and the offer card carries the listing price and the payout table. Notary and referrer fees come out of Roogo's commission. The owner's price moves to the private `sale_asking_prices` table (migration 084) and staff prefill mandates from it, never from `properties.price`.

**Why:** Salif, 2026-10-11: owners responded well to 10% + 50/50, but publishing the owner's number locked every sale into the lowest profit tier. At the +20% target the owner receives exactly his price, which is the pitch. The owner's price must be private once the public price differs, or negotiation starts at the owner's number.

**Ruled out / alternatives:** The guaranteed-net economics on `feat/sale-v3-guaranteed-price` (seller always nets his price, Roogo keeps the margin), approved 2026-09-27 and never shipped; its ladder, markup and guard are reused here, its closing panel and v3 mandate are not. A lower floor at the owner's price (Salif chose a hard stop at +10%, superseded on 2026-10-17).

**Status:** Partly superseded by the 2026-10-17 entry (who decides the price). Built on `feat/sale-listing-ladder`, not merged, not deployed. Run 096 (renumbered from 084 on 2026-10-17) before deploying. Vault: "Roogo Sell commission with listing ladder".

### Page addresses are French; old ones redirect, except the payment return — 2026-10-11

**Decision:** Rename the 9 English page addresses to French (`/bienvenue`, `/paiements/retour`, and seven admin pages such as `/admin/demandes-de-biens` and `/admin/assistance`). Every old address answers with a permanent redirect in one hop, keeping the query string. The old payment return `/payments/callback` is **not** redirected: it keeps serving the same page directly. `/api/` addresses, `/app`, `/p/[id]`, `/admin`, `/blog`, `/talent`, `/mebo` and `/confidentialite/en` keep their names.

**Why:** Salif wants every address in French. Payments must stay as fast as possible, so a payment started before the change must not take an extra hop on its way back. The mobile app only calls `/api/` and opens listing and terms pages, so it is unaffected (checked on 2026-10-11, including older installed versions; the payment return address is chosen by the server, not the app).

**Ruled out / alternatives:** Redirecting the payment return (one extra round trip for in-flight payments). Renaming `/api/` routes (the mobile app and PawaPay call them). `/admin/appels-a-biens`, which matches the page title, was offered; Salif kept `/admin/demandes-de-biens`.

**Status:** Settled. Full before/after list in [#58](https://github.com/saliftankoano/roogo-web/pull/58). The one-hop fix for old admin addresses is #59.

### Studio videos are re-encoded before storage — 2026-10-11

**Decision:** Re-encode every HeyGen render on the server before saving it (ffmpeg, H.264 CRF 23, 8 Mbps cap, AAC 160k). A file still over 48 MB fails with a clear message.

**Why:** HeyGen has no bitrate setting and rendered a 34 s video of a field at 85 MB. Supabase refuses any upload over 50 MB project-wide, whatever the bucket says (measured: 49 MB accepted, 51 MB refused), so Ablassé's video failed. Re-encoding gave 12.9 MB with no visible difference, and staff download on mobile data.

**Ruled out / alternatives:** Raising the Supabase limit (plan-dependent, and the files would stay heavy to download). HeyGen `draft` quality (lower picture quality, size not guaranteed). 720p renders (visible loss).

**Status:** Settled. Verified on production on 2026-10-11: 1.25 MB → 0.36 MB (Fin seule) and 13.3 MB → 3.7 MB (full video, ready in 95 s). See [how videos are made](./SYSTEM.md#how-does-a-studio-video-get-made-and-stored).

### Studio music: Roogo tracks and generated instrumentals only — 2026-10-11

**Decision:** The Studio music library holds the 7 tracks Roogo uses in its own productions (6 instrumentals and "Roogo vous rapproche"). Staff can generate instrumentals with fal **Lyria 3 Pro** (about $0.08 a track, paid from the voices-and-images budget); generated tracks join the shared library. The music plays from the first frame to the last, low under the voice (0.08), up when nobody speaks (0.32), faded at the end.

**Why:** Salif wants the team to choose or generate music for videos and to hear the song clearly before and after the voice. Lyria 3 Pro led the instrumental ranking for under a tenth of Eleven Music's price; a real test call returned an 86 s instrumental with no vocals.

**Ruled out / alternatives:** The 11 artist songs in the vault (Floby, Fils-Belem, Naza and others) and a Facebook reel clip: no licence was found, and Facebook, Instagram and TikTok detect them and can mute or block posts and ads. Staff can add such songs with the platform's own music picker when posting. Eleven Music (exact length but about 10 times the price). Lyria 2 (30 s maximum).

**Status:** Settled for the library and model. Open: the artist songs join the library only when Salif confirms their rights. See [how music is mixed](./SYSTEM.md#how-does-music-play-in-a-studio-video).

### Build-time assets ship with the app — 2026-10-11

**Decision:** Fonts used by app pages are bundled with the repo (`next/font/local`) instead of fetched from Google Fonts during the build.

**Why:** On 2026-10-11 Google answered a Nunito request with URLs Turbopack could not parse, and the production build failed although the same code had built minutes earlier. A build must not depend on a third party's response format.

**Ruled out / alternatives:** Retrying the build (works only by luck). The Studio outro preview has no Nunito Black file yet, so weight 900 uses ExtraBold in that preview; rendered videos are unaffected.

**Status:** Settled.

### Studio videos are built from listing photos and templates — 2026-10-10

**Decision:** Studio videos are HyperFrames pages built from a template and rendered in the HeyGen cloud: **Visite POV** (the listing's photos as a walkthrough, the voice-over, then the outro) and **Fin seule** (the 6 s outro alone, for videos filmed in person). The outro photo and text are editable, but the price always comes from the listing, in the editor and on the server. Videos have their own monthly budget, separate from voices and images, and every button shows its price.

**Why:** Salif wanted photo-based template videos the team can make without filming, and an ending to add to videos they film themselves. A price typed by hand could be wrong on a published ad. HeyGen costs scale differently from voices and images, so one shared pot would let videos starve the rest.

**Ruled out / alternatives:** Rendering on our own servers (no renderer in our stack). AI video models (banned for the Studio since 2026-09-21). One shared budget.

**Status:** Settled. The outro design is council version D, approved 2026-10-10; the full record is in the Obsidian vault (`08 Decisions/Studio photo videos from templates.md`).

### A Studio project is one property, laid out as script plus result tiles — 2026-10-10

**Decision:** A Studio project belongs to one property; everything made for it (script, voice-overs, visuals, videos) stays with it, and changing the property of a project that already has results opens a new project. The page shows the script and the assistant on the left and compact Voix off, Visuels and Vidéo tiles on the right; a tile opens its tool full size, and a tool switcher and the side panel move between tools.

**Why:** Staff found the chat-centred layout confusing and could not see how to start a voice, visual or video. Results carried over between properties by mistake.

**Ruled out / alternatives:** Chat in the centre with results inside the conversation, and stacked full-width result cards (both tried and rejected by Salif). A full admin redesign (would force re-recording the staff training videos). Dark theme (not Roogo's brand).

**Status:** Settled (council layout A).

### Studio pronunciation: the glossary guides the writer, rules make the speech — 2026-10-10

**Decision:** The team glossary and built-in respellings are sent to the script-writing model, so names are spelled the way the rules expect. The text sent to the voice is still produced by deterministic rules, which now ignore case and accents and accept plurals and hyphen variants. Prices, phone numbers and years are converted only by these rules, and prices are spoken in words ("cinquante millions de francs CFA"). Staff see "Texte envoyé à la voix" before paying.

**Why:** Exact matching missed variants. Letting a model write the spoken text could silently drop a zero from a price or change a phone digit.

**Ruled out / alternatives:** A model writing respelled words into the visible script (staff and captions would read misspellings). A second model pass only for speech (not repeatable, extra cost; kept as a later option if the rules still miss words).

**Status:** Settled. See [pronunciation](./SYSTEM.md#how-does-the-studio-make-the-voice-say-words-correctly).

### Gallery order determines the principal photo — 2026-10-05

**Decision:** Let users reorder photos with drag handles or arrows. The first photo is always the principal photo; persist the complete order and principal flag in one transaction.

**Why:** Salif requested freely arranging the pictures and automatically using the top-left picture as the cover. A separate cover selector would allow the visible order and cover to disagree.

**Ruled out / alternatives:** Client-only sorting would disappear on refresh. Independent per-photo writes could leave a partly saved order. Last-write-wins could overwrite another user's arrangement, so saves carry the order the editor started from and reject stale changes.

**Status:** Settled. Production drag, arrow save and reload verified on an unpublished demonstration listing. Uploads append and deleting the first photo promotes the next; existing mobile cover requests move their selected photo to the front. See [system](./SYSTEM.md#how-is-the-principal-photo-saved), [term](./DOMAIN.md#photo-principale), and [release](./CHANGELOG.md#2026-10-05).

### Principal photos use one atomic selection and one source of truth — 2026-10-05

**Decision:** Initial repair stored the selection only in `property_images.is_primary`; expose a computed `primary_image` in both listing views and change the selection through the server-only `set_property_primary_image` transaction.

**Why:** The reported web alert was caused by a write to nonexistent `properties.primary_image` after the image flags had already committed. Live schema checks confirmed SQL error 42703. Neither listing view exposed the selected image, so refresh could fall back to an unrelated first gallery image. Independent writes also allowed partial failure and competing selections.

**Ruled out / alternatives:** Adding another stored principal-photo field would create competing sources of truth. Removing only the failing write would leave refresh and concurrency broken. Rebuilding the public view from the private view would risk undoing sale-owner redaction; the migration preserves each existing projection, grants and security options.

**Status:** Superseded selection mechanic by the ordered-gallery decision above; the atomic persistence and preserved view-security requirements remain. Regression checks exercise the route's authorization and database persistence, rollback, concurrent selections, duplicate URLs and public-view redaction. Release evidence belongs in the changelog.

See [how selection works](./SYSTEM.md#how-is-the-principal-photo-saved) and [the term](./DOMAIN.md#photo-principale).

### Public listing image loading uses layout sizing, immutable sources and a streaming shell — 2026-09-13

**Decision:** Match Next image-size hints to the rendered public layouts; give new public photo uploads immutable URLs and a 30-day source-cache lifetime; resolve featured listings behind Suspense so the static homepage hero can stream first. Single-photo retries use a content key and database uniqueness to recover one linked photo.

**Why:** Broad width hints requested unnecessarily large variants, short source lifetimes encouraged repeated optimizer work, and waiting for listings delayed the entire homepage. A storage conflict alone cannot distinguish an orphan from an upload in progress. Database uniqueness closes that race; retaining an unlinked shared object lets later attempts recover without deleting a competing request's photo.

**Ruled out / alternatives:** A global cache-floor change would affect unrelated files; overwriting a cached photo URL could serve stale content. A legacy backfill and abandoned-object cleanup were not performed. Local stream-order tests and preview checks do not establish production LCP or cost savings.

**Status:** Settled. [#32](https://github.com/saliftankoano/roogo-web/pull/32) and [#33](https://github.com/saliftankoano/roogo-web/pull/33) merged on 2026-09-13 UTC; [#34](https://github.com/saliftankoano/roogo-web/pull/34) merged at 00:42:44 UTC the same day. All three implementation tickets are complete; production deployment verification remains open. See [image behavior](./SYSTEM.md#how-do-public-listing-photos-load-and-recover), [changelog](./CHANGELOG.md#2026-09-13) and [remaining release gate](./ROADMAP.md#now).

### Executed migration filenames preserve SQL and the source of execution evidence — 2026-09-13

**Decision:** Rename all numbered SQL files 001–073 to end in `_executed.sql`, following Salif's explicit confirmation that all have run on Roogo. Preserve every SQL file byte-for-byte, including historical header comments, and retain the numeric migration version. Update repository references and fixtures to the new filenames.

**Why:** The suffix makes the operator-confirmed execution status visible in the file browser. It supplements the [execution ledger](../supabase/migrations/README.md), which retains independent verification for 070–072 and distinguishes the newer operator report for the remaining versions.

**Ruled out / alternatives:** Renaming files does not execute SQL, rewrite database migration names/history, audit older schemas or confirm execution in another environment. New schema changes require a new version rather than editing or replaying an executed file.

**Status:** Settled on operator confirmation dated 2026-09-13 UTC. See [filename handling](./SYSTEM.md#how-are-executed-migration-filenames-recorded).

### Record executed SQL separately from application release — 2026-09-09

**Decision:** Record only the three explicitly authorized, verified payment migrations in Supabase history and the [execution ledger](../supabase/migrations/README.md). Mark the database prerequisite complete, not the entire payment feature. Keep applied SQL immutable.

**Why:** Roogo already had schema/data but no migration-history table. A blanket push could replay unrelated migrations; fabricating an older baseline would claim evidence we do not have. CLI project access and the production-configured project reference must agree before writes.

**Ruled out / alternatives:** No unrestricted database push, blind history repair, guessed legacy backfill, app deployment or live payment test was included. Initial history-text escaping was corrected separately without re-executing DDL, then compared byte-for-byte. Future history writes should use bound parameters.

**Status:** Settled; executed 070–072 on Roogo. API/client release and the known mobile cold-return fix remain pending in [ROADMAP](./ROADMAP.md#now).

### Consolidate unapplied payment migrations before first rollout — 2026-09-09

**Decision:** With the user's pre-execution confirmation that the payment migrations had never run, replace the eight review-era files with three transactional migrations: 070 notification delivery, 071 property-lock payments, and 072 listing payments. Keep only the final function definitions. Leave unrelated property-request migrations 068/069 unchanged.

**Why:** At consolidation time there was no deployed payment migration history to preserve. Grouping by responsibility removed duplicate numeric versions and prevented operators from installing intermediate, superseded function definitions.

**Ruled out / alternatives:** Do not squash already-applied migrations or change the property-request feature. Do not concatenate eight files with nested transaction boundaries. Retain conservative legacy notification uncertainty guards as a defensive measure, but do not claim older payment workers are deployed.

**Status:** Settled; 070 → 071 → 072 were subsequently executed and verified on Roogo on 2026-09-09. They are now immutable applied migrations. Application deployment/release is still pending. See the [execution ledger](../supabase/migrations/README.md). If any environment actually applied an old payment file, stop and reconcile its migration history separately; these are not upgrade scripts for that environment. See [rollout instructions](./SYSTEM.md#how-are-payment-migrations-installed-and-recorded).

### Listing payment consumption survives property deletion — 2026-09-09

**Decision:** Migration 072 records each deposit's consuming property in a private ledger without a property foreign key. A database trigger consumes the reference atomically with property insertion; deletion or changing the property's payment cannot restore the credit. Retries may recover the still-existing property, not create a replacement. Preserve inserted paid properties on transaction-link outages so retries can repair the link.

**Why:** The live-property unique index alone loses its evidence when a property is deleted, and the existing transaction foreign key becomes null. A consumed package must not become reusable credit.

**Creation recovery refinement (2026-09-09):** Migration 072 snapshots creation-time amenity names and attaches their links in the property insert transaction. An amenity write failure rolls back the property and its consumption; a later transaction-link failure preserves both. All paid creation/retry paths verify both transaction/property links before success. Optional creation announcements run before the link step and do not run again on replay. Existing properties are not backfilled from retry input: it may have changed, or amenities may have been intentionally removed since creation.

**Ruled out / alternatives:** Do not block legitimate property deletion or guess which historically deleted listing consumed a deposit. Backfill surviving property/transaction links; contradictory evidence must stop the migration. Already-deleted records with no surviving link require evidence-based reconciliation, not invented consumption history.

**Status:** Settled for [web PR #29](https://github.com/saliftankoano/roogo-web/pull/29), application release pending. Database migrations 070–072 are executed and verified; do not replay them. See [payment behavior](./SYSTEM.md#how-do-failed-and-uncertain-customer-payments-recover) and [release gates](./ROADMAP.md#now).

### Gateway errors preserve the original deposit for reconciliation — 2026-09-09

See the [payment system reference](./SYSTEM.md#how-do-failed-and-uncertain-customer-payments-recover), [domain terms](./DOMAIN.md#customer-payments), and [release gates](./ROADMAP.md#now).

**Decision:** For initiation, treat HTTP 408 and server/gateway errors as uncertain unless the provider explicitly returns a failed/rejected deposit with a concrete failure code. Empty, HTML, malformed and non-object JSON responses do not authorize failure or a new payment. All direct initiation routes normalize response bodies, and interrupted 3D response reads return the saved deposit ID for polling.

**Status-lookup refinement (2026-09-09):** Only a successful, parsed lookup can establish a deposit outcome. HTTP 404 and other unsuccessful status responses are not PawaPay's documented JSON `NOT_FOUND` result. Leave the saved payment unchanged so a later completion can reconcile it; generic status requests expose upstream HTTP failures as retryable 502 responses, not local record/ownership errors. The 3D status route stays pending on failed lookups or interrupted bodies. A genuine successful `NOT_FOUND` still follows existing reconciliation and hosted-page grace rules. See the [PawaPay status contract](https://docs.pawapay.io/v2/api-reference/deposits/check-deposit-status).

**Why:** The provider may have accepted a payment before an intermediary lost its response. Terminally failing that attempt prevents a later completion callback from reconciling it. The same-deposit reconciliation approach follows [PawaPay's deposit guidance](https://docs.pawapay.io/v2/docs/deposits); treating unstructured gateway failures as uncertain is Roogo's conservative application of that rule.

**Ruled out / alternatives:** Do not infer rejection from HTTP status alone or retry initiation with a new deposit ID. Definitive rejection still uses controlled failure copy and the normal retry flow.

**Status:** Settled for [payment PR #29](https://github.com/saliftankoano/roogo-web/pull/29), not deployed. Controlled 3D route tests accept completion after 408/500/502/503/504 and interrupted response bodies; no live payment was submitted.

### Notification uncertainty never authorizes a second send — 2026-09-08

**Decision:** Reserve an attempt identity, then persist a non-reclaimable sending boundary before contacting SMS or push providers. Retry outcome writes separately. Only explicit rejection reopens delivery; accepted sends, lost replies and exhausted outcome writes do not automatically resend. SMS cooldown includes sending and uncertain attempts. Migration 070 preserves pre-boundary pending deliveries as uncertain rather than guessing whether they already sent.

**Conflict refinement (2026-09-09):** The same boundary and shared attempt-owned outcome writer protect each `payments.property_lock_conflict` recipient. Preference/token lookup errors remain retryable before sending; opt-outs and absent tokens are recorded as skipped. Migration 070 marks legacy pending **and failed** conflict attempts uncertain because the old boolean sender could not distinguish rejection from a lost acknowledgment. If an environment ran older experimental conflict workers, stop and reconcile its migration history before rollout. Unknown/accepted sends cannot be reclaimed after lease expiry; definitive rejection may retry.

**Why:** A lease timeout or failed database write cannot prove the provider rejected a message. Retrying in that situation can send duplicate payment alerts. Attempt ownership also prevents an expired worker from overwriting a newer worker's outcome.

**Ruled out / alternatives:** Automatic retry of all provider errors favors eventual delivery over duplicate prevention. We prioritize no duplicate submission for sensitive payment alerts. A crash between the durable boundary and the network call can therefore leave an unsent alert uncertain; support must reconcile it using provider evidence, not reset it blindly.

**Status:** Settled for [payment PR #29](https://github.com/saliftankoano/roogo-web/pull/29), application release pending. The consolidated database migrations were executed and verified on 2026-09-09; the earlier unapplied status is historical. Provider acknowledgment means accepted for processing, not handset delivery; see [Africa's Talking status guidance](https://help.africastalking.com/en/articles/16150386-messaging-error-codes) and [Expo ticket guidance](https://docs.expo.dev/push-notifications/sending-notifications/).

### Payment recovery preserves historical fulfillment and retries unresolved races — 2026-09-08

**Decision:** Treat completed monthly property payments as immutable fulfillment history. Migration 071 installs the finalizer without a legacy repair branch and without rewriting past rows. A lost callback update is acknowledged only after re-reading the winning state; unresolved transitions return a retryable error, including accountless 3D payments. Normal status reads and lost-update reloads share fulfillment-aware responses, so a completed payment with an unconfirmed reservation remains NEEDS_SUPPORT.

**Recovery refinement (2026-09-08):** The first poll discovering a blocked daily/hotel fulfillment also returns NEEDS_SUPPORT. Stored monthly conflicts re-drive outstanding per-recipient escalation without re-finalizing the reservation. Hosted returns display a terminal support-required state, payment reference and contact action, with no second-payment action or automatic redirect. Polling is serialized and cancelled on navigation so stale responses cannot overwrite that state.

**Direct-screen refinement (2026-09-09):** Direct web and mobile payments use the same paid-but-unfulfilled distinction for initiation and polling. The support state retains the deposit reference, says not to pay again, and offers contact/close actions. Closing and reopening the same modal does not reset that state. Direct polls serialize requests and reject stale responses after cancellation.

**Why:** The property's current status cannot prove whether an old payment was fulfilled. Re-locking a relisted property or flagging an already-reserved property as a conflict changes history. A concurrent pending-to-submitted update is not evidence that a terminal callback was saved.

**Ruled out / alternatives:** Do not automatically backfill fulfillment from present-day availability or silently acknowledge every lost update. Preserve existing explicit conflicts; historical inconsistencies require evidence-based support reconciliation.

**Status:** Settled for [payment PR #29](https://github.com/saliftankoano/roogo-web/pull/29), application release pending. Migration 071 was applied after 070 and verified on 2026-09-09.

### Call editing preserves intent across concurrent staff work — 2026-09-08

**Decision:** Merge the original, local and latest saved call field by field. Adopt unrelated staff updates, require an explicit choice for overlapping edits, and keep unresolved conflicts and drafts through repeated or failed refreshes. Give each editor its own session identity; briefly prevent opening another editor during a save while allowing call browsing.

**Why:** A late save or reload must not erase another draft, reopen a call closed by another operator, or pull the operator back to a previously selected call. Response follow-up drafts also remain independent across sibling saves and filters.

**Ruled out / alternatives:** Blind replacement loses work; last-write-wins can overwrite closure and commission changes. A short editor-switch lock makes save ownership unambiguous without blocking browsing. Compare the full database version, including microseconds.

**Status:** Settled. See [editing behavior](./SYSTEM.md#how-do-staff-edit-calls-without-losing-work) and [release work](./ROADMAP.md#now).

### Deletion preserves commitment history while removing private respondent data — 2026-09-08

**Decision:** Unlink deleted properties and users instead of blocking their deletion or deleting all response history. Anonymize respondent details and queue removed private attachments in the same transaction; retry file removal through the existing storage-cleanup job. Delete listing media only after database deletion succeeds.

**Why:** Existing property and account deletion must continue to work, while saved economic commitments remain explainable. Storage failures must not leave a live listing without its media or misreport a successful database deletion.

**Ruled out / alternatives:** Restrictive foreign keys break deletion; cascading all response data destroys commitment history; removing storage first risks data loss when the database rejects deletion.

**Status:** Settled for ROO-20. Abandoned uploads remain a separate known limitation, not a newly scheduled project. See [retention behavior](./SYSTEM.md#what-survives-property-or-account-deletion).

### Property requests capture explicit agent terms before listing follow-up — 2026-09-08

**Decision:** Staff publish customer needs; agents and owners respond privately once per account and call. Snapshot the agent's acknowledged rate, conditions and sale-price or monthly-rent basis at submission. Staff acceptance confirms those saved terms. Owners acknowledge information and contact consent without earning an agent commission. Linking a listing continues the existing review and publication workflow.

**Why:** Later call edits must not silently change an agent's commitment. A proposal, document declaration, confirmed commitment, published listing and payment are different business events.

**Ruled out / alternatives:** Do not infer agent rates from Roogo's owner success fee, rent-collection fee or referral program. Do not treat acceptance as a payment, signature or ownership verification, or create a second publication workflow.

**Status:** Settled for the draft implementation; release remains pending. See [workflow](./SYSTEM.md#how-do-property-requests-connect-mobile-supply-to-staff-work) and [vocabulary](./DOMAIN.md#property-requests).

### Monthly listing economics separate acquisition from default-on rent collection — 2026-09-01

**Decision:** Roogo's default monthly-listing offer is “0 FCFA today.” Roogo
earns one success fee equal to 50% of the monthly rent snapshotted at publication
only if it brings the renter and collects the first rent. Ongoing rent collection
starts enabled when a monthly agreement becomes active; its 7% fee applies only
to rents actually paid through Roogo. The owner can opt out from the active bail
for future unpaid rents. If the acquisition fee is still pending, that opt-out
does not remove the obligation to pay the first rent through Roogo.
Every monthly property must accept the success-fee terms, furnished or not, and
any displayed referral discount must reduce the stored fee that the wallet later
collects. Direct owner-created agreements and imported offline leases waive the
pending fee because those paths show that Roogo did not source the renter.

**Why:** “Publication gratuite” was technically true only at submission and
could be understood as permanently free. Furnished listings also bypassed the
acceptance gate despite receiving the same deferred charge, while the web
referral summary could display a discounted amount that the backend did not
persist. Separating acquisition economics from collection, while making the
operating default and opt-out explicit, keeps the marketing promise strong
without hiding when Roogo earns money.

**Ruled out / alternatives:** Calling the offer unqualified “free publication”
was rejected because a known contingent fee exists; adding a second consent
modal when the bail starts was rejected because the disclosed operating model is
default-on and the active bail already provides a durable opt-out; silently
making collection permanent was rejected because owners must control future
unpaid rents; trusting the client-provided acceptance or referral total was
rejected in favor of backend enforcement and server-side calculation.

**Status:** Settled in product behavior and copy. The legal terms update remains
subject to qualified Burkina Faso counsel review before it is treated as legal
certification. See [how the no-upfront option works](./SYSTEM.md#how-does-the-no-upfront-monthly-listing-option-earn-revenue).

### Hotels use Roogo as a booking and payment rail, not as a PMS — 2026-08-30

**Decision:** Roogo supports hotel discovery, room-type inventory, request-to-confirm
bookings, Mobile Money payment, front-desk verification, hotel payouts, and
government-event coordination. Hotel identity and permissions live in Supabase
memberships (`admin` or `staff`) while Clerk authenticates the person. A hotel pays
Roogo a 7% commission on completed reservations; the traveler sees the room price,
not an added platform fee. Events may add a negotiated room rate and pledged
inventory, but travelers still book and pay individually.

**Why:** The Department of Arts and Tourism opportunity requires thousands of
travelers to find participating hotels, stay within an allocated per diem, produce
payment evidence, and let coordinators see capacity. Hotels need demand,
reservation, payment, and reconciliation tooling from Roogo; they do not need Roogo
to replace housekeeping, walk-in, POS, channel-manager, or physical-room systems.
Reusing the daily-booking and wallet rails keeps the new market operationally
consistent with the rest of Roogo.

**Ruled out / alternatives:** A full property-management system was rejected as a
different product; instant booking was rejected because hotels must recheck live
availability; Clerk Organizations were rejected because bookings, roles, and
earnings already need one Supabase source of truth; blocked-date inventory was
rejected in favor of room-count availability; a central ministry payer was not
assumed because the agreed model is individual traveler payment.

**Status:** Settled and shipped across mobile
[PRs #11–#14](https://github.com/saliftankoano/roogo/pulls?q=is%3Apr+is%3Amerged+hotel)
and backend [PRs #19–#22](https://github.com/saliftankoano/roogo-web/pulls?q=is%3Apr+is%3Amerged+hotel).
See [how the hotel program works](./SYSTEM.md#how-does-the-roogo-hotel-program-work).

### Listing intent stays separate and controls sale/rental behavior — 2026-08-29

**Decision:** `listing_type` is the authoritative source for rental versus sale
intent everywhere on the web. The admin listings page exposes that intent with a
dedicated `Type d'annonce` filter. Expanded listing surfaces use it to choose
sale or rental price language and to suppress rental-only conditions and actions
for sales. Property shape (`maison`, `villa`, `terrain`, and similar values) and
audience category (`Residential` or `Business`) remain independent dimensions.
The admin API emits category from `property_type`, and expandable filter panels
expose dropdown overlays only after their height animation completes.

**Why:** Rental/sale intent disappeared when the page treated the remaining
property-type dropdown as if it covered every classification. At the same time,
the client overwrote every category as residential and an animated
`overflow-hidden` wrapper clipped otherwise-functional dropdown menus. A second
failure treated every non-daily listing as monthly, so a sale detail showed
`Prix du loyer`, `FCFA / mois`, caution, and advance rent even though its card
correctly said `À vendre`. Keeping intent explicit makes filters and pricing
predictable and keeps residual rental-shaped fields from changing sale meaning.

**Ruled out / alternatives:** Inferring rental versus sale from price suffixes or
`period` was rejected because display copy and legacy rental defaults are not
source data; clearing every residual rental field was not treated as the display
fix because old sale rows must still render safely; folding sale/rental into
property type was rejected because a villa can be either; raising dropdown
`z-index` alone was rejected because descendants cannot escape a clipping
ancestor.

**Status:** Settled and shipped in
[PR #16](https://github.com/saliftankoano/roogo-web/pull/16), with sale-detail
pricing enforcement verified on 2026-08-29. See
[how listing intent composes](./SYSTEM.md#how-do-listing-intent-and-admin-filters-compose).

### Mebo is a host-aware Roogo surface with gated advertiser onboarding — 2026-08-29

**Decision:** Roogo Mebo shares the Roogo Web deployment, accounts, and backend,
but host detection gives it its own shell, metadata, navigation, and onboarding
context. Production Mebo authentication uses Clerk satellite configuration.
Advertiser profile and proof APIs remain behind
`ADVERTISING_ONBOARDING_ENABLED`, with staff and founders allowed through for
controlled testing.

**Why:** Mebo needs a distinct advertising-marketplace identity without
duplicating authentication, deployment, or user records. A feature gate lets the
team validate business profiles, private evidence storage, and lifecycle rules
before exposing unfinished onboarding broadly.

**Ruled out / alternatives:** A separate application and account system was
rejected because it would duplicate identity and platform infrastructure;
showing the immobilier shell on the Mebo host was rejected because it confuses
the product promise; unrestricted public onboarding was rejected until the
operational review path is ready; direct staff writes to advertiser tables were
removed in favor of the same guarded APIs.

**Status:** Settled. The Mebo landing surface, host routing, profile/proof APIs,
and staff/founder test access shipped in
[PR #15](https://github.com/saliftankoano/roogo-web/pull/15); broad advertiser
onboarding remains controlled by the feature flag. See
[how Mebo shares the platform](./SYSTEM.md#how-does-mebo-share-roogo-web-without-becoming-the-immobilier-site).

### Staff may bootstrap a missing ownership dossier only for the real seller's sale — 2026-08-29

**Decision:** On an owner-linked sale whose ownership status is `unsubmitted` or
`rejected`, staff and founders may create or reuse one pending ownership dossier
for that property and seller, then add private evidence to it. The dossier cannot
be approved while empty, and creating it does not add files to the public listing
gallery or make the staff member the owner.

**Why:** Sellers such as older or offline customers may hand documents directly
to Roogo without ever completing the mobile submission step. Requiring a
seller-created dossier left staff with nowhere safe to put legitimate evidence;
bootstrapping the same canonical review object preserves the ownership chain and
one auditable decision.

**Ruled out / alternatives:** Uploading the document as a listing image was
rejected because ownership evidence is private; assigning the sale to the staff
member was rejected because operational help is not ownership; approving an
empty placeholder dossier was rejected because a status alone is not evidence.

**Status:** Settled and shipped in
[PR #14](https://github.com/saliftankoano/roogo-web/pull/14). This extends the
earlier staff-upload decision below; see
[how staff adds ownership evidence](./SYSTEM.md#how-does-staff-add-ownership-evidence-to-a-review).

### Motion explains state changes instead of decorating the interface — 2026-08-29

**Decision:** Roogo uses one restrained motion grammar across public, account,
onboarding, and staff pages: a short route fade, a continuous active-navigation
indicator, small press feedback, and limited evidence-forming motion. Navigation
bars remain spatially stable, ambient loops stay exceptional, and both Framer
Motion and CSS animations honor the user's reduced-motion preference.

**Why:** Competing springs, hover lifts, blur-and-zoom entrances, disappearing
navigation, and repeated ambient loops made the interface feel less predictable.
Stable landmarks and a shared timing curve make state changes easier to follow
without slowing down frequent staff work.

**Ruled out / alternatives:** Page-specific animation passes were rejected
because they would drift; GSAP was not added because the existing Framer Motion
stack already covers route, layout, and interaction feedback; removing all
motion was rejected because navigation and state changes still benefit from a
brief orientation signal.

**Status:** Settled and shipped in
[PR #15](https://github.com/saliftankoano/roogo-web/pull/15). The follow-up audit
also covered discovery, property detail, account,
careers, contact, onboarding, payment, and 3D-visit surfaces. See [how the motion
system works](./SYSTEM.md#how-does-motion-work-across-roogo-web). A second exhaustive
pass included all staff routes, blog/tutorial/legal/auth routes through the root
provider, Mebo, Tailwind transform utilities, validation motion, and shared UI.
The baseline is now executable through `npm run motion:audit` and runs before every
production build, preventing future routes or components from silently drifting.

### Tutorials live in the public Blog, not behind onboarding — 2026-08-28

**Decision:** Roogo's educational guides use canonical `/blog/<slug>` URLs, with
Tutoriels as the first Blog category. Articles, category pages, videos, and
structured data come from shared content records; legacy `/tutoriels` URLs
redirect permanently. Blog routes remain public and bypass profile-completion and
acquisition-source gates.

**Why:** Owners need help before and during signup and listing creation. Hiding
instructions behind the workflow they explain defeats that purpose, while a
single Blog structure can grow beyond tutorials without creating competing
content systems or duplicate SEO pages.

**Ruled out / alternatives:** Keeping a standalone tutorial microsite was
rejected because it fragments discovery and metadata; duplicating article
implementations under both URL families was rejected because content and
analytics would drift; requiring completed onboarding was rejected because
prospective and blocked users are a primary audience for help.

**Status:** Settled and shipped in
[PR #13](https://github.com/saliftankoano/roogo-web/pull/13).

### Staff-added ownership evidence stays on the pending seller submission — 2026-08-19

**Decision:** Staff and founders can append PDF or image evidence to an existing
pending ownership submission. Images are normalized before upload, every file
stays in the private `ownership-documents` bucket, and staff-added entries carry
their source and uploader metadata in the submission's document array. Reviewed
submissions remain immutable through this flow.

**Why:** Owners frequently hand documents to the Roogo team outside the app, but
the review screen previously only displayed files the owner uploaded. Keeping
staff additions on the same pending submission preserves one decision record and
lets reviewers compare all evidence before approving or rejecting the listing.

**Ruled out / alternatives:** A second staff-only submission was rejected because
it would split one ownership decision across competing records; the public
listing-photo bucket was rejected because ownership evidence is private; arbitrary
office-file uploads were rejected in favor of the formats reviewers can reliably
open and inspect: PDF, JPEG, PNG, and WebP.

**Status:** Settled and shipped 2026-08-19. See
[how the review upload works](./SYSTEM.md#how-does-staff-add-ownership-evidence-to-a-review).

### Hard-deleted listings are recreated selectively, never recovered by rolling production backward — 2026-08-11

**Decision:** When a deleted listing predates every retained backup, recreate
only that listing as private and pending under the verified owner. Staff must
review the recovered facts, upload the original photos again, and then resume
the normal workflow. Never restore the whole production database merely to
recover one property.

**Why:** Roogo's hard-delete path cascades through property records and queues
its `listing/{propertyId}` Storage prefix for deletion. Supabase's seven-day
scheduled backups cannot recover a row deleted before their retention window,
Point-in-Time Recovery was not enabled, and database backups do not contain
deleted Storage objects. A full rollback would also discard every legitimate
change made after the chosen snapshot.

**Ruled out / alternatives:** Restoring the oldest available production backup
was rejected because the listing was already absent from it; reusing another
property's surviving photos was rejected because Storage ownership is
property-specific; publishing the reconstruction immediately was rejected
because staff must confirm the recovered data and photos first.

**Status:** Settled. The Rimkieta monthly rental was recreated in production as
`en_attente` under its verified owner on 2026-08-11. See
[how deleted-listing recovery works](./SYSTEM.md#how-do-we-recover-a-hard-deleted-property-listing).

### Offline leases become audited Roogo relationships, not retroactive platform payments — 2026-08-07

**Decision:** Staff and founders may import an already-signed monthly lease
between an existing owner, property, and renter. The import creates a real
active agreement, locks the listing, records the signed document and covered
months, and generates future schedules. Money collected before the import is
labelled `offline_import` and never creates a PawaPay transaction, owner earning,
withdrawable balance, or Roogo-issued payment receipt.

**Why:** Owners and renters already transact offline but still need Roogo for
future rent tracking and payments. Representing the relationship as a normal
active agreement lets both accounts continue inside the product, while a
separate immutable audit record preserves the financial truth about what Roogo
did and did not process.

**Ruled out / alternatives:** A global owner-to-renter link was rejected because
tenancy is property-specific; marking old cash as an ordinary Roogo payment was
rejected because it would corrupt payout balances and receipts; owner
self-service linking was excluded from v1 because staff must verify the signed
lease and financial history.

**Status:** Settled and shipped 2026-08-07 in commit `0bce88f`. See
[how offline lease imports work](./SYSTEM.md#how-does-an-existing-offline-lease-enter-roogo).

### Staff navigation groups work by task instead of exposing every destination — 2026-08-06

**Decision:** Staff and founders keep `Annonces` as the primary direct action,
while related destinations are grouped under `Messages`, `Opérations`,
`Développement`, and `Pilotage`. Founder-only finance and settings remain
permission-gated inside `Pilotage`.

**Why:** The flat navigation exposed too many equally weighted choices and made
routine property work harder to scan. Task-oriented groups preserve access
without presenting the entire back office as one long menu.

**Ruled out / alternatives:** Removing low-frequency destinations entirely was
rejected because staff still needs them; role-specific duplicate navigation
implementations were rejected because they would drift.

**Status:** Settled and shipped in PR #8.

### Direct sale intake is provisional contact data, not provisional ownership — 2026-08-06

**Decision:** Staff may prepare a sale for an owner who has no Roogo account by
recording private contact details in a one-to-one `sale_intakes` record and
leaving `properties.agent_id` empty. A staff member must later select an actual
owner or agent account; one atomic operation links the listing and creates the
seller conversation. Until then, documents, mandates, and publication remain
blocked. Every public sale presents Roogo as the contact and omits seller
identity, regardless of who originally created it.

**Why:** Some owners contact Roogo directly and cannot complete the digital
listing flow themselves. Staff needs to prepare their property without
misrepresenting Ablassé or another staff member as its owner. Manual,
single-use linking preserves a clear chain of ownership and the existing signed
mandate protection.

**Ruled out / alternatives:** Fake owner accounts and temporary staff ownership
were rejected because they corrupt authorship and mandate history; automatic
phone-number matching was rejected because a match is not proof of ownership;
reassignment after linking was excluded from v1 because it could move an active
dossier or mandate to the wrong account.

**Status:** Settled and shipped in PR #7. See
[how direct sale intake works](./SYSTEM.md#how-does-a-direct-sale-intake-become-an-owner-linked-listing).

### City stays an id in the DB; labels applied at display/slug level — 2026-07-23

**Decision:** `properties.city` keeps storing the picker id (`"ouaga"`) that both
apps filter on; translation to "Ouagadougou" happens only in `getCityLabel`
(slugs, meta descriptions, location strings). Quartier free text is normalized
at write time (whitespace, ALL-CAPS to title case) but never reshaped further.
Slugs were regenerated ONCE (migration 057) to absorb these fixes while they
were hours old and unindexed; the immutability rule from the entry below holds
from now on.

**Why:** Rewriting city values in the DB would break every filter and form
default keyed on the id across web and mobile. Mapping at the edge fixes the
user-visible problem with zero migration risk.

**Ruled out:** storing display names in a new column (duplication that will
drift); constraining quartier to a picker (the free field is how owners express
real micro-locations like "Karpala quatre yaar").

**Status:** Settled.

### Property URLs are ID-free SEO slugs, immutable after creation — 2026-07-23

**Decision:** Public property pages move from `/proprietes/<uuid>` to a stored
descriptive slug (`/proprietes/villa-3-chambres-a-louer-ouaga-2000-ouagadougou`),
column `properties.slug` (migration 056), generated once at listing creation and
never regenerated. Legacy uuid URLs permanently redirect (308) to the slug URL,
so nothing shared or indexed before the change breaks. Meta descriptions are now
composed from real listing data (type, chambres, quartier, prix, owner text)
instead of the generic display description.

**Why:** Listing pages are our highest-intent SEO surface; random uuids waste
the URL signal for queries like "villa à louer Ouaga 2000". Immutability keeps
every shared link alive even if the owner later edits quartier or type — the
uuid stays the internal key, the slug is only an address.

**Ruled out:** (a) Zillow-style slug + visible id in the URL (works without a DB
column, but Salif wanted fully clean URLs); (b) regenerating slugs on edit with
a redirect-history table (permanence complexity for marginal freshness).

**Status:** Settled. Would reopen only if slug collisions or renamed quartiers
become a real problem at scale.

### Roogo Sell economics v2: base commission + 50/50 surplus split — 2026-07-09

**Decision (direction agreed, details open):** Replace the pure two-price-spread
model with a transparent commission model, inspired by how démarcheurs already
work in Ouagadougou (the "reçu" settlement ritual):

- The listing keeps the SELLER'S desired price `D` ("on maintient le prix
  désiré par le vendeur").
- Roogo's commission has two parts: a base percentage of `D` (10% in the field
  anecdote; final rate TBD), plus 50% of any surplus when the final sale price
  `P` exceeds `D`.
- Seller nets `D × (1 − base%) + (P − D) / 2`. Worked example from the team
  discussion: parcelle desired at 3M, sold at 10M with a 10% base → Roogo gets
  300k + 3.5M = 3.8M; the seller walks away with 6.2M instead of 3M.
- The same structure applies to individual owners AND real-estate agencies.
- The commission must be made explicit to sellers up front ("what we want to
  make clear is that we'll be taking a percentage of the sale").

**Why:** The spread model hides Roogo's take and gives the seller zero upside,
which reads as the exact trick informal middlemen pull (sell at 10M, hand the
owner his 3M, pocket 7M silently). Splitting the upside 50/50 aligns
incentives: the seller WANTS Roogo to negotiate hard, and the disclosed base
percentage buys trust. It also matches the settlement culture buyers/sellers
already know (receipts on the table, split the surplus, everyone shakes hands).

**Ruled out / alternatives:**

- _Pure spread (status quo, migrations 039–043)_ — rejected by the team as
  "pas rentable / ça nous arrange pas" and opaque to sellers.
- _Keeping 100% of the surplus_ — that's the démarcheur move the model
  deliberately breaks with.

**Status:** Settled 2026-07-09, shipped as migration 050 + full-stack v2. The six
open points were resolved: (1) base % fixed at 10% but modular — a founder-editable
platform setting on `listing_config` (like the rent commission), read live by web
and mobile, snapshotted per mandate at send time; (2) staff/founders list at
whatever price they establish and adjust it freely; everything above the desired
price is surplus, and the seller is never shown or notified of the listing price;
(3) the notary works from the owner's desired amount for now, stored as a
switchable setting `sale_notary_price_basis` (`desired`|`list`); (4) no minimum
fee (the adjustable 10% suffices); (5) pre-050 signed mandates are test data,
ignored beyond non-crashing legacy card rendering; (6) disclosure appears BOTH in
the "Vendre avec Roogo" step before listing and itemized on the mandate card the
owner signs (percentage plus concrete FCFA amounts). How it works:
[SYSTEM](./SYSTEM.md#how-does-roogo-sell-the-broker-model-work). Settlement
tooling (recording the real sale price and computing the final split) is the next
block; `sale_notary_price_basis` is stored now and consumed then.

---

### Update delivery policy: OTA for JS, native builds when needed — 2026-07-09

**Decision:** JS-and-assets-only changes ship via OTA (`eas update`, production
channel) without touching any version field. Native changes (modules, plugins,
permissions, SDK) ship as store builds following
`roogo/docs/PRODUCTION_BUILD_CHECKLIST.md`, bumping `version` and
`runtimeVersion` together. Because a runtime bump cuts old binaries off from
all future OTAs silently, the app now checks our own `/api/app-version`
endpoint and shows an update banner; the endpoint is bumped only once a
release is actually live in each store (checklist step 9), never at
submission.

**Why:** Two field reports in one day exposed the gap: updates were said to
eject sessions (telemetry now measures it: `app_updated` with
`session_survived`), and Salif saw iOS never announce an available update.
Store auto-update is unreliable and OTA by definition cannot reach a binary on
an older runtime, so without our own prompt a runtime bump quietly freezes
part of the user base on the old version forever.

**Ruled out / alternatives:**

- _Querying the stores directly from the app_ (iTunes lookup / Play scraping)
  — rejected: no reliable Play API, and store propagation lags would prompt
  users toward pages still serving the old binary. Our endpoint is bumped by a
  human when the release is confirmed live.
- _Bumping runtimeVersion on every release regardless_ — rejected: it would
  needlessly cut OTA reach; JS-only releases keep the runtime.

**Status:** Settled. Note: the banner and telemetry were committed after the
1.17.0 binaries were built, so they reach 1.17.0 users via the first OTA
published to the 1.17.0 runtime once the store release is live.

---

### Sale chat surfaces anchor on the property, not people — 2026-07-09

**Decision:** Every sale conversation is visually identified by the property's
cover photo (marketplace-app pattern): inbox rows, the thread header, and the
admin console rows. The cover is resolved exactly like the public feed does
(`property_images` row with `is_primary`, else the first photo, public
`listing`-bucket URL), collapsed server-side into a single `property.cover_url`
on both conversation payloads. When a property has no photos, the fallback is a
neutral house-icon placeholder — never a user avatar and never the Roogo logo.
The Roogo team identity stays where it means something: on the in-thread
message bubbles.

**Why:** Roogo Sell threads are per-property, so two conversations with the
same counterpart about different properties looked identical in the inbox. The
property is the real subject of the thread; a face (or our logo) answers "who"
when the user is asking "which one". A wrong identity is worse than a
placeholder, hence the hard no-avatar-fallback rule.

**Ruled out / alternatives:**

- _Falling back to the other party's avatar_ — rejected; it re-introduces the
  ambiguity the change removes and leaks person-identity into a
  brand-mediated chat.
- _Keeping the Roogo logo in the thread header_ — rejected; the header names
  the subject (the property), bubbles carry the team identity.
- _Resolving covers client-side_ — rejected; the join + collapse lives once in
  the API (`withPropertyCover`), so mobile and admin cannot drift.

**Status:** Settled. Shipped 2026-07-09 across mobile inbox, mobile thread
header, and /admin/sale-chat.

---

### Sale chat documents ride the attachment pipe, allowlisted — 2026-07-09

**Decision:** Documents (PDF, doc/docx, xls/xlsx, ppt/pptx, txt, csv) are
ordinary `text` sale messages with one attachment, reusing the exact signed-URL
transport images and voice notes use. The mime allowlist is enforced
server-side when the signed upload URL is created (an unlisted type never gets
a URL), the client caps size at 20 MB (documents are not compressed, unlike
images), and the original filename is stored in a new
`sale_message_attachments.file_name` column (migration 048) so bubbles show
"Titre foncier.pdf" instead of a UUID.

**Why:** Land titles, plans, mandates and receipts already circulate as PDFs
and office files in Burkina deals; forcing photos of documents loses fidelity.
Reusing the attachment pipe means no new bucket, no new message type, and old
clients simply ignore the new field. Server-side allowlisting matters because
a signed URL would otherwise accept any bytes (APK/executable risk in a chat
users trust).

**Ruled out / alternatives:**

- _A new `document` message_type_ — rejected; `mime_type` on the attachment
  already discriminates rendering, and migration 047's CHECK list stays small.
- _Accepting arbitrary file types_ — rejected (malware surface, unopenable
  files on low-end Androids).
- _Compressing/converting documents server-side_ — rejected; unlike photos,
  document bytes are the artifact. The 20 MB cap bounds the data cost instead.

**Status:** Settled. Shipped 2026-07-09; requires migration 048 (filenames are
display-only until it runs, sending works regardless).

---

### Sale chat speaks as one Roogo + voice notes planned — 2026-07-09

**Decision:** In seller-facing chat, the team is a single brand identity: Roogo
logo avatar, "Équipe Roogo" label, no individual staff names. Internally (staff
mobile view + admin console) every message shows exactly who on the team wrote
it. The name gating happens server-side: the API only includes `sender_name`
when the requester resolves to staff/founder, so an owner's payload never
carries it. Any staff member can join and reply to any conversation (no
assignment lock). The thread gets a WhatsApp-style wallpaper (faint real-estate
doodles on brand sand).

**Why:** Owners should feel they're talking to Roogo, not to a rotating cast of
individuals; that keeps trust in the brand and lets any teammate pick up any
thread without the owner noticing a handoff. Internally, accountability needs
the opposite: per-message attribution.

**Ruled out / alternatives:**

- _Client-side hiding of names_ — rejected; privacy must survive a curious
  client, so the field is never emitted to owners.
- _Per-staff avatars for owners_ — rejected; individual identities invite
  side-channel contact and make handoffs visible.

**Status:** Fully shipped 2026-07-09: identity, wallpaper, voice notes (record,
mandatory playback preview, AAC mono 32 kbps, 2-minute cap, `message_type:
'voice'` via migration 047), and the always-dark chat surface. Voice rationale:
a large share of Burkinabè owners can't comfortably read or write; WhatsApp has
already trained the gesture, and a 60-second note at that bitrate is smaller
than one listing photo. Dark rationale: on a near-black surface the wallpaper's
contrast is structural (bubbles are the only bright objects), which is why
WhatsApp's doodle pattern works; tuning a light pattern against light bubbles
kept failing. The chat is always dark regardless of system theme: it is a
distinct place, and one theme means one set of legibility guarantees.

---

### Conditional listing form for sales & bare land — 2026-07-08

**Decision:** The listing wizard adapts to what's being listed. Sales (vendre) hide
all tenant-relationship sections (refundable deposit, move-in "Total à l'entrée"
math, interdictions, house rules) and show only physical-asset amenities (jardin,
piscine, solaires, securite — wifi and meuble read as rental perks). Bare land
(terrain, whether for rent or sale) drops the bedroom/bathroom/vehicle counters
entirely — 0 is now legal end-to-end (backend stores null) — and superficie
becomes required, since m² is the headline fact of a land deal.

**Why:** The old form was rental-shaped for everything: a land sale literally could
not be submitted honestly (bedrooms/bathrooms were forced ≥ 1 in the UI, the mobile
schema, AND the server schema), and sales showed nonsense like a move-in total
computed from the asking price. Real seller feedback surfaced both.

**Ruled out / alternatives:**

- _Conditioning the counters on listing_type instead of property type_ — rejected;
  a terrain rental has the same problem. A follow-up review (2026-07-08) generalized
  the terrain `if` into a per-type capability map (`LISTING_TYPE_CAPABILITIES`):
  `commercial` premises are also rooms-exempt (a shop has no bedrooms) but keep the
  vehicles counter (parking matters) and don't require superficie.
- _Clearing stale rental values on type-switch_ — rejected in favor of stripping
  them at payload build, which also survives restored drafts.
- _One schema-level superRefine_ — not possible as-is: both repos `pick()`/`omit()`
  the base schema, so the rule lives in a shared plain function
  (`requireListingFieldsByType`) mirrored mobile/web with identical messages.

**Status:** Settled. The API also force-empties interdictions/house rules on sales
so pre-update app builds can't write tenant rules onto sale listings.

---

### Support console goes mobile + read receipts — 2026-07-06

**Decision:** Staff/founders answer support chats from a **Support** segment inside the
mobile Messages tab (alongside **Ventes**), not a separate screen. Added read receipts
(✓/✓✓ "Lu") to **both** support and sale chat. No DB migration — reused the existing
`read_at` column and `unread_for_*` counters.

**Why:** The founder had a real user waiting and could only reply from the website —
there was no mobile interface listing conversations. The Messages tab is where a founder
already looks for conversations, so a segment there is the most discoverable home.
Read receipts were nearly free because sale chat already stamped `read_at`; sharing the
indicator across both surfaces keeps them consistent.

**Ruled out / alternatives:**

- _Separate "Support client" screen off the Profile menu_ — less discoverable; the
  Messages tab is the natural conversation hub.
- _New API routes for the mobile console_ — unnecessary. The root cause of "can't reply
  on mobile" was that the existing `/api/support/admin/*` routes weren't in middleware
  `isPublicRoute`, so mobile Bearer calls were rejected. One middleware line fixed it
  (routes still gate on `isStaffLikeUserType` in-handler). See
  [how](./SYSTEM.md#how-is-the-mobile-app-authorized-to-hit-our-api-and-supabase).
- _Per-screen Supabase token registration_ — a code review caught that each chat hook
  registered the one process-global Supabase token getter and nulled it on unmount, so
  closing one chat screen de-authenticated any other still-mounted one. Moved to a single
  registration at app root.

**Status:** Settled (shipped in app 1.16.0/61). Open follow-up: confirm the live "Lu"
flip actually arrives over Realtime; if it only updates on refocus, `sale_messages` /
`support_messages` need `REPLICA IDENTITY FULL`.

---

### Visites 3D move under the Roogo brand — 2026-07-06

**Decision:** The 3D virtual-tour scanning service (marketing page + self-serve
booking + PawaPay payment + SMS) moved from the Kazedra site to `/visites-3d` here.
Kazedra is now purely a software-development/consulting brand and 308-redirects its
old `/visites-3d` URL to us. Pricing simplified to a **single 15 000 FCFA / pièce**
rate — the old dual pricing (10 000 standalone / 7 500 "with Roogo", 25% off) is
retired along with the `with_roogo` column.

**Why:** 3D visits for homes and businesses are squarely part of Roogo's real-estate
mission; keeping them on the agency site split the brand story. The "discount if you
list on Roogo" framing also made no sense once Roogo itself is the seller. Both
sites already shared one Supabase project, so the `bookings` table and its data were
already in our database — the migration was code + branding, not data.

**Ruled out / alternatives:**

- _Marketing page only (booking via WhatsApp)_ — rejected; the self-serve flow
  already worked and was worth keeping end-to-end.
- _Separate PawaPay webhook endpoint_ — rejected; deposit IDs are UUIDs with unique
  indexes in both `transactions` and `bookings`, so the existing
  `/api/pawapay/callback` can route safely by lookup fallback (`lib/visit3d-callback.ts`).
- _Keeping two price tiers as a listing incentive_ — rejected in favor of one simple
  number.

**Status:** Shipped. Ops follow-ups: apply migration `045` (drops `with_roogo`),
point the PawaPay dashboard webhook at `roogobf.com`, then strip the
Supabase/PawaPay/AT env vars from kazedra's Vercel. SMS (`AT_*`/`TEAM_PHONE` in
Vercel) is deliberately skipped for now — the integration isn't in use; bookings
work without it and failures are logged, not thrown. See [visites-3d.md](./visites-3d.md).

---

### Identity (KYC) becomes optional — 2026-07-06

**Decision:** Owner/agent identity verification (photo of national ID, recto/verso)
is no longer a gate on posting a listing. It's now an optional recommendation,
surfaced as a dismissible nudge in the add-property wizard, and rewarded with the
"identité vérifiée" trust badge. Applies to **both** rentals and sales.

**Why:** Owners in Burkina Faso were reluctant to post because handing over their ID
upfront — before even seeing the listing form — reads as a risk given how much
fraud ("arnaque") there's been locally. The hard gate was killing conversion (team
feedback from Cosmos). The real safety nets don't depend on upfront KYC: staff
moderate every listing before it goes live (`en_attente` → `en_ligne`), and sales
keep their own stronger gates.

**Ruled out / alternatives:**

- _Relaxing it for sales only_ — rejected; the reluctance applies to all owners, and
  the gate wasn't branched by listing type anyway.
- _Removing verification entirely_ — rejected; verified owners still earn the trust
  badge, so the flow stays as a voluntary path (also reachable from the profile
  screen).
- _Also relaxing the sale ownership/mandate gates_ — rejected; those protect buyers
  and are core to the broker model (see below). Identity ≠ ownership.

**Status:** Settled. Would reopen if fraud from unverified posters becomes a problem
that staff moderation can't absorb.

---

### Roogo Sell = broker model, not marketplace — 2026-07-06

**Decision:** Roogo's property-selling feature is a broker/mandate/consignment
model, not a buyer↔seller marketplace. Roogo is the only counterparty in every
conversation: sellers talk only to Roogo, buyers talk only to Roogo, each in a
per-property thread. The seller names a **net price** they want; Roogo sets a higher
**public sale price** and keeps the spread. An in-app **signed mandate** locks the
prices + an exclusivity period before Roogo publishes. Visits and a final **notary
meeting at the Roogo office** are Roogo-run; background checks, signing, and payment
happen offline at the office.

**Why:** Operating direct buyer↔seller communication proved too hard to manage.
Making Roogo the principal intermediary on both sides is controllable and matches how
these transactions actually close locally (in person, at a notary, with cash-scale
amounts where online payment is too costly).

**Ruled out / alternatives:**

- _10% commission_ — replaced by the two-price spread; simpler to communicate and
  aligns Roogo's incentive with getting a good sale price.
- _Buyer↔seller chat with a consent gate_ — removed entirely; there's no stranger to
  warn about when Roogo is the only counterparty.
- _Online payment_ — rejected at these amounts; too costly. Payment is offline at the
  office.

**Status:** Settled (v1 shipped). Open thread: whether staff need a dedicated agenda
screen for upcoming visits/notary meetings (currently chat cards + notifications
only). See [how it works](./SYSTEM.md#how-does-roogo-sell-the-broker-model-work).
