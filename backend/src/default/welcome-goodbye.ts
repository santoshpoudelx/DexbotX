export const DEFAULT_WELCOME_GOODBYE_MESSAGES = {
  welcome: {
    content: 'Welcome to **{server}**, {user}! 🎉',
    embed: {
      title: 'Welcome, {displayName}!',
      description: 'You are member **{memberCountOrdinal}** of {server}.',
      color: '#5b4bff',
      footer: 'Don\'t forget to check out the server channels and follow the rules.',
    },
    image: {
      style: 'midnight',
      title: 'Welcome',
      subtitle: 'You are member #{memberCount}',
      accentColor: '#7c6cff',
    },
  },
  goodbye: {
    content: '**{username}** just left **{server}**. Take care! 👋',
    embed: {
      title: 'Goodbye, {displayName}',
      description: 'We are now **{memberCount}** members.',
      color: '#f97316',
      footer: 'Bye Bye 👋',
    },
    image: {
      style: 'sunset',
      title: 'Goodbye',
      subtitle: 'We will miss you',
      accentColor: '#fb923c',
    },
  },
} as const;

export const WELCOME_GOODBYE_MESSAGES = {
  memberCountText: (memberCount: number) => `${memberCount.toLocaleString('en-US')} members`,
} as const;
