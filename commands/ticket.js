const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const Ticket = require('../models/Ticket');
const { isTicketMod } = require('../utils/tickets');
const { NO, TICKET_ACCESS, TICKET_CLOSE } = require('../utils/emojis');
const { closeSilently } = require('../utils/interactionHelpers');

module.exports = {
  // Registered only as a guild command on the support server (see ready.js) —
  // ticket channels only ever exist there, so it's meaningless elsewhere.
  guildOnly: true,
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Ticket management — use inside a ticket channel')
    .addSubcommand(sub =>
      sub.setName('add')
        .setDescription('Add a user to this ticket')
        .addUserOption(opt => opt.setName('user').setDescription('User to add').setRequired(true))
    )
    .addSubcommand(sub =>
      sub.setName('remove')
        .setDescription('Remove a user from this ticket')
        .addUserOption(opt => opt.setName('user').setDescription('User to remove').setRequired(true))
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  async execute(interaction) {
    const ticket = await Ticket.findOne({ channelId: interaction.channel.id });
    if (!ticket) {
      return interaction.reply({ content: `${NO} This command can only be used inside a ticket channel.`, ephemeral: true });
    }
    if (!isTicketMod(interaction.member)) {
      return interaction.reply({ content: `${NO} Only moderators can manage ticket access.`, ephemeral: true });
    }

    const sub = interaction.options.getSubcommand();
    const target = interaction.options.getUser('user');

    await interaction.deferReply({ ephemeral: true });

    if (sub === 'add') {
      await interaction.channel.permissionOverwrites.edit(target.id, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true
      });
      await interaction.channel.send({ content: `${TICKET_ACCESS} <@${target.id}> has been added to the ticket.` });
    } else {
      await interaction.channel.permissionOverwrites.edit(target.id, {
        ViewChannel: false,
        SendMessages: false
      });
      await interaction.channel.send({ content: `${TICKET_CLOSE} <@${target.id}> has been removed from the ticket.` });
    }

    return closeSilently(interaction);
  }
};
