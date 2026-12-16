(() => {
  const configuredUrl = document.querySelector('meta[name="jesusbot-api-url"]')?.content.trim();
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  const apiUrl = isLocal ? 'http://localhost:3002' : configuredUrl || window.location.origin;

  if (!apiUrl) {
    throw new Error('The JesusBot API URL is not configured for this website.');
  }

  window.JESUSBOT_API_URL = apiUrl.replace(/\/+$/, '');
})();
