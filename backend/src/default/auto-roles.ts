export const DEFAULT_AUTO_ROLE_MESSAGE = 'Congratulations {user} You unlocked new {role} role.';

export const DEFAULT_AUTO_ROLE_EMBED = {
  enabled: true,
  title: 'Role assigned {role}',
  description: 'Enjoy your new permissions and privileges! ✨',
  color: '#7c6cff',
  footer: 'Enjoy your new role! 💜',
};

export const AUTO_ROLE_SAFETY_MESSAGES = {
  everyone: 'everyone',
  managed: 'bot or integration role',
  aboveBot: 'above the bot\'s role',
  privileged: 'has admin or moderation permissions',
} as const;
