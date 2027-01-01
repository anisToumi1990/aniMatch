import {
  INVITE_EMAIL_LIMITS,
  buildInviteEmail,
  createOptOutToken,
  hashInviteEmail,
  inviterFirstName,
  isValidInviteEmail,
  looksLikeOptOutToken,
  normaliseEmail,
  verifyOptOutToken,
} from '../../supabase/functions/_shared/inviteEmail';
import {
  getInviteEmailMessage,
  getSendInviteEmailErrorMessage,
  parseOptOutToken,
  parseSendInviteEmailResponse,
} from '../inviteEmail';

const SECRET = 'test-secret';
const TOKEN = 'a'.repeat(64);

describe('addresses', () => {
  it('accepts normal addresses and rejects broken ones', () => {
    expect(isValidInviteEmail('Ana@Example.com')).toBe(true);
    expect(isValidInviteEmail(' ana@example.com ')).toBe(true);
    expect(isValidInviteEmail('ana@example')).toBe(false);
    expect(isValidInviteEmail('ana example@x.com')).toBe(false);
    expect(isValidInviteEmail('a@b.com, c@d.com')).toBe(false);
    expect(isValidInviteEmail('')).toBe(false);
    expect(isValidInviteEmail(42)).toBe(false);
    expect(isValidInviteEmail(`${'a'.repeat(250)}@x.com`)).toBe(false);
  });
  it('normalises case and spaces', () => {
    expect(normaliseEmail('  Ana@Example.COM ')).toBe('ana@example.com');
  });
});

describe('address hash and opt-out token', () => {
  it('is the same for every spelling of an address, and keyed by the secret', async () => {
    const a = await hashInviteEmail(SECRET, 'Ana@Example.com');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashInviteEmail(SECRET, ' ana@example.com ')).toBe(a);
    expect(await hashInviteEmail('other', 'ana@example.com')).not.toBe(a);
    expect(a).not.toContain('ana');
  });

  it('verifies a token it made, and returns the address hash', async () => {
    const token = await createOptOutToken(SECRET, 'ana@example.com');
    expect(looksLikeOptOutToken(token)).toBe(true);
    expect(token).not.toContain('@');
    expect(await verifyOptOutToken(SECRET, token)).toBe(await hashInviteEmail(SECRET, 'ana@example.com'));
  });

  it('rejects a forged, altered or differently keyed token', async () => {
    const token = await createOptOutToken(SECRET, 'ana@example.com');
    const [hash] = token.split('.');
    expect(await verifyOptOutToken('other', token)).toBeNull();
    expect(await verifyOptOutToken(SECRET, `${hash}.${'0'.repeat(64)}`)).toBeNull();
    const otherHash = await hashInviteEmail(SECRET, 'bob@example.com');
    expect(await verifyOptOutToken(SECRET, `${otherHash}.${token.split('.')[1]}`)).toBeNull();
    expect(await verifyOptOutToken(SECRET, 'nope')).toBeNull();
    expect(await verifyOptOutToken(SECRET, null)).toBeNull();
  });

  it('the app reads the same token shape', async () => {
    const token = await createOptOutToken(SECRET, 'ana@example.com');
    expect(parseOptOutToken(token)).toBe(token);
    expect(parseOptOutToken(token.toUpperCase())).toBe(token);
    expect(parseOptOutToken('abc')).toBeNull();
    expect(parseOptOutToken(undefined)).toBeNull();
  });
});

describe('inviterFirstName', () => {
  it('uses the first word of the full name', () => {
    expect(inviterFirstName('Lina Ben Salah', 'l@x.com')).toBe('Lina');
  });
  it('falls back to the email name, then "Someone", when full_name is empty', () => {
    expect(inviterFirstName('', 'test4@example.com')).toBe('test4');
    expect(inviterFirstName('   ', 'test4@example.com')).toBe('test4');
    expect(inviterFirstName(null, 'test4@example.com')).toBe('test4');
    expect(inviterFirstName(null, null)).toBe('Someone');
    expect(inviterFirstName('', '@example.com')).toBe('Someone');
  });
  it('strips line breaks (it goes into a subject) and is capped', () => {
    expect(inviterFirstName('Ana\r\nBcc: x@y.com', null)).toBe('Ana');
    expect(inviterFirstName('A'.repeat(100), null)).toHaveLength(40);
  });
});

describe('buildInviteEmail', () => {
  const input = {
    inviterName: 'Lina',
    relationshipType: 'lover' as const,
    inviteUrl: `https://animatchaura.com/invite?t=${TOKEN}`,
    optOutUrl: `https://animatchaura.com/unsubscribe?t=${'b'.repeat(64)}.${'c'.repeat(64)}`,
  };

  it('names the inviter, links the invite and has an opt-out line, in html and text', () => {
    const email = buildInviteEmail(input);
    expect(email.subject).toBe('Lina wants to see how you two match on AniMatch Aura');
    for (const body of [email.html, email.text]) {
      expect(body).toContain('Lina');
      expect(body).toContain(input.inviteUrl);
      expect(body).toContain(input.optOutUrl);
      expect(body).toContain('Stop these emails');
      expect(body).toContain('lovers');
    }
    expect(email.text).toContain('support@animatchaura.com');
  });

  it('escapes the name in the html', () => {
    const email = buildInviteEmail({ ...input, inviterName: '<b>Lina</b> & "co"' });
    expect(email.html).not.toContain('<b>Lina</b>');
    expect(email.html).toContain('&lt;b&gt;Lina&lt;/b&gt; &amp; &quot;co&quot;');
  });

  it('says "Someone" for an empty name and words each relationship type', () => {
    expect(buildInviteEmail({ ...input, inviterName: '  ' }).subject.startsWith('Someone ')).toBe(true);
    expect(buildInviteEmail({ ...input, relationshipType: 'business_partner' }).text).toContain('business partners');
    expect(buildInviteEmail({ ...input, relationshipType: 'family' }).text).toContain('as family');
  });

  it('never uses words the legal / content rules avoid', () => {
    const { html, text } = buildInviteEmail(input);
    expect(`${html} ${text}`).not.toMatch(/together|\bhe\b|\bshe\b|zodiac|fate/i);
  });
});

describe('limits', () => {
  it('match the numbers in the migration', () => {
    expect(INVITE_EMAIL_LIMITS).toEqual({ perUserPerDay: 10, globalPerDay: 30, repeatDays: 90 });
    const sql = require('fs').readFileSync(require('path').join(__dirname, '../../supabase/migrations/20270101090000_invite_emails.sql'), 'utf8');
    expect(sql).toContain(">= 10 then");
    expect(sql).toContain(">= 30 then");
    expect(sql).toContain("interval '90 days'");
    // The 90-day promise in the privacy policy: pruned by the purge job and on every send.
    const prunes = sql.match(/delete from public\.invite_email_log where created_at < now\(\) - interval '90 days'/g) ?? [];
    expect(prunes).toHaveLength(2);
  });
});

describe('parseSendInviteEmailResponse', () => {
  it('reads each success status with its token', () => {
    for (const status of ['sent', 'email_failed', 'daily_limit', 'global_limit', 'not_emailed']) {
      expect(parseSendInviteEmailResponse(200, { status, token: TOKEN, inviteId: 3 })).toEqual({
        kind: 'ok',
        result: { status, token: TOKEN },
      });
    }
  });
  it('treats a 200 without a good token or status as a server error', () => {
    expect(parseSendInviteEmailResponse(200, { status: 'sent' })).toEqual({ kind: 'error', error: 'server_error' });
    expect(parseSendInviteEmailResponse(200, { status: 'weird', token: TOKEN })).toEqual({ kind: 'error', error: 'server_error' });
    expect(parseSendInviteEmailResponse(200, null)).toEqual({ kind: 'error', error: 'server_error' });
  });
  it('passes error codes through', () => {
    expect(parseSendInviteEmailResponse(429, { error: 'link_limit' })).toEqual({ kind: 'error', error: 'link_limit' });
    expect(parseSendInviteEmailResponse(500, undefined)).toEqual({ kind: 'error', error: 'server_error' });
  });
});

describe('messages', () => {
  it('names the address only when the email went out; warns otherwise and points to the link', () => {
    expect(getInviteEmailMessage('sent', 'ana@example.com')).toMatchObject({ isWarning: false });
    expect(getInviteEmailMessage('sent', 'ana@example.com').text).toContain('ana@example.com');
    for (const status of ['email_failed', 'daily_limit', 'global_limit', 'not_emailed'] as const) {
      const message = getInviteEmailMessage(status, 'ana@example.com');
      expect(message.isWarning).toBe(true);
      expect(message.text).not.toContain('ana@example.com');
      expect(message.text).toContain('link');
    }
  });
  it('has a message for each error code', () => {
    for (const code of ['invalid_email', 'own_email', 'invalid_type', 'has_account', 'already_invited', 'link_limit', 'email_not_confirmed']) {
      expect(getSendInviteEmailErrorMessage(code)).not.toBe('Failed to send invite.');
    }
    expect(getSendInviteEmailErrorMessage('server_error')).toBe('Failed to send invite.');
  });
});
