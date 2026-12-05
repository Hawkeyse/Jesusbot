const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { SUPPORT_SERVER_ID, SUPPORT_SERVER_INVITE, BOTINFO_BANNER_URL } = require('../config');
const { NO, BIBLE, PRAYING, MIC, MODERATION } = require('../utils/emojis');
const { closeSilently } = require('../utils/interactionHelpers');
const { version } = require('../package.json');

function formatUptime(ms) {
  const totalMinutes = Math.floor(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

module.exports = {
  // Registered only as a guild command on the support server (see ready.js) —
  // this is a support-server info panel, not something every server needs.
  guildOnly: true,
  data: new SlashCommandBuilder()
    .setName('botinfo')
    .setDescription('Learn what Jesus Bot is and everything it can do'),

  async execute(interaction) {
    if (interaction.guild.id !== SUPPORT_SERVER_ID) {
      return interaction.reply({ content: `${NO} This command is only available in the official support server.`, ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    const client = interaction.client;

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setThumbnail(client.user.displayAvatarURL())
      .setTitle('✝️ Jesus Bot')
      .setDescription(
        'Jesus Bot is a Christian companion for Discord — part Bible tool, part AI prayer/worship partner, ' +
        'part moderation team, built so a church or faith community has one bot that actually serves the ' +
        "whole server instead of ten different ones stitched together. **Timtech built me.**"
      )
      .addFields(
        {
          name: '🤖 What I Actually Do',
          value:
            "I sit in your server as a real presence, not a static FAQ bot — I notice when someone drops a " +
            'Bible reference in chat and post the verse automatically, I keep a Christian AI on hand for ' +
            "questions about faith, and I can literally join your voice channel and talk, pray, preach, and " +
            "sing out loud like someone actually in the room with you."
        },
        {
          name: `${BIBLE} Bible Study & Verses`,
          value:
            'Mention a reference like "John 3:16" anywhere in chat and I auto-post the verse — no command ' +
            'needed. `/biblequiz` tests scripture knowledge with the church. `/aichat` sets up a channel ' +
            'where members can ask Bible/faith questions and get answers grounded in Scripture, kept ' +
            'strictly on-topic (no politics, no random trivia — Bible and faith only).'
        },
        {
          name: `${PRAYING} Prayer & Daily Content`,
          value:
            '`/autoprayer`, `/autoverse`, and `/autoreflection` schedule a daily prayer, verse, or ' +
            'reflection post automatically, so the server always has something spiritually grounding going ' +
            'up even when no one\'s actively posting. On top of that, anyone can ask me to actually pray ' +
            'for something specific through AI voice chat, out loud, in real time.'
        },
        {
          name: `${MIC} Voice Channel Features`,
          value:
            '`/aivoice start` and I join your voice channel and genuinely listen and talk back — casual ' +
            'conversation, a full extended sermon on request, a real timed prayer session for moderators, ' +
            'singing a hymn or gospel song a cappella, or reading prayer requests/questions aloud from a ' +
            'text channel. It behaves like a warm, unhurried pastor in the room, not a script reader.'
        },
        {
          name: `${MODERATION} Moderation`,
          value:
            'A full mod suite built for a faith community: `/warn`, `/mute`, `/ban`, `/lock`, `/clean`, ' +
            'full case logging via `/case`, and `/aimod` which uses AI to flag spam, hostility, or abuse ' +
            'automatically. `/donotpost` can lock a channel down to staff-only with auto-enforcement.'
        },
        {
          name: '💰 Plans & Support',
          value:
            'All features are **free for everyone right now**, including unlimited AI, voice transcription, ' +
            'sermons, extended prayer and image verse cards. Paid plans are planned for January or February; ' +
            'we will share details closer to launch.'
        },
        {
          name: '📋 Commands & Updates',
          value: '`/help` for the full command list by category, `/changelog` for the latest updates, `/ping` for live status.'
        },
        {
          name: '🔗 Links',
          value: `[Join our Discord](${SUPPORT_SERVER_INVITE}) · run \`/invite\` for more ways to follow along`
        }
      )
      .setFooter({ text: `Jesus Bot v${version} • In ${client.guilds.cache.size} server(s) • Up ${formatUptime(client.uptime)}` });

    if (BOTINFO_BANNER_URL) embed.setImage(BOTINFO_BANNER_URL);

    await interaction.channel.send({ embeds: [embed] });
    return closeSilently(interaction);
  }
};
