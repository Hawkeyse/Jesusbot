const METRICS_URL = 'https://top.gg/api/v1/projects/@me/metrics';

async function postTopggStats(client, {
  apiToken = process.env.TOPGG_API_TOKEN,
  fetchImpl = globalThis.fetch,
  logger = console
} = {}) {
  if (!apiToken) return false;

  try {
    const response = await fetchImpl(METRICS_URL, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ server_count: client.guilds.cache.size }),
      signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
      throw new Error(`Top.gg metrics API returned HTTP ${response.status}.`);
    }

    logger.log(`[Top.gg] Posted server count: ${client.guilds.cache.size}.`);
    return true;
  } catch (error) {
    logger.error('[Top.gg] Failed to post server count:', error.message);
    return false;
  }
}

module.exports = { postTopggStats };
