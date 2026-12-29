'use strict';

// Übergang von ProjectHub 1.x auf dem NAS: Der bisherige Container startet „node server.js“.
// Diese Datei lädt einmalig das neue Programm (Rust) und startet es – ohne Änderung an
// docker-compose.yml. Neue Installationen verwenden sie nicht.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const BASE = 'https://github.com/meisterHart/kanBanDiagramm/releases/latest/download';
const ASSET = `projecthub-server-${process.arch}`; // x64 oder arm64
const program = path.join(__dirname, 'projecthub');

async function get(name) {
  const res = await fetch(`${BASE}/${name}`, { signal: AbortSignal.timeout(300000) });
  if (!res.ok) throw new Error(`GitHub antwortet mit ${res.status} (${name})`);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  if (!fs.existsSync(program)) {
    console.log('Lade das neue ProjectHub-Programm …');
    const [data, sums] = await Promise.all([get(ASSET), get('SHA256SUMS')]);
    const hash = crypto.createHash('sha256').update(data).digest('hex');
    const line = sums.toString().split('\n').find((l) => l.trim().endsWith(ASSET));
    if (!line || line.split(/\s+/)[0] !== hash) throw new Error('Prüfsumme falsch');
    fs.writeFileSync(`${program}.neu`, data);
    fs.renameSync(`${program}.neu`, program);
  }
  fs.chmodSync(program, 0o755);
  const child = spawn(program, ['server'], { stdio: 'inherit' });
  child.on('exit', (code) => process.exit(code ?? 1));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => child.kill(sig));
}

main().catch((err) => {
  // Docker startet den Container neu, der nächste Versuch folgt nach einer Pause
  console.error('ProjectHub:', err.message);
  setTimeout(() => process.exit(1), 30000);
});
