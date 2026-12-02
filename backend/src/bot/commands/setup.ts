import { InteractionContextType, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

export const setupCommand = new SlashCommandBuilder()
  .setName('setup')
  .setDescription('Configure DexBotX features (Welcome, Goodbye, Economy, Auto Roles) right from Discord')
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
