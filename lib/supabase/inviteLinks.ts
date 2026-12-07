/**
 * Invite links: the three RPCs from 20261207090000_invite_links.sql.
 * The tables are never read directly (anon has no access to invites).
 */
import { supabase } from './index';
import {
  InviteClaimResult,
  InvitePreview,
  InviteRelationshipType,
  parseInviteClaimResult,
  parseInvitePreview,
} from '../inviteLink';

export interface CreatedInviteLink {
  token: string;
  inviteId: number;
  expiresAt: string;
}

/** Thrown by createInviteLink when the user made too many links in the last 24 hours. */
export class InviteLinkRateLimitError extends Error {
  constructor() {
    super("You've created a lot of invite links today. Please try again tomorrow.");
    this.name = 'InviteLinkRateLimitError';
  }
}

export async function createInviteLink(relationshipType: InviteRelationshipType): Promise<CreatedInviteLink> {
  const { data, error } = await supabase.rpc('create_invite_link', { p_relationship_type: relationshipType });
  if (error) {
    if (error.hint === 'rate_limited') throw new InviteLinkRateLimitError();
    throw new Error(error.message || 'Could not create the invite link');
  }
  const record = (data ?? {}) as unknown as Record<string, unknown>;
  if (typeof record.token !== 'string' || typeof record.invite_id !== 'number') {
    throw new Error('Unexpected create_invite_link response');
  }
  return { token: record.token, inviteId: record.invite_id, expiresAt: String(record.expires_at ?? '') };
}

/** Works signed out: only the inviter's first name, the relationship type and the status. */
export async function getInvitePreview(token: string): Promise<InvitePreview> {
  const { data, error } = await supabase.rpc('get_invite_preview', { p_token: token });
  if (error) throw new Error(error.message || 'Could not load the invite');
  return parseInvitePreview(data);
}

/** Signed in only. Safe to call again with the same token (returns claimed). */
export async function claimInvite(token: string): Promise<InviteClaimResult> {
  const { data, error } = await supabase.rpc('claim_invite', { p_token: token });
  if (error) throw new Error(error.message || 'Could not accept the invite');
  return parseInviteClaimResult(data);
}
