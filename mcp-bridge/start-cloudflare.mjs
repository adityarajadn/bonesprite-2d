import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { startBridgeServer } from './bridge-server.mjs';

const PORT = Number.parseInt(process.env.BONESPRITE_PORT || '8787', 10);
const NO_TOKEN = process.argv.includes('--no-token');
const TOKEN = NO_TOKEN ? '' : (process.env.BONESPRITE_TOKEN || crypto.randomBytes(12).toString('hex'));

function hasCloudflared() {
  const res = spawnSync('cloudflared', ['--version'], { stdio: 'ignore' });
  return res.status === 0;
}

async function checkExistingBridge() {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(800) });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.server === 'bonesprite-mcp-bridge' ? data : null;
  } catch {
    return null;
  }
}

async function main() {
  if (!hasCloudflared()) {
    console.error('cloudflared is not installed or not in PATH.');
    console.error('');
    console.error('Install once:');
    console.error('  Windows (winget): winget install --id Cloudflare.cloudflared');
    console.error('  macOS (brew):     brew install cloudflare/cloudflare/cloudflared');
    console.error('  Linux:            https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/');
    process.exit(1);
  }

  let bridge = null;
  let activeToken = TOKEN;
  const existing = await checkExistingBridge();
  if (existing) {
    console.log(`[bonesprite-cf] Reusing existing bridge on http://127.0.0.1:${PORT}`);
    if (existing.tokenRequired && !process.env.BONESPRITE_TOKEN) {
      console.log('[bonesprite-cf] Note: existing bridge requires its original BONESPRITE_TOKEN.');
      activeToken = '<YOUR_TOKEN>';
    } else if (!existing.tokenRequired) {
      activeToken = '';
    }
  } else {
    bridge = await startBridgeServer({ port: PORT, token: TOKEN, silent: false });
  }

  console.log(`[bonesprite-cf] Starting Cloudflare Quick Tunnel -> http://127.0.0.1:${PORT} ...`);
  const cf = spawn('cloudflared', ['tunnel', '--url', `http://127.0.0.1:${PORT}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let printedUrl = false;
  const handleOutput = (buf) => {
    const text = buf.toString('utf8');
    if (printedUrl) return;
    const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (m) {
      printedUrl = true;
      const wssBase = m[0].replace(/^https:/i, 'wss:');
      const wsUrl = activeToken ? `${wssBase}/ws?token=${activeToken}` : `${wssBase}/ws`;
      console.log('');
      console.log('==============================================================');
      console.log(' BoneSprite 2D Cloudflare MCP Bridge READY');
      console.log('==============================================================');
      console.log(` Paste this URL into BoneSprite 2D -> MCP popover:`);
      console.log(`   ${wsUrl}`);
      console.log('');
      console.log(' Keep this window open while animating with AI.');
      console.log('==============================================================');
      console.log('');
    }
  };

  cf.stdout.on('data', handleOutput);
  cf.stderr.on('data', handleOutput);

  const shutdown = async () => {
    cf.kill();
    if (bridge) await bridge.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  cf.on('close', async (code) => {
    if (bridge) await bridge.close();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[bonesprite-cf] Failed:', err.message);
  process.exit(1);
});
