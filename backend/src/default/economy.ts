export const DEFAULT_ECONOMY_STORE_ITEMS = [
  ['rob_tool', 'Robbingusertool', 'One successful robbery, capped at 200. Consumed only after success.', 400],
  ['decoy', 'Decoy', 'Stops one robbery attempt without consuming the Robbingusertool.', 90],
  ['shield', 'Shield', 'Blocks two robbery attempts.', 150],
  ['daily_boost', 'Daily Boost', '+25 on every daily reward for 7 days.', 150],
  ['lockpick', 'Lockpick', 'Bypass one Shield charge on a successful robbery, but not a Decoy.', 180],
  ['bounty', 'Bounty Poster', 'Set a reward paid to whoever successfully robs your target.', 50],
  ['custom_title', 'Custom Title', 'A short title shown next to your leaderboard name.', 250],
  ['randomdex', 'RandomDex', 'Costs 50 Dex for a random payout up to 100 Dex.', 50],
] as const;

export const DEFAULT_ECONOMY_ROLE_ITEMS = [
  ['bronze', 'Bronze Member', 'Bronze cosmetic role', 400, 0xcd7f32],
  ['silver', 'Silver Member', 'Silver cosmetic role', 1000, 0xc0c0c0],
  ['gold', 'Gold Member', 'Gold cosmetic role', 2000, 0xffd700],
  ['diamond', 'Diamond Member', 'Diamond cosmetic role', 4000, 0x7df9ff],
] as const;

export const ECONOMY_STORE_CATEGORIES = [
  { name: 'Robbing', kinds: ['rob_tool', 'bounty'] },
  { name: 'Protection', kinds: ['shield', 'decoy', 'lockpick'] },
  { name: 'Daily & style', kinds: ['daily_boost', 'custom_title', 'randomdex'] },
  { name: 'Server roles', kinds: ['role'] },
] as const;

export const ECONOMY_STORE_ITEM_EMOJI: Record<string, string> = {
  rob_tool: '🧰',
  bounty: '🎯',
  shield: '🛡️',
  decoy: '🎭',
  lockpick: '🗝️',
  daily_boost: '✨',
  custom_title: '🏷️',
  randomdex: '🎲',
  role: '🏅',
};

export const ECONOMY_MESSAGES = {
  general: {
    commandsServerOnly: 'Economy commands are only available in a server.',
    purchasesServerOnly: 'Economy purchases are only available in a server.',
    actionsServerOnly: 'Economy actions are only available in a server.',
    useCommandsChannel: (channelId: string) => `Please use this in <#${channelId}>.`,
    disabled: 'The economy is not enabled in this server.',
    paused: 'The economy is paused.',
    cooldown: 'Please wait a moment before using the economy again.',
  },
  reset: {
    invalid: 'The reset confirmation is invalid.',
    unauthorized: 'Only the authorized requester can confirm this wallet reset.',
    expired: 'The reset confirmation is invalid or has expired.',
    completed: (userId: string) => `Reset <@${userId}>’s economy wallet.`,
    prompt: (userId: string) => `Reset <@${userId}>’s economy wallet?`,
    button: 'Confirm wallet reset',
  },
  bounty: {
    title: 'Bounty reward',
    amountLabel: 'Bounty amount',
    selectPlaceholder: 'Choose the bounty target',
    selectPrompt: 'Choose the member who should carry the bounty.',
    invalidTarget: 'Choose a valid member who is not yourself.',
    amountRange: (minimum: string, maximum: string) =>
      `Enter a whole number between ${minimum} and ${maximum}.`,
    alreadyActive: 'There is already an active bounty on that target.',
    insufficientDexFloor: 'You do not have enough Dex while preserving the protection floor.',
    insufficientCurrencyFloor: (currencyName: string) =>
      `You do not have enough ${currencyName} while preserving the protection floor.`,
    failed: 'Could not place the bounty.',
    held: (amount: string, targetId: string) => `Held ${amount} as a bounty on <@${targetId}>.`,
  },
  owner: {
    unauthorized: 'Only the server owner or a member with Administrator can use /economy.',
    disabled: 'Economy disabled. Data and channels were kept.',
    paused: 'Economy paused.',
    resumed: 'Economy resumed.',
    status: (enabled: boolean, paused: boolean, walletCount: number) =>
      `Economy: ${enabled ? 'on' : 'off'} · Paused: ${paused ? 'yes' : 'no'} · Wallets: ${walletCount}`,
    help: 'Use /reward, /balance, /shop or /store, /senddex, /gift, /robuser and /leaderboard. Full rules are posted in economy-rules.',
    added: (amount: string, userId: string) => `Added ${amount} to <@${userId}>.`,
    removed: (amount: string, userId: string) => `Removed ${amount} from <@${userId}>.`,
  },
  reward: {
    accountEligibility: (days: number) => `You will be eligible after ${days} account days.`,
    serverEligibility: (hours: number) => `You will be eligible after ${hours} hours in this server.`,
    alreadyClaimed: 'You already claimed today.',
    announcement: (userId: string, amount: string, streakDay: number) =>
      `<@${userId}> claimed ${amount} with a ${streakDay}-day streak.`,
    announcementFailed: 'Your daily reward was claimed, but its public announcement failed. Please contact a server administrator.',
    streakMilestone: (userId: string, streakDay: number) =>
      `<@${userId}> reached a ${streakDay}-day daily streak!`,
  },
  balance: (amount: string, rank: number | 'unranked', streakDay: number, tools: number) =>
    `Balance: ${amount} · Rank: ${rank} · Streak: ${streakDay} · Robbingusertool: ${tools}`,
  store: {
    fallbackEmoji: '📦',
    title: (economyName: string) => `${economyName} | Store`,
    leaderboardTitle: (economyName: string) => `${economyName}: Richest members`,
    empty: 'The economy store is empty.',
    embedFooter: 'Use /buy <item> or the store channel buttons to purchase.',
    staleButton: 'This store button is outdated. Please refresh the store and try again.',
    noWallets: 'No economy wallets yet.',
    chooseItemPlaceholder: 'Choose an item to purchase',
    chooseItemDescription: 'Choose an item button below to purchase it. Items that need a target or other details will prompt you.',
    noItemsAvailable: 'No store items are available right now.',
    noItemsEnabled: 'No store items are enabled.',
    moreItems: 'More items',
    outOfStock: 'Out of stock',
    itemsLeft: (count: number) => `${count} left`,
    footer: (currencyName: string) =>
      `Prices are shown in ${currencyName}. Robbingusertool is consumed only after a successful robbery.`,
    itemDescription: (price: string, description: string) => `${price} - ${description}`,
    shopItemLine: (name: string, price: string, stock: number | null, description: string) =>
      `**${name}** — \`${price}\`${stock === null ? '' : ` (${stock} left)`}${description ? ` — ${description}` : ''}`,
  },
  purchase: {
    itemUnavailable: 'That item is not available.',
    outOfStock: 'That item is out of stock.',
    invalidCoinAmount: 'Coin amount must be a positive integer.',
    insufficientDex: 'You do not have enough Dex.',
    customTitleInvalid: 'That item is not a custom title.',
    enterTitle: 'Enter a title that contains usable text.',
    customTitleSet: (title: string) => `Custom Title set: ${title}`,
    insufficientCurrency: (currencyName: string, itemName: string) =>
      `You do not have enough ${currencyName} to purchase **${itemName}**.`,
    insufficientWithBalance: (currencyName: string, itemName: string, price: string, balance: string) =>
      `You do not have enough ${currencyName} to purchase **${itemName}** (costs ${price}, you have ${balance}).`,
    insufficientWithCost: (currencyName: string, itemName: string, price: string) =>
      `You do not have enough ${currencyName} to purchase **${itemName}** (costs ${price}).`,
    insufficientDexRandom: (itemName: string) => `You do not have enough Dex to purchase ${itemName}.`,
    robToolSuccess: (name: string, price: string) =>
      `Purchased ${name} for ${price}. It is consumed only after a successful robbery.`,
    itemSuccess: (name: string) => `Purchased ${name}.`,
    roleSuccess: (name: string, price: string) =>
      `Purchased **${name}** for ${price}. The role has been assigned!`,
    alreadyHaveShield: 'You already have an active Shield.',
    alreadyOwnRole: 'You already own this role.',
    roleItemUnavailable: 'This role item is unavailable.',
    roleMissing: 'This role no longer exists in this server.',
    roleUnavailable: 'This role is unavailable.',
    missingManageRoles: 'DexBotX is missing the Manage Roles permission to assign this role.',
    roleAssignmentFailed: (price: string) =>
      `The role could not be assigned due to Discord role hierarchy or permissions. Your ${price} was refunded.`,
  },
  customTitle: {
    modalTitle: 'Choose your custom title',
    label: 'Title (maximum 20 characters)',
  },
  transfer: {
    cannotGiftBot: 'You cannot gift Dex to a bot.',
    cannotSendToSelf: 'You cannot send Dex to yourself.',
    cannotSendToBot: 'You cannot send Dex to a bot.',
    eligibility: 'Both members must meet the economy eligibility rules.',
    giftSuccess: (amount: string, receiverId: string) => `Gifted ${amount} to <@${receiverId}>.`,
    sendSuccess: (amount: string, receiverId: string, balance: string) =>
      `Sent ${amount} from your vault to <@${receiverId}>. Your remaining vault balance: ${balance}.`,
    invalidAmount: 'Amount must be a positive whole number.',
    selfGift: 'You cannot gift Dex to yourself.',
    weeklySendLimit: 'You reached the weekly gift send limit.',
    weeklyReceiveLimit: 'This member reached the weekly gift receive limit.',
    senderProtectionFloor: 'The sender must keep the protection floor.',
    vaultBalance: (balance: number) =>
      `You do not have enough Dex in your vault. Your current balance is ${balance} Dex.`,
  },
  roleSafety: {
    everyone: '@everyone cannot be sold.',
    managed: 'Bot and managed integration roles cannot be sold.',
    aboveBot: 'This role is at or above DexBotX’s highest role.',
  },
  leaderboardRow: (rank: number, userId: string, balance: string) =>
    `${rank}. <@${userId}> — ${balance}`,
  test: {
    unavailable: 'This testing command is not available to this account.',
    grant: (amount: string, balance: string) =>
      `Added ${amount} to your vault. New balance: ${balance}.`,
  },
  randomDex: {
    result: (name: string, price: string, reward: string, net: string, balance: string) =>
      `🎲 You opened **${name}** for ${price} and got **${reward}**! (${net} net · Vault: ${balance})`,
  },
  announcements: {
    bountyPlaced: (targetUserId: string, amount: string) =>
      `<@${targetUserId}> someone put a bounty of ${amount}!`,
    bountyClaimed: (robberUserId: string, amount: string, targetUserId: string) =>
      `<@${robberUserId}> claimed ${amount} by robbing <@${targetUserId}>.`,
    robberySuccess: (robberUserId: string, victimUserId: string, amount: string) =>
      `<@${robberUserId}> robbed <@${victimUserId}> ${amount} 😂`,
    rolePurchase: (userId: string, itemName: string, price: string) =>
      `<@${userId}> purchased **${itemName}** (${price}).`,
    rolePurchased: (userId: string, itemName: string) =>
      `<@${userId}> purchased ${itemName}.`,
    customTitle: (userId: string) => `<@${userId}> set a Custom Title.`,
    gift: (senderId: string, amount: string, receiverId: string) =>
      `<@${senderId}> sent ${amount} to <@${receiverId}>.`,
    streakMilestone: (userId: string, streakDay: number) =>
      `<@${userId}> reached a ${streakDay}-day daily streak!`,
  },
  robbery: {
    genericRefusal: 'That member cannot be robbed right now. Try another member.',
    cannotRobSelf: 'You cannot rob yourself.',
    botTaunt: 'Nice Try, Feel Free To Go Outside and Touch Some Grasss',
    botHeist: (username: string, botUsername: string) =>
      `${username} Is trying to Rob ${botUsername} appricate him gyz 😂`,
    alreadyProcessed: 'This robbery attempt has already been processed.',
    missingTool: 'You do not have a Robbingusertool. Buy one from /shop or #store before robbing; it is consumed only after a successful robbery.',
    eligibility: (accountDays: number, serverHours: number) =>
      `You are not eligible to rob yet. Your account must be at least ${accountDays} days old, and you must have been in this server for ${serverHours} hours.`,
    decoy: 'A Decoy blocked the robbery. You got nothing, and your Robbingusertool was not consumed.',
    success: (amount: string, bountyPaid: string) =>
      `You robbed ${amount}${bountyPaid ? ` and claimed a ${bountyPaid} bounty` : ''}. Your Robbingusertool was used up.`,
    publicSuccess: (userId: string, targetId: string, amount: string, bountyPaid: string) =>
      `<@${userId}> robbed <@${targetId}> for ${amount}${bountyPaid ? ` and claimed a ${bountyPaid} bounty` : ''}.`,
  },
  setup: {
    alreadyRunning: 'Economy setup is already running.',
    missingPermissions: (permissions: string[]) => `Missing bot permissions: ${permissions.join(', ')}`,
    enabled: 'Economy enabled.',
    failed: 'Economy setup failed. Verify database migrations are applied and try again.',
    panelTitle: (economyName: string) => `${economyName} panel`,
    panelDescription: 'Choose an economy action. Replies are private.',
    panelButtons: {
      balance: 'My Balance',
      reward: 'Claim Daily',
      shop: 'Shop',
    },
    economyAnnouncement: (guildName: string, currencyName: string, maximum: string) =>
      [
        `📢 **@everyone ECONOMY SYSTEM ANNOUNCEMENTS** 💰`,
        '',
        `Welcome to the **${guildName} Economy Updates** channel! 💸`,
        '',
        'Stay tuned for the latest news and updates about our server economy.',
        '',
        '**💰 What you’ll find here:**',
        '🪙 New economy features',
        '🏆 Economy events and competitions',
        '💵 Daily rewards and bonus updates',
        '🛒 Shop, trading, and currency updates',
        '📈 Important economy changes',
        '',
        `🕵️ Use /robuser any time to rob up to **${maximum}** per successful robbery. A Robbingusertool costs **400 ${currencyName}** and is consumed only after success.`,
        '',
        '⚠️ **Important:** Read every announcement carefully so you don’t miss rewards, events, or important updates.',
        '',
        `🔥 Earn ${currencyName}, climb the leaderboard, and become one of the richest members in **${guildName}**.`,
      ].join('\n'),
    rules: {
      startTitle: 'Start here',
      startDescription: (economyName: string, guildName: string, currencyName: string, channelId: string) =>
        `Welcome to ${economyName} for ${guildName}. Earn ${currencyName}, spend in the store and rob members any time with a Robbingusertool. Go to <#${channelId}> and use /reward.`,
      commandsTitle: 'All commands',
      commandsDescription: '/reward, /balance, /shop, /store, /buy, /robuser, /senddex, /gift and /leaderboard. Economy commands only work in economy-commands.',
      dailyTitle: 'Daily rewards and streaks',
      dailyDescription: (dailyAmount: string, streakStep: string, streakCapDays: number) =>
        `Use /reward once per local day. Day 1 gives ${dailyAmount}. The streak can grow by ${streakStep} per day, up to ${streakCapDays} days.`,
      robberyTitle: 'Robbing',
      robberyDescription: (currencyName: string, maximum: string, protectionFloor: string) =>
        `Use /robuser any time. A Robbingusertool costs 400 ${currencyName}, allows one successful robbery of up to ${maximum}, and is consumed after success. No member can be robbed below ${protectionFloor}.`,
      storeTitle: 'The store',
      transfersTitle: 'Transfers and fair play',
      transfersDescription: (currencyName: string, weeklyLimit: string) =>
        `Send any amount of ${currencyName} from your vault with /senddex, or use /gift (up to ${weeklyLimit} weekly). Staff changes are logged.`,
    },
  },
} as const;


