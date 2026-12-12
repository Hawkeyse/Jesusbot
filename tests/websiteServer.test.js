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
  const [home, salvation, font, packageFile, apiFile, envFile] = await Promise.all([
    fetch(`${baseUrl}/`),
    fetch(`${baseUrl}/salvation.html`),
    fetch(`${baseUrl}/assets/fonts/Inter-Regular.ttf`),
    fetch(`${baseUrl}/package.json`),
    fetch(`${baseUrl}/api/server.js`),
    fetch(`${baseUrl}/.env`)
  ]);

  assert.equal(home.status, 200);
  assert.match(await home.text(), /JesusBot/);
  assert.equal(salvation.status, 200);
  assert.equal(font.status, 200);
  assert.equal(packageFile.status, 404);
  assert.equal(apiFile.status, 404);
  assert.equal(envFile.status, 404);
});
