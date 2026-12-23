import {
  RESEND_COOLDOWN_SECONDS,
  buildResendRequest,
  classifySignUp,
  getEmailConfirmationRedirect,
  getResendCooldownRemaining,
  readLoginParams,
} from '../signUpFlow';

describe('classifySignUp', () => {
  it('sees an existing confirmed account: user with empty identities, no error', () => {
    expect(classifySignUp({ error: null, user: { identities: [] }, session: null })).toBe('alreadyRegistered');
  });

  it('sees an existing account when Supabase does answer with an error (confirmation off)', () => {
    expect(classifySignUp({ error: { message: 'User already registered' }, user: null, session: null })).toBe(
      'alreadyRegistered'
    );
  });

  it('treats a new or still unconfirmed account (identities present, no session) as "check your email"', () => {
    expect(classifySignUp({ error: null, user: { identities: [{}] }, session: null })).toBe('needsEmailConfirmation');
  });

  it('signs in when a session comes back (confirmation off)', () => {
    expect(classifySignUp({ error: null, user: { identities: [{}] }, session: { access_token: 'x' } })).toBe('signedIn');
  });

  it('keeps other errors as errors', () => {
    expect(classifySignUp({ error: { message: 'Password too weak' }, user: null, session: null })).toBe('error');
  });
});

describe('confirmation redirect and resend', () => {
  it('lands on the sign-in screen with the confirmed notice flag', () => {
    expect(getEmailConfirmationRedirect('https://animatchaura.com')).toBe('https://animatchaura.com/login?confirmed=1');
    expect(getEmailConfirmationRedirect('https://animatchaura.com/')).toBe('https://animatchaura.com/login?confirmed=1');
  });

  it('builds the resend request for the Auth API', () => {
    const { url, init } = buildResendRequest('https://x.supabase.co/', 'anon', ' a@b.com ', 'https://s.com/login?confirmed=1');
    expect(url).toBe('https://x.supabase.co/auth/v1/resend?redirect_to=https%3A%2F%2Fs.com%2Flogin%3Fconfirmed%3D1');
    expect(init.method).toBe('POST');
    expect(init.headers.apikey).toBe('anon');
    expect(JSON.parse(init.body)).toEqual({ type: 'signup', email: 'a@b.com' });
  });

  it('counts the cooldown down from the last send', () => {
    expect(getResendCooldownRemaining(null, 1000)).toBe(0);
    expect(getResendCooldownRemaining(1000, 1000)).toBe(RESEND_COOLDOWN_SECONDS);
    expect(getResendCooldownRemaining(1000, 1000 + 59_500)).toBe(1);
    expect(getResendCooldownRemaining(1000, 1000 + 60_000)).toBe(0);
  });
});

describe('readLoginParams', () => {
  it('prefills a plain email and detects the confirmed flag', () => {
    expect(readLoginParams({ email: ' a@b.com ', confirmed: '1' })).toEqual({ email: 'a@b.com', confirmed: true });
  });
  it('ignores arrays and missing values', () => {
    expect(readLoginParams({ email: ['a@b.com'], confirmed: '0' })).toEqual({ email: '', confirmed: false });
    expect(readLoginParams({})).toEqual({ email: '', confirmed: false });
  });
});
