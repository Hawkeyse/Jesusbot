/**
 * Silently closes out a deferred ephemeral ack so nothing lingers for the
 * invoker. Used after the real output has already been posted to the channel
 * via channel.send() — the deferred reply exists only to satisfy Discord's
 * response requirement, never to carry visible content.
 */
async function closeSilently(interaction) {
  await interaction.deleteReply().catch(() => {});
}

module.exports = { closeSilently };
