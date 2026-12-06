const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const { SUPPORT_SERVER_ID } = require('../config');
const { MODERATION, PRAYING, BIBLE, MIC, UTILITY } = require('./emojis');

const SELECT_ID = 'help_category_select';

// Descriptions are pulled live from each command's own `.data.description`
// (never hardcoded here), so this list can't drift out of sync.
const CATEGORIES = [
  {
    key: 'moderation',
    label: 'Moderation',
    emoji: MODERATION,
    commands: ['warn', 'removewarn', 'mute', 'unmute', 'ban', 'unban', 'lock', 'unlock', 'clean', 'case', 'donotpost', 'setmodlog', 'aimod', 'ticketpanel', 'ticket']
  },
  {
    key: 'auto',
    label: 'Auto Content',
    emoji: PRAYING,
    commands: ['autoprayer', 'autoverse', 'dailylight', 'autoreflection']
  },
  {
    key: 'bible',
    label: 'Bible & AI',
    emoji: BIBLE,
    commands: ['quote', 'biblequiz', 'aichat', 'aivoice']
  },
  {
    key: 'transcription',
    label: 'Transcription',
    emoji: MIC,
    commands: ['transcribe', 'radio']
  },
  {
    key: 'utility',
    label: 'Utility',
    emoji: UTILITY,
    commands: ['ping', 'subscribemenu', 'invite', 'help', 'botinfo', 'broadcast']
  }
];

function parseCustomEmoji(raw) {
  const match = raw.match(/^<a?:(\w+):(\d+)>$/);
  return match ? { name: match[1], id: match[2] } : undefined;
}

function formatLines(commandsCollection, names, isSupportServer) {
  return names
    .map(name => commandsCollection.get(name))
    .filter(Boolean)
    // guildOnly commands (e.g. ticket management) only exist on the support
    // server — leave them out of the listing anywhere else.
    .filter(cmd => isSupportServer || !cmd.guildOnly)
    .map(cmd => `\`/${cmd.data.name}\` — ${cmd.data.description}`)
    .join('\n');
}

function baseEmbed(client) {
  return new EmbedBuilder()
    .setColor(0x5865F2)
    .setThumbnail(client.user.displayAvatarURL())
    .setFooter({ text: 'Jesus Bot • Use /subscribemenu to view plans' });
}

function buildOverviewEmbed(client) {
  return baseEmbed(client)
    .setTitle('✝️ Jesus Bot — Commands')
    .setDescription(
      'Pick a category from the menu below to see what I can do there.\n\n' +
      CATEGORIES.map(c => `${c.emoji} **${c.label}**`).join('\n')
    );
}

function buildCategoryEmbed(client, commandsCollection, key, guildId) {
  const category = CATEGORIES.find(c => c.key === key);
  if (!category) return buildOverviewEmbed(client);

  const isSupportServer = guildId === SUPPORT_SERVER_ID;

  return baseEmbed(client)
    .setTitle(`${category.emoji} ${category.label}`)
    .setDescription(formatLines(commandsCollection, category.commands, isSupportServer) || '*No commands available.*');
}

function buildCategorySelect(selectedKey) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(SELECT_ID)
    .setPlaceholder('📂 Choose a category…');

  menu.addOptions({
    label: 'Overview',
    value: 'overview',
    description: 'Back to the category list',
    emoji: '📋',
    default: !selectedKey
  });

  for (const c of CATEGORIES) {
    const option = {
      label: c.label,
      value: c.key,
      description: `View ${c.label} commands`,
      default: c.key === selectedKey
    };
    const emoji = parseCustomEmoji(c.emoji);
    if (emoji) option.emoji = emoji;
    menu.addOptions(option);
  }

  return new ActionRowBuilder().addComponents(menu);
}

module.exports = { SELECT_ID, CATEGORIES, buildOverviewEmbed, buildCategoryEmbed, buildCategorySelect };
