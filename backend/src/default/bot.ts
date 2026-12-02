export const BOT_DEFAULT_MESSAGES = {
  moderationFailure: 'Something went wrong while processing that moderation command.',
  presence: 'dexbotx.vercel.app',
  help: [
    '**DexBotX Help**',
    'Use `/setup` for quick setup, or use the dashboard for detailed settings.',
    '🔗 https://dexbotx.vercel.app/',
    '',
    '**Configure features**',
    '• **Welcome and Goodbye:** choose channels with `/setup`; customize messages, embeds, and cards in the dashboard.',
    '• **Auto Roles:** enable the feature and choose a role with `/setup`; configure filters and announcements in the dashboard.',
    '• **Economy:** use `/setup` or `/economy on` to enable it. Economy channels are created automatically.',
    '',
    '**Use DexBotX**',
    '• **Moderation:** `/kick`, `/ban`, `/unban`, `/timeout`, and `/untimeout` (requires the matching permissions).',
    '• **Economy:** `/reward`, `/balance`, `/shop`, `/buy`, `/gift`, `/senddex`, `/robuser`, and `/leaderboard`.',
    '• Admins can use `/economy help` for economy command guidance.',
  ].join('\n'),
} as const;
