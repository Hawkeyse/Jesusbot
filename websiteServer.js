const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const root = __dirname;
const assetsRoot = path.join(root, 'assets');
const pages = new Set(
  fs.readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.html'))
    .map(entry => entry.name)
);
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.otf': 'font/otf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webm': 'video/webm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

function createWebsiteServer() {
  return http.createServer((request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    let requestPath;
    try {
      requestPath = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    } catch {
      response.writeHead(400).end('Bad request');
      return;
    }

    if (requestPath === '/') requestPath = '/dashboard.html';

    let filePath;
    if (/^\/[^/]+\.html$/i.test(requestPath) && pages.has(requestPath.slice(1))) {
      filePath = path.join(root, requestPath.slice(1));
    } else if (requestPath.startsWith('/assets/')) {
      filePath = path.resolve(assetsRoot, requestPath.slice('/assets/'.length));
      if (!filePath.toLowerCase().startsWith(`${assetsRoot}${path.sep}`.toLowerCase())) {
        response.writeHead(404).end('Not found');
        return;
      }
    } else {
      response.writeHead(404).end('Not found');
      return;
    }

    fs.stat(filePath, (error, stats) => {
      if (error || !stats.isFile()) {
        response.writeHead(404).end('Not found');
        return;
      }

      response.writeHead(200, {
        'Cache-Control': 'no-cache',
        'Content-Type': contentTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff'
      });
      if (request.method === 'HEAD') {
        response.end();
        return;
      }

      const stream = fs.createReadStream(filePath);
      stream.on('error', streamError => {
        console.error('[Web] Failed to read site file:', streamError.message);
        if (response.headersSent) response.destroy(streamError);
        else response.writeHead(500).end('Internal server error');
      });
      stream.pipe(response);
    });
  });
}

if (require.main === module) {
  const port = Number(process.env.WEB_PORT || 3199);
  const server = createWebsiteServer();
  server.on('error', error => {
    console.error('[Web] Could not start website server:', error.message);
    process.exitCode = 1;
  });
  server.listen(port, 'localhost', () => {
    console.log(`[Web] Website available at http://localhost:${port}`);
  });
}

module.exports = { createWebsiteServer };
