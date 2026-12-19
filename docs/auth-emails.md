# Auth emails (Supabase)

Branded HTML for Supabase Auth's emails. The files live in `supabase/templates/`. Supabase doesn't read them from the repo, so paste them into the dashboard by hand.

**Where:** Supabase dashboard → **Authentication → Emails → Templates**. Each template has a tab with a **Subject** field and a **Message body** (HTML source) field. Paste the subject below into Subject and the whole file into Message body, then **Save**.

| Dashboard tab | Subject | File |
|---|---|---|
| Confirm signup | `Confirm your email for AniMatch Aura` | `supabase/templates/confirm-signup.html` |
| Reset password | `Reset your AniMatch Aura password` | `supabase/templates/reset-password.html` |
| Magic link | `Your AniMatch Aura login link` | `supabase/templates/magic-link.html` |
| Change email address | `Confirm your new email for AniMatch Aura` | `supabase/templates/change-email.html` |
| Invite user | `You're invited to AniMatch Aura` | `supabase/templates/invite-user.html` |

## How the templates are built

- One button and a plain-text fallback link, both `{{ .ConfirmationURL }}`. Change email also shows `{{ .Email }}` → `{{ .NewEmail }}`.
- Inline CSS and table layout only, because email clients strip `<style>` and flexbox. Max width 480px.
- Dark card on a dark background, set with `bgcolor` attributes as well as CSS, so it stays dark and readable when the client is in light mode (including Outlook). Colors come from `constants/Colors.ts`: the button is the app's light pill.
- Logo: `https://animatch-df5b1.web.app/apple-touch-icon.png` (absolute URL, served by Firebase Hosting). If the hosting domain changes, update the `src` in all 5 files.
- "Expires in 1 hour" matches the project's email OTP expiry (Authentication settings). Change the text if that setting changes.
- The footer also links to the Privacy policy, Terms and Support pages (`https://animatch-df5b1.web.app/privacy|terms|support`, see `docs/legal-pages.md`).
- Tone: clear first, witty second. No zodiac or fate words, no he/she.
- The footer says why the person got the email. It's adapted for each email (signed up, reset, log in, change of email, invite), because "someone signed up" would be wrong in a reset email.

## Sender name

Templates don't set the sender. With Supabase's built-in email service the sender is Supabase's own and can't be changed, and it's rate-limited and meant for testing. To send as "AniMatch Aura", set up custom SMTP (for example Resend) under **Authentication → Emails → SMTP Settings** and set **Sender name** to `AniMatch Aura`.

## Testing

Send yourself each email from the app (sign up, "Forgot password") or from **Authentication → Users** (invite, send magic link). Check one in Gmail (web and mobile) and one in Apple Mail, in both light and dark mode.
