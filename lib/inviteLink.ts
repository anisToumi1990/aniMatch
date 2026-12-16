/**
 * Invite by share link: pure helpers (no Supabase or storage import, so Jest can test them).
 * Database side: supabase/migrations/20261207090000_invite_links.sql.
 *
 * TODO (later): app deep links / universal links on animatchaura.com so the link opens the
 * native app, and invite emails via Resend. For now the link always opens the web app.
 */
import { RELATIONSHIP_TYPES } from './compatibilityV2';
import { formatRelationshipType } from './compatibility';
import { APP_NAME } from '@/constants/Brand';

export type InviteRelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export const INVITE_RELATIONSHIP_TYPES: readonly InviteRelationshipType[] = RELATIONSHIP_TYPES;

/** Web app the links point to when there's no browser origin (native). */
export const DEFAULT_INVITE_ORIGIN = 'https://animatch-df5b1.web.app';

/** Static route (no Firebase rewrite needed): /invite?t=<token>. */
export const INVITE_PATH = '/invite';

/** Links work for 14 days (create_invite_link). */
export const INVITE_LINK_TTL_DAYS = 14;

/** Tokens are 64 lowercase hex characters (create_invite_link). */
const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

/** The token from a `t` search param, or null when it's missing or malformed. */
export function parseInviteToken(value: string | string[] | null | undefined): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first !== 'string') return null;
  const token = first.trim().toLowerCase();
  return TOKEN_PATTERN.test(token) ? token : null;
}

export function isInviteRelationshipType(value: unknown): value is InviteRelationshipType {
  return typeof value === 'string' && (RELATIONSHIP_TYPES as readonly string[]).includes(value);
}

/** "https://animatch-df5b1.web.app/invite?t=…" (trailing slashes on the origin are dropped). */
export function buildInviteUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${INVITE_PATH}?t=${encodeURIComponent(token)}`;
}

export function buildInviteShareMessage(inviterFirstName: string, url: string): string {
  return `${inviterFirstName} invited you to see how you two match on ${APP_NAME}: ${url}`;
}

/** "Lover", "Business partner", "Family". */
export function formatInviteRelationshipType(relationshipType: string): string {
  return formatRelationshipType(relationshipType);
}

/** get_invite_preview statuses. */
export type InvitePreviewStatus = 'valid' | 'expired' | 'used' | 'not_found';

export interface InvitePreview {
  status: InvitePreviewStatus;
  inviterFirstName: string | null;
  relationshipType: InviteRelationshipType | null;
}

/** claim_invite statuses. */
export type InviteClaimStatus =
  | 'claimed'
  | 'expired'
  | 'used'
  | 'not_found'
  | 'own_invite'
  | 'already_matched'
  | 'email_not_confirmed';

export interface InviteClaimResult {
  status: InviteClaimStatus;
  inviterFirstName: string | null;
  inviterUserId: string | null;
  relationshipType: InviteRelationshipType | null;
  compatibilityResultId: number | null;
  hasQuizResult: boolean;
}

const PREVIEW_STATUSES: InvitePreviewStatus[] = ['valid', 'expired', 'used', 'not_found'];
const CLAIM_STATUSES: InviteClaimStatus[] = [
  'claimed',
  'expired',
  'used',
  'not_found',
  'own_invite',
  'already_matched',
  'email_not_confirmed',
];

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

/** Reads get_invite_preview's jsonb. Anything unexpected counts as not_found. */
export function parseInvitePreview(raw: unknown): InvitePreview {
  const record = asRecord(raw);
  const status = PREVIEW_STATUSES.find(value => value === record.status) ?? 'not_found';
  return {
    status,
    inviterFirstName: status === 'not_found' ? null : asNonEmptyString(record.inviter_first_name),
    relationshipType: isInviteRelationshipType(record.relationship_type) ? record.relationship_type : null,
  };
}

/** Reads claim_invite's jsonb. Throws on a shape it doesn't know (treated like a network error: retried). */
export function parseInviteClaimResult(raw: unknown): InviteClaimResult {
  const record = asRecord(raw);
  const status = CLAIM_STATUSES.find(value => value === record.status);
  if (!status) throw new Error('Unexpected claim_invite response');
  const resultId = record.compatibility_result_id;
  return {
    status,
    inviterFirstName: asNonEmptyString(record.inviter_first_name),
    inviterUserId: asNonEmptyString(record.inviter_user_id),
    relationshipType: isInviteRelationshipType(record.relationship_type) ? record.relationship_type : null,
    compatibilityResultId: typeof resultId === 'number' && Number.isFinite(resultId) ? resultId : null,
    hasQuizResult: record.has_quiz_result === true,
  };
}

/** Claim outcomes that won't change on a retry: the stored link is dropped. */
export function isFinalClaimStatus(status: InviteClaimStatus): boolean {
  return status !== 'email_not_confirmed';
}

export interface InviteProblem {
  title: string;
  message: string;
}

/** Friendly copy for a link that can't be used. Null for valid / claimed. */
export function getInviteProblem(
  status: InvitePreviewStatus | InviteClaimStatus,
  inviterFirstName: string | null
): InviteProblem | null {
  const askName = inviterFirstName ? `Ask ${inviterFirstName}` : 'Ask them';
  switch (status) {
    case 'expired':
      return {
        title: 'This invite has expired',
        message: `Invite links work for ${INVITE_LINK_TTL_DAYS} days. ${askName} to send you a new one.`,
      };
    case 'used':
      return {
        title: 'This invite was already used',
        message: `Each invite link works once. ${askName} to send you a new one.`,
      };
    case 'not_found':
      return {
        title: "We couldn't find this invite",
        message: 'Check that you opened the whole link, or ask for a new one.',
      };
    case 'own_invite':
      return {
        title: "That's your own invite",
        message: 'Send it to someone else to see how you two match.',
      };
    case 'already_matched':
      return {
        title: inviterFirstName ? `You're already matched with ${inviterFirstName}` : "You're already matched",
        message: 'Your match is waiting in Compatibility.',
      };
    case 'email_not_confirmed':
      return {
        title: 'Confirm your email first',
        message: "Once your email is confirmed, we'll add this invite to your account.",
      };
    default:
      return null;
  }
}

/** Where to go after a claim: the match (opens locked until paid), else the quiz. */
export type InviteClaimDestination =
  | { pathname: '/compatibility'; params: { resultId?: string; withUser?: string; relationshipType?: string } }
  | { pathname: '/quiz' };

export function getClaimDestination(result: InviteClaimResult): InviteClaimDestination {
  if (!result.hasQuizResult && result.status === 'claimed') return { pathname: '/quiz' };
  if (result.compatibilityResultId !== null) {
    return { pathname: '/compatibility', params: { resultId: String(result.compatibilityResultId) } };
  }
  if (result.inviterUserId && result.relationshipType) {
    return {
      pathname: '/compatibility',
      params: { withUser: result.inviterUserId, relationshipType: result.relationshipType },
    };
  }
  return { pathname: '/compatibility', params: {} };
}
