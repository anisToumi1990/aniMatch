# Legal + support pages

> **The texts are a DRAFT for legal review.** They were written to be plain and accurate to what the app does today, but they have not been checked by a lawyer. Review them (GDPR / Spanish law, consumer rules for subscriptions, app-store requirements) before launch, and fill in the placeholders.

## Before launch

- Company details (`LEGAL_ADDRESS`, `LEGAL_NIF` in `constants/legal/index.ts`) are filled in: Plaça de Gal·la Placídia 5, 08006 Barcelona, NIF B23991235. Check them against the company's registration. Controller: Trabelsi Consulting S.L. Contact: `support@animatchaura.com` (the mailbox must exist).
- Update `LEGAL_LAST_UPDATED` whenever a text changes.
- Have the texts reviewed. Points worth a lawyer's eye: legal bases for quiz data (personality data, not special-category in itself but treated carefully), the international transfers wording (Supabase region, Stripe, Resend, Google), retention of invoices, withdrawal right for digital content, the liability cap, jurisdiction wording, and the "we tell the other person you left" notification.
- Paste the updated footers of `supabase/templates/*.html` into the Supabase dashboard (see `docs/auth-emails.md`).
- Re-read both pages when the mobile apps launch: the privacy policy already mentions Apple / Google in-app purchases, RevenueCat and Expo push as planned, and the terms must cover store billing and cancellation.
- The "I forgot my password" FAQ says to email support, because the app has no self-service reset yet. Update it when one exists.

## Where things are

- Routes (static, no group, open to everyone signed in or out): `app/privacy.tsx`, `app/terms.tsx`, `app/support.tsx` → `dist/privacy.html`, `dist/terms.html`, `dist/support.html` (Firebase `cleanUrls`). `AuthGuard` (`app/_layout.tsx`) lets the segments `privacy`, `terms` and `support` through, like `invite`.
- Texts: `constants/legal/privacy.ts`, `terms.ts`, `support.ts` (plain data: sections of paragraphs and bullets), shared facts in `constants/legal/index.ts`. Prices in the terms match `lib/subscription.ts` (€1.99, €6.99 / €69.99, 7-day trial): change both together.
- Layout: `components/legal/LegalPage.tsx` (back button, title, date, sections, mailto link, links to the other pages). Link helpers: `components/legal/LegalLinks.tsx` (`LegalLinks` = "Privacy · Terms · Support", `LegalConsent` = "By continuing you agree to the Terms and Privacy policy").
- Links from: the account menu (under "Delete account"), the welcome screen and the sign-up form (consent line), the paywall (under the cancel note; required for subscriptions) and the footer of the 5 auth emails (absolute links to `https://animatch-df5b1.web.app/...`; change `LEGAL_SITE_ORIGIN` and the templates if the domain changes).
- Rules for the texts: plain language, no zodiac / fate wording, no he/she. Anything that changes what data is collected or who processes it must be reflected in the privacy policy.
