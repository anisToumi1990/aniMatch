/**
 * All notification texts, in one place so in-app, push and email can share
 * them. The app renders notifications from here using `type` + `data`.
 *
 * The database triggers (supabase/migrations/*_friend_notifications.sql;
 * notify_match_ready() since *_match_unlocks.sql) also write the same texts into
 * notifications.title / body, as a fallback for other clients. If you change a
 * text here, change it there too.
 *
 * match_ready never mentions the score: match details are paid (lib/matchUnlock.ts).
 */

import { FALLBACK_NAME } from '@/lib/names';
import { getAuraEmoji } from '@/constants/AuraEmoji';

export { AURA_EMOJI } from '@/constants/AuraEmoji';

export type NotificationType = 'invite_received' | 'invite_accepted' | 'match_ready';

/** Values the triggers store in notifications.data. All optional. */
export interface NotificationData {
  /** First name of the other person (email name, then "Someone", when there's no full name). */
  actor_name?: string | null;
  /** The other person's aura animal, e.g. "Fox", when known. */
  actor_animal?: string | null;
  relationship_type?: string | null;
  invite_id?: number | null;
  compatibility_result_id?: number | null;
}

export interface NotificationText {
  title: string;
  body: string;
}

const COPY: Record<NotificationType, (data: NotificationData) => NotificationText> = {
  invite_received: data => ({
    title: 'New invite 👀',
    body: `${data.actor_name || FALLBACK_NAME} wants to know how you two match. Brave. 👀`,
  }),
  invite_accepted: data => ({
    title: `Invite accepted ${getAuraEmoji(data.actor_animal)}`,
    body: `${data.actor_name || FALLBACK_NAME} said yes. Now the quiz decides your fate.`,
  }),
  match_ready: data => ({
    title: `Your match with ${data.actor_name || FALLBACK_NAME} is ready`,
    body: 'See how your auras match 👀',
  }),
};

export function isNotificationType(type: string | null | undefined): type is NotificationType {
  return type === 'invite_received' || type === 'invite_accepted' || type === 'match_ready';
}

/** Title and body for a notification type, filled in with its data. */
export function getNotificationText(type: NotificationType, data: NotificationData = {}): NotificationText {
  return COPY[type](data);
}
