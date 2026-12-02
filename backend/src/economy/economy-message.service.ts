import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import { economySettings, economyWallets, shopItems } from '../db/schema';
import { DiscordApiError, DiscordRestService } from '../discord/discord-rest.service';
import { RedisService } from '../redis/redis.service';
import { defaultEconomySettings, economySettingsSchema, type EconomySettings } from './economy.schema';
import { formatCurrency } from './economy-format';
import {
  ECONOMY_MESSAGES,
  ECONOMY_STORE_CATEGORIES,
  ECONOMY_STORE_ITEM_EMOJI,
} from '../default/messages';

const SETTINGS_L1_TTL_MS = 15_000;
const SETTINGS_L1_MAX = 500;
const CHANNEL_POST_SPACING_MS = 800;

export type EconomyAnnouncementEvent =
  | { type: 'bounty_placed'; targetUserId: string; amount: number }
  | { type: 'bounty_claimed'; robberUserId: string; targetUserId: string; amount: number }
  | { type: 'rob_success'; robberUserId: string; victimUserId: string; totalAmount: number }
  | { type: 'role_purchase'; userId: string; itemName: string; price: number }
  | { type: 'custom_title'; userId: string }
  | { type: 'gift'; senderId: string; receiverId: string; amount: number }
  | { type: 'streak_milestone'; userId: string; streakDay: number };

function isOldMessageEditLimit(error: unknown): error is DiscordApiError {
  return error instanceof DiscordApiError
    && error.status === 429
    && error.message.toLowerCase().includes('maximum number of edits to messages older than 1 hour reached');
}

@Injectable()
export class EconomyMessageService {
  private readonly logger = new Logger(EconomyMessageService.name);
  private readonly feedQueues = new Map<string, Promise<void>>();
  private readonly feedQueueLengths = new Map<string, number>();
  private readonly lastPostAt = new Map<string, number>();
  private readonly syncTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly syncInflight = new Map<string, Promise<void>>();
  private readonly settingsL1 = new Map<string, {
    row: typeof economySettings.$inferSelect | undefined;
    settings: EconomySettings;
    expiresAt: number;
  }>();

  constructor(
    private readonly database: DatabaseService,
    private readonly discord: DiscordRestService,
    private readonly redis: RedisService,
  ) {}

  invalidateSettingsCache(guildId: string): void {
    this.settingsL1.delete(guildId);
  }

  private async settings(guildId: string, bypassCache = false) {
    if (!bypassCache) {
      const hit = this.settingsL1.get(guildId);
      if (hit && hit.expiresAt > Date.now()) {
        return { row: hit.row, settings: hit.settings };
      }
    }
    const rows = await this.database.db.select().from(economySettings)
      .where(eq(economySettings.guildId, guildId)).limit(1);
    const row = rows[0];
    const parsed = row ? economySettingsSchema.safeParse(row.config) : undefined;
    const settings = parsed?.success ? parsed.data : defaultEconomySettings();
    if (this.settingsL1.size >= SETTINGS_L1_MAX) {
      const oldest = this.settingsL1.keys().next().value;
      if (oldest) this.settingsL1.delete(oldest);
    }
    this.settingsL1.set(guildId, { row, settings, expiresAt: Date.now() + SETTINGS_L1_TTL_MS });
    return { row, settings };
  }

  private async editOrReplaceMessage(
    channelId: string,
    messageId: string,
    payload: Record<string, unknown>,
  ): Promise<{ messageId: string; supersededMessageId?: string }> {
    try {
      await this.discord.editChannelMessage(channelId, messageId, payload);
      return { messageId };
    } catch (error) {
      const missing = error instanceof DiscordApiError && error.status === 404;
      if (!missing && !isOldMessageEditLimit(error)) throw error;

      if (!missing) {
        this.logger.warn(`Discord edit limit reached for economy message ${messageId} in channel ${channelId}; creating a replacement.`);
      }
      const replacement = await this.discord.createChannelMessage(channelId, payload);
      return {
        messageId: replacement.id,
        ...(missing ? {} : { supersededMessageId: messageId }),
      };
    }
  }

  private async deleteSupersededMessage(channelId: string, messageId: string): Promise<void> {
    try {
      await this.discord.deleteChannelMessage(channelId, messageId);
    } catch (error) {
      this.logger.warn(`Could not delete superseded economy message ${messageId} in channel ${channelId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  scheduleStoreAndRulesSync(guildId: string, guildName: string): void {
    const existingTimer = this.syncTimers.get(guildId);
    if (existingTimer) clearTimeout(existingTimer);
    const timer = setTimeout(() => {
      this.syncTimers.delete(guildId);
      const prev = this.syncInflight.get(guildId) ?? Promise.resolve();
      const next = prev
        .catch(() => undefined)
        .then(async () => {
          await Promise.all([
            this.updateStore(guildId),
            this.updateRules(guildId, guildName),
          ]);
        })
        .catch((error: unknown) => {
          this.logger.warn(`Debounced store/rules sync failed guild=${guildId}: ${error instanceof Error ? error.message : String(error)}`);
        })
        .finally(() => {
          if (this.syncInflight.get(guildId) === next) this.syncInflight.delete(guildId);
        });
      this.syncInflight.set(guildId, next);
    }, 300);
    timer.unref();
    this.syncTimers.set(guildId, timer);
  }

  /**
   * Dynamic, optimized dispatcher for all Economy announcements.
   * Respects guild announcement settings and never leaks anonymous actors (e.g., bounty posters).
   */
  async announceEvent(guildId: string, event: EconomyAnnouncementEvent): Promise<void> {
    const { row, settings } = await this.settings(guildId);
    if (!row?.enabled || row.paused) return;
    const channelId = row.announcementsChannelId;
    if (!channelId) return;

    let payload: Record<string, unknown> | null = null;
    switch (event.type) {
      case 'bounty_placed':
        payload = {
          content: ECONOMY_MESSAGES.announcements.bountyPlaced(
            event.targetUserId,
            formatCurrency(event.amount, settings),
          ),
          allowed_mentions: { parse: [], users: [event.targetUserId] },
        };
        break;
      case 'bounty_claimed':
        payload = {
          content: ECONOMY_MESSAGES.announcements.bountyClaimed(
            event.robberUserId,
            formatCurrency(event.amount, settings),
            event.targetUserId,
          ),
          allowed_mentions: { parse: [] },
        };
        break;
      case 'rob_success':
        payload = {
          content: ECONOMY_MESSAGES.announcements.robberySuccess(
            event.robberUserId,
            event.victimUserId,
            formatCurrency(event.totalAmount, settings),
          ),
          allowed_mentions: { parse: [] },
        };
        break;
      case 'role_purchase':
        if (!settings.announcementEvents.rolePurchases) return;
        payload = {
          content: ECONOMY_MESSAGES.announcements.rolePurchase(
            event.userId,
            event.itemName,
            formatCurrency(event.price, settings),
          ),
          allowed_mentions: { parse: [] },
        };
        break;
      case 'custom_title':
        if (!settings.announcementEvents.customTitles) return;
        payload = {
          content: ECONOMY_MESSAGES.announcements.customTitle(event.userId),
          allowed_mentions: { parse: [] },
        };
        break;
      case 'gift':
        if (!settings.announcementEvents.gifts) return;
        payload = {
          content: ECONOMY_MESSAGES.announcements.gift(
            event.senderId,
            formatCurrency(event.amount, settings),
            event.receiverId,
          ),
          allowed_mentions: { parse: [] },
        };
        break;
      case 'streak_milestone':
        if (!settings.announcementEvents.streakMilestones) return;
        payload = {
          content: ECONOMY_MESSAGES.announcements.streakMilestone(event.userId, event.streakDay),
          allowed_mentions: { parse: [] },
        };
        break;
    }

    if (!payload) return;
    await this.enqueueDiscordPost(channelId, payload).catch((error: unknown) => {
      this.logger.warn(`Economy announcement (${event.type}) failed guild=${guildId}: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  async postFeed(guildId: string, text: string) {
    const { row } = await this.settings(guildId);
    if (!row?.enabled || row.paused) return;
    const channelId = row.announcementsChannelId;
    if (!channelId) return;
    await this.enqueueDiscordPost(channelId, { content: text.slice(0, 2000) }).catch((error: unknown) => {
      this.logger.warn(`Economy feed post failed guild=${guildId}: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  async postBountyAnnouncement(guildId: string, amount: number, targetUserId: string) {
    await this.announceEvent(guildId, { type: 'bounty_placed', amount, targetUserId });
  }

  async postBountyClaimAnnouncement(
    guildId: string,
    robberUserId: string,
    amount: number,
    targetUserId: string,
  ) {
    await this.announceEvent(guildId, { type: 'bounty_claimed', robberUserId, amount, targetUserId });
  }

  async postRobSuccessAnnouncement(
    guildId: string,
    robberUserId: string,
    victimUserId: string,
    totalAmount: number,
  ) {
    await this.announceEvent(guildId, { type: 'rob_success', robberUserId, victimUserId, totalAmount });
  }

  async postHeist(guildId: string, text: string, victimUserId?: string) {
    const { row } = await this.settings(guildId);
    if (!row?.enabled) return;
    const channelId = row.heistAnnounceChannelId ?? row.heistLogChannelId;
    if (!channelId) return;
    await this.enqueueDiscordPost(channelId, victimUserId
      ? { content: text.slice(0, 2000), allowed_mentions: { parse: [], users: [victimUserId] } }
      : { content: text.slice(0, 2000) }).catch((error: unknown) => {
      this.logger.warn(`Heist announcement failed guild=${guildId}: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  private enqueueDiscordPost(channelId: string, payload: Record<string, unknown>) {
    const queueLength = (this.feedQueueLengths.get(channelId) ?? 0) + 1;
    if (queueLength > 100) {
      this.feedQueueLengths.set(channelId, 100);
      this.logger.warn(`Economy Discord queue reached hard limit guildChannel=${channelId}; combining newer posts`);
      return this.feedQueues.get(channelId) ?? Promise.resolve();
    }
    this.feedQueueLengths.set(channelId, queueLength);
    const previous = this.feedQueues.get(channelId) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(async () => {
        const elapsed = Date.now() - (this.lastPostAt.get(channelId) ?? 0);
        const waitMs = Math.max(0, CHANNEL_POST_SPACING_MS - elapsed);
        if (waitMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        }
        let attempts = 0;
        while (attempts < 5) {
          try {
            await this.discord.createChannelMessage(channelId, payload);
            this.lastPostAt.set(channelId, Date.now());
            return;
          } catch (error) {
            attempts++;
            if (error instanceof DiscordApiError && error.status === 429) {
              await new Promise((resolve) => setTimeout(resolve, Math.ceil((error.retryAfter ?? 1) * 1000)));
              continue;
            }
            if (error instanceof DiscordApiError && [500, 502, 503, 504].includes(error.status)) {
              await new Promise((resolve) => setTimeout(resolve, attempts * 500));
              continue;
            }
            throw error;
          }
        }
        throw new Error(`Economy Discord post exhausted retries channel=${channelId}`);
      });
    this.feedQueues.set(channelId, next);
    void next.finally(() => {
      this.feedQueueLengths.set(channelId, Math.max(0, (this.feedQueueLengths.get(channelId) ?? 1) - 1));
      if (this.feedQueues.get(channelId) === next) this.feedQueues.delete(channelId);
    });
    return next;
  }

  async updateRules(guildId: string, guildName: string) {
    const { row, settings } = await this.settings(guildId, true);
    if (!row?.rulesChannelId) return;
    const items = await this.database.db.select().from(shopItems)
      .where(and(eq(shopItems.guildId, guildId), eq(shopItems.enabled, true))).orderBy(shopItems.sortOrder);
    const embeds = [
      {
        title: ECONOMY_MESSAGES.setup.rules.startTitle,
        description: ECONOMY_MESSAGES.setup.rules.startDescription(
          settings.economyName,
          guildName,
          settings.currencyName,
          row.commandsChannelId ?? '',
        ),
        color: 0x5865f2,
      },
      {
        title: ECONOMY_MESSAGES.setup.rules.commandsTitle,
        description: ECONOMY_MESSAGES.setup.rules.commandsDescription,
        color: 0x5865f2,
      },
      {
        title: ECONOMY_MESSAGES.setup.rules.dailyTitle,
        description: ECONOMY_MESSAGES.setup.rules.dailyDescription(
          formatCurrency(settings.dailyAmount, settings),
          formatCurrency(settings.streakStep, settings),
          settings.streakCapDays,
        ),
        color: 0x5865f2,
      },
      {
        title: ECONOMY_MESSAGES.setup.rules.robberyTitle,
        description: ECONOMY_MESSAGES.setup.rules.robberyDescription(
          settings.currencyName,
          formatCurrency(200, settings),
          formatCurrency(Math.max(50, settings.protectionThreshold), settings),
        ),
        color: 0x5865f2,
      },
      {
        title: ECONOMY_MESSAGES.setup.rules.storeTitle,
        description: items.length
        ? items.map((item) => `**${item.name}:** ${formatCurrency(item.price, settings)} — ${item.description || item.kind}`).join('\n').slice(0, 4096)
        : ECONOMY_MESSAGES.store.noItemsEnabled,
        color: 0x5865f2,
      },
      {
        title: ECONOMY_MESSAGES.setup.rules.transfersTitle,
        description: ECONOMY_MESSAGES.setup.rules.transfersDescription(
          settings.currencyName,
          formatCurrency(settings.weeklyGiftSendLimit, settings),
        ),
        color: 0x5865f2,
      },
    ];
    const hash = createHash('sha256').update(JSON.stringify(embeds)).digest('hex');
    const changed = row.rulesHash !== hash;

    const ids = [...(row.rulesMessageIds ?? [])];
    const supersededMessages: string[] = [];
    if (!changed && ids.length === embeds.length && ids.every((id) => typeof id === 'string' && id.length > 0)) {
      return;
    }
    for (let index = 0; index < embeds.length; index++) {
      const payload = { embeds: [embeds[index]] };
      if (ids[index]) {
        const result = await this.editOrReplaceMessage(row.rulesChannelId, ids[index], payload);
        ids[index] = result.messageId;
        if (result.supersededMessageId) {
          supersededMessages.push(result.supersededMessageId);
        }
        continue;
      }
      const created = await this.discord.createChannelMessage(row.rulesChannelId, payload);
      ids[index] = created.id;
    }
    await this.database.db.update(economySettings).set({ rulesMessageIds: ids, rulesHash: hash })
      .where(eq(economySettings.guildId, guildId));
    this.invalidateSettingsCache(guildId);
    for (const messageId of supersededMessages) {
      await this.deleteSupersededMessage(row.rulesChannelId, messageId);
    }
  }

  async updateStore(guildId: string) {
    const { row, settings } = await this.settings(guildId, true);
    if (!row?.storeChannelId) return;
    const items = await this.database.db.select().from(shopItems)
      .where(and(eq(shopItems.guildId, guildId), eq(shopItems.enabled, true))).orderBy(shopItems.sortOrder);
    const categorized: { name: string; kinds: readonly string[]; items: typeof items }[] = ECONOMY_STORE_CATEGORIES.map((category) => ({
      ...category,
      items: items.filter((item) => (category.kinds as readonly string[]).includes(item.kind)),
    }));
    const categorizedIds = new Set(categorized.flatMap((category) => category.items.map((item) => item.itemId)));
    const uncategorized = items.filter((item) => !categorizedIds.has(item.itemId));
    if (uncategorized.length) categorized.push({
      name: ECONOMY_MESSAGES.store.moreItems,
      kinds: [],
      items: uncategorized,
    });

    const buttonRows = categorized.flatMap((category) => {
      const rows: Record<string, unknown>[] = [];
      for (let index = 0; index < category.items.length; index += 5) {
        rows.push({
          type: 1,
          components: category.items.slice(index, index + 5).map((item) => ({
            type: 2,
            style: item.kind === 'rob_tool' ? 1 : item.kind === 'role' ? 3 : 2,
            label: item.name.slice(0, 80),
            emoji: { name: ECONOMY_STORE_ITEM_EMOJI[item.kind] ?? ECONOMY_MESSAGES.store.fallbackEmoji },
            custom_id: item.kind === 'custom_title'
              ? `economy:buy-title:${item.itemId}`
              : `economy:buy:${item.itemId}`,
            disabled: item.stock !== null && item.stock <= 0,
          })),
        });
      }
      return rows;
    });
    const components: Record<string, unknown>[] = [];
    if (items.length <= 20 && buttonRows.length <= 5) {
      components.push(...buttonRows);
    } else {
      components.push({
        type: 1,
        components: [{
          type: 3,
          custom_id: 'economy:buy-select',
          placeholder: ECONOMY_MESSAGES.store.chooseItemPlaceholder,
          options: items.slice(0, 25).map((item) => ({
            label: item.name.slice(0, 100),
            value: item.itemId,
            description: ECONOMY_MESSAGES.store.itemDescription(
              formatCurrency(item.price, settings),
              item.description,
            ).slice(0, 100),
            emoji: { name: ECONOMY_STORE_ITEM_EMOJI[item.kind] ?? ECONOMY_MESSAGES.store.fallbackEmoji },
          })),
        }],
      });
    }
    const fields: { name: string; value: string; inline: boolean }[] = ECONOMY_STORE_CATEGORIES.map((category) => {
      const categoryItems = items.filter((item) => (category.kinds as readonly string[]).includes(item.kind));
      if (!categoryItems.length) return null;
      const value = categoryItems.map((item) => {
        const detail = item.description.length > 90 ? `${item.description.slice(0, 87)}...` : item.description;
        const stockText = item.stock === null ? '' : item.stock <= 0
          ? ` · *${ECONOMY_MESSAGES.store.outOfStock}*`
          : ` · *${ECONOMY_MESSAGES.store.itemsLeft(item.stock)}*`;
        return `${ECONOMY_STORE_ITEM_EMOJI[item.kind] ?? ECONOMY_MESSAGES.store.fallbackEmoji} **${item.name.slice(0, 80)}** — \`${formatCurrency(item.price, settings)}\`${stockText}${detail ? `\n${detail}` : ''}`;
      }).join('\n\n');
      return { name: category.name, value: value.slice(0, 1024), inline: false };
    }).filter((field) => field !== null);
    if (uncategorized.length) {
      fields.push({
        name: ECONOMY_MESSAGES.store.moreItems,
        value: uncategorized.map((item) =>
          `${ECONOMY_MESSAGES.store.fallbackEmoji} **${item.name.slice(0, 80)}** — \`${formatCurrency(item.price, settings)}\`${item.description ? `\n${item.description.slice(0, 90)}` : ''}`,
        ).join('\n\n').slice(0, 1024),
        inline: false,
      });
    }
    const payload = {
      embeds: [{
        title: ECONOMY_MESSAGES.store.title(settings.economyName),
        description: items.length
          ? ECONOMY_MESSAGES.store.chooseItemDescription
          : ECONOMY_MESSAGES.store.noItemsAvailable,
        color: 0x5865f2,
        fields,
        footer: { text: ECONOMY_MESSAGES.store.footer(settings.currencyName) },
      }],
      components,
    };
    if (row.storeMessageId) {
      const result = await this.editOrReplaceMessage(row.storeChannelId, row.storeMessageId, payload);
      if (result.messageId === row.storeMessageId) return;
      await this.database.db.update(economySettings).set({ storeMessageId: result.messageId })
        .where(eq(economySettings.guildId, guildId));
      this.invalidateSettingsCache(guildId);
      if (result.supersededMessageId) {
        await this.deleteSupersededMessage(row.storeChannelId, result.supersededMessageId);
      }
      return;
    }
    const created = await this.discord.createChannelMessage(row.storeChannelId, payload);
    await this.database.db.update(economySettings).set({ storeMessageId: created.id })
      .where(eq(economySettings.guildId, guildId));
    this.invalidateSettingsCache(guildId);
  }

  async refreshLeaderboard(guildId: string) {
    const { row, settings } = await this.settings(guildId);
    if (!row?.leaderboardChannelId) return;
    const rows = await this.database.db.select({ userId: economyWallets.userId, balance: economyWallets.balance, totalEarned: economyWallets.totalEarned })
      .from(economyWallets)
      .where(and(eq(economyWallets.guildId, guildId), eq(economyWallets.leftServer, false)))
      .orderBy(desc(economyWallets.balance), desc(economyWallets.totalEarned), economyWallets.userId)
      .limit(10);
    const description = rows.length
      ? rows.map((row, index) => `${index + 1}. <@${row.userId}> — ${formatCurrency(row.balance, settings)}`).join('\n').slice(0, 4096)
      : ECONOMY_MESSAGES.store.noWallets;
    const payload = {
      embeds: [{
        title: ECONOMY_MESSAGES.store.leaderboardTitle(settings.economyName),
        description,
        color: 0x5865f2,
      }],
    };
    const cacheKey = `guild:${guildId}:economy-leaderboard-hash`;
    const hash = createHash('sha256').update(description).digest('hex');
    if (await this.redis.client.get(cacheKey) === hash) return;
    await this.redis.client.set(cacheKey, hash, 'EX', 3600);
    if (row.leaderboardMessageId) {
      try {
        await this.discord.editChannelMessage(row.leaderboardChannelId, row.leaderboardMessageId, payload);
        return;
      } catch (error) {
        if (error instanceof DiscordApiError && error.status !== 404) throw error;
      }
    }
    const created = await this.discord.createChannelMessage(row.leaderboardChannelId, payload);
    await this.database.db.update(economySettings).set({ leaderboardMessageId: created.id })
      .where(eq(economySettings.guildId, guildId));
    this.invalidateSettingsCache(guildId);
  }

  async updateEconomyAnnouncement(guildId: string, guildName: string) {
    const { row, settings } = await this.settings(guildId);
    if (!row?.announcementsChannelId) return;
    const content = ECONOMY_MESSAGES.setup.economyAnnouncement(
      guildName,
      settings.currencyName,
      formatCurrency(200, settings),
    );
    if (row.economyAnnouncementMessageId) {
      try {
        await this.discord.editChannelMessage(row.announcementsChannelId, row.economyAnnouncementMessageId, { content });
        return;
      } catch (error) {
        if (error instanceof DiscordApiError && error.status !== 404) throw error;
      }
    }
    const created = await this.discord.createChannelMessage(row.announcementsChannelId, { content });
    await this.discord.pinChannelMessage(row.announcementsChannelId, created.id);
    await this.database.db.update(economySettings).set({ economyAnnouncementMessageId: created.id })
      .where(eq(economySettings.guildId, guildId));
    this.invalidateSettingsCache(guildId);
  }

  async repairAll(guildId: string) {
    let guildName = 'Server';
    try {
      guildName = (await this.discord.getGuildAsBot(guildId)).name;
    } catch {
      /* use a safe fallback name */
    }
    await Promise.all([
      this.updateRules(guildId, guildName),
      this.updateStore(guildId),
      this.refreshLeaderboard(guildId),
      this.updateEconomyAnnouncement(guildId, guildName),
    ]);
  }
}
