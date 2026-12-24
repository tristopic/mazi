export interface SortitionNotification {
  id: number;
  userId: number;
  type:
    | 'sortition_assigned'
    | 'sortition_deadline'
    | 'sortition_reminder'
    | 'proposal_advanced'
    | 'amendment_ready'
    | 'vote_started'
    | 'conference_scheduled'
    | 'conference_starting'
    | 'sortition_room_opened'
    | 'new_proposal'
    | 'new_media'
    | 'file_lost'
    | 'deliberation_reminder'
    | 'community_invite'
    | 'forum_reply'
    | 'community_membership'
    | 'platform_update';
  title: string;
  message: string | null;
  sortitionBodyId: number | null;
  proposalId: number | null;
  communityId: number | null;
  read: boolean;
  actionUrl: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationsResponse {
  notifications: SortitionNotification[];
  unreadCount: number;
  total: number;
}

export const notificationTypeConfig: Record<SortitionNotification['type'], { icon: string }> = {
  sortition_assigned: { icon: '🎯' },
  sortition_deadline: { icon: '⏰' },
  sortition_reminder: { icon: '🔔' },
  proposal_advanced: { icon: '📈' },
  amendment_ready: { icon: '✏️' },
  vote_started: { icon: '🗳️' },
  conference_scheduled: { icon: '🎙️' },
  conference_starting: { icon: '🎙️' },
  sortition_room_opened: { icon: '🎙️' },
  new_proposal: { icon: '📝' },
  new_media: { icon: '🎧' },
  file_lost: { icon: '⚠️' },
  deliberation_reminder: { icon: '⏳' },
  community_invite: { icon: '✉️' },
  forum_reply: { icon: '💬' },
  community_membership: { icon: '👥' },
  platform_update: { icon: '🛠️' },
};
