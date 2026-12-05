# Paid match details: setup (Stripe test mode)

What runs where: `supabase/migrations/20261205100000_match_unlocks.sql` (database rules),
`supabase/functions/create-checkout-session` and `supabase/functions/stripe-webhook`
(Edge Functions), and the app (`app/(tabs)/compatibility.tsx`). Keys only ever go into
Supabase secrets. Never put them in the repo, in `.env` or in `.env.example`.

`<ref>` below is the Supabase project ref: the `xxxx` in `https://xxxx.supabase.co`
(`EXPO_PUBLIC_SUPABASE_URL`).

## 1. Stripe (test mode)

1. Create a Stripe account (or use yours) and keep the **Test mode** toggle on.
2. Product catalog → **Add product**: name "AniMatch match details", **one-off** price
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

## Before going live (not now)

Switch to live keys and a live webhook endpoint, set `STRIPE_ALLOW_LIVE=true`, and review
refunds, VAT/receipts and the store rules for in-app purchases on iOS / Android.
