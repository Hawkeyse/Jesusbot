const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits
} = require('discord.js');
const { NO, ENABLE } = require('../utils/emojis');
const { modLog } = require('../utils/modLog');
const { closeSilently } = require('../utils/interactionHelpers');

// Safety cap on how far back we'll page through history looking for a
// specific user's messages, so this can't spiral into unbounded API calls.
const MAX_SCAN = 500;

/** Pages backward through channel history collecting up to `amount` messages from `userId`. */
async function collectUserMessages(channel, userId, amount) {
  const matches = [];
  let before;
  let scanned = 0;

  while (matches.length < amount && scanned < MAX_SCAN) {
    const batch = await channel.messages.fetch({ limit: 100, before });
    if (batch.size === 0) break;

    for (const msg of batch.values()) {
      if (msg.author.id === userId) {
        matches.push(msg);
        if (matches.length >= amount) break;
      }
    }

    scanned += batch.size;
    before = batch.last().id; // fetch() returns newest→oldest, so .last() is the oldest in this page
  }

  return matches;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('clean')
    .setDescription('Delete recent messages from this channel')
    .addIntegerOption(opt =>
      opt.setName('amount')
        .setDescription('Number of recent messages to delete (1–100)')
        .setMinValue(1)
        .setMaxValue(100)
        .setRequired(true)
    )
    .addUserOption(opt =>
      opt.setName('user')
        .setDescription('Only delete messages sent by this user (optional)')
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  async execute(interaction) {
    if (!interaction.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
      return interaction.reply({ content: `${NO} You need **Manage Messages** permission.`, ephemeral: true });
    }

    const amount = interaction.options.getInteger('amount');
    const user = interaction.options.getUser('user');
    const channel = interaction.channel;

    const botMember = interaction.guild.members.me;
    if (!channel.permissionsFor(botMember)?.has(PermissionFlagsBits.ManageMessages)) {
      return interaction.reply({ content: `${NO} I need **Manage Messages** permission in ${channel} to do that.`, ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      let deletedCount = 0;

      if (user) {
        // Pages backward through history (not just the last 100 messages) so
        // a sparse poster's messages further back still get found.
        const matches = await collectUserMessages(channel, user.id, amount);

        if (!matches.length) {
          return interaction.editReply(`${NO} No messages from ${user} found in the last ${MAX_SCAN} messages.`);
        }

        const deleted = await channel.bulkDelete(matches, true);
        deletedCount = deleted.size;
      } else {
        const deleted = await channel.bulkDelete(amount, true);
        deletedCount = deleted.size;
      }

      if (deletedCount === 0) {
        return interaction.editReply(`${NO} Nothing was deleted — messages older than 14 days can't be bulk-deleted.`);
      }

      const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setDescription(
          `${ENABLE} Deleted **${deletedCount}** message(s)${user ? ` from ${user}` : ''} in ${channel}.`
        );

      await modLog(interaction.client, {
        action: 'clean',
        target: user ? user : `${channel.name} (${channel.id})`,
        moderator: interaction.user,
        reason: `Deleted ${deletedCount} message(s)${user ? ` from ${user.tag}` : ''}`,
        guild: interaction.guild,
        extra: [
          { name: 'Channel', value: `${channel}`, inline: true },
          { name: 'Amount', value: `${deletedCount}`, inline: true }
        ]
      }).catch(() => {});

      await channel.send({ embeds: [embed] });
      return closeSilently(interaction);
    } catch (err) {
      console.error('Clean failed:', err.message);
      const note = err.code === 50034
        ? "Can't bulk-delete messages older than 14 days."
        : 'Failed to delete messages.';
      return interaction.editReply(`${NO} ${note}`);
    }
  }
};
