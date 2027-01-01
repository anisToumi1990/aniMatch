# Invite emails

Typing an email with no account in the invite form sends that person one invite email (Resend). The inviter also gets the invite link with Share / Copy, whatever happened to the email.

## Flow

1. `InviteForm` checks whether the address has an account. Yes: the old path (direct `invites` insert + in-app notification, no email). No: it needs the Lover / Business partner / Family picker, then calls the Edge Function `send-invite-email`.
2. The function (user JWT, confirmed email) calls `prepare_email_invite()` (service role). In one transaction it applies the rules and creates a link invite (`token_hash`, 14 days). The address is stored on the invite only when an email is sent.
3. It sends the email with Resend (inviter first name, invite link `https://animatchaura.com/invite?t=…`, opt-out line) and returns `status` + the link token.
4. The form shows the message for the status and the link with Share / Copy: after `sent`, and also after `email_failed`, `daily_limit`, `global_limit` and `not_emailed`.

## Rules (database: `prepare_email_invite`; numbers also in `_shared/inviteEmail.ts`)

| Rule | Value |
|---|---|
| Invite emails per user | 10 / 24 h |
| Invite emails in total (Resend quota for sign-up emails) | 30 / 24 h |
| Same address | one email per 90 days, from anyone |
| Opted-out address | never |
| Address with an account | never (old path) |
| Link invites per user | 20 / 24 h (as `create_invite_link`) |

A failed send (`email_failed`, for example Resend refusing the key) clears the address from the invite and marks the log row `failed`: it doesn't count for the 90-day rule and doesn't block a retry, and the link stays valid.

`not_emailed` covers both "emailed in the last 90 days" and "opted out", and tells the inviter nothing more. Failed sends don't block a retry; pending / sent ones do. Only a keyed hash of the address is stored (`HMAC-SHA256(INVITE_OPTOUT_SECRET, "email:" + address)`).

## Opt-out

Every email has "Stop these emails" → `https://animatchaura.com/unsubscribe?t=<token>`. The page only shows a confirm button: opening the link changes nothing, because email scanners open links. The button POSTs to `invite-optout`, which stores the hash in `invite_email_suppressions` (permanent). The token is `<hash>.<HMAC signature>`: no address in it, can't be forged without the secret, never expires. The email also carries `List-Unsubscribe` + `List-Unsubscribe-Post` (one-click, a POST to `invite-optout`). GET to the function does nothing.

## Setup (by hand, in this order)

1. Run `supabase/migrations/20270101090000_invite_emails.sql` in the SQL editor (ends with a self-check). Old `email_queue` rows are **not** sent or touched.
2. Secrets: `npx supabase secrets set --project-ref <ref> INVITE_OPTOUT_SECRET=$(openssl rand -hex 32)` (keep it: changing it forgets every hash and opt-out). `RESEND_API_KEY` is already set for the deletion email; optional `INVITE_EMAIL_FROM` (default `AniMatch Aura <noreply@animatchaura.com>`).
3. Deploy: `npx supabase functions deploy send-invite-email --project-ref <ref>` and `npx supabase functions deploy invite-optout --no-verify-jwt --project-ref <ref>` (public: the token is the credential).
4. Deploy the web app (`npm run deploy:web`): it has the new form and the `/unsubscribe` page (`dist/unsubscribe.html`). An old web bundle keeps inserting rows the old way (no email), so deploy the functions first, the web app right after.
5. Test with your own address: invite an address with no account (email arrives, link shown); invite it again (`not_emailed`, link shown); open the opt-out link and check nothing happens until the button; press it, then invite again (`not_emailed`).

## Privacy

`constants/legal/privacy.ts` describes this (one email, the inviter's name, hashes for the repeat rule, permanent opt-out list, Resend). Points for the lawyer are in `docs/legal-pages.md`.
