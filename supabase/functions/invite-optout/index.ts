// invite-optout: permanently stops invite emails to an address. Public (deploy with
// --no-verify-jwt): the token in the invite email is the credential.
//
// POST ?t=<token>  or  POST { token }
//   → 200 { optedOut: true }    400 { error: 'invalid_token' }    500 { error: 'server_error' }
// GET does nothing (405). Email scanners and link previews only ever send GET, so opening the
// link can never opt anyone out. Two callers POST:
//   - the /unsubscribe page, after the person presses "Stop these emails";
//   - mail clients' one-click unsubscribe (List-Unsubscribe-Post, RFC 8058).
//
// The token holds a keyed hash of the address plus a signature (_shared/inviteEmail.ts), so it
// can't be forged without INVITE_OPTOUT_SECRET, holds no address and never expires.

// eslint-disable-next-line import/no-unresolved
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { corsHeaders, json, requireEnv } from '../_shared/http.ts';
import { verifyOptOutToken } from '../_shared/inviteEmail.ts';

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, corsHeaders);

  try {
    const fromQuery = new URL(request.url).searchParams.get('t');
    const body = fromQuery ? null : await request.json().catch(() => null);
    const hash = await verifyOptOutToken(requireEnv('INVITE_OPTOUT_SECRET'), fromQuery ?? body?.token);
    if (!hash) return json({ error: 'invalid_token' }, 400, corsHeaders);

    const admin = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await admin
      .from('invite_email_suppressions')
      .upsert({ email_hash: hash }, { onConflict: 'email_hash', ignoreDuplicates: true });
    if (error) throw error;
    return json({ optedOut: true }, 200, corsHeaders);
  } catch (error) {
    console.error('invite-optout: failed', error);
    return json({ error: 'server_error' }, 500, corsHeaders);
  }
});
