import type { ModerationAction } from '../bot/commands/moderation.guard';

export const MODERATION_MESSAGES = {
  verifyModerator: 'I couldn’t verify your current server permissions.',
  invalidUserId: 'Enter a valid Discord user ID (17–20 digits).',
  memberNotFound: 'I couldn’t find that member in this server.',
  rateLimited: (seconds: number) => `Slow down: try again in ${seconds}s`,
  noReason: 'No reason given',
  dmVerb: (action: ModerationAction) =>
    action === 'kick' ? 'kicked from' : action === 'ban' ? 'banned from' : 'timed out in',
  dmNotice: (verb: string, guildName: string, reason: string) =>
    `You were ${verb} ${guildName}. Reason: ${reason}`,
  confirmation: (action: ModerationAction, tag: string) => {
    switch (action) {
      case 'kick': return `✅ Kicked ${tag}`;
      case 'ban': return `✅ Banned ${tag}`;
      case 'unban': return `✅ Unbanned ${tag}`;
      case 'timeout': return `✅ Timed out ${tag}`;
      case 'untimeout': return `✅ Removed timeout for ${tag}`;
    }
  },
  auditUnavailable: (confirmation: string) =>
    `${confirmation} (audit logging is temporarily unavailable)`,
  noPermission: (action: ModerationAction) => `I don’t have permission to ${action}.`,
  memberLeft: 'That member is no longer in this server.',
  userNotFound: 'That Discord user could not be found.',
  userNotBanned: 'That user is not banned from this server.',
  actionFailed: (action: ModerationAction) =>
    `I couldn’t ${action}. Please try again or check my permissions.`,
  unexpectedFailure: 'Something went wrong while processing that moderation command.',
  permissionNeeded: (permission: string, action: ModerationAction) =>
    `You need the ${permission} permission to ${action}.`,
  serverOwner: 'You can’t moderate the server owner.',
  yourself: 'You can’t moderate yourself.',
  bot: 'You can’t moderate me.',
  cannotVerifyBotPermissions: 'I can’t verify my server permissions right now.',
  missingBotPermission: (action: ModerationAction, permission: string) =>
    `I can’t ${action}: I’m missing the ${permission} permission.`,
  botRoleAbove: 'I can’t moderate that bot: its role is above mine. Move DexBotX’s role above theirs in Server Settings > Roles; Administrator does not bypass role hierarchy.',
  targetRoleAboveModerator: 'You can’t moderate them: their role is equal to or above yours.',
  targetRoleAboveBot: (action: ModerationAction) =>
    `I can’t ${action === 'untimeout' ? 'remove their timeout' : action === 'timeout' ? 'timeout' : action}: their role is equal to or above mine. Move DexBotX’s role above theirs in Server Settings > Roles; Administrator does not bypass role hierarchy.`,
  notKickable: 'I can’t kick them: Discord says they aren’t kickable.',
  notBannable: 'I can’t ban them: Discord says they aren’t bannable.',
  notModeratable: 'I can’t change their timeout: Discord says they aren’t moderatable.',
  permissionNames: {
    kick: 'Kick Members',
    ban: 'Ban Members',
    unban: 'Ban Members',
    timeout: 'Moderate Members',
    untimeout: 'Moderate Members',
  },
} as const;
