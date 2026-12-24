import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { startBridgeServer } from './bridge-server.mjs';

const PORT = Number.parseInt(process.env.BONESPRITE_PORT || '8787', 10);
const BRIDGE_URL = `http://127.0.0.1:${PORT}`;

/** @type {Awaited<ReturnType<typeof startBridgeServer>> | null} */
let localBridge = null;

async function checkExternalBridge() {
  try {
    const res = await fetch(`${BRIDGE_URL}/health`, { signal: AbortSignal.timeout(700) });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.server === 'bonesprite-mcp-bridge' ? data : null;
  } catch {
    return null;
  }
}

async function ensureBridge() {
  if (localBridge) return 'local';
  const ext = await checkExternalBridge();
  if (ext) return 'external';
  try {
    localBridge = await startBridgeServer({
      port: PORT,
      token: process.env.BONESPRITE_TOKEN || '',
      silent: true,
    });
    return 'local';
  } catch (err) {
    // Another process grabbed the port between check and bind.
    if (err && err.code === 'EADDRINUSE') {
      const retry = await checkExternalBridge();
      if (retry) return 'external';
    }
    throw err;
  }
}

async function invokeBrowser(method, params = {}) {
  const mode = await ensureBridge();
  if (mode === 'local' && localBridge) {
    return localBridge.callBrowser(method, params);
  }
  const res = await fetch(`${BRIDGE_URL}/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, params }),
    signal: AbortSignal.timeout(16000),
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Bridge RPC failed (${res.status})`);
  }
  return data.result;
}

function textResult(data) {
  return {
    content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }],
  };
}

function errorResult(err) {
  return {
    isError: true,
    content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
  };
}

const server = new McpServer({
  name: 'bonesprite-2d',
  version: '0.1.0',
});

server.tool(
  'get_status',
  'Check whether BoneSprite 2D browser tab is connected and inspect current mode, animation, time, and bone count.',
  {},
  async () => {
    try {
      const mode = await ensureBridge();
      const health =
        mode === 'local' && localBridge ? localBridge.getStatus() : await checkExternalBridge();
      if (!health?.connected) {
        return textResult({
          bridgeMode: mode,
          port: PORT,
          connected: false,
          hint: 'Open BoneSprite 2D in your browser and click the MCP button on the AnimationPlayer toolbar to connect.',
        });
      }
      const editor = await invokeBrowser('get_status');
      return textResult({ bridgeMode: mode, port: PORT, connected: true, editor });
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'get_rig',
  'Get the full skeleton hierarchy, rest poses, current poses, bone lengths, tip angles, and world coordinates.',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('get_rig'));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'list_animations',
  'List all animations in BoneSprite 2D with durations, playEnd boundaries, and keyframe counts.',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('list_animations'));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'get_animation',
  'Get full keyframe tracks of a specific animation (defaults to the active animation).',
  {
    animId: z.string().optional().describe('Animation ID or name. Omit for current active animation.'),
  },
  async ({ animId }) => {
    try {
      return textResult(await invokeBrowser('get_animation', { animId }));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'create_animation',
  'Create a new animation clip and switch BoneSprite 2D to it in Animate mode.',
  {
    name: z.string().min(1).max(40).describe('Display name, e.g. "Jump", "Attack", "Run".'),
    duration: z.number().min(0.2).max(30).default(1.2).describe('Total duration in seconds.'),
    playEnd: z.number().min(0.1).max(30).optional().describe('Optional playback loop end in seconds.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('create_animation', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'delete_animation',
  'Delete a custom (non-built-in) animation clip by ID.',
  {
    animId: z.string().describe('Animation ID to delete.'),
  },
  async ({ animId }) => {
    try {
      return textResult(await invokeBrowser('delete_animation', { animId }));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'set_animation_timing',
  'Update duration and/or playEnd boundary of an animation clip.',
  {
    animId: z.string().optional().describe('Animation ID. Omit for active animation.'),
    duration: z.number().min(0.2).max(30).optional().describe('Total timeline duration in seconds.'),
    playEnd: z.number().min(0.1).max(30).optional().describe('Playback end boundary in seconds.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('set_animation_timing', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

const keyframeSchema = z.object({
  track: z
    .enum(['rot', 'pos', 'scale', 'len', 'z', 'tracks', 'posTracks', 'scaleTracks', 'lenTracks', 'zTracks'])
    .describe('Track type: rot (degrees), pos (x,y px), scale (sx,sy), len (px), z (layer order).'),
  boneId: z.string().describe('Bone ID or exact bone name (e.g. "upper_arm_r" or "UpperArm_R").'),
  t: z.number().min(0).max(30).describe('Timestamp in seconds (snapped to 0.05s grid).'),
  v: z.number().optional().describe('Value for rot (deg), len (px), or z.'),
  x: z.number().optional().describe('X value for pos track.'),
  y: z.number().optional().describe('Y value for pos track.'),
  sx: z.number().optional().describe('Scale X value for scale track.'),
  sy: z.number().optional().describe('Scale Y value for scale track.'),
});

server.tool(
  'set_keyframes',
  'Batch upsert keyframes onto an animation clip (saved with Undo history and localStorage persistence).',
  {
    animId: z.string().optional().describe('Animation ID or name. Omit for active animation.'),
    replaceTracks: z
      .boolean()
      .optional()
      .describe('If true, clears existing keys on any bone+track touched by this batch before inserting.'),
    keyframes: z.array(keyframeSchema).min(1).describe('Array of keyframes to write.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('set_keyframes', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'delete_keyframes',
  'Clear keyframes from specific bones/tracks or specific timestamps on an animation.',
  {
    animId: z.string().optional().describe('Animation ID. Omit for active animation.'),
    boneId: z.string().optional().describe('Optional bone ID or name to clear.'),
    track: z
      .enum(['rot', 'pos', 'scale', 'len', 'z', 'tracks', 'posTracks', 'scaleTracks', 'lenTracks', 'zTracks'])
      .optional()
      .describe('Optional track type. Omit to clear all tracks for the bone.'),
    t: z.number().optional().describe('Optional timestamp (within 0.04s tolerance) to remove.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('delete_keyframes', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'set_pose_at_time',
  'Scrub the editor playhead to timestamp t (optionally switching animation) and return computed world joint transforms.',
  {
    animId: z.string().optional().describe('Optional animation ID or name to switch to.'),
    t: z.number().min(0).max(30).describe('Timestamp in seconds.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('set_pose_at_time', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'apply_ik_target',
  'Move a bone joint using the full-chain coupled FABRIK solver (moves ancestors + root together) and optionally record keyframes.',
  {
    boneId: z.string().describe('Target bone ID or name (e.g. "shin_l", "forearm_r").'),
    dx: z.number().describe('Horizontal offset in world rig pixels from current bone position (or absolute if absolute=true).'),
    dy: z.number().describe('Vertical offset in world rig pixels from current bone position (or absolute if absolute=true).'),
    absolute: z.boolean().optional().describe('If true, dx/dy are coordinates relative to rig origin (0,0).'),
    rootFollow: z.number().min(0).max(1).optional().describe('Root follow weight inside reach (default 0.25).'),
    recordKeys: z.boolean().optional().describe('If true, records resulting root pos + ancestor rot keyframes at current time.'),
    t: z.number().min(0).max(30).optional().describe('Optional timestamp to scrub to before solving IK.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('apply_ik_target', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'capture_frame',
  'Render the character at a single timestamp or a multi-frame contact strip and return a PNG image so you can visually inspect your animation.',
  {
    animId: z.string().optional().describe('Animation ID or name. Omit for active animation.'),
    t: z.number().min(0).max(30).optional().describe('Single timestamp in seconds (ignored if frames is provided).'),
    frames: z
      .array(z.number().min(0).max(30))
      .min(1)
      .max(8)
      .optional()
      .describe('Optional list of timestamps to render side-by-side as a contact strip, e.g. [0, 0.3, 0.6, 0.9, 1.2].'),
    showBones: z.boolean().optional().describe('Overlay skeleton bones and joint dots (default true).'),
    width: z.number().min(160).max(640).optional().describe('Cell width in px (default 260).'),
    height: z.number().min(160).max(640).optional().describe('Cell height in px (default 280).'),
  },
  async (params) => {
    try {
      const res = await invokeBrowser('capture_frame', params);
      if (!res?.base64) throw new Error('Browser did not return image data.');
      return {
        content: [
          { type: 'image', data: res.base64, mimeType: 'image/png' },
          { type: 'text', text: res.caption || 'Captured preview frame.' },
        ],
      };
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'play_preview',
  'Start, pause, or stop live animation playback in the open BoneSprite 2D browser tab.',
  {
    action: z.enum(['play', 'pause', 'stop']).describe('Playback action.'),
    loop: z.boolean().optional().describe('Optional loop flag override.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('play_preview', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'undo',
  'Trigger Undo in BoneSprite 2D.',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('undo'));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'redo',
  'Trigger Redo in BoneSprite 2D.',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('redo'));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'export_animation_json',
  'Export an animation clip as structured JSON.',
  {
    animId: z.string().optional().describe('Animation ID or name. Omit for active animation.'),
  },
  async ({ animId }) => {
    try {
      return textResult(await invokeBrowser('export_animation_json', { animId }));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'import_animation_json',
  'Import an AnimationClip JSON object into BoneSprite 2D and switch to it.',
  {
    clip: z.record(z.any()).describe('AnimationClip JSON object with name, duration, tracks, etc.'),
  },
  async ({ clip }) => {
    try {
      return textResult(await invokeBrowser('import_animation_json', { clip }));
    } catch (err) {
      return errorResult(err);
    }
  },
);

async function main() {
  // Start/detect bridge eagerly so browser tab can connect right after AI client launches MCP.
  await ensureBridge();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

process.on('SIGINT', async () => {
  if (localBridge) await localBridge.close();
  process.exit(0);
});
process.on('SIGTERM', async () => {
  if (localBridge) await localBridge.close();
  process.exit(0);
});

main().catch((err) => {
  console.error('[bonesprite-mcp] Fatal:', err);
  process.exit(1);
});
