const { Events, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType } = require('discord.js');
const Ticket = require('../models/Ticket');
const { TICKET_MOD_ROLE_IDS } = require('../config');
const { TICKET_CATEGORIES, TICKET_SELECT_ID, isTicketMod, saveTicketTranscript } = require('../utils/tickets');
const { NO, TICKET_CLOSE, TICKET_ACCESS, TICKET_DELETE, TICKET_TRANSCRIPT, TICKET_READD } = require('../utils/emojis');

function closedActionRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket_delete').setLabel('Delete').setStyle(ButtonStyle.Danger).setEmoji(TICKET_DELETE),
    new ButtonBuilder().setCustomId('ticket_transcript').setLabel('Save Transcript').setStyle(ButtonStyle.Secondary).setEmoji(TICKET_TRANSCRIPT),
    new ButtonBuilder().setCustomId('ticket_readd').setLabel('Re-add').setStyle(ButtonStyle.Success).setEmoji(TICKET_READD)
  );
}

module.exports = {
  name: Events.InteractionCreate,
  once: false,
  async execute(interaction) {
    // ---------- OPEN A TICKET ----------
    if (interaction.isStringSelectMenu() && interaction.customId === TICKET_SELECT_ID) {
      const category = TICKET_CATEGORIES[interaction.values[0]];
      if (!category) return;

      const guild = interaction.guild;
      if (!guild) return;

      await interaction.deferUpdate();

      // One open ticket at a time per user — check the DB (not channel name),
      // and clean up automatically if the channel's already gone.
      const existing = await Ticket.findOne({ guildId: guild.id, openerId: interaction.user.id, status: 'open' });
      if (existing) {
        const existingChannel = await guild.channels.fetch(existing.channelId).catch(() => null);
        if (existingChannel) {
          return interaction.followUp({ content: `You already have an open ticket: ${existingChannel}`, ephemeral: true });
        }
        await Ticket.deleteOne({ _id: existing._id });
      }

      const overwrites = [
        { id: guild.roles.everyone.id, deny: ['ViewChannel'] },
        { id: interaction.user.id, allow: ['ViewChannel', 'SendMessages', 'ReadMessageHistory'] }
      ];
      for (const roleId of TICKET_MOD_ROLE_IDS) {
        overwrites.push({ id: roleId, deny: ['ViewChannel'] });
      }

      let ticketChannel;
      try {
        ticketChannel = await guild.channels.create({
          name: `${category.key}-${interaction.user.username}`.slice(0, 90),
          type: ChannelType.GuildText,
          permissionOverwrites: overwrites
        });
      } catch (err) {
        console.error('[tickets] channel create failed:', err.message);
        return interaction.followUp({ content: `${NO} Could not create a ticket channel — check the bot's permissions.`, ephemeral: true });
      }

      await Ticket.create({
        guildId: guild.id,
        channelId: ticketChannel.id,
        openerId: interaction.user.id,
        category: category.key
      });

      const openRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('ticket_close').setLabel('Close').setStyle(ButtonStyle.Danger).setEmoji(TICKET_CLOSE),
        new ButtonBuilder().setCustomId('ticket_access').setLabel('Access').setStyle(ButtonStyle.Secondary).setEmoji(TICKET_ACCESS)
      );

      const welcomeEmbed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setDescription(`Shalom! ${interaction.user}\nWelcome to **${category.label}** ticket! Please what can we do for you?`);

      await ticketChannel.send({ content: `${interaction.user}`, embeds: [welcomeEmbed], components: [openRow] });
      await interaction.followUp({ content: `Ticket created: ${ticketChannel}`, ephemeral: true });
      return;
    }

    if (!interaction.isButton()) return;
    if (!interaction.customId.startsWith('ticket_')) return;

    const ticket = await Ticket.findOne({ channelId: interaction.channel.id });
    if (!ticket) {
      return interaction.reply({ content: `${NO} This isn't an active ticket.`, ephemeral: true }).catch(() => {});
    }

    // ---------- CLOSE (kick the applicant, ask what's next) ----------
    if (interaction.customId === 'ticket_close') {
      const isOpener = interaction.user.id === ticket.openerId;
      if (!isOpener && !isTicketMod(interaction.member)) {
        return interaction.reply({ content: `${NO} Only the ticket opener or a moderator can close this.`, ephemeral: true }).catch(() => {});
      }

      await interaction.deferUpdate();

      await interaction.channel.permissionOverwrites.edit(ticket.openerId, { ViewChannel: false, SendMessages: false }).catch(() => {});

      ticket.status = 'closed';
      ticket.closedAt = new Date();
      await ticket.save();

      const closedEmbed = new EmbedBuilder()
        .setColor(0xED4245)
        .setDescription(`<@${ticket.openerId}> has been kicked out of this ticket, what would you like to do?`);

      await interaction.channel.send({ embeds: [closedEmbed], components: [closedActionRow()] });
      return;
    }

    // ---------- ACCESS (mods only — grants that specific mod view/send) ----------
    if (interaction.customId === 'ticket_access') {
      if (!isTicketMod(interaction.member)) {
        return interaction.reply({ content: `${NO} Only moderators can access tickets.`, ephemeral: true }).catch(() => {});
      }

      await interaction.deferUpdate();

      await interaction.channel.permissionOverwrites.edit(interaction.user.id, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true
      }).catch(() => {});

      if (!ticket.accessGrantedTo.includes(interaction.user.id)) {
        ticket.accessGrantedTo.push(interaction.user.id);
        await ticket.save();
      }

      await interaction.channel.send({ content: `${TICKET_ACCESS} **${interaction.user.tag}** has joined the ticket.` }).catch(() => {});
      return;
    }

    // ---------- DELETE (mods only — always archives first) ----------
    if (interaction.customId === 'ticket_delete') {
      if (!isTicketMod(interaction.member)) {
        return interaction.reply({ content: `${NO} Only moderators can delete a ticket.`, ephemeral: true }).catch(() => {});
      }

      await interaction.deferUpdate();

      try {
        await saveTicketTranscript(interaction.client, interaction.channel, ticket);
      } catch (err) {
        console.error('[tickets] transcript save before delete failed:', err.message);
      }

      await Ticket.deleteOne({ _id: ticket._id });
      await interaction.channel.delete().catch(() => {});
      return;
    }

    // ---------- SAVE TRANSCRIPT (mods only, doesn't close/delete) ----------
    if (interaction.customId === 'ticket_transcript') {
      if (!isTicketMod(interaction.member)) {
        return interaction.reply({ content: `${NO} Only moderators can save a transcript.`, ephemeral: true }).catch(() => {});
      }

      await interaction.deferUpdate();

      try {
        await saveTicketTranscript(interaction.client, interaction.channel, ticket);
        await interaction.channel.send({ content: `${TICKET_TRANSCRIPT} Transcript saved.` });
      } catch (err) {
        console.error('[tickets] transcript save failed:', err.message);
        await interaction.channel.send({ content: `${NO} Could not save the transcript — check the logs.` }).catch(() => {});
      }
      return;
    }

    // ---------- RE-ADD (mods only — undoes the close/kick) ----------
    if (interaction.customId === 'ticket_readd') {
      if (!isTicketMod(interaction.member)) {
        return interaction.reply({ content: `${NO} Only moderators can re-add the applicant.`, ephemeral: true }).catch(() => {});
      }

      await interaction.deferUpdate();

      await interaction.channel.permissionOverwrites.edit(ticket.openerId, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true
      }).catch(() => {});

      ticket.status = 'open';
      ticket.closedAt = null;
      await ticket.save();

      await interaction.channel.send({ content: `${TICKET_READD} <@${ticket.openerId}> has been re-added to the ticket.` }).catch(() => {});
      return;
    }
  }
};
