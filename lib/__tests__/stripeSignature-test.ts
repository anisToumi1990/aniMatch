import { createHmac } from 'crypto';
import {
  parseStripeSignatureHeader,
  verifyStripeSignature,
} from '../../supabase/functions/_shared/stripeSignature';

// Test values only (not a real secret).
const SECRET = 'whsec_test_secret';
const PAYLOAD = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' });
const NOW = 1_765_000_000;

/** Reference signature computed independently with Node's crypto. */
function sign(payload: string, timestamp: number, secret = SECRET): string {
  return createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
}

describe('parseStripeSignatureHeader', () => {
  it('reads t and every v1, ignoring v0 and junk', () => {
    expect(parseStripeSignatureHeader('t=123,v1=abc,v0=def,v1=ABC0,x')).toEqual({
      timestamp: 123,
      signatures: ['abc', 'abc0'],
    });
  });

  it('rejects headers without a timestamp or a v1 signature', () => {
    expect(parseStripeSignatureHeader(null)).toBeNull();
    expect(parseStripeSignatureHeader('v1=abc')).toBeNull();
    expect(parseStripeSignatureHeader('t=123,v0=abc')).toBeNull();
  });
});

describe('verifyStripeSignature', () => {
  it('accepts a correct signature', async () => {
    const header = `t=${NOW},v1=${sign(PAYLOAD, NOW)}`;
    await expect(verifyStripeSignature(PAYLOAD, header, SECRET, NOW)).resolves.toBe('valid');
  });

  it('accepts when one of several v1 signatures matches (secret rotation)', async () => {
    const header = `t=${NOW},v1=${sign(PAYLOAD, NOW, 'whsec_old')},v1=${sign(PAYLOAD, NOW)}`;
    await expect(verifyStripeSignature(PAYLOAD, header, SECRET, NOW)).resolves.toBe('valid');
  });

  it('rejects a changed body, a wrong secret or a changed timestamp', async () => {
    const header = `t=${NOW},v1=${sign(PAYLOAD, NOW)}`;
    await expect(verifyStripeSignature(`${PAYLOAD} `, header, SECRET, NOW)).resolves.toBe('mismatch');
    await expect(verifyStripeSignature(PAYLOAD, header, 'whsec_other', NOW)).resolves.toBe('mismatch');
    await expect(
      verifyStripeSignature(PAYLOAD, `t=${NOW + 1},v1=${sign(PAYLOAD, NOW)}`, SECRET, NOW)
    ).resolves.toBe('mismatch');
  });

  it('rejects signatures older than 5 minutes (replays)', async () => {
    const old = NOW - 301;
    const header = `t=${old},v1=${sign(PAYLOAD, old)}`;
    await expect(verifyStripeSignature(PAYLOAD, header, SECRET, NOW)).resolves.toBe('expired');
  });

  it('rejects a missing header or secret', async () => {
    await expect(verifyStripeSignature(PAYLOAD, null, SECRET, NOW)).resolves.toBe('missing');
    await expect(verifyStripeSignature(PAYLOAD, `t=${NOW},v1=${sign(PAYLOAD, NOW)}`, '', NOW)).resolves.toBe('missing');
  });
});
