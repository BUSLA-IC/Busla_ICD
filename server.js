const path = require('path');
const fs = require('fs');
const http = require('http');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const ROOT_DIR = __dirname;

let express = null;
try {
  express = require('express');
} catch {
  express = null;
}

if (express) {
  const { createAgentApiRouter } = require('./server/agent-api-router');
  const { createEmailApiRouter } = require('./server/email-api-router');
  const app = express();

  app.use(express.json({ limit: '2mb' }));
  app.use('/api/agent/v1', createAgentApiRouter(express));
  app.use('/api/email', createEmailApiRouter(express));

  app.use(express.static(ROOT_DIR, {
    dotfiles: 'ignore',
    index: 'index.html',
    setHeaders: (res, filePath) => {
      const ext = path.extname(filePath).toLowerCase();
      if (path.basename(filePath) === 'sw.js') {
        res.setHeader('Service-Worker-Allowed', '/');
      }
      if (['.html', '.css', '.js', '.mjs', '.json', '.webmanifest'].includes(ext) || filePath.includes(path.join('assets', 'icons'))) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
    },
  }));

  app.get('/', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(ROOT_DIR, 'index.html'));
  });

  app.listen(PORT, HOST, () => {
    console.log(`Server running at http://${HOST}:${PORT}`);
  });
} else {
  const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.pdf': 'application/pdf',
  };

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    let relPath = decodeURIComponent(reqUrl.pathname);
    if (relPath === '/') relPath = '/index.html';

    // Block hidden dotfiles & path traversal
    const segments = relPath.split('/').filter(Boolean);
    if (segments.some(seg => seg.startsWith('.') || seg === '..')) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    let filePath = path.resolve(ROOT_DIR, '.' + relPath);
    if (!filePath.startsWith(ROOT_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }

    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const headers = { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' };
    if (['.html', '.css', '.js', '.mjs', '.json', '.webmanifest'].includes(ext)) {
      headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
      headers['Pragma'] = 'no-cache';
      headers['Expires'] = '0';
    }
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  });

  server.listen(PORT, HOST, () => {
    console.log(`Server running (built-in http) at http://${HOST}:${PORT}`);
  });
}
