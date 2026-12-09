import { formatMemberSince, getAccountSubtitle } from '../accountHeader';

describe('formatMemberSince', () => {
  it('formats the month and year', () => {
    expect(formatMemberSince('2026-03-15T10:00:00Z')).toBe('Mar 2026');
  });
  it('returns null for missing or invalid dates', () => {
    expect(formatMemberSince(null)).toBeNull();
    expect(formatMemberSince(undefined)).toBeNull();
    expect(formatMemberSince('not a date')).toBeNull();
  });
});

describe('getAccountSubtitle', () => {
  it('combines the animal and the sign-up month', () => {
    expect(getAccountSubtitle('Fox', '2026-03-15T10:00:00Z')).toBe('Fox · member since Mar 2026');
  });
  it('drops whatever is missing', () => {
    expect(getAccountSubtitle(null, '2026-03-15T10:00:00Z')).toBe('Member since Mar 2026');
    expect(getAccountSubtitle('Fox', null)).toBe('Fox');
    expect(getAccountSubtitle('  ', undefined)).toBeNull();
  });
});
