import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  RoleSelectMenuBuilder,
  type ButtonInteraction,
  type ChannelSelectMenuInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildBasedChannel,
  type RoleSelectMenuInteraction,
} from 'discord.js';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../db/database.service';
import { auditLogs, economyAuditLog, economySettings, guildSettings } from '../db/schema';
import { EconomySetupService } from '../economy/economy-setup.service';
import { RedisService } from '../redis/redis.service';
import { SettingsCache } from '../redis/settings-cache.service';
import { getAutoRoleSafetyReason, normalizeAutoRoleConfig, type AutoRoleConfig } from '../shared/auto-roles';
import { defaultMessageConfig, type GuildMessages, type MessageConfig, type MessageKind } from '../shared/message-config';
import { SETUP_MESSAGES } from '../default/messages';

const SETUP_PANEL_TIMEOUT_MS = 60 * 1000;
const UNAUTHORIZED_MESSAGE = SETUP_MESSAGES.unauthorized;

type SetupInteraction =
  | ChatInputCommandInteraction
  | ButtonInteraction
  | ChannelSelectMenuInteraction
  | RoleSelectMenuInteraction;

interface PanelState {
  messages: GuildMessages;
  economyEnabled: boolean;
  economyChannelId: string | null;
}

interface PendingSetupUpdate {
  feature: 'welcome' | 'goodbye' | 'economy' | 'autoroles';
  label: string;
  dots: number;
}

const SETUP_LOADING_FRAME_MS = 1500;

@Injectable()
export class SetupCommandService implements OnApplicationShutdown {
  private readonly logger = new Logger(SetupCommandService.name);
  private readonly expirationTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly database: DatabaseService,
    private readonly settings: SettingsCache,
    private readonly economySetup: EconomySetupService,
    private readonly redis: RedisService,
  ) {}

  onApplicationShutdown(): void {
    for (const timer of this.expirationTimers.values()) clearTimeout(timer);
    this.expirationTimers.clear();
  }

  isSetupCustomId(customId: string): boolean {
    return customId.startsWith('setup:');
  }

  private isAuthorized(interaction: SetupInteraction): boolean {
    if (!interaction.guild) return false;
    if (interaction.guild.ownerId === interaction.user.id) return true;
    const perms = interaction.memberPermissions;
    if (!perms) return false;
    return perms.has(PermissionFlagsBits.Administrator) || perms.has(PermissionFlagsBits.ManageGuild);
  }

  private async loadPanelState(guildId: string): Promise<PanelState> {
    const [messages, economy] = await Promise.all([
      this.settings.get(guildId),
      this.economySetup.get(guildId),
    ]);
    return {
      messages,
      economyEnabled: Boolean(economy?.state.enabled),
      economyChannelId: economy?.state.channels.announcements ?? economy?.state.channels.commands ?? null,
    };
  }

  buildPanelPayload(
    guildId: string,
    guildName: string,
    state: PanelState,
    notice?: string,
    disabled = false,
    pending?: PendingSetupUpdate,
  ) {
    const { welcome, goodbye, autoRoles } = state.messages;
    const roleId = autoRoles.roleIds[0] ?? null;
    const pendingLabel = (feature: PendingSetupUpdate['feature']) =>
      pending?.feature === feature ? SETUP_MESSAGES.loading(pending.label, pending.dots) : undefined;

    const welcomeStatus = welcome.enabled ? SETUP_MESSAGES.enabledStatus : SETUP_MESSAGES.disabledStatus;
    const goodbyeStatus = goodbye.enabled ? SETUP_MESSAGES.enabledStatus : SETUP_MESSAGES.disabledStatus;
    const economyStatus = state.economyEnabled ? SETUP_MESSAGES.enabledStatus : SETUP_MESSAGES.disabledStatus;
    const autoRoleStatus = autoRoles.enabled ? SETUP_MESSAGES.enabledStatus : SETUP_MESSAGES.disabledStatus;

    const embed = new EmbedBuilder()
      .setTitle(SETUP_MESSAGES.panelTitle(guildName))
      .setColor(0x5865f2)
      .setDescription(
        notice
          ? SETUP_MESSAGES.panelDescriptionWithNotice(notice)
          : SETUP_MESSAGES.panelDescription,
      )
      .addFields(
        {
          name: SETUP_MESSAGES.welcomeField(welcomeStatus),
          value: [
            SETUP_MESSAGES.channelLine(welcome.channelId),
            SETUP_MESSAGES.cards(welcome.image.enabled, welcome.embed.enabled),
          ].join('\n'),
          inline: true,
        },
        {
          name: SETUP_MESSAGES.goodbyeField(goodbyeStatus),
          value: [
            SETUP_MESSAGES.channelLine(goodbye.channelId),
            SETUP_MESSAGES.cards(goodbye.image.enabled, goodbye.embed.enabled),
          ].join('\n'),
          inline: true,
        },
        {
          name: SETUP_MESSAGES.economyField(economyStatus),
          value: SETUP_MESSAGES.economyChannel(state.economyChannelId),
          inline: true,
        },
        {
          name: SETUP_MESSAGES.autoRolesField(autoRoleStatus),
          value: SETUP_MESSAGES.role(roleId),
          inline: true,
        },
      )
      .setFooter({
        text: disabled
          ? SETUP_MESSAGES.expiredFooter
          : SETUP_MESSAGES.activeFooter,
      });

    const toggleRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`setup:welcome:toggle:${guildId}`)
        .setLabel(pendingLabel('welcome') ?? SETUP_MESSAGES.welcomeToggle(welcome.enabled))
        .setStyle(welcome.enabled ? ButtonStyle.Danger : ButtonStyle.Success)
        .setDisabled(disabled),
      new ButtonBuilder()
        .setCustomId(`setup:goodbye:toggle:${guildId}`)
        .setLabel(pendingLabel('goodbye') ?? SETUP_MESSAGES.goodbyeToggle(goodbye.enabled))
        .setStyle(goodbye.enabled ? ButtonStyle.Danger : ButtonStyle.Success)
        .setDisabled(disabled),
      new ButtonBuilder()
        .setCustomId(`setup:economy:toggle:${guildId}`)
        .setLabel(pendingLabel('economy') ?? SETUP_MESSAGES.economyToggle(state.economyEnabled))
        .setStyle(state.economyEnabled ? ButtonStyle.Danger : ButtonStyle.Success)
        .setDisabled(disabled),
      new ButtonBuilder()
        .setCustomId(`setup:autoroles:toggle:${guildId}`)
        .setLabel(pendingLabel('autoroles') ?? SETUP_MESSAGES.autoRolesToggle(autoRoles.enabled))
        .setStyle(autoRoles.enabled ? ButtonStyle.Danger : ButtonStyle.Success)
        .setDisabled(disabled),
    );

    const configButtons: ButtonBuilder[] = [];
    if (welcome.enabled) {
      configButtons.push(
        new ButtonBuilder()
          .setCustomId(`setup:welcome:channel:${guildId}`)
          .setLabel(SETUP_MESSAGES.welcomeChannelButton)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled),
      );
    }
    if (goodbye.enabled) {
      configButtons.push(
        new ButtonBuilder()
          .setCustomId(`setup:goodbye:channel:${guildId}`)
          .setLabel(SETUP_MESSAGES.goodbyeChannelButton)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled),
      );
    }
    if (state.economyEnabled) {
      configButtons.push(
        new ButtonBuilder()
          .setCustomId(`setup:economy:channel:${guildId}`)
          .setLabel(SETUP_MESSAGES.economyChannelButton)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled),
      );
    }
    if (autoRoles.enabled) {
      configButtons.push(
        new ButtonBuilder()
          .setCustomId(`setup:autoroles:role:${guildId}`)
          .setLabel(SETUP_MESSAGES.autoRoleButton)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled),
      );
    }

    const components = [toggleRow];
    if (configButtons.length > 0) {
      components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...configButtons));
    }

    return { embeds: [embed], components };
  }

  private async performPanelUpdate(
    interaction: ButtonInteraction | ChannelSelectMenuInteraction | RoleSelectMenuInteraction,
    guildId: string,
    guildName: string,
    state: PanelState,
    pending: PendingSetupUpdate,
    action: () => Promise<string>,
  ): Promise<void> {
    let dots = 3;
    await interaction.editReply(
      this.buildPanelPayload(
        guildId,
        guildName,
        state,
        SETUP_MESSAGES.loadingNotice(pending.label),
        true,
        { ...pending, dots },
      ),
    );

    try {
      const update = action();
      let notice: string;
      while (true) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const nextFrame = new Promise<{ type: 'frame' }>((resolve) => {
          timer = setTimeout(() => resolve({ type: 'frame' }), SETUP_LOADING_FRAME_MS);
        });
        let result: { type: 'frame' } | { type: 'done'; notice: string };
        try {
          result = await Promise.race([
            update.then((completedNotice) => ({ type: 'done' as const, notice: completedNotice })),
            nextFrame,
          ]);
        } catch (error) {
          if (timer !== undefined) clearTimeout(timer);
          throw error;
        }
        if (result.type === 'done') {
          if (timer !== undefined) clearTimeout(timer);
          notice = result.notice;
          break;
        }

        dots = (dots % 3) + 1;
        try {
          await interaction.editReply(
            this.buildPanelPayload(
              guildId,
              guildName,
              state,
              `${SETUP_MESSAGES.loading(pending.label, dots)} ${SETUP_MESSAGES.panelUpdateLoading}`,
              true,
              { ...pending, dots },
            ),
          );
        } catch (error) {
          this.logger.warn(`Setup loading animation update failed: ${error instanceof Error ? error.message : String(error)}`);
          notice = await update;
          break;
        }
      }

      const nextState = await this.loadPanelState(guildId);
      await interaction.editReply(this.buildPanelPayload(guildId, guildName, nextState, notice));
      this.scheduleExpiration(interaction, guildId, guildName);
    } catch (error) {
      await interaction.editReply(
        this.buildPanelPayload(guildId, guildName, state, SETUP_MESSAGES.failed(pending.label)),
      );
      throw error;
    }
  }

  async handleCommand(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guild) {
      await interaction.reply({ content: SETUP_MESSAGES.serverOnly, flags: MessageFlags.Ephemeral });
      return;
    }
    if (!this.isAuthorized(interaction)) {
      await interaction.reply({ content: UNAUTHORIZED_MESSAGE, flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const state = await this.loadPanelState(interaction.guild.id);
    const payload = this.buildPanelPayload(interaction.guild.id, interaction.guild.name, state);
    await interaction.editReply(payload);
    this.scheduleExpiration(interaction, interaction.guild.id, interaction.guild.name);
  }

  async handleButton(interaction: ButtonInteraction): Promise<void> {
    if (!this.isSetupCustomId(interaction.customId)) return;
    if (!interaction.guild || !this.isAuthorized(interaction)) {
      await interaction.reply({ content: UNAUTHORIZED_MESSAGE, flags: MessageFlags.Ephemeral });
      return;
    }
    const parts = interaction.customId.split(':');
    const [, feature, action, guildId] = parts;
    if (!guildId || guildId !== interaction.guild.id) {
      await interaction.reply({ content: SETUP_MESSAGES.controlWrongServer, flags: MessageFlags.Ephemeral });
      return;
    }

    if (feature === 'back' && action === 'panel') {
      try {
        const state = await this.loadPanelState(guildId);
        await interaction.update(this.buildPanelPayload(guildId, interaction.guild.name, state));
        this.scheduleExpiration(interaction, guildId, interaction.guild.name);
      } catch (error) {
        this.logger.error(`Setup back-to-panel update failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
        throw error;
      }
      return;
    }
    await interaction.deferUpdate();
    if (feature === 'welcome' || feature === 'goodbye') {
      const kind: MessageKind = feature;
      const state = await this.loadPanelState(guildId);
      const current = state.messages[kind];

      if (action === 'channel') {
        await this.promptChannelSelect(interaction, kind, guildId);
        return;
      }
      if (action === 'toggle') {
        if (current.enabled) {
          await this.performPanelUpdate(
            interaction,
            guildId,
            interaction.guild.name,
            state,
            { feature: kind, label: `Disabling ${capitalize(kind)}`, dots: 1 },
            async () => {
              await this.saveMessageConfig(guildId, interaction.user.id, kind, { ...current, enabled: false });
              return SETUP_MESSAGES.disabledWelcomeGoodbye(capitalize(kind));
            },
          );
          return;
        }
        // Enabling: ask for channel via ChannelSelectMenu
        await this.promptChannelSelect(interaction, kind, guildId);
        return;
      }
    }

    if (feature === 'economy') {
      const state = await this.loadPanelState(guildId);
      if (action === 'channel') {
        await this.promptChannelSelect(interaction, 'economy', guildId);
        return;
      }
      if (action === 'toggle') {
        if (state.economyEnabled) {
          await this.performPanelUpdate(
            interaction,
            guildId,
            interaction.guild.name,
            state,
            { feature: 'economy', label: 'Disabling Economy', dots: 1 },
            async () => {
              await this.economySetup.disable(guildId, interaction.user.id, 'command');
              return SETUP_MESSAGES.disabledEconomy;
            },
          );
          return;
        }
        const guildName = interaction.guild.name;
        await this.performPanelUpdate(
          interaction,
          guildId,
          guildName,
          state,
          { feature: 'economy', label: 'Enabling Economy', dots: 1 },
          async () => {
            const result = await this.economySetup.enable(guildId, guildName, interaction.user.id, 'command');
            return result.ok
              ? SETUP_MESSAGES.enabledEconomy
              : SETUP_MESSAGES.economyEnableFailed(result.message);
          },
        );
        return;
      }
    }

    if (feature === 'autoroles') {
      const state = await this.loadPanelState(guildId);
      const current = state.messages.autoRoles;
      if (action === 'role') {
        await this.promptRoleSelect(interaction, guildId);
        return;
      }
      if (action === 'toggle') {
        if (current.enabled) {
          await this.performPanelUpdate(
            interaction,
            guildId,
            interaction.guild.name,
            state,
            { feature: 'autoroles', label: 'Disabling Auto Roles', dots: 1 },
            async () => {
              await this.saveAutoRoleConfig(guildId, interaction.user.id, { ...current, enabled: false });
              return SETUP_MESSAGES.disabledAutoRoles;
            },
          );
          return;
        }
        await this.promptRoleSelect(interaction, guildId);
        return;
      }
    }

    await interaction.followUp({ content: SETUP_MESSAGES.unknownAction, flags: MessageFlags.Ephemeral });
  }

  async handleChannelSelect(interaction: ChannelSelectMenuInteraction): Promise<void> {
    if (!this.isSetupCustomId(interaction.customId)) return;
    if (!interaction.guild || !this.isAuthorized(interaction)) {
      await interaction.reply({ content: UNAUTHORIZED_MESSAGE, flags: MessageFlags.Ephemeral });
      return;
    }
    const [, feature, action, guildId] = interaction.customId.split(':');
    if (action !== 'select-channel' || !guildId || guildId !== interaction.guild.id) {
      await interaction.reply({ content: SETUP_MESSAGES.invalidChannelControl, flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferUpdate();
    const channelId = interaction.values[0];
    const channel = interaction.guild.channels.cache.get(channelId)
      ?? (await interaction.guild.channels.fetch(channelId).catch(() => null));
    if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
      await interaction.followUp({ content: SETUP_MESSAGES.chooseTextChannel, flags: MessageFlags.Ephemeral });
      return;
    }

    const requireAttachFiles = feature === 'welcome' || feature === 'goodbye';
    const missing = await this.checkChannelPermissions(interaction.guild, channel, requireAttachFiles);
    if (missing.length > 0) {
      await interaction.followUp({
        content: SETUP_MESSAGES.cannotPost(channel.id, missing),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (feature === 'welcome' || feature === 'goodbye') {
      const kind: MessageKind = feature;
      const state = await this.loadPanelState(guildId);
      const before = state.messages[kind];
      const defaults = defaultMessageConfig(kind);
      const nextConfig: MessageConfig = before.channelId
        ? { ...before, enabled: true, channelId: channel.id }
        : {
            ...defaults,
            enabled: true,
            channelId: channel.id,
            embed: { ...defaults.embed, enabled: true },
            image: { ...defaults.image, enabled: true },
          };
      await this.performPanelUpdate(
        interaction,
        guildId,
        interaction.guild.name,
        state,
        { feature: kind, label: `Enabling ${capitalize(kind)}`, dots: 1 },
        async () => {
          await this.saveMessageConfig(guildId, interaction.user.id, kind, nextConfig);
          return SETUP_MESSAGES.enabledChannel(capitalize(kind), channel.id);
        },
      );
      return;
    }

    if (feature === 'economy') {
      const state = await this.loadPanelState(guildId);
      const guildName = interaction.guild.name;
      await this.performPanelUpdate(
        interaction,
        guildId,
        guildName,
        state,
        {
          feature: 'economy',
          label: 'Saving Economy channel',
          dots: 1,
        },
        async () => {
          await this.saveEconomyAnnouncementChannel(guildId, interaction.user.id, channel.id);
          return SETUP_MESSAGES.economyChannelSaved(channel.id);
        },
      );
      return;
    }

    await interaction.followUp({ content: SETUP_MESSAGES.unknownChannelFeature, flags: MessageFlags.Ephemeral });
  }

  async handleRoleSelect(interaction: RoleSelectMenuInteraction): Promise<void> {
    if (!this.isSetupCustomId(interaction.customId)) return;
    if (!interaction.guild || !this.isAuthorized(interaction)) {
      await interaction.reply({ content: UNAUTHORIZED_MESSAGE, flags: MessageFlags.Ephemeral });
      return;
    }
    const [, feature, action, guildId] = interaction.customId.split(':');
    if (feature !== 'autoroles' || action !== 'select-role' || !guildId || guildId !== interaction.guild.id) {
      await interaction.reply({ content: SETUP_MESSAGES.invalidRoleControl, flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferUpdate();
    const roleId = interaction.values[0];
    const role = interaction.guild.roles.cache.get(roleId)
      ?? (await interaction.guild.roles.fetch(roleId).catch(() => null));
    if (!role) {
      await interaction.followUp({ content: SETUP_MESSAGES.roleMissing, flags: MessageFlags.Ephemeral });
      return;
    }

    const me = interaction.guild.members.me ?? (await interaction.guild.members.fetchMe());
    const hasManageRoles = me.permissions.has(PermissionFlagsBits.ManageRoles)
      || me.permissions.has(PermissionFlagsBits.Administrator);
    if (!hasManageRoles) {
      await interaction.followUp({
        content: SETUP_MESSAGES.missingManageRoles,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const safetyReason = getAutoRoleSafetyReason(
      guildId,
      {
        id: role.id,
        name: role.name,
        position: role.position,
        permissions: role.permissions.bitfield.toString(),
        managed: role.managed,
        tags: role.tags ? { ...role.tags } : {},
      },
      {
        highestPosition: me.roles.highest.position,
        highestRoleId: me.roles.highest.id,
        manageRoles: hasManageRoles,
      },
    );
    if (safetyReason) {
      await interaction.followUp({
        content: SETUP_MESSAGES.unsafeRole(role.id, safetyReason),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const state = await this.loadPanelState(guildId);
    const current = state.messages.autoRoles;
    const nextConfig: AutoRoleConfig = normalizeAutoRoleConfig({
      ...current,
      enabled: true,
      roleIds: [role.id],
    });
    await this.performPanelUpdate(
      interaction,
      guildId,
      interaction.guild.name,
      state,
      { feature: 'autoroles', label: 'Enabling Auto Roles', dots: 1 },
      async () => {
        await this.saveAutoRoleConfig(guildId, interaction.user.id, nextConfig);
        return SETUP_MESSAGES.enabledAutoRoles(role.id);
      },
    );
  }

  private async promptChannelSelect(
    interaction: ButtonInteraction,
    feature: 'welcome' | 'goodbye' | 'economy',
    guildId: string,
  ): Promise<void> {
    const label = SETUP_MESSAGES.channelLabel(feature);
    const select = new ChannelSelectMenuBuilder()
      .setCustomId(`setup:${feature}:select-channel:${guildId}`)
      .setPlaceholder(SETUP_MESSAGES.channelSelectPlaceholder(label))
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      .setMinValues(1)
      .setMaxValues(1);

    const backRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`setup:back:panel:${guildId}`)
        .setLabel(SETUP_MESSAGES.backButton)
        .setStyle(ButtonStyle.Secondary),
    );
    await interaction.editReply({
      embeds: [
        new EmbedBuilder()
          .setTitle(SETUP_MESSAGES.channelPromptTitle(label))
          .setColor(0x5865f2)
          .setDescription(SETUP_MESSAGES.channelPromptDescription(label)),
      ],
      components: [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(select), backRow],
    });
  }

  private async promptRoleSelect(interaction: ButtonInteraction, guildId: string): Promise<void> {
    const select = new RoleSelectMenuBuilder()
      .setCustomId(`setup:autoroles:select-role:${guildId}`)
      .setPlaceholder(SETUP_MESSAGES.roleSelectPlaceholder)
      .setMinValues(1)
      .setMaxValues(1);

    const backRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`setup:back:panel:${guildId}`)
        .setLabel(SETUP_MESSAGES.backButton)
        .setStyle(ButtonStyle.Secondary),
    );
    await interaction.editReply({
      embeds: [
        new EmbedBuilder()
          .setTitle(SETUP_MESSAGES.rolePromptTitle)
          .setColor(0x5865f2)
          .setDescription(SETUP_MESSAGES.rolePromptDescription),
      ],
      components: [new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(select), backRow],
    });
  }

  private async checkChannelPermissions(guild: Guild, channel: GuildBasedChannel, requireAttachFiles = false): Promise<string[]> {
    const me = guild.members.me ?? (await guild.members.fetchMe());
    const perms = channel.permissionsFor(me);
    const missing: string[] = [];
    if (!perms?.has(PermissionFlagsBits.ViewChannel)) missing.push(SETUP_MESSAGES.permissionNames.viewChannel);
    if (!perms?.has(PermissionFlagsBits.SendMessages)) missing.push(SETUP_MESSAGES.permissionNames.sendMessages);
    if (!perms?.has(PermissionFlagsBits.EmbedLinks)) missing.push(SETUP_MESSAGES.permissionNames.embedLinks);
    if (requireAttachFiles && !perms?.has(PermissionFlagsBits.AttachFiles)) missing.push(SETUP_MESSAGES.permissionNames.attachFiles);
    return missing;
  }

  private async saveMessageConfig(
    guildId: string,
    userId: string,
    kind: MessageKind,
    config: MessageConfig,
  ): Promise<void> {
    const existing = await this.settings.get(guildId);
    const other: MessageKind = kind === 'welcome' ? 'goodbye' : 'welcome';
    const now = new Date();
    await this.database.db.transaction(async (tx) => {
      await tx
        .insert(guildSettings)
        .values({
          guildId,
          [kind]: config,
          [other]: existing[other],
          autoRoles: existing.autoRoles,
          updatedBy: userId,
          updatedAt: now,
        } as typeof guildSettings.$inferInsert)
        .onConflictDoUpdate({
          target: guildSettings.guildId,
          set: { [kind]: config, updatedBy: userId, updatedAt: now },
        });
      await tx.insert(auditLogs).values({ guildId, userId, action: `setup.${kind}.update` });
    });
    await this.settings.invalidate(guildId);
    await this.publishSettingsRevision(guildId);
  }

  private async saveAutoRoleConfig(
    guildId: string,
    userId: string,
    config: AutoRoleConfig,
  ): Promise<void> {
    const existing = await this.settings.get(guildId);
    const now = new Date();
    await this.database.db.transaction(async (tx) => {
      await tx
        .insert(guildSettings)
        .values({
          guildId,
          welcome: existing.welcome,
          goodbye: existing.goodbye,
          autoRoles: config,
          updatedBy: userId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: guildSettings.guildId,
          set: { autoRoles: config, updatedBy: userId, updatedAt: now },
        });
      await tx.insert(auditLogs).values({ guildId, userId, action: 'setup.auto_roles.update' });
    });
    await this.settings.invalidate(guildId);
    await this.publishSettingsRevision(guildId);
  }

  private async saveEconomyAnnouncementChannel(
    guildId: string,
    userId: string,
    channelId: string,
  ): Promise<void> {
    const now = new Date();
    await this.database.db.transaction(async (tx) => {
      const existing = await tx.select().from(economySettings).where(eq(economySettings.guildId, guildId)).limit(1);
      if (!existing[0] || !existing[0].enabled) {
        throw new Error(SETUP_MESSAGES.economyNotEnabledForChannel);
      }
      await tx.update(economySettings)
        .set({ announcementsChannelId: channelId, updatedAt: now })
        .where(eq(economySettings.guildId, guildId));
      await tx.insert(economyAuditLog).values({
        guildId,
        actorId: userId,
        source: 'command',
        action: 'setup.economy.channel',
        after: { announcementsChannelId: channelId },
      });
    });
    await this.economySetup.invalidateCache(guildId);
  }

  private async publishSettingsRevision(guildId: string): Promise<void> {
    try {
      const rev = await this.redis.client.incr(`guild:${guildId}:rev`);
      await this.redis.client.publish(
        `guild:${guildId}:events`,
        JSON.stringify({ type: 'updated', guildId, kind: 'settings', data: {}, rev }),
      );
    } catch (err) {
      this.logger.warn(`Failed to publish setup revision for ${guildId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private scheduleExpiration(interaction: SetupInteraction, guildId: string, guildName: string): void {
    const key = `${guildId}:${interaction.user.id}`;
    const existing = this.expirationTimers.get(key);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.expirationTimers.delete(key);
      void (async () => {
        try {
          const state = await this.loadPanelState(guildId);
          await interaction.editReply(this.buildPanelPayload(guildId, guildName, state, undefined, true));
        } catch {
          // Interaction token may have expired or been dismissed.
        }
      })();
    }, SETUP_PANEL_TIMEOUT_MS);
    timer.unref();
    this.expirationTimers.set(key, timer);
  }
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
