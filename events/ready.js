const { Events, EmbedBuilder } = require('discord.js');
const { sendLog } = require('../utils/logger');
const { loadAllJobs } = require('../utils/scheduler');
const { syncAllBotGuilds } = require('../utils/botGuilds');
const { updatePresence } = require('../utils/presence');
const { SUPPORT_SERVER_ID, SUPPORT_SERVER_ONLY } = require('../config');
const { postTopggStats } = require('../utils/topgg');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    console.log(`Logged in as ${client.user.tag}`);

    // Auto-deploy slash commands on startup (no terminal access on host).
    // Commands flagged guildOnly (e.g. ticket management) are registered only
    // on the support server, so they don't show up — or even exist — anywhere
    // else, instead of just erroring out at runtime in other servers.
    try {
      const allCommands = client.commands.map(cmd => cmd);
      const globalCommands = allCommands.filter(cmd => !cmd.guildOnly).map(cmd => cmd.data.toJSON());
      const guildOnlyCommands = allCommands.filter(cmd => cmd.guildOnly).map(cmd => cmd.data.toJSON());

      await client.application.commands.set(globalCommands);
      console.log(`Deployed ${globalCommands.length} global slash command(s).`);

      if (guildOnlyCommands.length) {
        const supportGuild = await client.guilds.fetch(SUPPORT_SERVER_ID).catch(() => null);
        if (supportGuild) {
          await supportGuild.commands.set(guildOnlyCommands);
          console.log(`Deployed ${guildOnlyCommands.length} support-server-only slash command(s).`);
        } else {
          console.warn('Support server not found — skipped deploying guild-only commands.');
        }
      }
    } catch (err) {
      console.error('Failed to deploy slash commands:', err);
    }

    // Sweep: leave any server that isn't the support server (guild-lock)
    if (SUPPORT_SERVER_ONLY) {
      for (const guild of client.guilds.cache.values()) {
        if (guild.id === SUPPORT_SERVER_ID) continue;
        console.log(`Leaving unauthorized guild on startup: ${guild.name} (${guild.id})`);
        await guild.leave().catch(err => console.error('Failed to leave guild:', err.message));
      }
    }

    // Keep the website's "which servers is the bot in" view in sync — covers
    // guilds joined/left while the bot was offline, and the support server
    // itself (which guildCreate never sees since it joined it long ago).
    await syncAllBotGuilds(client);

    if (process.env.TOPGG_API_TOKEN) {
      postTopggStats(client);
      setInterval(() => postTopggStats(client), 30 * 60 * 1000).unref();
    } else {
      console.info('[Top.gg] Stats posting disabled; TOPGG_API_TOKEN is not configured.');
    }

    // Status text (e.g. "🙏 Praying for 3 servers") — guildCreate/guildDelete
    // keep this current after startup, this just sets the initial count.
    updatePresence(client);

    // Start scheduled auto-prayer & auto-verse jobs
    try {
      await loadAllJobs(client);
    } catch (err) {
      console.error('Failed to load scheduler jobs:', err);
    }

    // The dashboard website writes settings straight to MongoDB — it isn't
    // this process, so it can't call refreshGuildJobs() directly. Re-scan
    // every few minutes so changes made there still take effect promptly.
    // loadAllJobs() is idempotent (each job stops itself before rescheduling).
    setInterval(() => {
      loadAllJobs(client, { silent: true }).catch(err => console.error('Periodic job resync failed:', err));
    }, 5 * 60 * 1000).unref();

    const embed = new EmbedBuilder()
      .setColor(0x57F287)
      .setDescription(`✅ Bot started as **${client.user.tag}**`);
    sendLog(client, 'system', embed);
  }
};
