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
    .enum([
      'rot', 'pos', 'scale', 'len', 'z', 'alpha', 'tint', 'sprite',
      'tracks', 'posTracks', 'scaleTracks', 'lenTracks', 'zTracks', 'alphaTracks', 'tintTracks', 'spriteTracks',
    ])
    .describe('Track type: rot (deg), pos (x,y), scale (sx,sy), len (px), z (order), alpha (0..1), tint (0..1 flash), sprite (spriteId swap).'),
  boneId: z.string().describe('Bone ID or exact bone name (e.g. "upper_arm_r" or "UpperArm_R").'),
  t: z.number().min(0).max(30).describe('Timestamp in seconds (snapped to 0.05s grid).'),
  v: z.number().optional().describe('Value for rot (deg), len (px), z, alpha (0..1), or tint (0..1).'),
  x: z.number().optional().describe('X value for pos track.'),
  y: z.number().optional().describe('Y value for pos track.'),
  sx: z.number().min(0.2).max(3).optional().describe('Scale X value for scale track.'),
  sy: z.number().min(0.2).max(3).optional().describe('Scale Y value for scale track.'),
  spriteId: z.string().nullable().optional().describe('Slice ID/name (or null to hide) for sprite swap track.'),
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
      .enum([
        'rot', 'pos', 'scale', 'len', 'z', 'alpha', 'tint', 'sprite',
        'tracks', 'posTracks', 'scaleTracks', 'lenTracks', 'zTracks', 'alphaTracks', 'tintTracks', 'spriteTracks',
      ])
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

server.tool(
  'set_editor_mode',
  'Switch the active BoneSprite 2D editor tab (slicer, rig, animate, export).',
  {
    mode: z.enum(['slicer', 'rig', 'animate', 'export']).describe('Target editor tab.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('set_editor_mode', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

// ---------------------------------------------------------------------------
// Sprite Editor / Slicing Tools
// ---------------------------------------------------------------------------

server.tool(
  'get_sprite_sheet',
  'Get sprite sheet dimensions and all current slices (id, name, x, y, w, h, pivotX/Y, transforms, attachedBones).',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('get_sprite_sheet'));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'capture_sprite_editor',
  'Render the Sprite Editor sheet with pixel coordinate grid, slice boxes, labels, and anchor pivot crosshairs as PNG so you can visually inspect or choose exact slice/pivot coordinates.',
  {
    showGrid: z.boolean().optional().describe('Draw pixel coordinate ruler grid (default true).'),
    showLabels: z.boolean().optional().describe('Draw slice name and ID tags (default true).'),
    maxSize: z.number().min(256).max(1600).optional().describe('Target max rendered dimension in px (default 960).'),
  },
  async (params) => {
    try {
      const res = await invokeBrowser('capture_sprite_editor', params);
      if (!res?.base64) throw new Error('Browser did not return sprite editor image.');
      return {
        content: [
          { type: 'image', data: res.base64, mimeType: 'image/png' },
          { type: 'text', text: res.caption || 'Captured sprite editor sheet.' },
        ],
      };
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'auto_slice',
  'Run transparent-alpha connected-component Auto Slice in Sprite Editor and return the detected slices.',
  {
    switchToSlicer: z.boolean().optional().describe('Switch UI tab to Sprite Editor (default true).'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('auto_slice', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'grid_slice',
  'Slice the sprite sheet into a uniform cols × rows grid in Sprite Editor.',
  {
    cols: z.number().int().min(1).max(12).describe('Number of columns.'),
    rows: z.number().int().min(1).max(12).describe('Number of rows.'),
    switchToSlicer: z.boolean().optional().describe('Switch UI tab to Sprite Editor (default true).'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('grid_slice', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

const sliceSpecSchema = z.object({
  name: z.string().optional().describe('Part name, e.g. "head", "torso", "arm_l".'),
  x: z.number().describe('Left pixel coordinate inside sprite sheet.'),
  y: z.number().describe('Top pixel coordinate inside sprite sheet.'),
  w: z.number().min(1).describe('Width in pixels.'),
  h: z.number().min(1).describe('Height in pixels.'),
  pivotX: z.number().min(0).max(1).optional().describe('Normalized anchor X (0=left, 0.5=center, 1=right).'),
  pivotY: z.number().min(0).max(1).optional().describe('Normalized anchor Y (0=top, 0.5=middle, 1=bottom).'),
  offsetX: z.number().optional(),
  offsetY: z.number().optional(),
  rotation: z.number().optional().describe('Optional slice rotation offset in degrees.'),
  scaleX: z.number().min(0.2).max(3).optional(),
  scaleY: z.number().min(0.2).max(3).optional(),
});

server.tool(
  'add_slice',
  'Add a manual rectangular slice in Sprite Editor with optional name and anchor pivot (0..1).',
  {
    ...sliceSpecSchema.shape,
    switchToSlicer: z.boolean().optional().describe('Switch UI tab to Sprite Editor (default true).'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('add_slice', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'set_slices',
  'Batch create/replace slices in Sprite Editor in a single call (useful after inspecting capture_sprite_editor).',
  {
    replace: z.boolean().optional().describe('If true (default), replaces existing slices. If false, appends.'),
    switchToSlicer: z.boolean().optional().describe('Switch UI tab to Sprite Editor (default true).'),
    slices: z.array(sliceSpecSchema).min(1).describe('Array of slice rectangles and anchor pivots.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('set_slices', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'update_slice',
  'Rename, resize, move bounds, set anchor pivot (pivotX/Y 0..1), or adjust/reset transform of an existing slice.',
  {
    sliceId: z.string().describe('Slice ID or exact slice name.'),
    name: z.string().optional().describe('New slice name (also renames attached bones automatically).'),
    x: z.number().optional(),
    y: z.number().optional(),
    w: z.number().min(1).optional(),
    h: z.number().min(1).optional(),
    pivotX: z.number().min(0).max(1).optional().describe('Anchor X (0=left, 0.5=center, 1=right).'),
    pivotY: z.number().min(0).max(1).optional().describe('Anchor Y (0=top, 0.5=middle, 1=bottom).'),
    offsetX: z.number().optional(),
    offsetY: z.number().optional(),
    rotation: z.number().optional(),
    scaleX: z.number().min(0.2).max(3).optional(),
    scaleY: z.number().min(0.2).max(3).optional(),
    resetTransform: z.boolean().optional().describe('If true, resets offset/rotation/scale before applying other fields.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('update_slice', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'delete_slice',
  'Delete a slice by ID or name (detaches any bone referencing it).',
  {
    sliceId: z.string().describe('Slice ID or exact slice name.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('delete_slice', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'clear_slices',
  'Remove all slices from Sprite Editor.',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('clear_slices'));
    } catch (err) {
      return errorResult(err);
    }
  },
);

// ---------------------------------------------------------------------------
// Direct Rigging from Sprites Tools
// ---------------------------------------------------------------------------

server.tool(
  'attach_sprite_to_bone',
  'Attach a Sprite Editor slice directly to an existing bone (clears builtin art and optionally renames the bone to match the slice).',
  {
    sliceId: z.string().describe('Slice ID or name.'),
    boneId: z.string().describe('Target bone ID or name.'),
    renameBone: z.boolean().optional().describe('Rename bone to slice name (default true).'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('attach_sprite_to_bone', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'create_bone',
  'Create a single bone (optionally attaching a Sprite Editor slice directly and auto-inferring length/tipAngle from its pivot).',
  {
    id: z.string().optional().describe('Optional preferred ID slug.'),
    name: z.string().optional().describe('Bone display name (defaults to attached slice name if omitted).'),
    parentId: z.string().nullable().optional().describe('Parent bone ID or name. Omit/null for Root.'),
    sliceId: z.string().optional().describe('Optional slice ID or name to attach directly.'),
    x: z.number().optional().describe('Local X offset from parent joint (or rig origin if root).'),
    y: z.number().optional().describe('Local Y offset from parent joint (or rig origin if root).'),
    rot: z.number().optional().describe('Local rest rotation in degrees (default 0).'),
    scaleX: z.number().min(0.2).max(3).optional(),
    scaleY: z.number().min(0.2).max(3).optional(),
    length: z.number().min(0).max(220).optional().describe('Bone visual length in px (auto-inferred from slice if omitted).'),
    tipAngleDeg: z.number().optional().describe('Tip direction in local degrees (-90=up, 90=down, 0=right).'),
    z: z.number().optional().describe('Sprite draw order (higher renders in front).'),
    visible: z.boolean().optional(),
    switchToRig: z.boolean().optional().describe('Switch UI tab to Setup / Rig (default true).'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('create_bone', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'update_bone',
  'Edit an existing bone transform, length, tipAngle, z-order, name, or visibility.',
  {
    boneId: z.string().describe('Bone ID or exact bone name.'),
    name: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    rot: z.number().optional(),
    scaleX: z.number().min(0.2).max(3).optional(),
    scaleY: z.number().min(0.2).max(3).optional(),
    length: z.number().min(0).max(220).optional(),
    tipAngleDeg: z.number().optional(),
    z: z.number().optional().describe('Sprite draw order (higher renders in front).'),
    visible: z.boolean().optional(),
    setRestPose: z.boolean().optional().describe('Also update rest pose (defaults true when in rig mode).'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('update_bone', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'reparent_bone',
  'Reparent a bone to another bone (or null for Root) while preserving world position and angle.',
  {
    boneId: z.string().describe('Bone ID or name to move.'),
    newParentId: z.string().nullable().describe('New parent bone ID/name, or null to make Root.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('reparent_bone', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'delete_bone',
  'Delete a bone and its entire child subtree.',
  {
    boneId: z.string().describe('Bone ID or name to delete.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('delete_bone', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'clear_rig',
  'Clear all bones from the rig (Undo-able).',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('clear_rig'));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'load_demo_rig',
  'Restore the default 11-bone Demo Robot rig (Undo-able).',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('load_demo_rig'));
    } catch (err) {
      return errorResult(err);
    }
  },
);

const rigBoneSpecSchema = z.object({
  key: z.string().optional().describe('Optional key/ID referenced by children in parent field.'),
  name: z.string().optional().describe('Display name (defaults to attached slice name).'),
  parent: z.string().nullable().optional().describe('Parent bone key, ID, or name. Omit/null for Root.'),
  slice: z.string().optional().describe('Sprite Editor slice ID or name to attach directly.'),
  x: z.number().optional().describe('Local X offset from parent joint (or rig origin if root).'),
  y: z.number().optional().describe('Local Y offset from parent joint (or rig origin if root).'),
  rot: z.number().optional().describe('Local rest rotation in degrees.'),
  scaleX: z.number().min(0.2).max(3).optional(),
  scaleY: z.number().min(0.2).max(3).optional(),
  length: z.number().min(0).max(220).optional().describe('Optional bone length (inferred from slice if omitted).'),
  tipAngleDeg: z.number().optional().describe('Tip direction in degrees (-90=up, 90=down, 0=right).'),
  z: z.number().optional().describe('Sprite draw order (higher renders in front).'),
  visible: z.boolean().optional(),
});

server.tool(
  'build_rig_from_slices',
  'Build or replace an entire hierarchical bone rig directly from Sprite Editor slices in one atomic Undo-able call. Afterwards call capture_frame to visually inspect assembly and refine offsets/z-order.',
  {
    replace: z.boolean().optional().describe('If true (default), replaces existing rig. If false, appends to current rig.'),
    switchToRig: z.boolean().optional().describe('Switch UI tab to Setup / Rig (default true).'),
    bones: z.array(rigBoneSpecSchema).min(1).describe('Array of bone definitions referencing Sprite Editor slices.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('build_rig_from_slices', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

// ---------------------------------------------------------------------------
// VFX Tools
// ---------------------------------------------------------------------------

server.tool(
  'list_vfx_presets',
  'List available built-in VFX presets (slash_arc, impact_burst, dust_puff, shockwave, energy_aura, sparks).',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('list_vfx_presets'));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'add_vfx_preset',
  'Attach a built-in VFX preset to a bone (slash_arc attaches trail directly; particle/ring presets spawn a child emitter bone so the sprite body stays opaque).',
  {
    presetId: z
      .enum(['slash_arc', 'impact_burst', 'dust_puff', 'shockwave', 'energy_aura', 'sparks'])
      .describe('VFX preset ID.'),
    boneId: z.string().optional().describe('Target bone ID or name (defaults to selected bone).'),
    asChild: z.boolean().optional().describe('Force creating a child emitter bone even for slash_arc.'),
    startTime: z.number().min(0).max(30).optional().describe('Burst/ring start time in seconds.'),
    color: z.string().optional().describe('Optional hex color override (e.g. "#38bdf8").'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('add_vfx_preset', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'update_bone_vfx',
  'Configure bone opacity, tint/hit-flash color & strength, blendMode (normal/additive/screen), and trail/particles/ring VFX configs.',
  {
    boneId: z.string().describe('Target bone ID or name.'),
    opacity: z.number().min(0).max(1).optional(),
    tint: z.string().nullable().optional().describe('Hex tint color (e.g. "#ffffff") or null to clear.'),
    tintStrength: z.number().min(0).max(1).optional(),
    blendMode: z.enum(['normal', 'additive', 'screen']).optional(),
    vfx: z.record(z.any()).optional().describe('Partial BoneVfxConfig object ({ trail?, particles?, ring? }).'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('update_bone_vfx', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

// ---------------------------------------------------------------------------
// Folders & Projects Tools (Neon Cloud)
// ---------------------------------------------------------------------------

server.tool(
  'list_folders',
  'List all project folders in the signed-in user account with project counts and uncategorized count.',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('list_folders'));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'create_folder',
  'Create a new folder for organizing BoneSprite 2D projects.',
  {
    name: z.string().min(1).max(80).describe('Folder display name.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('create_folder', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'rename_folder',
  'Rename an existing project folder by folder ID or name.',
  {
    folder: z.string().min(1).describe('Folder ID or current name.'),
    name: z.string().min(1).max(80).describe('New folder name.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('rename_folder', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'delete_folder',
  'Delete a project folder by ID or name. Projects inside safely move to Uncategorized.',
  {
    folder: z.string().min(1).describe('Folder ID or name to delete.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('delete_folder', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'get_active_project',
  'Get the active editor project status (signedIn, showHome, activeProjectId, name, folderId, saveStatus).',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('get_active_project'));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'list_projects',
  'List BoneSprite 2D projects saved in Neon Postgres (metadata only), optionally filtered by folder or search query.',
  {
    folder: z.string().optional().describe('Filter by "all", "uncategorized", folder ID, or folder name.'),
    search: z.string().optional().describe('Case-insensitive substring match on project name.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('list_projects', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'create_project',
  'Create a new BoneSprite 2D project in Neon Postgres (demo robot or blank canvas) and open it in the editor.',
  {
    name: z.string().min(1).max(120).describe('Project name.'),
    folder: z.string().nullable().optional().describe('Folder ID, folder name, or null/"uncategorized".'),
    template: z.enum(['demo', 'blank']).optional().describe('Initial template ("demo" default or "blank").'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('create_project', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'open_project',
  'Open a saved project by ID or name from Neon Postgres into the editor (auto-saves current dirty project first).',
  {
    project: z.string().min(1).describe('Project ID or name to open.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('open_project', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'save_project',
  'Save the currently open cloud project immediately to Neon Postgres.',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('save_project'));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'update_project',
  'Rename a project and/or move it to another folder (or null/"uncategorized"). Defaults to the active project if project is omitted.',
  {
    project: z.string().optional().describe('Target project ID or name (defaults to currently open project).'),
    name: z.string().min(1).max(120).optional().describe('New project name.'),
    folder: z.string().nullable().optional().describe('Target folder ID, folder name, or null/"uncategorized".'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('update_project', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'delete_project',
  'Delete a saved project by ID or name from Neon Postgres.',
  {
    project: z.string().min(1).describe('Project ID or name to delete.'),
  },
  async (params) => {
    try {
      return textResult(await invokeBrowser('delete_project', params));
    } catch (err) {
      return errorResult(err);
    }
  },
);

server.tool(
  'go_home',
  'Flush unsaved changes on the active cloud project and return to the Projects/Home screen.',
  {},
  async () => {
    try {
      return textResult(await invokeBrowser('go_home'));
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
