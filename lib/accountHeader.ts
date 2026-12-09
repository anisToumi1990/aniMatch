/** Account menu header line (pure): "{Animal} · member since {Mon YYYY}". */

/** "Dec 2026", or null for a missing / invalid date. */
export function formatMemberSince(iso: string | null | undefined, locale?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(locale ?? 'en-GB', { month: 'short', year: 'numeric' });
}

/** Under the name: the aura animal (once the quiz is done) and the sign-up month. */
export function getAccountSubtitle(
  animalName: string | null | undefined,
  createdAt: string | null | undefined,
  locale?: string,
): string | null {
  const since = formatMemberSince(createdAt, locale);
  const animal = animalName?.trim() || null;
  if (animal && since) return `${animal} · member since ${since}`;
  if (animal) return animal;
  if (since) return `Member since ${since}`;
  return null;
}
