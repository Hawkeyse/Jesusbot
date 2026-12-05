const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder
} = require('discord.js');
const { SUPPORT_SERVER_ID, TICKET_PANEL_BANNER_URL } = require('../config');
const { NO, TICKET_GENERAL, TICKET_SUBSCRIPTION, TICKET_BUG } = require('../utils/emojis');
const { TICKET_SELECT_ID } = require('../utils/tickets');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  // Registered only as a guild command on the support server (see ready.js) —
  // it's meaningless anywhere else, so it shouldn't even show up elsewhere.
  guildOnly: true,
  data: new SlashCommandBuilder()
    .setName('ticketpanel')
    .setDescription('Staff only — post the support ticket menu in a channel')
    .addChannelOption(opt =>
      opt.setName('channel')
        .setDescription('Channel to post in (default: current)')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    if (interaction.guild.id !== SUPPORT_SERVER_ID) {
      return interaction.reply({ content: `${NO} Support tickets are only available in the official support server.`, ephemeral: true });
    }
    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: `${NO} You need Manage Server permission to do that.`, ephemeral: true });
    }

    const channel = interaction.options.getChannel('channel') || interaction.channel;

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setImage(TICKET_PANEL_BANNER_URL)
      .setTitle('🎫 Support Tickets')
      .setDescription(
        `Need help? Pick a category below and we'll open a private ticket just for you.\n\n` +
        `${TICKET_GENERAL} **General** — general questions or help\n` +
        `${TICKET_SUBSCRIPTION} **Subscription** — plans, billing, upgrades\n` +
        `${TICKET_BUG} **Report Bugs** — something not working right`
      );

    const select = new StringSelectMenuBuilder()
      .setCustomId(TICKET_SELECT_ID)
      .setPlaceholder('Select a ticket category...')
      .addOptions(
        { label: 'General', value: 'general', emoji: TICKET_GENERAL },
        { label: 'Subscription', value: 'subscription', emoji: TICKET_SUBSCRIPTION },
        { label: 'Report Bugs', value: 'bug', emoji: TICKET_BUG }
      );

    await interaction.deferReply({ ephemeral: true });

    try {
      await channel.send({ embeds: [embed], components: [new ActionRowBuilder().addComponents(select)] });
    } catch (err) {
      console.error('ticketpanel failed:', err.message);
      return interaction.editReply({ content: `${NO} Could not post the ticket panel in ${channel}.` });
    }

    return closeSilently(interaction);
  }
};
