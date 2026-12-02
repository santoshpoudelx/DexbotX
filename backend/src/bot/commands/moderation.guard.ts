import {
  Guild,
  GuildMember,
  PermissionFlagsBits,
  type PermissionResolvable,
} from 'discord.js';
import { MODERATION_MESSAGES } from '../../default/messages';

export type ModerationAction = 'kick' | 'ban' | 'unban' | 'timeout' | 'untimeout';

export interface ModerationCheck {
  action: ModerationAction;
  guild: Guild;
  moderator: GuildMember;
  targetUserId: string;
  targetIsBot: boolean;
  targetMember: GuildMember | null;
  permission: PermissionResolvable;
}

export function moderationGuard(check: ModerationCheck): string | null {
  const { action, guild, moderator, targetUserId, targetIsBot, targetMember, permission } = check;
  if (!moderator.permissions.has(permission)) {
    return MODERATION_MESSAGES.permissionNeeded(permissionName(action), action);
  }
  if (targetUserId === guild.ownerId) return MODERATION_MESSAGES.serverOwner;
  if (targetUserId === moderator.id) return MODERATION_MESSAGES.yourself;
  if (targetUserId === guild.client.user?.id) return MODERATION_MESSAGES.bot;
  const bot = guild.members.me;
  if (!bot) return MODERATION_MESSAGES.cannotVerifyBotPermissions;
  if (!bot.permissions.has(permission)) {
    return MODERATION_MESSAGES.missingBotPermission(action, permissionName(action));
  }

  if (!targetMember) return null;
  if (targetIsBot && targetMember.roles.highest.comparePositionTo(bot.roles.highest) > 0) {
    return MODERATION_MESSAGES.botRoleAbove;
  }
  if (moderator.id !== guild.ownerId && moderator.roles.highest.comparePositionTo(targetMember.roles.highest) <= 0) {
    return MODERATION_MESSAGES.targetRoleAboveModerator;
  }
  if (bot.roles.highest.comparePositionTo(targetMember.roles.highest) <= 0) {
    return MODERATION_MESSAGES.targetRoleAboveBot(action);
  }
  if (action === 'kick' && !targetMember.kickable) return MODERATION_MESSAGES.notKickable;
  if (action === 'ban' && !targetMember.bannable) return MODERATION_MESSAGES.notBannable;
  if ((action === 'timeout' || action === 'untimeout') && !targetMember.moderatable) {
    return MODERATION_MESSAGES.notModeratable;
  }
  return null;
}

function permissionName(action: ModerationAction): string {
  return MODERATION_MESSAGES.permissionNames[action];
}

export { PermissionFlagsBits };
