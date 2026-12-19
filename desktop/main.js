'use strict';

const http = require('http');
const fs   = require('fs');
const path = require('path');
const { app, BrowserWindow, Menu, shell, dialog } = require('electron');

const PREFERRED_PORT = 41731;
const WEB_ROOT       = path.join(__dirname, 'web-dist');

const MIME_TYPES = {
  '.html':  'text/html; charset=utf-8',
  '.js':    'application/javascript; charset=utf-8',
  '.mjs':   'application/javascript; charset=utf-8',
  '.css':   'text/css; charset=utf-8',
  '.json':  'application/json; charset=utf-8',
  '.svg':   'image/svg+xml',
  '.png':   'image/png',
  '.jpg':   'image/jpeg',
  '.jpeg':  'image/jpeg',
  '.gif':   'image/gif',
  '.webp':  'image/webp',
  '.ico':   'image/x-icon',
  '.woff':  'font/woff',
  '.woff2': 'font/woff2',
  '.ttf':   'font/ttf',
  '.txt':   'text/plain; charset=utf-8',
};

let mainWindow   = null;
let staticServer = null;
let appOrigin    = null;

function resolveStaticFile(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0] || '/');
  } catch {
    return null;
  }

  // Normalize & strictly prevent path traversal / sibling-prefix bypass outside WEB_ROOT
  const root     = path.resolve(WEB_ROOT);
  const cleanRel = decoded.replace(/^\/+/, '');
  const candidates = [];

  if (!cleanRel) {
    candidates.push(path.join(root, 'index.html'));
  } else {
    const direct = path.join(root, cleanRel);
    candidates.push(direct);
    candidates.push(path.join(direct, 'index.html'));
    candidates.push(`${direct}.html`);
  }

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) continue;
    try {
      const stat = fs.statSync(resolved);
      if (stat.isFile()) return { filePath: resolved, statusCode: 200 };
    } catch {
      // try next candidate
    }
  }

  const notFound = path.join(root, '404.html');
  if (fs.existsSync(notFound)) return { filePath: notFound, statusCode: 404 };
  const indexFb = path.join(root, 'index.html');
  if (fs.existsSync(indexFb)) return { filePath: indexFb, statusCode: 200 };
  return null;
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        res.end('Method Not Allowed');
        return;
      }

      const resolved = resolveStaticFile(req.url || '/');
      if (!resolved) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Keystra UI bundle not found.');
        return;
      }

      const { filePath, statusCode } = resolved;
      const ext  = path.extname(filePath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const isImmutableAsset = filePath.includes(`${path.sep}_next${path.sep}static${path.sep}`);

      res.writeHead(statusCode, {
        'Content-Type':  mime,
        'Cache-Control': isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      });

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      stream.pipe(res);
    });

    const listenOn = (port) => {
      server.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && port !== 0) {
          listenOn(0);
        } else {
          reject(err);
        }
      });
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        staticServer = server;
        appOrigin = `http://127.0.0.1:${addr.port}`;
        resolve(appOrigin);
      });
    };

    listenOn(PREFERRED_PORT);
  });
}

function buildAppMenu() {
  const navigate = (route) => {
    if (mainWindow && appOrigin) {
      void mainWindow.loadURL(`${appOrigin}${route}`);
    }
  };

  const template = [
    {
      label: 'Keystra',
      submenu: [
        { label: 'Practice Arena',    accelerator: 'CmdOrCtrl+1', click: () => navigate('/practice/') },
        { label: 'Academy',           accelerator: 'CmdOrCtrl+2', click: () => navigate('/learn/') },
        { label: 'Arcade',            accelerator: 'CmdOrCtrl+3', click: () => navigate('/arcade/') },
        { label: 'Multiplayer Race',  accelerator: 'CmdOrCtrl+4', click: () => navigate('/race/') },
        { label: 'Dashboard & Stats', accelerator: 'CmdOrCtrl+5', click: () => navigate('/dashboard/') },
        { label: 'Settings',          accelerator: 'CmdOrCtrl+,', click: () => navigate('/settings/') },
        { type: 'separator' },
        { role: 'quit', label: 'Exit Keystra' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'About Keystra',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type:    'info',
              title:   'About Keystra',
              message: `Keystra Desktop v${app.getVersion()}`,
              detail:  'Adaptive Typing Mastery, Academy, Multiplayer Race & Arcade.\nWorks offline for Practice & Arcade, and syncs online with your Keystra account.',
            });
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(startUrl) {
  mainWindow = new BrowserWindow({
    title:           'Keystra',
    width:           1320,
    height:          840,
    minWidth:        1000,
    minHeight:       660,
    backgroundColor: '#0b0f17',
    icon:            path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    show:            false,
    webPreferences: {
      preload:          path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration:  false,
      sandbox:          true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Open external links in system default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (appOrigin && url.startsWith(appOrigin)) {
      return { action: 'allow' };
    }
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  void mainWindow.loadURL(startUrl);
}

// Single-instance lock: clicking desktop icon focuses existing window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const origin = await startStaticServer();
      buildAppMenu();
      createWindow(`${origin}/practice/`);
    } catch (err) {
      dialog.showErrorBox('Keystra Startup Error', String(err && err.message ? err.message : err));
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('will-quit', () => {
    if (staticServer) {
      try { staticServer.close(); } catch { /* ignore */ }
      staticServer = null;
    }
  });
}
