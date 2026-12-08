# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

AniMatch ("animatchaura") is an Expo SDK 58 / React Native 0.88 (React 19.3) app using expo-router and TypeScript (strict), with Supabase as the backend. Users take a 15-question trait quiz (quiz v2) that matches them to one of 15 "Animal Auras", invite other users, and see how compatible they are for a chosen relationship type (Lover / Business Partner / Family), scored from both people's traits (compatibility v2).

## Commands

- **Run the app:** `npx expo start --offline`
- **iOS simulator:** Device Hub (Xcode 27), with Expo Go for SDK 58 installed manually on it. Don't expect `expo start --ios` to install or upgrade Expo Go for you.
- **Tests:** `npm test` (jest-expo, runs in `--watchAll` mode). Run once without watching: `npx jest --watchAll=false`, or one file: `npx jest lib/__tests__/quizV2Scoring-test.ts`. Unit tests live in `lib/__tests__/`. The template `ThemedText` snapshot test already fails on `develop` (the renderer returns `null`), and Jest 30 rewrites the `.snap` header when it runs; don't commit that file by accident.
- **Lint:** `npm run lint` (`expo lint`). The repo has no ESLint config, so the first run creates `eslint.config.js`; don't commit it unless that's the task.
- **Type-check:** `npx tsc --noEmit`. Two errors already exist on `develop` (`components/ExternalLink.tsx` href type, `lib/supabase/index.ts` client options); anything else is new.

## Environment

- `.env` needs `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. `lib/supabase/index.ts` throws at import time if either one is missing.
- **Never commit `.env`.** Don't stage it, even if `git add -A` or `git status` shows it.

## Web hosting (Firebase)

- Firebase project `animatch-df5b1` (`.firebaserc`). `firebase.json` serves `dist/` with `cleanUrls: true` and `trailingSlash: false`, so `/compatibility` serves `dist/compatibility.html` (expo-router's static output writes each route both under its group, e.g. `(tabs)/compatibility.html`, and flattened at the root).
- `npm run export:web` runs `expo export --platform web --clear` and copies `dist/+not-found.html` to `dist/404.html`, which Firebase serves for unknown paths. There's no SPA rewrite to `index.html`, so a new dynamic route (`[id].tsx`) would need a `rewrites` entry. That's why invite links use the static route `/invite?t=<token>` (`app/invite.tsx` → `dist/invite.html`): no rewrite needed.
- `npm run deploy:web` = export + `npx firebase-tools deploy --only hosting` (no global install). Needs a one-time `npx firebase-tools login`. The `EXPO_PUBLIC_*` values from `.env` are baked into the web bundle at export time.
- `.firebase/` (deploy cache) is gitignored.

## Security (Supabase project settings)

- `supabase/migrations/20261121090000_security_hardening.sql` pins `search_path = public` on `handle_new_user()`, `mark_notification_read()`, `create_compatibility_results(integer)` and `update_user_compatibility_results(uuid, integer)`, and revokes execute from `public` / `anon` / `authenticated` on the trigger functions (`handle_new_user`, `send_invite_notification`, `notify_invite_accepted`, `notify_match_ready`). Set `search_path` on any new function the same way.
- `20261207090000_invite_links.sql` sets `search_path = public` on `create_invite_link`, `get_invite_preview`, `claim_invite`, `invite_token_hash`, `invites_guard_link_columns` and the new `send_invite_notification`; only `get_invite_preview` is granted to anon.
- Email OTP expiry is set to 1 hour.
- Leaked password protection is off: it needs the Pro plan.
- Postgres upgrade is still pending.

## Architecture

**Routing and auth gate.** `app/_layout.tsx` nests the providers in this order: `SafeAreaProvider` → `AuthProvider` → `QuizProvider` → `NotificationsProvider`. Inside them, `AuthGuard` redirects based on the route group (`useSegments()[0]`):
- no session: `(auth)` (login / register) and `(guest)` are allowed; anything else → `/welcome`
- session but email not confirmed → `(verification)`
- confirmed: `(auth)`, `(guest)` and `(verification)` → `(tabs)`
- `invite` (`app/invite.tsx`, no group) is never redirected: the screen handles every state itself (see Invite links)

`app/index.tsx` sends signed-out users to `/welcome` too. With "Confirm email" off in Supabase, `signUp` returns a session whose user is already confirmed, so the new user goes straight to `(tabs)` and `(verification)` is never shown; with it on, `RegisterForm` shows "check your email" and `(verification)` handles unconfirmed sessions. `AuthGuard` also renders `components/quiz/GuestResultPrompt.tsx` (see Guest quiz) and `components/invite/PendingInviteClaimer.tsx` (see Invite links). Any new top-level route group has to be accounted for in `AuthGuard`, or users will get bounced away from it. Route files in different groups still share one URL space (`(guest)/quiz` would clash with `(tabs)/quiz`), so guest routes have their own names. Sign-in with Google or Apple uses `expo-auth-session` / `WebBrowser` with the redirect `animatchaura://auth/callback` (`app/auth/callback.tsx`).

**Supabase JS is v1 (`^1.35`), not v2.** Use the v1 API: `supabase.auth.session()`, `supabase.auth.signIn({ provider })`, and `onAuthStateChange` returning `{ data: subscription }`. Most v2 examples online won't work here.

**Data access is split.** Quiz data lives in `lib/supabase/quiz.ts` (results, auras, compatibility sync) and `lib/supabase/quizV2.ts` (v2 questions, profiles, saving), notifications in `lib/supabase/notifications.ts`. Invites, profiles and compatibility are queried directly inside screens and components (`components/InviteForm.tsx`, `app/(tabs)/invites.tsx`, `app/(tabs)/compatibility.tsx`). A "no rows" result from `.single()` shows up as error code `PGRST116` and is treated as "not found".

**Quiz (v2, trait-based).** Full design and tuning: `docs/quiz-v2-proposal.md`; profile simulation: `node scripts/quiz-v2-simulation.js [users] [seed] [--realistic]`.
- 5 traits: `social`, `curiosity`, `organization`, `kindness`, `chill` (easygoing 100 vs intense 0). 15 main questions (3 per trait) + 5 tie-breakers (1 per trait) in `quiz_v2_questions`; 4 answers each in `quiz_v2_options` worth `points` 0-3 on the question's trait. Each aura's ideal 0-100 profile is in `animal_trait_profiles`.
- Scoring is pure, in `lib/quizV2Scoring.ts` (`evaluateQuizV2`): trait score = points / (answers × 3) × 100, aura = closest profile by Euclidean distance. If 2nd − 1st distance < 2, ask a tie-breaker on the trait where the two closest auras (after the main questions) differ most, then the next, max 3; the closest wins after that.
- `lib/quizV2Session.ts` is the session reducer used by `QuizContext` (`useReducer`): main questions and their answers are shuffled on load (A-D labels follow display order), tie-breakers are appended only when needed, and changing an earlier answer drops the tie-breakers that depended on it. Data access: `lib/supabase/quizV2.ts`.
- Results go into `user_quiz_results` with `quiz_version = 2`, `trait_scores` (jsonb, 1 decimal) and `answer_data` = `[{ question_id, option_id }]`. Then the usual `updateUserCompatibilityResults` runs.
- **v1:** older rows have `quiz_version = 1` (the default) and keep their animal. The v1 tables (`quiz_questions`, `quiz_answer_options`, `answer_animal_mapping`) are still in the database but no longer used by the app. Users whose latest result is v1 see Home's "New, more accurate quiz" banner (`components/home/QuizV2Banner.tsx`), which opens `/retake`; it's hidden after a v2 result or once dismissed (AsyncStorage, per user and device: `lib/quizV2Banner.ts`).
- **Guest quiz** (no account): `(guest)/welcome` ("Take the quiz" / "Log in") → `(guest)/guest-quiz` (the same `components/quiz/QuizScreen.tsx` as the Quiz tab) → `(guest)/aura-ready` (blurred silhouette via `components/quiz/AuraSilhouette.tsx`, never the animal name; Sign up / Log in). Signed in or not, `QuizContext.finishQuiz` scores with the same `getQuizV2Outcome` (`lib/quizV2Session.ts`); signed out it only stores `{ auraId, answers, traitScores, completedAt }` on the device (`lib/guestQuiz.ts`, AsyncStorage = localStorage on web), expiring after 7 days. Nothing is written to Supabase before sign-in.
- After sign-in (email confirmed), `QuizContext` loads the latest result, then the pending guest result: no result yet → saved through the normal path (`saveQuizResult`: insert + `updateUserCompatibilityResults`) and the result screen opens; already has a result → `GuestResultPrompt` asks "Do you want to update your answers?" (Yes = saved like a retake, No = kept). The pending result is cleared after a successful save or a No; a failed save keeps it for the next sign-in.
- **anon access** (`20261205090000_guest_quiz_anon_read.sql`): anon has no privileges in `public` except `select` on `quiz_v2_questions`, `quiz_v2_options`, `animal_trait_profiles` and `animal_auras` (RLS on, select-only policies). The only anon RPC is `get_invite_preview` (invite links). The migration also revokes anon's default privileges for future tables, so a new table is closed to signed-out clients unless a migration grants it. Never give anon access to user data or writes.
- Changing questions or profiles: edit the doc, re-run the simulation, regenerate/update the seed in `supabase/migrations/20261121100100_quiz_v2_seed.sql` (upserts by id) and keep `scripts/quiz-v2-simulation.js` in sync.

**Invite → compatibility flow** (some of it lives in the database, not in this repo):
1. `AccountModal` inserts a row into `invites` with `recipient_email`, plus `recipient_user_id` if a profile with that email already exists. (Or a share link, see Invite links.)
2. The app never inserts `notifications` rows; database triggers create them (see Notifications below). Nothing sends an email to invitees who don't have an account.
3. In `app/(tabs)/invites.tsx` (the Invites tab), accepting an invite sets its `status` and `relationship_type`, then calls the RPC `create_compatibility_results(invite_id)`.
4. After every quiz, `updateUserCompatibilityResults` runs the RPC `update_user_compatibility_results` if the user already has results, then calls `create_compatibility_results` for each accepted invite that has no `compatibility_results` row yet (matched by user pair in either order plus `relationship_type`). This also covers invites accepted before the other person took the quiz, since `create_compatibility_results` only inserts once both users have a result. Errors are logged, not thrown.
5. `compatibility.tsx` loads the list through the RPC `get_my_matches()` (`lib/supabase/matches.ts`), never `compatibility_results` directly, because match details are paid (see Payments). For unlocked matches, the match detail shows personal insights (see below). v2 rows also show the 4 area bars and "Where you click" / "Where you clash" (`components/compatibility/AreaBreakdown.tsx`, texts in `constants/compatibilityCopy.ts`).

**Invite links** (migration `20261207090000_invite_links.sql`): "Share invite link" (`components/invite/ShareInviteLink.tsx`, in `AccountModal` and `InviteModal`, under the email form) → pick Lover / Business partner / Family → `create_invite_link` → Share (Web Share API / native share sheet) or Copy link, message "{first name} invited you to see how you two match on AniMatch Aura: {link}". Pure helpers: `lib/inviteLink.ts`; RPC wrappers: `lib/supabase/inviteLinks.ts`.
- One link per invite, single use, 14 days. The token is 64 random hex characters (never the invite id); only its SHA-256 is stored in `invites.token_hash`, with `expires_at` / `used_at`. `recipient_email` is nullable (check: email or link). Native links point to the hosted web app (`DEFAULT_INVITE_ORIGIN`), web links to the current origin.
- RPCs (SECURITY DEFINER, `search_path = public`): `create_invite_link(p_relationship_type)` (authenticated, max 20 links / 24 h, returns the token once), `get_invite_preview(p_token)` (anon + authenticated: status `valid|expired|used|not_found`, inviter first name, relationship type, nothing else), `claim_invite(p_token)` (authenticated: checks confirmed email, expiry, single use, not own invite, pair not already accepted; sets `recipient_user_id`, `status = accepted`, `accepted_at`, `used_at`, then `create_compatibility_results`; claiming again as the same user returns `claimed`). No way to list or look up link invites without the token. The trigger `invites_guard_link_columns` stops clients writing the link columns (or a link invite's recipient / type) directly. `send_invite_notification()` skips `invite_received` for an already-accepted invite and the `email_queue` row when there's no email.
- `/invite?t=…` (`app/invite.tsx`): signed out → preview ("{name} invited you" + type) → "Take the quiz" (guest quiz; "Sign up to see your match" if a guest result is already waiting) or Log in. The token is kept on the device (`lib/pendingInvite.ts`, like the guest result) and `PendingInviteClaimer` claims it after sign-in with a confirmed email: claimed → the guest result flow shows the result (match in Compatibility), or without a guest result it opens the match / the quiz (`getClaimDestination`); expired / used / own / already matched → a short message and the token is dropped; network error → kept and retried on the next sign-in. Signed in → claims right away, then the match (locked until paid, like any match) or the quiz. Unconfirmed → keeps the token, then `(verification)`.
- **TODO (later):** app deep links / universal links on animatchaura.com (links always open the web app for now), and invite emails via Resend.

**Compatibility v2** (design: `docs/compatibility-v2-proposal.md`; migrations `20261122100000_compatibility_v2.sql` → `…100100_compatibility_v2_check.sql` → `…100200_compatibility_v2_rollout.sql`):
- Computed only in the database, because it needs both people's traits. `compatibility_v2_traits(user)` returns the latest v2 `trait_scores`, else the animal's `animal_trait_profiles` row as-is. `compatibility_v2_scores(a, b, type)` returns 4 areas (communication, energy, conflict, values) and the overall score. Honest scores (`20261209090000_compatibility_honest_scores.sql`): each area is its raw score, the overall is the weighted average of the areas, with no stretching. The weights are in `compatibility_v2_settings` (one row per relationship type, weights only).
- Levels: overall Strong ≥ 70 / Good ≥ 55 / Needs effort (`lib/compatibility.ts`). Area levels, "Where you click / clash" and the weakest area (coaching, personal insights) compare each area with its typical score (`AREA_TYPICAL_SCORES` ± 7 in `lib/compatibilityV2.ts`, `compatibility_area_rank_key()` in SQL, copies in `scripts/coaching-build.js` and `scripts/personal-insights-preview.js`), because raw areas don't sit at the same level (energy ~78, conflict ~54). The ⓘ next to the overall score (`components/compatibility/ScoreWeightingInfo.tsx`) names the 2 biggest weights for the relationship type.
- These internal functions and `compatibility_v2_refresh_pair()` have no client execute. Only the two RPCs call them; both are SECURITY DEFINER, check the caller (part of the invite / is `user_id`) and keep their old signatures. `create_compatibility_results` ignores invites that aren't `accepted`.
- `compatibility_results` stores the overall in `compatibility_score` (whole number), plus `communication_score`, `energy_score`, `conflict_score`, `values_score` and `compatibility_version` (2; v1 rows have null areas). "Conflict" is shown as "Handling conflict": high is always good.
- `lib/compatibilityV2.ts` is the pure reference implementation with the same default settings. It's also used for the UI's levels and click/clash.
- **Changing a formula or setting:** update `scripts/compatibility-v2-simulation.js`, `lib/compatibilityV2.ts` and the SQL function / settings together. Then run `node scripts/compatibility-v2-simulation.js --fixture`, which regenerates `lib/__tests__/fixtures/compatibilityV2-fixture.json` and the SQL check file, and run both checks.
- **RLS:** clients can only `select` their own `compatibility_results` rows (and, since `20261205100000_match_unlocks.sql`, not the `compatibility_score` / area columns at all) and their own `user_quiz_results` rows. Never add a policy, view or RPC that exposes another user's `trait_scores`.

**Personal + pair insights** (library v2; design + rules: `docs/pair-insights-proposal.md`, first version and trait texts: `docs/personal-insights-proposal.md`): the match detail shows "The two of you" (a card about them + a "You" card), pair Strengths / Challenges built from both people's traits (combos per trait: they/you higher by ≥ 20, both high, both low; plus an optional cross-trait 3rd strength), then 3 Tips about them. There's no "Your pair" any more. It comes from the RPC `get_personal_insights(result_id)` (`components/compatibility/PersonalInsights.tsx`, `lib/supabase/personalInsights.ts`) and replaced `compatibility_insight_templates`, which the app no longer reads.
- The RPC is SECURITY DEFINER, checks the caller is in the pair and returns finished texts only (`{ version: 2, them: { name, who }, you: { who }, strengths, challenges, tips }`). Content tables `personal_insight_trait_texts` / `personal_insight_pair_texts` and `personal_insights_build()` have no client access.
- Content lives in `supabase/content/personal-insights/library.json`. After changing it (or the rules in `scripts/personal-insights-preview.js`, `lib/personalInsights.ts` and `personal_insights_build()`, always together), run `node scripts/personal-insights-preview.js`. It regenerates the docs' generated parts, `docs/pair-insights-review.md`, `lib/__tests__/fixtures/personalInsights-fixture.json`, the seed (`…_pair_insights_seed.sql`) and the SQL check. Then run Jest and the seed + check SQL. A rule change also needs a new migration replacing `personal_insights_build()`.
- Texts never use "together", he/she, or zodiac / fate words (the script rejects them). Both people of a pair always get the same traits in the same sections (checked by the script and Jest).
- Never commit real users' insights: `--pairs` prints them to the terminal only.

**Hidden matches:** a user can hide a match only for themselves ("⋯" on a Compatibility card → `components/compatibility/HideMatchDialog.tsx`). Rows live in `hidden_matches` (`user_id`, `compatibility_result_id`; RLS select/insert/delete own rows; migration `20261124090000_hidden_matches.sql`), accessed via `lib/supabase/hiddenMatches.ts`. Hidden results are filtered out of the Compatibility list and Home's matches / pair tips (`fetchPairMatches`); "Show hidden matches (n)" at the bottom of the list shows them with "Show again". The other person isn't affected or notified.

**Header:** every tab header's right side is `components/HeaderActions.tsx` (bell + account button opening `AccountModal`), set as the default `headerRight` in `app/(tabs)/_layout.tsx`; screens with their own `headerRight` (Compatibility) render it too.

The Invites tab only lists invite notifications (`invite_id` set) whose invite is still `pending`; its tab badge counts the same.

**Names:** show people through `lib/names.ts` (`getDisplayName` / `getFirstName`): full name, else the part of the email before "@", else "Someone". Select `email` alongside `full_name` when loading profiles.

**Imports:** `@/*` maps to the repo root (tsconfig paths plus babel `module-resolver`).

## Notifications

- **Table:** `public.notifications` (extended by `supabase/migrations/20261116120000_friend_notifications.sql`): `type`, `title`, `body`, `link`, `actor_id`, `data` (jsonb), `read_at`, `push_sent_at`, `email_sent_at`, plus the legacy `message`, `is_read` and `invite_id` that the Invites tab still uses. Migrations in `supabase/migrations` are run by hand in the Supabase SQL editor.
- **Created only by `SECURITY DEFINER` trigger functions:**
  - `invite_received` from `send_invite_notification()` (trigger `send_invite_notification_trigger` on `invites`). The same function still queues an `email_queue` row for invitees without an account; keep that branch when editing it.
  - `invite_accepted` from `notify_invite_accepted()` (to the inviter, when `invites.status` becomes `accepted`).
  - `match_ready` from `notify_match_ready()` (one row per user when a `compatibility_results` row is inserted; `update_user_compatibility_results` only updates rows, so retakes don't re-notify). Text: "Your match with {name} is ready". It never includes the score (paid), not even in `data`; the latest definition is in `20261205100000_match_unlocks.sql`.
  - Names: first name, else the email before "@", else "Someone" (`notification_first_name()`, same rule as `lib/names.ts`). A missing score shows as `??%`. Clients can only select their own rows and update `read_at` / `is_read`; there is no client insert. IDs (`notifications.id`, `invite_id`) are `bigint`, so numbers in the app.
- **Texts** live in `constants/notificationCopy.ts`; the app renders from `type` + `data`. The triggers write the same texts into `title` / `body` as a fallback, so change both together.
- **UI:** `components/NotificationBell.tsx` sits in every tab header (unread badge, hidden at 0) and opens the hidden tab route `app/(tabs)/notifications.tsx`. Tapping a row marks it read and opens its `link` (`/compatibility` or `/invites`; anything else is ignored). `match_ready` / `invite_accepted` rows open that exact match (`lib/notificationRoutes.ts`): `resultId` from `data.compatibility_result_id`, else `withUser` (`actor_id`) + `relationshipType`, which `compatibility.tsx` resolves; old rows without that data open the list, and a hidden match shows "This match is hidden" + "Show again". There's no realtime: the list refreshes on focus, on pull and when the app returns to the foreground; `NotificationsContext` refreshes both badge counts on tab changes and on foreground.

**TODO (push and email):**
- Push: store Expo push tokens per user (e.g. a `push_tokens` table), then have an Edge Function or cron send rows `where push_sent_at is null` through the Expo push API and set `push_sent_at`.
- Email: same pattern with Resend for rows `where email_sent_at is null`, setting `email_sent_at`. Reuse `constants/notificationCopy.ts` for the texts.

## Backlog

- **Stripe is in test mode** (match unlocks and the coaching subscription). Going live needs live keys, a live webhook endpoint and `STRIPE_ALLOW_LIVE=true`, plus a review of refunds, VAT and the app-store rules for in-app purchases.
- **Turn email confirmation back on before launch** (Supabase → Authentication → "Confirm email"). It's off for testing; the `(verification)` route and `RegisterForm`'s "check your email" message still handle it when it's on.

## Daily aura

- Home (`app/(tabs)/index.tsx`, blocks in `components/home/`) reads `daily_aura_messages` / `daily_aura_settings`; day N of the current season shows the Nth active row by `day_index` (`lib/dailyAuraSchedule.ts`, pure, local date). Messages are cached per date in `lib/supabase/dailyAura.ts`. Home shows today only: the card (`components/home/DayMessage.tsx`) has the date on top, the witty `message` (big), then "Today's action" (`action_text`) and, smaller, why it helps (`action_why`). "Share my aura" renders `components/share/DailyAuraShareCard.tsx` with the same content. `do_text` / `dont_text` are still required columns but no longer shown. No zodiac / horoscope wording anywhere (the seed script rejects it).
- Content: each JSON row is `[message, do_text, dont_text, action_text, action_why]` (limits 110 / 40 / 40 / 60 / 160, gender-neutral; checked by the script). Season 1 is already seeded, so edits to it go through `node scripts/build-daily-aura-seed.js --update` (regenerates `supabase/migrations/20261122110100_daily_aura_season1_actions.sql` and `docs/daily-action-review.md`).
- Content drop, no app release: add `supabase/content/daily-aura/season-<n>/*.json`, run `node scripts/build-daily-aura-seed.js <n> <migration-file>.sql`, run that SQL, then `update daily_aura_settings set current_season = <n>, season_start_date = '<launch date>'`.
- The daily aura falls back to the latest earlier season with content when the current `daily_aura_settings` season has none for an animal.
- **Pair tips v2** (Home's "Today with your matches", "See all" = `app/(tabs)/pair-tips.tsx`, both via `hooks/useDailyPairTips.ts`): free, one practical coach-style line per match per day about the **other** person, from their traits + the relationship type. Picked server-side by the RPC `get_daily_pair_tips(p_local_date)` (`20261208100000_pair_tips_v2.sql`, SECURITY DEFINER, `search_path = public`): returns `{ other_user_id, compatibility_result_id, tip }` for the caller's visible (not hidden) matches, newest result per person, name filled in. Never traits, levels or scores. Rule (`lib/pairTipsV2.ts` = reference, Jest + SQL check share a fixture): traits from `compatibility_v2_traits()`; the 2 most standout traits (|score − 50| ≥ 10, in tenths) give 2 pools (`social.high`, `chill.low`…; one standout → it + `balanced`, none → `balanced`), alternating by day (days since 1970-01-01 of the local date); position = (day / slots + offset) % pool size, offset = FNV-1a(other user id) % min pool size, de-duplicated across the caller's same-profile matches. Content table `pair_tip_texts` has no client access. The old per-animal `daily_pair_tips` table is kept but no longer read.
- Pair tips content: `supabase/content/pair-tips/<trait>.json` (`high`/`low` → type → tips) and `balanced.json` (≥ 30 per trait/level/type, ≥ 20 balanced; `{name}` required, max 140 chars with a long name, no he/she, "together", signs/fate/magic, therapy words, emoji, nor a near-copy of a coaching action). After editing it, or the rules (keep `lib/pairTipsV2.ts`, `scripts/pair-tips-build.js` and the SQL functions in sync), run `node scripts/pair-tips-build.js`: it validates and regenerates the seed (`…100100_pair_tips_v2_seed.sql`, replaces all rows), the SQL check (`…100200_pair_tips_v2_check.sql`), `lib/__tests__/fixtures/pairTipsV2-fixture.json` and `docs/pair-tips-review.md`. Then Jest and the seed + check SQL. A rule change also needs a new migration replacing the SQL functions.

## Payments (paid match details, Stripe test mode)

Setup and the order to deploy things in: `docs/payments-setup.md`.

- **Rule:** each match costs €1.99, once, per user (or is included in the coaching subscription, see Coaching). Until the signed-in user has paid for a match, they see only the other person's name, the relationship type and a lock. That means no score, level, area bars, "The two of you", Strengths, Challenges or Tips. Only the payer sees the details; the other person pays separately. Home's daily pair tips stay free.
- **Database** (`20261205100000_match_unlocks.sql`, enforced there and not only in the UI):
  - `match_unlocks` (one row per Stripe Checkout session, `stripe_checkout_session_id` unique). Users can only select their own rows; clients can't write it.
  - `authenticated` has no `SELECT` on `compatibility_score`, `communication_score`, `energy_score`, `conflict_score` or `values_score`. So `select *` on `compatibility_results` fails: name columns explicitly.
  - The list comes from `get_my_matches()`, with scores null unless `is_unlocked`. `get_personal_insights()` returns null for locked matches.
  - `match_is_unlocked()` is internal. `record_match_unlock()` is for the service role only.
  - `compatibility_results` is out of the realtime publication (it would broadcast scores), so the list refreshes on focus.
  - Any new screen, RPC, notification or share card that shows a score must check the unlock.
- **Edge Functions** (Deno, `supabase/functions/`, excluded from `tsc`):
  - `create-checkout-session`: needs the user's JWT. It checks the user is in the pair and hasn't unlocked the match yet, then creates the Checkout Session with `metadata.user_id` / `compatibility_result_id`. Checkout returns to `<origin>/compatibility?resultId=…&checkout=success|cancel`, where `<origin>` is `SITE_URL` or one of `ALLOWED_RETURN_ORIGINS`.
  - `stripe-webhook` (deployed with `--no-verify-jwt`): verifies the Stripe signature (`_shared/stripeSignature.ts`, tested in Jest), then calls `record_match_unlock` on paid `checkout.session.completed` / `async_payment_succeeded` events. It's idempotent.
  - Both refuse live mode unless `STRIPE_ALLOW_LIVE=true`. Keys live in Supabase secrets only, never in the repo or `.env`.
- **App:**
  - Locked cards and the detail: `components/compatibility/LockedMatchDetail.tsx`, a blurred placeholder with no real data, plus "Unlock for €1.99".
  - Web opens Checkout in the same tab. Native opens it with `WebBrowser.openBrowserAsync` and checks when the browser closes.
  - Back from Checkout, the app polls `match_unlocks` (`pollUntil`, `lib/matchUnlock.ts`, about 12 s), then reloads the match.
  - Sharing a match card (it shows the score) is only offered for unlocked matches.

## Coaching (subscription, Stripe test mode)

Setup (Stripe products, webhook events, portal, secrets): `docs/payments-setup.md`. Copy review: `docs/coaching-review.md`.

- **Rule:** one subscription per user (€6.99/month or €69.99/year, 7 days free, one trial per user; the app's labels come from `SUBSCRIPTION_AMOUNTS` in `lib/subscription.ts`, the amount charged from the Stripe prices), covering every match. Entitled = a `subscriptions` row with status `active` or `trialing`. Subscribers get every match unlocked (no €1.99; non-subscribers keep the €1.99 option) plus coaching plans. Plans are solo: actions are things the viewer does, the other person needn't subscribe.
- **Plan:** per match, 1 focus for 14 days (8 focuses: `lib/coaching.ts` `COACHING_FOCUSES`). One daily action (Done / Skip; streak = consecutive Done days ending today or yesterday). A check-in every 7 days ("How did {focus} go with {name} this week?" 1-5 → keep / switch); every 2nd one ends the cycle: keep (another 14 days), switch (new plan) or stop. Same day = same action: a per-plan affine permutation of the pool (`coaching_action_position`), no repeats until the pool is used.
- **Suggestions (3):** strongest pair challenge (trait gap ≥ 20, or both < 40 on organization / kindness / chill), then the weakest area, then other challenges, then a default order per relationship type. Only for unlocked matches; never returns traits.
- **Database:**
  - `20261206100000_subscriptions.sql`: `billing_customers`, `subscriptions` (select own, no client writes), `has_coaching_subscription()` (internal), `record_billing_customer()` / `record_subscription()` (service role), `get_my_subscription()`. `match_is_unlocked()` now also returns true for subscribers, which is how `get_my_matches()` and `get_personal_insights()` unlock every match.
  - `20261206100100_coaching.sql`: content tables (`coaching_focuses`, `coaching_actions`, `coaching_texts`, no client access: paid) and user tables (`coaching_plans`, `coaching_action_log`, `coaching_checkins`, select own, writes through RPCs only). RPCs: `get_coaching_overview`, `start_coaching_plan`, `log_coaching_action`, `submit_coaching_checkin`, `stop_coaching_plan`, `get_coaching_today`; they take the client's local date (`p_today`, accepted within ±1 day of the server). The rules are pure SQL functions with no client execute. Both migrations end with a self-check.
  - Then run the generated `…100200_coaching_seed.sql` and `…100300_coaching_check.sql`.
- **Content:** `supabase/content/coaching/library.json` (focuses, 14 actions × 3 relationship types each, `[action, why]`, check-in and end texts). After editing it, or the rules (keep `lib/coaching.ts`, `scripts/coaching-build.js` and the SQL functions in sync), run `node scripts/coaching-build.js`: it validates the tone (no he/she, "together", signs/fate, therapy/medical words, emoji; length limits) and regenerates the seed, the SQL check, `lib/__tests__/fixtures/coaching-fixture.json` and `docs/coaching-review.md`. Then Jest and the seed + check SQL. A rule change also needs a new migration replacing the SQL function. Don't delete or reorder actions of a focus that live plans use (the day's action is picked by position).
- **Edge Functions:** `create-subscription-checkout` (user JWT; 409 if already subscribed; creates the Stripe customer once; trial only if never used; returns to `/compatibility?subscription=success|cancel[&resultId=…]`), `create-portal-session` (Stripe Customer Portal), and `stripe-webhook` now also handles `customer.subscription.*`, `invoice.*` and subscription Checkout: it re-fetches the subscription from Stripe (so out-of-order events can't store an old state) and calls `record_subscription`. Pure mapping in `_shared/subscriptionSync.ts` (Jest). `create-checkout-session` refuses (409) for subscribers.
- **App:** `context/SubscriptionContext.tsx` (provider inside `NotificationsProvider`) holds the status, the single `PaywallModal` (`openPaywall(resultId?)`), Checkout (web: same tab; native: in-app browser then poll) and `openPortal()`. Match detail (unlocked): `components/coaching/CoachingSection.tsx` ("Work on it with {name}", today's card, check-in, progress with `RatingsChart`, Stop plan). "Start 2-week plan" without a subscription saves the match + focus on the device (`lib/coachingPendingStart.ts`, 1 h) and opens the paywall; once the subscription is active `CoachingSection` starts that plan by itself (cleared on dismiss, cancel or start). Progress hides the ratings chart until the first check-in ("Your first check-in is on day 7"). Home, top to bottom: aura, today's aura card, one `CoachingTodayCard` per active plan (`hooks/useCoachingToday.ts`, hidden matches left out), then "Today with your matches" (no match selected until tapped; tap again hides the tip). Account menu: status + "Manage subscription". Locked matches also offer "Or unlock every match with Coaching". `premium_interest` is no longer written by the app.

## Roadmap docs

`plan.md` covers auth, `plan2.md` the original (v1) quiz, `docs/quiz-v2-proposal.md` the current quiz, and `plan3.md` invites and compatibility. `plan3.md` describes invite emails and an invitee onboarding flow (sign up → pick relationship type → quiz) that isn't fully built yet.

## Conventions (from `.cursorrules`)

- Functional components only, no classes. Use the `function` keyword for pure functions. Prefer interfaces over types, and maps over enums.
- Use early returns for error cases. Name state with auxiliary verbs (`isLoading`, `hasError`).
- Use Context + `useReducer` for global state. Handle safe areas with `react-native-safe-area-context`, not hardcoded padding.
- Use reanimated / gesture-handler for animations.
- Where the rules and the code disagree, follow the code. Styling is done with `StyleSheet`, not Tailwind or styled-components, and navigation uses expo-router, not hand-built react-navigation stacks.
