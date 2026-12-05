import { parseCheckoutReturn, pollUntil } from '../matchUnlock';
import { getNotificationText } from '../../constants/notificationCopy';

const noWait = () => Promise.resolve();

describe('pollUntil', () => {
  it('stops as soon as the check passes', async () => {
    const check = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(pollUntil(check, { attempts: 5, wait: noWait })).resolves.toBe(true);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('gives up after the last attempt, without waiting after it', async () => {
    const check = jest.fn().mockResolvedValue(false);
    const wait = jest.fn(noWait);
    await expect(pollUntil(check, { attempts: 3, intervalMs: 10, wait })).resolves.toBe(false);
    expect(check).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledWith(10);
  });

  it('treats errors as "not yet"', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const check = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(true);
    await expect(pollUntil(check, { attempts: 3, wait: noWait })).resolves.toBe(true);
  });

  it('stops when cancelled', async () => {
    const check = jest.fn().mockResolvedValue(false);
    await expect(pollUntil(check, { attempts: 5, wait: noWait, isCancelled: () => true })).resolves.toBe(false);
    expect(check).not.toHaveBeenCalled();
  });
});

describe('parseCheckoutReturn', () => {
  it('reads success / cancel only', () => {
    expect(parseCheckoutReturn('success')).toBe('success');
    expect(parseCheckoutReturn(['cancel'])).toBe('cancel');
    expect(parseCheckoutReturn('paid')).toBeNull();
    expect(parseCheckoutReturn(undefined)).toBeNull();
  });
});

describe('match_ready notification', () => {
  it('names the person and never shows a score', () => {
    const text = getNotificationText('match_ready', {
      actor_name: 'Sam',
      actor_animal: 'Fox',
      // Old rows had a score; it must not appear.
      ...({ score: 87 } as object),
    });
    expect(text.title).toBe('Your match with Sam is ready');
    expect(`${text.title} ${text.body}`).not.toMatch(/\d+\s*%|\?\?%/);
  });

  it('falls back to "Someone"', () => {
    expect(getNotificationText('match_ready', {}).title).toBe('Your match with Someone is ready');
  });
});
