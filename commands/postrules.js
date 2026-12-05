const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const { DEV_ID } = require('../config');
const { NO } = require('../utils/emojis');
const { buildRulesEmbed } = require('../utils/serverEmbeds');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('postrules')
    .setDescription('Developer only — post the server rules banner in a channel')
    .addChannelOption(opt =>
      opt.setName('channel')
        .setDescription('Channel to post the rules in (default: current)')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    if (interaction.user.id !== DEV_ID) {
      return interaction.reply({ content: `${NO} This command is restricted to the bot developer.`, ephemeral: true });
    }

    const channel = interaction.options.getChannel('channel') || interaction.channel;

    try {
      await channel.send({ embeds: [buildRulesEmbed()] });
    } catch (err) {
      console.error('postrules failed:', err.message);
      return interaction.reply({ content: `${NO} Could not post rules in ${channel}.`, ephemeral: true });
    }

    return interaction.reply({ content: `✅ Rules posted in ${channel}.`, ephemeral: true });
  }
};
