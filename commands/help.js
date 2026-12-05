const { SlashCommandBuilder } = require('discord.js');
const { closeSilently } = require('../utils/interactionHelpers');
const { buildOverviewEmbed, buildCategorySelect } = require('../utils/helpMenu');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Browse commands by category and see what they do'),

  async execute(interaction) {
    await interaction.deferReply({ ephemeral: true });

    await interaction.channel.send({
      embeds: [buildOverviewEmbed(interaction.client)],
      components: [buildCategorySelect(null)]
    });

    return closeSilently(interaction);
  }
};
