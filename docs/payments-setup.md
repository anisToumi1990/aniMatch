# Payments setup (Stripe test mode; go-live checklist further down)

Two parts: paid match details (€1.99 per match, below) and the coaching subscription
(further down).

## Withdrawal-waiver consent (both kinds of payment)

Before paying, the app shows a required checkbox: "I want access right away and I understand I lose my 14-day right of withdrawal once access starts." Run `supabase/migrations/20261219090000_purchase_consents.sql`, then redeploy `create-checkout-session` and `create-subscription-checkout`: they refuse without `acceptedWithdrawalWaiver: true` (400 `consent_required`) and store the agreement in `purchase_consents` (shared code `_shared/consent.ts`, also in the Stripe session metadata). Deploy the web app right after the functions, since an older bundle doesn't send the flag. Details: `docs/legal-pages.md`.

## Paid match details

What runs where: `supabase/migrations/20261205100000_match_unlocks.sql` (database rules),
`supabase/functions/create-checkout-session` and `supabase/functions/stripe-webhook`
(Edge Functions), and the app (`app/(tabs)/compatibility.tsx`). Keys only ever go into
Supabase secrets. Never put them in the repo, in `.env` or in `.env.example`.

`<ref>` below is the Supabase project ref: the `xxxx` in `https://xxxx.supabase.co`
(`EXPO_PUBLIC_SUPABASE_URL`).

## 1. Stripe (test mode)

1. Create a Stripe account (or use yours) and keep the **Test mode** toggle on.
2. Product catalog → **Add product**: name "AniMatch Aura match details", **one-off** price
   **€1.99 EUR**. Copy the price id (`price_…`).
3. Developers → API keys: copy the **secret key** (`sk_test_…`).
4. Developers → Webhooks → **Add endpoint**:
   - URL: `https://<ref>.supabase.co/functions/v1/stripe-webhook`
   - Events: `checkout.session.completed` and `checkout.session.async_payment_succeeded`
   - Then copy its **signing secret** (`whsec_…`).

## 2. Database (Supabase SQL editor, in this order)

1. `supabase/migrations/20261205090000_guest_quiz_anon_read.sql`, if it isn't applied yet.
2. `supabase/migrations/20261205100000_match_unlocks.sql`. It ends with a check that rolls
   everything back if a score column is still readable.

From this point, app builds older than this branch can't load the Compatibility list
(they read the score columns directly). Deploy the web app (step 5) right after.

## 3. Secrets

```sh
npx supabase login
npx supabase secrets set --project-ref <ref> \
  STRIPE_SECRET_KEY=sk_test_... \
  STRIPE_WEBHOOK_SECRET=whsec_... \
  STRIPE_PRICE_ID=price_... \
  SITE_URL=https://animatch-df5b1.web.app \
  ALLOWED_RETURN_ORIGINS=http://localhost:8081
```

- Without `STRIPE_PRICE_ID`, the function charges `MATCH_UNLOCK_AMOUNT_CENTS` (default 199) in EUR.
- The functions refuse a live key (`sk_live_…`) and ignore live-mode events unless
  `STRIPE_ALLOW_LIVE=true` is set.
- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase automatically.

## 4. Deploy the functions

```sh
npx supabase functions deploy create-checkout-session --project-ref <ref>
npx supabase functions deploy stripe-webhook --no-verify-jwt --project-ref <ref>
```

`--no-verify-jwt` is required for the webhook only: Stripe sends no Supabase token, and the
function checks the Stripe signature instead. If the CLI asks for a project config, run
`npx supabase init` once. It creates `supabase/config.toml`, which is fine to commit.

## 5. Deploy the web app

`npm run deploy:web` (after merging to `develop`).

## 6. Test it

1. Open a locked match: "Unlock for €1.99" → Stripe Checkout.
2. Pay with card `4242 4242 4242 4242`, any future expiry, any CVC and postal code.
3. You land back on `/compatibility?resultId=…&checkout=success`. The app checks for about
   12 s and then shows the full match.
4. The other person's view stays locked.
5. Stripe → Webhooks → your endpoint should show a `200`. Supabase → Table editor →
   `match_unlocks` should have one row.
6. Cancel on the Checkout page: you come back with "Payment cancelled".

Locally (`npx expo start --offline`, web on `http://localhost:8081`), Checkout returns to
localhost because it's in `ALLOWED_RETURN_ORIGINS`. Webhooks still go to the deployed
function, so the unlock works the same way.

## Go live: only the €1.99 match unlock (coaching stays off)

Plan: a few friends pay real money for the €1.99 unlock only. The coaching subscription cannot be bought.

### The switches

| Switch | Where | Off means |
|---|---|---|
| `PAYMENTS_ENABLED` (secret) | `create-checkout-session` | Anything but the exact value `true` → `503 payments_paused` before any Stripe call; the app says "Payments are paused, please try again later." **Never blocks `stripe-webhook`**, so a payment already in flight still unlocks. |
| `SUBSCRIPTIONS_ENABLED` (secret) | `create-subscription-checkout`, `create-portal-session` | Anything but `true` → `403 subscriptions_disabled`. **Leave it unset.** |
| `SHOW_COACHING_SUBSCRIPTION` (`constants/Config.ts`) | app | `false`: Account menu card, locked match link and unlocked match card say "Coaching is coming soon" and open an info sheet; no price, no checkout (`createSubscriptionCheckout` / `createPortalSession` refuse). `true` brings the real paywall back. Turn the secret and the flag on together. |

Account deletion does not depend on any switch.

### Stop payments fast (rollback)

1. `npx supabase secrets set --project-ref <ref> PAYMENTS_ENABLED=false` (or `unset`). New checkouts stop at once; the webhook keeps recording payments already made.
2. Or in Stripe: roll / revoke the live secret key.
3. Don't unset `STRIPE_ALLOW_LIVE` or the webhook secret while payments are in flight (the webhook would then ignore live events).
4. Refunds are manual (Stripe dashboard). A refund does **not** remove the unlock: delete the row in `match_unlocks` by hand.

### Checklist (in this order)

| # | Who | Step |
|---|---|---|
| 1 | You (Stripe) | Finish account verification (live keys do not take real payments until then). |
| 2 | You (Stripe) | In **live mode**: product "AniMatch Aura match details" with a one-off **€1.99 EUR** price (copy the `price_…`). Settings → Customer emails: turn on "Successful payments" receipts. Set the statement descriptor and branding. |
| 3 | You (Stripe) | Developers → Webhooks → **Add endpoint** in live mode: `https://<ref>.supabase.co/functions/v1/stripe-webhook`, events **only** `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Copy its `whsec_…`. Disable the old test endpoint (the function accepts one signing secret). |
| 4 | Me / you | Merge the PR, then deploy the functions (payments are paused and subscriptions off until the secrets say otherwise): see "Deploy" below. |
| 5 | You | Deploy the web app (`npm run deploy:web`), after the functions. |
| 6 | You (Supabase) | Set the secrets, in the order below. `PAYMENTS_ENABLED` last. |
| 7 | You (Supabase) | Run `scripts/sql/go-live-cleanup.sql` as a dry run (it ends with `ROLLBACK`), check the counts, change the last line to `COMMIT;` and run it again. It removes the test unlocks, consents, subscriptions and customers. (Why: a test subscription still gives free access, and a test customer id makes `delete-account` fail against a live key.) |
| 8 | You | One real €1.99 payment on your own test account: unlock appears, receipt arrives, `match_unlocks` has a `cs_live_…` row. Then refund it in Stripe and delete that `match_unlocks` row. |
| 9 | You | Invite the friends. |

### Deploy (nothing is deployed by the PR)

```
npx supabase functions deploy create-checkout-session --project-ref <ref>
npx supabase functions deploy create-subscription-checkout --project-ref <ref>
npx supabase functions deploy create-portal-session --project-ref <ref>
```

`stripe-webhook` and `delete-account` did not change, so they need no redeploy. Right after this deploy, checkout answers `payments_paused` (test payments too) until `PAYMENTS_ENABLED=true` is set.

### Secrets (names), in order

1. `STRIPE_SECRET_KEY`: the live key (`sk_live_…`, or a restricted key allowed to write Checkout Sessions and read / cancel Subscriptions for account deletion).
2. `STRIPE_WEBHOOK_SECRET`: the live endpoint's `whsec_…`.
3. `STRIPE_ALLOW_LIVE`: `true`.
4. `STRIPE_PRICE_ID`: the live €1.99 price id, **or** leave it unset and the function charges `MATCH_UNLOCK_AMOUNT_CENTS` (default 199 EUR). Unset `MATCH_UNLOCK_AMOUNT_CENTS` or make sure it is 199. A test price id fails in live mode.
5. `SITE_URL`: `https://animatchaura.com`.
6. `ALLOWED_RETURN_ORIGINS`: drop `localhost`. Keep `https://animatch-df5b1.web.app` only while old invite links on that host are still in use (see below).
7. `PAYMENTS_ENABLED`: `true`. This is the moment real payments start.

Do not set `SUBSCRIPTIONS_ENABLED`. `STRIPE_SUB_MONTHLY_PRICE_ID` / `STRIPE_SUB_YEARLY_PRICE_ID` are test ids and unused while it is off.

### Hosts, invite links and Checkout

- `DEFAULT_INVITE_ORIGIN` (`lib/inviteLink.ts`) is `https://animatchaura.com`. It is used only on **native**: the base of "Share invite link" (`components/invite/ShareInviteLink.tsx`) and the sign-up confirmation redirect (`lib/supabase/signUpFlow.ts`). On web both use the current origin. Both hosts serve the same Firebase site (checked: `/invite` and `/login` answer 200 on both).
- localStorage and the login session belong to one host. Checkout returns to the caller's origin only if it is `SITE_URL` or in `ALLOWED_RETURN_ORIGINS`; otherwise to `SITE_URL`. So someone who started on `web.app` and is sent back to `animatchaura.com` looks signed out after paying (the payment is still recorded by the webhook; they just sign in again). Keep `web.app` in `ALLOWED_RETURN_ORIGINS` while old links circulate, or redirect `web.app` to `animatchaura.com` in Firebase Hosting.
- Supabase → Authentication → URL Configuration → Redirect URLs must contain `https://animatchaura.com/login` and, while it is still used, `https://animatch-df5b1.web.app/login`; otherwise the confirmation link falls back to the Site URL (another host: the invite token kept in localStorage would not be there).
- Known gap (not built): a pending invite token lives only in localStorage (`lib/pendingInvite.ts`), so a confirmation link opened in a different browser loses it (the quiz result does not: it travels in the account's metadata). Fix later by also keeping it in `user_metadata`.

### Not in this version

Refund handling (a refund does not remove the unlock), invoices (`invoice_creation`), a unique `(user_id, compatibility_result_id)` constraint on `match_unlocks` (a user with two open checkout sessions can pay twice; refund by hand), and VAT (`automatic_tax` / tax rates): none is configured. Settle VAT and the invoice requirement with your accountant before taking money.

---

# Coaching subscription: setup (Stripe test mode)

What runs where: `supabase/migrations/20261206100000_subscriptions.sql` and
`20261206100100_coaching.sql` (+ the generated `…100200_coaching_seed.sql` and
`…100300_coaching_check.sql`), the Edge Functions `create-subscription-checkout`,
`create-portal-session` and `stripe-webhook` (updated), and the app
(`context/SubscriptionContext.tsx`, `components/coaching/`). Same rules as above: keys only
in Supabase secrets, test mode only.

## 1. Stripe (Test mode on)

1. **Product catalog → Add product**: name "AniMatch Aura Coaching", with two **recurring** prices:
   - **€6.99 EUR, monthly**. Copy its price id (`price_…`) → `STRIPE_SUB_MONTHLY_PRICE_ID`.
   - **€69.99 EUR, yearly**. Copy its price id → `STRIPE_SUB_YEARLY_PRICE_ID`.

   Don't add a trial on the prices: the function adds the 7-day trial itself, only for users
   who never had one.
2. **Developers → Webhooks → your existing endpoint** (`…/functions/v1/stripe-webhook`) →
   **Add events**, so it listens to all of these:
   - `checkout.session.completed`, `checkout.session.async_payment_succeeded` (already there)
   - `customer.subscription.created`, `customer.subscription.updated`,
     `customer.subscription.deleted`, `customer.subscription.paused`,
     `customer.subscription.resumed`
   - `invoice.paid`, `invoice.payment_succeeded`, `invoice.payment_failed`

   The signing secret doesn't change.
3. **Settings → Billing → Customer portal** (test mode), then **Save**:
   - Business information: a headline, and links to your terms and privacy policy.
   - Customer information: allow updating the email and billing address.
   - Payment methods: allow updating.
   - Invoice history: on.
   - Cancellations: **allow**, mode **at the end of the billing period** (the app shows "ends
     <date>" until then), optionally ask for a reason.
   - Subscriptions: **allow switching plans** between the monthly and yearly prices of
     "AniMatch Aura Coaching" (add both under the product), proration as you prefer.
   - Default redirect link: `https://animatch-df5b1.web.app/`.
4. **Settings → Billing → Subscriptions and emails** (optional but recommended): turn on
   the reminder email before a free trial ends, and failed-payment emails / retries
   (Smart Retries). While retries run the status is `past_due`, which isn't entitled: the
   user loses coaching until the payment goes through.

## 2. Database (Supabase SQL editor, in this order)

1. `supabase/migrations/20261206100000_subscriptions.sql`
2. `supabase/migrations/20261206100100_coaching.sql`
3. `supabase/migrations/20261206100200_coaching_seed.sql`
4. `supabase/migrations/20261206100300_coaching_check.sql` (read-only; must print
   "coaching check: all … cases match")

Each of 1 and 2 ends with a self-check that rolls the migration back if a privilege, RLS or
`search_path` is wrong.

## 3. Secrets

```sh
npx supabase secrets set --project-ref <ref> \
  STRIPE_SUB_MONTHLY_PRICE_ID=price_... \
  STRIPE_SUB_YEARLY_PRICE_ID=price_...
```

`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SITE_URL` and `ALLOWED_RETURN_ORIGINS` are
already set from the match-unlock setup. The webhook now also uses `STRIPE_SECRET_KEY` (it
re-fetches each subscription from Stripe).

## 4. Deploy the functions

```sh
npx supabase functions deploy create-subscription-checkout --project-ref <ref>
npx supabase functions deploy create-portal-session --project-ref <ref>
npx supabase functions deploy create-checkout-session --project-ref <ref>
npx supabase functions deploy stripe-webhook --no-verify-jwt --project-ref <ref>
```

## 5. Test it

1. Open an unlocked match → "Work on it with …" → pick a focus → "Start 2-week plan" → the
   paywall. Yearly → "Start free trial" → Checkout shows "7 days free" → pay with
   `4242 4242 4242 4242`.
2. Back on `/compatibility?subscription=success`, the app waits for the webhook, then every
   match is unlocked and "Start 2-week plan" works. `subscriptions` has a `trialing` row.
3. Home shows "Today with … · Focus: … · Day 1/14" with Done / Skip.
4. Account menu → "Free trial until …" → "Manage subscription" opens the portal. Cancel →
   back in the app: "Free trial, ends …" (still entitled until then).
5. A second Checkout for the same user gets no trial (the trial is per user).
6. To test check-ins without waiting a week, move a plan's start back in the SQL editor:
   `update coaching_plans set started_on = started_on - 7 where id = <id>;` (14 for the
   end-of-plan check-in).
7. Stripe → Webhooks → the endpoint shows `200` for the `customer.subscription.*` and
   `invoice.*` events.

To end a test subscription right away: Stripe → Customers → the customer → cancel
immediately; the `customer.subscription.deleted` event sets the status to `canceled`.

# Account deletion (what happens to payments)

"Delete account" in the Account menu runs the Edge Function `delete-account`
(`supabase/functions/delete-account`, migration `20261216100000_delete_account.sql`).

- **Subscription:** every subscription of the user's Stripe customer(s) that can still charge
  (`active`, `trialing`, `past_due`, `unpaid`, `paused`, `incomplete`) is cancelled
  **immediately** (`DELETE /v1/subscriptions/{id}`: no proration, no refund, no final invoice).
  Stripe is asked directly, not our `subscriptions` table. If Stripe fails, nothing is deleted
  and the user can retry.
- **Match unlocks (€1.99):** not refunded. The user's `match_unlocks` rows are deleted, and
  since their matches are deleted, so are the other person's unlocks for those matches.
- **Stripe's records stay:** the customer, subscriptions, invoices and payments are kept in
  Stripe (accounting, disputes). Only our copies (`billing_customers`, `subscriptions`,
  `match_unlocks`) are deleted.
- **Webhook afterwards:** Stripe then sends `customer.subscription.deleted` for a user who no
  longer exists. `record_subscription()` refuses it with `22023`, so `stripe-webhook` answers
  `200 ignored: refused` and Stripe doesn't retry. That's expected in the webhook logs.
- **Refunds:** none automatically. To refund someone by hand, use the Stripe dashboard.

## Setup

1. Run `supabase/migrations/20261216100000_delete_account.sql` in the SQL editor. It prints
   (`NOTICE`) every foreign key it switches to `ON DELETE CASCADE`, and ends with a self-check.
2. Secrets (Resend, for the confirmation email; the Stripe key is already set):
   ```bash
   npx supabase secrets set --project-ref <ref> RESEND_API_KEY=re_...
   # optional, this is the default:
   npx supabase secrets set --project-ref <ref> ACCOUNT_EMAIL_FROM="AniMatch Aura <noreply@animatchaura.com>"
   ```
   The Resend key must belong to the Resend account where `animatchaura.com` is a verified
   domain, or Resend refuses the sender. A missing key or a Resend error is only logged: the
   account is still deleted.
3. Deploy (with JWT verification on, the default):
   ```bash
   npx supabase functions deploy delete-account --project-ref <ref>
   ```

## Test it

1. Test user with a trialing subscription and a match → Account menu → "Delete account" →
   type `DELETE` → the app signs out and shows "Your account was deleted".
2. Stripe: the subscription is `canceled` (no refund, no invoice). The webhook shows
   `200 ignored`.
3. The other person: a notification "{name} is no longer on AniMatch Aura", and the match is
   gone from Compatibility.
4. The deleted user's inbox: "Your AniMatch Aura account is deleted".
5. SQL editor: nothing left for that id in `profiles`, `user_quiz_results`, `invites`,
   `compatibility_results`, `notifications` (except the other person's `account_deleted`
   row), `subscriptions`, `auth.users`.
