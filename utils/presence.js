const { ActivityType } = require('discord.js');

/** Keeps the bot's Discord status text in sync with how many servers it's actually in. */
function updatePresence(client) {
  const count = client.guilds.cache.size;
  client.user.setPresence({
    status: 'online',
    activities: [
      {
        name: 'status',
        type: ActivityType.Custom,
        state: `🙏 Praying for ${count} server${count === 1 ? '' : 's'}`
      }
    ]
  });
}

module.exports = { updatePresence };
