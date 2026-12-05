const { SlashCommandBuilder } = require('discord.js');
const { buildPricingEmbed, buildPricingRow } = require('../utils/pricingEmbed');
const { getUsage } = require('../utils/transcribeUsage');
const { getAllAiUsage } = require('../utils/aiUsage');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('subscribemenu')
    .setDescription('See what is free now and get updates about future plans'),

  async execute(interaction) {
    await interaction.deferReply({ ephemeral: true });

    const [usage, aiUsage] = await Promise.all([
      getUsage(interaction.guild.id),
      getAllAiUsage(interaction.guild.id)
    ]);

    await interaction.channel.send({
      embeds: [buildPricingEmbed({
        currentPlan: usage.plan,
        usage,
        aiUsage,
        iconURL: interaction.client.user.displayAvatarURL()
      })],
      components: [buildPricingRow()]
    });

    return closeSilently(interaction);
  }
};
