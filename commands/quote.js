const {
  SlashCommandBuilder,
  AttachmentBuilder
} = require('discord.js');
const { COLORS } = require('../utils/dailyLightCard');
const { generateCustomQuoteCard } = require('../utils/customQuoteCard');

const COLOR_CHOICES = COLORS.map(color => ({
  name: color.charAt(0).toUpperCase() + color.slice(1),
  value: color
}));

module.exports = {
  data: new SlashCommandBuilder()
    .setName('quote')
    .setDescription('Create a shareable quote card')
    .addStringOption(option =>
      option
        .setName('text')
        .setDescription('Quote text, including Unicode or server emoji')
        .setRequired(true)
        .setMaxLength(500)
    )
    .addStringOption(option =>
      option
        .setName('color')
        .setDescription('Card color (random if omitted)')
        .addChoices(...COLOR_CHOICES)
        .setRequired(false)
    ),

  async execute(interaction) {
    const text = interaction.options.getString('text', true).trim();
    if (!text) {
      return interaction.reply({ content: '❌ Quote text cannot be empty.', ephemeral: true }).catch(() => {});
    }

    await interaction.deferReply();

    const selectedColor = interaction.options.getString('color')
      || COLORS[Math.floor(Math.random() * COLORS.length)];

    const displayName = interaction.member?.displayName
      || interaction.user.globalName
      || interaction.user.username;
    const serverName = interaction.guild?.name || 'Direct Message';

    const buffer = await generateCustomQuoteCard({
      text,
      displayName,
      serverName,
      color: selectedColor
    });

    return interaction.editReply({
      files: [new AttachmentBuilder(buffer, { name: `${selectedColor}-quote.png` })]
    });
  }
};
