'use strict';

/**
 * Prepares the bundled static Next.js UI and app icons for the Keystra Windows Installer.
 * Usage:
 *   node scripts/prepare-web.js
 * Optional env override:
 *   KEYSTRA_API_URL=https://typingmaster-api.onrender.com
 */
const fs   = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const desktopDir = path.resolve(__dirname, '..');
const repoRoot   = path.resolve(desktopDir, '..');
const webOutDir  = path.join(repoRoot, 'apps', 'web', 'out');
const webDestDir = path.join(desktopDir, 'web-dist');

const apiUrl = (process.env.KEYSTRA_API_URL || 'https://typingmaster-api.onrender.com').replace(/\/+$/, '');

function run(cmd, cwd, extraEnv = {}) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  });
}

console.log(`Building Keystra Desktop UI bundle (API: ${apiUrl})`);

// 1. Generate brand icons (icon.png & icon.ico)
run('node scripts/generate-icon.js', desktopDir);

// 2. Ensure @keystra/shared is built
run('npm run build --workspace=packages/shared', repoRoot);

// 3. Static-export apps/web with DESKTOP_EXPORT=1 and the live Render API URL
run('npm run build --workspace=apps/web', repoRoot, {
  DESKTOP_EXPORT:      '1',
  NEXT_PUBLIC_API_URL: apiUrl,
});

if (!fs.existsSync(webOutDir)) {
  throw new Error(`Expected Next.js static export output at ${webOutDir}, but it was not found.`);
}

// 4. Copy static export into desktop/web-dist
fs.rmSync(webDestDir, { recursive: true, force: true });
fs.cpSync(webOutDir, webDestDir, { recursive: true });
console.log(`\nCopied static UI bundle to ${webDestDir}`);
