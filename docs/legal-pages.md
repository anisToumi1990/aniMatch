# Legal + support pages

> **The texts are a DRAFT for legal review.** They were written to be plain and accurate to what the app does today, but they have not been checked by a lawyer. Review them (GDPR / Spanish law, consumer rules for subscriptions, app-store requirements) before launch, and fill in the placeholders.

## Before launch

- Company details (`LEGAL_ADDRESS`, `LEGAL_NIF` in `constants/legal/index.ts`) are filled in: Plaça de Gal·la Placídia 5, 08006 Barcelona, NIF B23991235. Check them against the company's registration. Controller: Trabelsi Consulting S.L. Contact: `support@animatchaura.com` (the mailbox must exist).
- Update `LEGAL_LAST_UPDATED` whenever a text changes.
- Have the texts reviewed. Points worth a lawyer's eye: legal bases for quiz data (personality data, not special-category in itself but treated carefully), the international transfers wording (Supabase region, Stripe, Resend, Google), retention of invoices, withdrawal right for digital content, the liability cap, jurisdiction wording, and the "we tell the other person you left" notification.
- Paste the updated footers of `supabase/templates/*.html` into the Supabase dashboard (see `docs/auth-emails.md`).
- Re-read both pages when the mobile apps launch: the privacy policy already mentions Apple / Google in-app purchases, RevenueCat and Expo push as planned, and the terms must cover store billing and cancellation.
- The "I forgot my password" FAQ says to email support, because the app has no self-service reset yet. Update it when one exists.

## Review round (fix/legal-review)

- **Invited people without an account:** privacy now has a section on them (email stored only to deliver and track the invite; deleted after 30 days if not accepted, or on request). The code had **no cleanup**, so `20261219090100_purge_stale_invites.sql` adds `purge_stale_invites(days)` (pending email invites with no recipient account and no match, plus their notifications and queued email) and a daily `pg_cron` job. Run the migration, and enable **pg_cron** in Supabase (Database → Extensions) if the migration prints a notice that it couldn't schedule. Until then the 30-day promise isn't kept: or run `select public.purge_stale_invites();` by hand.
- **Automated profiling:** named in the privacy policy (aura, trait scores, compatibility, insights, coaching suggestions; no legal or similarly significant effects; not for ads or third parties; deletable anytime).
- **Terms:** the EU ODR platform link is gone (the platform is closed); it now says consumers may complain to their local consumer authority.
- **Withdrawal waiver checkbox** before every payment (match unlock `LockedMatchDetail`, subscription `PaywallModal`): "I want access right away and I understand I lose my 14-day right of withdrawal once access starts." (`constants/legal` `WITHDRAWAL_CONSENT_TEXT`, component `components/legal/WithdrawalConsent.tsx`). The pay button is disabled until it's ticked. `create-checkout-session` and `create-subscription-checkout` refuse (400 `consent_required`) without `acceptedWithdrawalWaiver: true`, put `withdrawal_waiver_accepted_at` / `_version` in the Stripe session metadata, and store a row in `purchase_consents` (user, kind, match, Stripe session id, `accepted_at`, wording version; migration `20261219090000_purchase_consents.sql`, which also re-issues `delete_account_data()` to delete these rows) before returning the Checkout URL. Change the wording → bump `WITHDRAWAL_CONSENT_VERSION` and `CONSENT_VERSION` (`supabase/functions/_shared/consent.ts`) together.
- **Deploy order:** run both migrations, deploy the two Edge Functions (`create-checkout-session`, `create-subscription-checkout`), then the web app. An old web bundle talking to the new functions gets `consent_required`, so deploy the web app right after the functions.
- Also have the lawyer check: the waiver wording for the free trial (access starts immediately), and whether to keep consent rows after account deletion as proof (they are deleted now).

## Privacy update (third parties, 1 January 2027)

- Providers now listed: Supabase, Stripe, Resend (auth emails go through Resend SMTP, confirmed in Supabase, plus the account-deletion confirmation), Google and Apple (sign-in), Firebase Hosting. RevenueCat, Apple / Google billing and Expo push stay "planned" (not in the code yet). SendGrid isn't used anywhere.
- Email invites: the app stores the address and queues an `email_queue` row, but nothing sends it, so the policy says we don't email invitees; invites to people without an account go by shared link.
- Lawyer: Google / Apple as controller or processor; transfer wording (Supabase region not confirmed); DPAs with each processor; Stripe cookies; the unsent `email_queue` rows (kept until the 30-day purge); mobile launch items (RevenueCat, store billing, Expo push, Apple privacy labels, Play Data safety).

## Invite emails (privacy update)

- The policy now says we email one invite to a person without an account, at the inviter's request (`docs/invite-emails.md`), and that we keep a keyed hash of the address (90 days) and a permanent opt-out list.
- Lawyer: the lawful basis for emailing a non-user (we used legitimate interest, Art. 6.1.f, of us and the inviter) and whether ePrivacy / Spanish LSSI rules treat a user-triggered invite as commercial communication; whether a keyed hash of an address counts as personal data (we treat it as such); keeping opt-out hashes with no end date; the inviter's name in the subject line; the opt-out wording in the email (`supabase/functions/_shared/inviteEmail.ts`).

## Where things are

- Routes (static, no group, open to everyone signed in or out): `app/privacy.tsx`, `app/terms.tsx`, `app/support.tsx` → `dist/privacy.html`, `dist/terms.html`, `dist/support.html` (Firebase `cleanUrls`). `AuthGuard` (`app/_layout.tsx`) lets the segments `privacy`, `terms` and `support` through, like `invite`.
- Texts: `constants/legal/privacy.ts`, `terms.ts`, `support.ts` (plain data: sections of paragraphs and bullets), shared facts in `constants/legal/index.ts`. Prices in the terms match `lib/subscription.ts` (€1.99, €6.99 / €69.99, 7-day trial): change both together.
- Layout: `components/legal/LegalPage.tsx` (back button, title, date, sections, mailto link, links to the other pages). Link helpers: `components/legal/LegalLinks.tsx` (`LegalLinks` = "Privacy · Terms · Support", `LegalConsent` = "By continuing you agree to the Terms and Privacy policy").
- Links from: the account menu (under "Delete account"), the welcome screen and the sign-up form (consent line), the paywall (under the cancel note; required for subscriptions) and the footer of the 5 auth emails (absolute links to `https://animatch-df5b1.web.app/...`; change `LEGAL_SITE_ORIGIN` and the templates if the domain changes).
- Rules for the texts: plain language, no zodiac / fate wording, no he/she. Anything that changes what data is collected or who processes it must be reflected in the privacy policy.
