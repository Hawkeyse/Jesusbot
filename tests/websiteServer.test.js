const test = require('node:test');
const assert = require('node:assert/strict');
const { createWebsiteServer } = require('../websiteServer');

test('serves the website and assets without exposing project files', async t => {
  const server = createWebsiteServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => {
    server.closeAllConnections();
    server.close(resolve);
  }));

  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const [home, salvation, dashboard, terms, font, montserratFont, fontLicense, logo, landscape, packageFile, apiFile, envFile] = await Promise.all([
    fetch(`${baseUrl}/`),
    fetch(`${baseUrl}/salvation.html`),
    fetch(`${baseUrl}/dashboard.html`),
    fetch(`${baseUrl}/terms.html`),
    fetch(`${baseUrl}/assets/fonts/Inter-Regular.ttf`),
    fetch(`${baseUrl}/assets/fonts/Montserrat-ExtraBold.ttf`),
    fetch(`${baseUrl}/assets/fonts/OFL.txt`),
    fetch(`${baseUrl}/assets/images/Jesusbot.jpg`),
    fetch(`${baseUrl}/assets/images/community-landscape.svg`),
    fetch(`${baseUrl}/package.json`),
    fetch(`${baseUrl}/api/server.js`),
    fetch(`${baseUrl}/.env`)
  ]);

  assert.equal(home.status, 200);
  const homeHtml = await home.text();
  assert.match(homeHtml, /JesusBot/);
  assert.match(homeHtml, /id="menu-toggle"/);
  assert.match(homeHtml, /rel="icon" type="image\/jpeg" href="assets\/images\/Jesusbot\.jpg"/);
  assert.match(homeHtml, /id="community-server-count"[^>]*>29\+</);
  assert.match(homeHtml, /id="community-command-count"/);
  assert.match(homeHtml, /id="what-is-title">What is JesusBot\?/);
  assert.match(homeHtml, /id="what-can-title">What can JesusBot do for your server\?/);
  assert.match(homeHtml, /Daily Light: Take today one faithful step at a time/);
  assert.match(homeHtml, /Matthew 11:28 \(WEB\)/);
  assert.match(homeHtml, /id="feature-marquee"/);
  assert.doesNotMatch(homeHtml, /Daily Verse · Sample/);
  assert.doesNotMatch(homeHtml, /server-guide-login/);
  const salvationHtml = await salvation.text();
  assert.doesNotMatch(salvationHtml, /A personal moment of faith/);
  assert.match(salvationHtml, /id="salvation-sign-in-gate"[^>]*hidden/);
  assert.match(salvationHtml, /id="salvation-sign-in-button"/);
  assert.match(salvationHtml, /name="jesusbot-api-url" content="https:\/\/www\.getjesusbot\.xyz"/);
  assert.match(salvationHtml, /Please authorize Discord so we can know who we're praying for/);
  assert.match(salvationHtml, /Your salvation matters to us, and we're here to support you in prayer/);
  assert.match(salvationHtml, /id="salvation-experience"[^>]*hidden/);
  assert.match(salvationHtml, /id="before-prayer-title">Give your life to Christ/);
  assert.match(salvationHtml, /A new life with Jesus does not begin with pretending to have everything together/);
  assert.match(salvationHtml, /Faith does not mean you will never struggle or have questions/);
  assert.doesNotMatch(salvationHtml, /A Prayer of Salvation|Before you pray/);
  assert.doesNotMatch(salvationHtml, /id="prayer-preview|class="prayer-preview/);
  assert.match(salvationHtml, /id="begin-prayer"[^>]*>Time to pray/);
  assert.match(salvationHtml, /id="salvation-reflection-stage"/);
  assert.match(salvationHtml, /id="prayer-choice-stage"[^>]*hidden/);
  assert.match(salvationHtml, /id="prayer-modes"[^>]*hidden/);
  assert.match(salvationHtml, /id="prayer-mode-title"[^>]*>We are about to pray/);
  assert.doesNotMatch(salvationHtml, /Type &amp; reflect|prayer-typing-mode|prayer-typed-response/);
  assert.match(salvationHtml, /id="hear-prayer-for-you"/);
  assert.match(salvationHtml, /id="salvation-card"/);
  assert.match(salvationHtml, /id="prayer-retry-microphone"/);
  assert.match(salvationHtml, /Allow microphone access when your browser asks/);
  assert.match(salvationHtml, /Read the whole highlighted line aloud, then pause briefly/);
  assert.match(salvationHtml, /href="terms\.html">Terms of Service/);
  assert.equal(salvation.status, 200);
  assert.equal(terms.status, 200);
  assert.equal(font.status, 200);
  assert.equal(montserratFont.status, 200);
  assert.equal(fontLicense.status, 200);
  assert.match(fontLicense.headers.get('content-type'), /^text\/plain/);
  assert.equal(logo.status, 200);
  assert.match(logo.headers.get('content-type'), /^image\/jpeg/);
  assert.equal(landscape.status, 200);
  assert.match(landscape.headers.get('content-type'), /^image\/svg\+xml/);
  assert.equal(packageFile.status, 404);
  assert.equal(apiFile.status, 404);
  assert.equal(envFile.status, 404);
  assert.equal(dashboard.status, 200);
  const dashboardHtml = await dashboard.text();
  assert.match(dashboardHtml, /id="hero-title">Faith belongs in <span class="hero-highlight">every conversation\.<\/span>/);
  assert.match(dashboardHtml, /class="button button-secondary" href="#features">Explore features<\/a>/);
  assert.match(dashboardHtml, /id="home-nav" href="#top" hidden/);
  assert.match(dashboardHtml, /id="server-empty-cta"[^>]*hidden/);
  assert.match(dashboardHtml, /name="jesusbot-api-url" content="https:\/\/www\.getjesusbot\.xyz"/);
  assert.match(dashboardHtml, /id="invite-jesusbot-link" href="https:\/\/www\.getjesusbot\.xyz\/api\/bot\/invite"/);
  assert.match(dashboardHtml, /loading="eager" fetchpriority="high"/);
  assert.match(dashboardHtml, /feature-marquee\.is-mobile \.feature-card \{\s*flex: 0 0 auto;\s*min-height: 320px;\s*scroll-snap-align: center;/);
  assert.match(dashboardHtml, /const duplicateSet = featureSet\.cloneNode\(true\);/);
  assert.match(dashboardHtml, /if \(currentIndex >= slideCount\) scheduleLoopReset\(\);/);
  assert.match(dashboardHtml, /marquee\.scrollLeft = 0;/);
  assert.match(dashboardHtml, /alt="Sunlight filtering through green forest trees" loading="eager"/);
  assert.match(dashboardHtml, /href="terms\.html">Terms of Service/);
  assert.match(dashboardHtml, /class="site-navigation-link salvation-nav-link" href="salvation\.html">Salvation<\/a>/);
  assert.match(dashboardHtml, /aria-label="Official JesusBot platforms"/);
  assert.match(dashboardHtml, /Official platforms/);
  assert.match(dashboardHtml, /href="https:\/\/discord\.gg\/s6gtgQVXTC"/);
  assert.match(dashboardHtml, /class="discord-logo"/);
  assert.match(dashboardHtml, /href="https:\/\/x\.com\/JesusB0T"/);
  assert.match(dashboardHtml, /class="x-logo"/);
  assert.match(dashboardHtml, /Twitter \(X\)/);
  assert.match(dashboardHtml, /href="https:\/\/www\.instagram\.com\/jesusb0t\/"/);
  assert.match(dashboardHtml, /class="instagram-logo"/);
  assert.match(dashboardHtml, /Instagram/);
  const termsHtml = await terms.text();
  assert.match(termsHtml, /<title>Terms of Service \| JesusBot<\/title>/);
  assert.match(termsHtml, /<strong>1\.1 Agreement\.<\/strong>/);
  assert.match(termsHtml, /<strong>4\.4 What we may do\.<\/strong>/);
  assert.match(termsHtml, /<strong>7\.3 Requesting a refund\.<\/strong>/);
  assert.match(termsHtml, /within 30 days of the charge/);
  assert.match(termsHtml, /<strong>11\.2 Questions\.<\/strong>/);
  assert.match(termsHtml, /may share prayers, Bible references, summaries/);
  assert.match(termsHtml, /official JesusBot support community/);
});
