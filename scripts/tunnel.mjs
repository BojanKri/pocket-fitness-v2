// `npm run tunnel` – privremeni javni HTTPS link ka lokalnoj aplikaciji, za test na telefonu (PWA, push).
// Pokreće produkcioni build u javnom režimu (port 4301, bez /api/dev i /api/docs) + Cloudflare quick tunnel.
// Link je nasumičan i važi dok radi ova komanda (Ctrl+C gasi). `npm run dev` (API) mora da radi.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir, root } from './lib/env.mjs';

const PORT = 4301;
const binDir = join(dataDir, 'bin');
const exe = join(binDir, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
const DOWNLOAD = {
  win32: 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe',
  linux: 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64',
}[process.platform];

async function ensureCloudflared() {
  if (existsSync(exe)) return;
  if (!DOWNLOAD) throw new Error('Preuzmi cloudflared ručno u .data/bin');
  console.log('[tunnel] preuzimam cloudflared (jednom)…');
  mkdirSync(binDir, { recursive: true });
  const res = await fetch(DOWNLOAD);
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  writeFileSync(exe, Buffer.from(await res.arrayBuffer()), { mode: 0o755 });
  if (process.platform === 'win32') {
    // Pokrećemo samo ako je exe potpisan od strane Cloudflare-a.
    const out = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `$s = Get-AuthenticodeSignature '${exe}'; "$($s.Status)|$($s.SignerCertificate.Subject)"`,
      ],
      { encoding: 'utf8' },
    ).trim();
    const [status, subject = ''] = out.split('|');
    if (status !== 'Valid' || !/cloudflare/i.test(subject)) {
      throw new Error(`cloudflared potpis nije ispravan (${out}) – fajl nije pokrenut`);
    }
    console.log(`[tunnel] potpis OK: ${subject}`);
  }
}

await ensureCloudflared();

const children = [];
const run = (cmd, args, name, onLine) => {
  const child = spawn(cmd, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const handle = (d) => {
    for (const line of String(d).split(/\r?\n/)) if (line.trim()) onLine?.(line);
  };
  child.stdout.on('data', handle);
  child.stderr.on('data', handle);
  child.on('exit', (code) => console.log(`[${name}] izašao (${code})`));
  children.push(child);
  return child;
};

process.env.PREVIEW_PORT = String(PORT); // nasleđuje preview proces
run(process.execPath, ['scripts/preview.mjs', '--public'], 'preview', (l) => console.log(l));

let shown = false;
run(exe, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], 'cloudflared', (line) => {
  const m = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (m && !shown) {
    shown = true;
    console.log(`\n[tunnel] Otvori na telefonu: ${m[0]}\n[tunnel] Ctrl+C gasi link.\n`);
  }
  if (/ERR|error/i.test(line) && !/Cannot determine default configuration path/.test(line))
    console.log(`[cloudflared] ${line}`);
});

const stop = () => {
  for (const c of children) {
    if (process.platform === 'win32')
      spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
    else c.kill('SIGTERM');
  }
  setTimeout(() => process.exit(0), 300);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
