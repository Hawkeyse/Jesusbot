const { LOG_CHANNELS } = require('../config');

async function sendLog(client, type, embed) {
  try {
    const channelId = LOG_CHANNELS[type];
    if (!channelId) return;
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (channel) channel.send({ embeds: [embed] });
  } catch (err) {
    console.error(`Failed to send ${type} log:`, err);
  }
}

module.exports = { sendLog };
