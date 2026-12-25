import { BUILTIN_ANIM_IDS, cloneAnimations } from '../data/defaults';
import {
  buildBoneMap,
  computeWorldTransforms,
  getBoneTip,
  isDescendant,
  solveChainIK,
} from './hierarchy';
import { clamp, computePoseForTime, getPlayEnd } from './math';
import { drawCharacter, drawTag } from './renderer';
import { VFX_PRESETS, type VfxPresetId } from './vfx';
import { getAuthToken } from '../lib/auth';
import {
  createFolder as apiCreateFolder,
  deleteFolder as apiDeleteFolder,
  deleteProject as apiDeleteProject,
  listFolders as apiListFolders,
  listProjects as apiListProjects,
  renameFolder as apiRenameFolder,
  updateProject as apiUpdateProject,
  type ProjectFolder,
  type ProjectMeta,
} from '../lib/projectsApi';
import { applyPoseToBones, useEditorStore } from '../store/useEditorStore';
import {
  ALL_TRACK_KEYS,
  type AnimationClip,
  type Bone,
  type BoneBlendMode,
  type BoneVfxConfig,
  type EditorMode,
  type PosKeyframe,
  type RotKeyframe,
  type ScaleKeyframe,
  type SpriteKeyframe,
  type SpriteSlice,
  type TrackKey,
} from '../types/editor';

export type McpConnStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface McpClientState {
  status: McpConnStatus;
  url: string;
  autoConnect: boolean;
  lastError: string;
  lastCommand: string;
}

const URL_STORAGE_KEY = 'bonesprite_mcp_url_v1';
const AUTO_STORAGE_KEY = 'bonesprite_mcp_auto_v1';
export const DEFAULT_MCP_WS_URL = 'ws://127.0.0.1:8787/ws';

let socket: WebSocket | null = null;
let reconnectTimer: number | null = null;
let pingTimer: number | null = null;
let manualClose = false;
let state: McpClientState = loadInitialState();
const listeners = new Set<(s: McpClientState) => void>();

function loadInitialState(): McpClientState {
  let url = DEFAULT_MCP_WS_URL;
  let autoConnect = false;
  try {
    const savedUrl = localStorage.getItem(URL_STORAGE_KEY);
    if (savedUrl && (savedUrl.startsWith('ws://') || savedUrl.startsWith('wss://'))) {
      url = savedUrl;
    }
    autoConnect = localStorage.getItem(AUTO_STORAGE_KEY) === 'true';
  } catch {
    // ignore storage errors
  }
  return { status: 'disconnected', url, autoConnect, lastError: '', lastCommand: '' };
}

function emit(patch: Partial<McpClientState>): void {
  state = { ...state, ...patch };
  for (const fn of listeners) fn(state);
}

export function getMcpState(): McpClientState {
  return state;
}

export function subscribeMcpState(fn: (s: McpClientState) => void): () => void {
  listeners.add(fn);
  fn(state);
  return () => listeners.delete(fn);
}

export function setMcpUrl(rawUrl: string): void {
  const url = rawUrl.trim() || DEFAULT_MCP_WS_URL;
  try {
    localStorage.setItem(URL_STORAGE_KEY, url);
  } catch {
    // ignore
  }
  emit({ url });
}

export function setMcpAutoConnect(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_STORAGE_KEY, String(enabled));
  } catch {
    // ignore
  }
  emit({ autoConnect: enabled });
}

function clearTimers(): void {
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (pingTimer !== null) {
    window.clearInterval(pingTimer);
    pingTimer = null;
  }
}

function normalizeTrackKey(raw: string): TrackKey {
  if (raw === 'rot' || raw === 'tracks') return 'tracks';
  if (raw === 'pos' || raw === 'posTracks') return 'posTracks';
  if (raw === 'scale' || raw === 'scaleTracks') return 'scaleTracks';
  if (raw === 'len' || raw === 'lenTracks') return 'lenTracks';
  if (raw === 'z' || raw === 'zTracks') return 'zTracks';
  if (raw === 'alpha' || raw === 'alphaTracks') return 'alphaTracks';
  if (raw === 'tint' || raw === 'tintTracks') return 'tintTracks';
  if (raw === 'sprite' || raw === 'spriteTracks') return 'spriteTracks';
  throw new Error(`Unknown track "${raw}"`);
}

function resolveAnimId(animId?: string): string {
  const s = useEditorStore.getState();
  if (!animId) return s.currentAnimId;
  if (s.animations[animId]) return animId;
  const low = animId.toLowerCase();
  const byName = Object.entries(s.animations).find(
    ([id, clip]) => id.toLowerCase() === low || clip.name.toLowerCase() === low,
  );
  if (byName) return byName[0];
  throw new Error(`Animation "${animId}" not found.`);
}

function resolveBone(bones: Bone[], ref: string): Bone {
  const byId = bones.find((b) => b.id === ref);
  if (byId) return byId;
  const low = ref.toLowerCase();
  const byName = bones.find((b) => b.id.toLowerCase() === low || b.name.toLowerCase() === low);
  if (byName) return byName;
  throw new Error(`Bone "${ref}" not found. Call get_rig to inspect valid bone IDs.`);
}

function resolveSlice(slices: SpriteSlice[], ref: string): SpriteSlice {
  const byId = slices.find((sl) => sl.id === ref);
  if (byId) return byId;
  const low = ref.toLowerCase();
  const byName = slices.find((sl) => sl.id.toLowerCase() === low || sl.name.toLowerCase() === low);
  if (byName) return byName;
  throw new Error(`Slice "${ref}" not found. Call get_sprite_sheet to inspect valid slice IDs/names.`);
}

function slugBoneId(raw: string, used: Set<string>): string {
  const base = raw.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'bone';
  let id = base;
  let i = 2;
  while (used.has(id)) id = `${base}_${i++}`;
  used.add(id);
  return id;
}

function inferTipFromSlice(sl: SpriteSlice | null): { length: number; tipAngle: number } {
  if (!sl) return { length: 32, tipAngle: Math.PI / 2 };
  if (sl.pivotY >= 0.72) return { length: Math.max(12, Math.round(sl.h * 0.85)), tipAngle: -Math.PI / 2 };
  if (sl.pivotY <= 0.28) return { length: Math.max(12, Math.round(sl.h * 0.85)), tipAngle: Math.PI / 2 };
  if (sl.w > sl.h * 1.35) return { length: Math.max(12, Math.round(sl.w * 0.5)), tipAngle: sl.pivotX <= 0.5 ? 0 : Math.PI };
  return { length: Math.max(12, Math.round(sl.h * 0.5)), tipAngle: Math.PI / 2 };
}

function serializeSpriteSheet() {
  const s = useEditorStore.getState();
  return {
    width: s.sheetCanvas.width,
    height: s.sheetCanvas.height,
    sheetVersion: s.sheetVersion,
    selectedSliceId: s.selectedSliceId,
    sliceCount: s.slices.length,
    slices: s.slices.map((sl) => ({
      id: sl.id,
      name: sl.name,
      x: sl.x,
      y: sl.y,
      w: sl.w,
      h: sl.h,
      pivotX: Number(sl.pivotX.toFixed(3)),
      pivotY: Number(sl.pivotY.toFixed(3)),
      offsetX: Number(sl.offsetX.toFixed(1)),
      offsetY: Number(sl.offsetY.toFixed(1)),
      rotation: sl.rotation,
      scaleX: Number(sl.scaleX.toFixed(2)),
      scaleY: Number(sl.scaleY.toFixed(2)),
      attachedBones: s.bones.filter((b) => b.spriteId === sl.id).map((b) => b.id),
    })),
  };
}

function renderSpriteEditorPreview(params: {
  showGrid?: boolean;
  showLabels?: boolean;
  maxSize?: number;
}): { base64: string; caption: string } {
  const s = useEditorStore.getState();
  const src = s.sheetCanvas;
  const maxDim = clamp(Math.round(params.maxSize ?? 960), 256, 1600);
  const scale = Math.max(1, Math.min(2.5, maxDim / Math.max(1, Math.max(src.width, src.height))));
  const pad = 28;
  const cw = Math.round(src.width * scale + pad * 2);
  const ch = Math.round(src.height * scale + pad * 2);

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0e1118';
  ctx.fillRect(0, 0, cw, ch);

  // Subtle checkerboard behind sprite sheet
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = pad; y < pad + src.height * scale; y += 16) {
    for (let x = pad + (((y - pad) / 16) % 2) * 16; x < pad + src.width * scale; x += 32) {
      ctx.fillRect(x, y, Math.min(16, pad + src.width * scale - x), Math.min(16, pad + src.height * scale - y));
    }
  }

  // Optional pixel ruler grid so AI can read exact coordinates accurately
  if (params.showGrid !== false) {
    const step = src.width > 640 ? 100 : 50;
    ctx.strokeStyle = 'rgba(141, 150, 169, 0.22)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#8d96a9';
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    for (let gx = 0; gx <= src.width; gx += step) {
      const px = pad + gx * scale;
      ctx.beginPath();
      ctx.moveTo(px, pad);
      ctx.lineTo(px, pad + src.height * scale);
      ctx.stroke();
      ctx.fillText(String(gx), px, pad - 8);
    }
    ctx.textAlign = 'right';
    for (let gy = 0; gy <= src.height; gy += step) {
      const py = pad + gy * scale;
      ctx.beginPath();
      ctx.moveTo(pad, py);
      ctx.lineTo(pad + src.width * scale, py);
      ctx.stroke();
      ctx.fillText(String(gy), pad - 6, py + 3);
    }
  }

  ctx.drawImage(src, pad, pad, src.width * scale, src.height * scale);
  ctx.strokeStyle = '#2a3244';
  ctx.lineWidth = 1;
  ctx.strokeRect(pad, pad, src.width * scale, src.height * scale);

  const showLabels = params.showLabels !== false;
  for (const sl of s.slices) {
    const rx = pad + sl.x * scale;
    const ry = pad + sl.y * scale;
    const rw = sl.w * scale;
    const rh = sl.h * scale;
    const isSel = sl.id === s.selectedSliceId;
    ctx.strokeStyle = isSel ? '#d89b3c' : '#4fc3d9';
    ctx.lineWidth = isSel ? 2.2 : 1.5;
    ctx.strokeRect(rx, ry, rw, rh);

    const pvX = rx + rw * sl.pivotX;
    const pvY = ry + rh * sl.pivotY;
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(pvX - 6, pvY);
    ctx.lineTo(pvX + 6, pvY);
    ctx.moveTo(pvX, pvY - 6);
    ctx.lineTo(pvX, pvY + 6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(pvX, pvY, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#0c0e14';
    ctx.fill();
    ctx.stroke();

    if (showLabels) {
      drawTag(ctx, `${sl.name} (${sl.id})`, rx + rw / 2, Math.max(12, ry - 9), isSel ? '#b45309' : '#2f6690');
    }
  }

  const dataUrl = canvas.toDataURL('image/png');
  return {
    base64: dataUrl.slice('data:image/png;base64,'.length),
    caption: `Sprite Sheet ${src.width}×${src.height}px · ${s.slices.length} slices`,
  };
}

function serializeRigState() {
  const s = useEditorStore.getState();
  const world = computeWorldTransforms(s.bones, 0, 0, 1);
  const sMap: Record<string, SpriteSlice> = {};
  for (const sl of s.slices) sMap[sl.id] = sl;
  return {
    mode: s.mode,
    currentAnimId: s.currentAnimId,
    time: Number(s.time.toFixed(2)),
    bones: s.bones.map((b) => {
      const w = world[b.id];
      const tip = w && b.length > 0 ? getBoneTip(b, w) : null;
      return {
        id: b.id,
        name: b.name,
        parent: b.parent,
        spriteId: b.spriteId,
        spriteName: b.spriteId ? (sMap[b.spriteId]?.name ?? null) : null,
        builtinPart: b.builtinPart,
        x: Math.round(b.x),
        y: Math.round(b.y),
        restX: Math.round(b.restX),
        restY: Math.round(b.restY),
        rot: Math.round(b.rot),
        restRot: Math.round(b.restRot),
        scaleX: Number(b.scaleX.toFixed(2)),
        scaleY: Number(b.scaleY.toFixed(2)),
        length: Math.round(b.length),
        tipAngleDeg: Math.round(((b.tipAngle ?? Math.PI / 2) * 180) / Math.PI),
        z: b.z,
        visible: b.visible,
        world: w
          ? {
              x: Math.round(w.x),
              y: Math.round(w.y),
              angleDeg: Math.round((w.angle * 180) / Math.PI),
            }
          : null,
        tipWorld: tip ? { x: Math.round(tip.x), y: Math.round(tip.y) } : null,
      };
    }),
  };
}

function countClipKeys(clip: AnimationClip): number {
  let total = 0;
  for (const tk of ALL_TRACK_KEYS) {
    const map = clip[tk] || {};
    for (const list of Object.values(map)) {
      total += list.length;
    }
  }
  return total;
}

function renderContactStrip(params: {
  animId?: string;
  t?: number;
  frames?: number[];
  showBones?: boolean;
  width?: number;
  height?: number;
}): { base64: string; caption: string } {
  const s = useEditorStore.getState();
  const id = resolveAnimId(params.animId);
  const clip = s.animations[id];
  const playEnd = getPlayEnd(clip);
  const timestamps = params.frames?.length
    ? params.frames.map((ft) => clamp(Number(ft) || 0, 0, clip.duration))
    : [clamp(params.t ?? s.time, 0, clip.duration)];
  const cellW = clamp(Math.round(params.width ?? 260), 160, 640);
  const cellH = clamp(Math.round(params.height ?? 280), 160, 640);
  const showBones = params.showBones ?? true;

  const canvas = document.createElement('canvas');
  canvas.width = cellW * timestamps.length;
  canvas.height = cellH;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0e1118';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle checkerboard + floor line per frame cell
  timestamps.forEach((ft, idx) => {
    const ox = idx * cellW;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, 0, cellW, cellH);
    ctx.clip();

    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let y = 0; y < cellH; y += 16) {
      for (let x = ((y / 16) % 2) * 16; x < cellW; x += 32) {
        ctx.fillRect(ox + x, y, 16, 16);
      }
    }

    const cx = ox + cellW / 2;
    const cy = cellH * 0.56;
    const scale = Math.min(cellW / 260, cellH / 280) * 1.05;

    ctx.strokeStyle = 'rgba(141,150,169,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox, cy + 92 * scale);
    ctx.lineTo(ox + cellW, cy + 92 * scale);
    ctx.stroke();

    const pose = computePoseForTime(s.bones, clip, ft, s.easing);
    drawCharacter(ctx, s.bones, cx, cy, scale, {
      sheetCanvas: s.sheetCanvas,
      slices: s.slices,
      poseOverride: pose,
      showBones,
      showGizmo: false,
      drawGizmoFlag: false,
      anim: clip,
      time: ft,
      easing: s.easing,
    });

    if (idx > 0) {
      ctx.strokeStyle = '#2a3244';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ox, 0);
      ctx.lineTo(ox, cellH);
      ctx.stroke();
    }
    drawTag(ctx, `${clip.name} @ ${ft.toFixed(2)}s`, ox + cellW / 2, 18, '#2f6690');
    ctx.restore();
  });

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.slice('data:image/png;base64,'.length);
  return {
    base64,
    caption: `${clip.name} (${playEnd.toFixed(2)}s/${clip.duration.toFixed(2)}s) — frames: ${timestamps.map((n) => `${n.toFixed(2)}s`).join(', ')}`,
  };
}

function notifyCloudChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('bs2d:cloud-changed'));
  }
}

async function requireSignedIn(): Promise<void> {
  const tok = await getAuthToken();
  if (!tok) {
    throw new Error('Not signed in — please sign in on the Projects screen in the open BoneSprite 2D browser tab first.');
  }
}

async function resolveFolder(ref: string): Promise<ProjectFolder> {
  const q = ref.trim();
  const folders = await apiListFolders();
  const byId = folders.find((f) => f.id === q);
  if (byId) return byId;
  const lower = q.toLowerCase();
  const byName = folders.filter((f) => f.name.toLowerCase() === lower);
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) {
    throw new Error(`Multiple folders named "${q}". Pass the folder id instead.`);
  }
  throw new Error(`Folder "${q}" not found.`);
}

async function resolveProject(ref: string): Promise<ProjectMeta> {
  const q = ref.trim();
  const projects = await apiListProjects();
  const byId = projects.find((p) => p.id === q);
  if (byId) return byId;
  const lower = q.toLowerCase();
  const byName = projects.filter((p) => p.name.toLowerCase() === lower);
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) {
    throw new Error(`Multiple projects named "${q}". Pass the project id instead.`);
  }
  throw new Error(`Project "${q}" not found.`);
}

async function handleRpc(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
  const s = useEditorStore.getState();

  switch (method) {
    case 'get_status': {
      const clip = s.animations[s.currentAnimId];
      return {
        mode: s.mode,
        playing: s.playing,
        recording: s.recording,
        ikLock: s.ikLock,
        time: Number(s.time.toFixed(2)),
        currentAnimId: s.currentAnimId,
        currentAnimName: clip?.name ?? '',
        duration: clip?.duration ?? 0,
        playEnd: clip ? getPlayEnd(clip) : 0,
        boneCount: s.bones.length,
        animationCount: Object.keys(s.animations).length,
      };
    }

    case 'get_rig':
      return serializeRigState();

    case 'list_animations':
      return Object.entries(s.animations).map(([id, clip]) => ({
        id,
        name: clip.name,
        duration: clip.duration,
        playEnd: getPlayEnd(clip),
        builtin: BUILTIN_ANIM_IDS.has(id),
        keyframeCount: countClipKeys(clip),
        activeBones: [
          ...new Set(
            ALL_TRACK_KEYS.flatMap((tk) =>
              Object.entries(clip[tk] || {})
                .filter(([, list]) => list.length > 0)
                .map(([bid]) => bid),
            ),
          ),
        ],
      }));

    case 'get_animation': {
      const id = resolveAnimId(params.animId as string | undefined);
      const clip = s.animations[id];
      return { id, ...cloneAnimations({ a: clip }).a };
    }

    case 'create_animation': {
      const name = String(params.name || '').trim();
      if (!name) throw new Error('Animation name is required.');
      const dur = clamp(Number(params.duration) || 1.2, 0.2, 30);
      const beforeIds = new Set(Object.keys(s.animations));
      s.createAnimation(name, dur);
      const after = useEditorStore.getState();
      const createdId =
        Object.keys(after.animations).find((k) => !beforeIds.has(k)) || after.currentAnimId;
      if (params.playEnd !== undefined) {
        after.setAnimPlayEnd(clamp(Number(params.playEnd), 0.1, dur), true);
      }
      return {
        id: createdId,
        name: after.animations[createdId]?.name ?? name,
        duration: after.animations[createdId]?.duration ?? dur,
        playEnd: after.animations[createdId] ? getPlayEnd(after.animations[createdId]) : dur,
      };
    }

    case 'delete_animation': {
      const id = resolveAnimId(params.animId as string);
      if (BUILTIN_ANIM_IDS.has(id)) throw new Error(`Cannot delete built-in animation "${id}".`);
      s.deleteAnimation(id);
      return { deleted: id, currentAnimId: useEditorStore.getState().currentAnimId };
    }

    case 'set_animation_timing': {
      const id = resolveAnimId(params.animId as string | undefined);
      const next = cloneAnimations({ a: s.animations[id] }).a;
      if (params.duration !== undefined) {
        next.duration = clamp(Math.round(Number(params.duration) * 10) / 10, 0.2, 30);
        next.playEnd = clamp(next.playEnd, 0.1, next.duration);
      }
      if (params.playEnd !== undefined) {
        next.playEnd = clamp(Math.round(Number(params.playEnd) * 20) / 20, 0.1, next.duration);
      }
      s.replaceAnimationClip(id, next, `MCP timing: ${next.name}`);
      return { id, duration: next.duration, playEnd: next.playEnd };
    }

    case 'set_keyframes': {
      const id = resolveAnimId(params.animId as string | undefined);
      const entries = (params.keyframes as Array<Record<string, unknown>>) || [];
      if (!entries.length) throw new Error('keyframes array cannot be empty.');
      const next = cloneAnimations({ a: s.animations[id] }).a;
      const replaceTracks = !!params.replaceTracks;
      const cleared = new Set<string>();
      let maxT = next.duration;

      for (const raw of entries) {
        const tk = normalizeTrackKey(String(raw.track));
        const bone = resolveBone(s.bones, String(raw.boneId));
        const t = Math.round(clamp(Number(raw.t) || 0, 0, 30) * 20) / 20;
        if (t > maxT) maxT = clamp(Math.ceil(t * 10) / 10, 0.2, 30);

        const clearKey = `${tk}|${bone.id}`;
        if (!next[tk]) next[tk] = {};
        const trackMap = next[tk] as Record<string, Array<{ t: number }>>;
        if (replaceTracks && !cleared.has(clearKey)) {
          trackMap[bone.id] = [];
          cleared.add(clearKey);
        }
        if (!trackMap[bone.id]) trackMap[bone.id] = [];

        if (tk === 'tracks' || tk === 'lenTracks' || tk === 'zTracks') {
          const list = trackMap[bone.id] as RotKeyframe[];
          const v = Math.round(Number(raw.v ?? 0));
          const idx = list.findIndex((k) => Math.abs(k.t - t) < 0.03);
          const item: RotKeyframe = { t, v };
          if (idx >= 0) list[idx] = item;
          else {
            list.push(item);
            list.sort((a, b) => a.t - b.t);
          }
        } else if (tk === 'alphaTracks' || tk === 'tintTracks') {
          const list = trackMap[bone.id] as RotKeyframe[];
          const v = clamp(Number(raw.v ?? (tk === 'alphaTracks' ? 1 : 0)), 0, 1);
          const idx = list.findIndex((k) => Math.abs(k.t - t) < 0.03);
          const item: RotKeyframe = { t, v: Number(v.toFixed(2)) };
          if (idx >= 0) list[idx] = item;
          else {
            list.push(item);
            list.sort((a, b) => a.t - b.t);
          }
        } else if (tk === 'spriteTracks') {
          const list = trackMap[bone.id] as SpriteKeyframe[];
          let spriteId: string | null = null;
          if (raw.spriteId !== null && raw.spriteId !== undefined && String(raw.spriteId).trim() !== '') {
            spriteId = resolveSlice(s.slices, String(raw.spriteId)).id;
          }
          const idx = list.findIndex((k) => Math.abs(k.t - t) < 0.03);
          const item: SpriteKeyframe = { t, spriteId };
          if (idx >= 0) list[idx] = item;
          else {
            list.push(item);
            list.sort((a, b) => a.t - b.t);
          }
        } else if (tk === 'posTracks') {
          const list = trackMap[bone.id] as PosKeyframe[];
          const idx = list.findIndex((k) => Math.abs(k.t - t) < 0.03);
          const item: PosKeyframe = {
            t,
            x: Math.round(Number(raw.x ?? bone.restX)),
            y: Math.round(Number(raw.y ?? bone.restY)),
          };
          if (idx >= 0) list[idx] = item;
          else {
            list.push(item);
            list.sort((a, b) => a.t - b.t);
          }
        } else if (tk === 'scaleTracks') {
          const list = trackMap[bone.id] as ScaleKeyframe[];
          const idx = list.findIndex((k) => Math.abs(k.t - t) < 0.03);
          const item: ScaleKeyframe = {
            t,
            sx: clamp(Math.round(Number(raw.sx ?? bone.restScaleX) * 100) / 100, 0.2, 3),
            sy: clamp(Math.round(Number(raw.sy ?? bone.restScaleY) * 100) / 100, 0.2, 3),
          };
          if (idx >= 0) list[idx] = item;
          else {
            list.push(item);
            list.sort((a, b) => a.t - b.t);
          }
        }
      }

      if (maxT > next.duration) {
        const oldEnd = getPlayEnd(next);
        const extendEnd = Math.abs(oldEnd - next.duration) < 0.01;
        next.duration = maxT;
        if (extendEnd) next.playEnd = maxT;
      }

      s.replaceAnimationClip(id, next, `MCP keyed ${entries.length}◆`);
      return {
        id,
        written: entries.length,
        duration: next.duration,
        totalKeys: countClipKeys(next),
      };
    }

    case 'delete_keyframes': {
      const id = resolveAnimId(params.animId as string | undefined);
      const next = cloneAnimations({ a: s.animations[id] }).a;
      const targetBone = params.boneId ? resolveBone(s.bones, String(params.boneId)) : null;
      const targetTracks = params.track ? [normalizeTrackKey(String(params.track))] : ALL_TRACK_KEYS;
      const targetT = params.t !== undefined ? Number(params.t) : null;
      let removed = 0;

      for (const tk of targetTracks) {
        const trackMap = next[tk];
        if (!trackMap) continue;
        const boneIds = targetBone ? [targetBone.id] : Object.keys(trackMap);
        for (const bid of boneIds) {
          const list = trackMap[bid];
          if (!list) continue;
          const prevLen = list.length;
          if (targetT === null) {
            delete trackMap[bid];
            removed += prevLen;
          } else {
            const kept = (list as Array<{ t: number }>).filter((k) => Math.abs(k.t - targetT) > 0.04);
            removed += prevLen - kept.length;
            trackMap[bid] = kept as never;
          }
        }
      }

      s.replaceAnimationClip(id, next, `MCP cleared ${removed}◆`);
      return { id, removed, totalKeys: countClipKeys(next) };
    }

    case 'set_pose_at_time': {
      const id = resolveAnimId(params.animId as string | undefined);
      if (id !== s.currentAnimId) s.selectAnimation(id);
      if (useEditorStore.getState().mode !== 'animate') useEditorStore.getState().setMode('animate');
      const cur = useEditorStore.getState();
      const clip = cur.animations[id];
      const t = clamp(Number(params.t) || 0, 0, clip.duration);
      cur.setTime(t, true);
      return serializeRigState();
    }

    case 'apply_ik_target': {
      if (params.t !== undefined) {
        const clip = s.animations[s.currentAnimId];
        s.setTime(clamp(Number(params.t) || 0, 0, clip.duration), true);
      }
      const cur = useEditorStore.getState();
      const bone = resolveBone(cur.bones, String(params.boneId));
      const world = computeWorldTransforms(cur.bones, 0, 0, 1);
      const bw = world[bone.id];
      if (!bw) throw new Error(`No transform for "${bone.id}"`);
      const targetX = params.absolute ? Number(params.dx) : bw.x + Number(params.dx);
      const targetY = params.absolute ? Number(params.dy) : bw.y + Number(params.dy);
      const hasOverride = params.rootFollow !== undefined;
      const pullRoot = hasOverride ? Number(params.rootFollow) > 0 : cur.ikPullRoot;
      const rootFollow = hasOverride ? clamp(Number(params.rootFollow), 0, 1) : (cur.ikPullRoot ? 1 : 0);
      const maxChainBones = params.maxChainBones !== undefined ? Math.max(0, Math.round(Number(params.maxChainBones))) : cur.ikChainLen;
      const res = solveChainIK(
        cur.bones,
        world,
        bone.id,
        targetX,
        targetY,
        1,
        rootFollow,
        { maxChainBones, pullRoot },
      );
      if (!res) throw new Error(`Bone "${bone.name}" has no ancestor chain for IK.`);
      cur.pushHistory();
      const prevMap = buildBoneMap(cur.bones);
      const nextBones = cur.bones.map((bn) => {
        const nr = res.rotations[bn.id];
        const isRoot = bn.id === res.rootId && res.rootMoved;
        if (!isRoot && nr === undefined) return bn;
        const patch: Partial<Bone> = {};
        if (isRoot) {
          patch.x = res.rootX;
          patch.y = res.rootY;
          if (cur.mode === 'rig') {
            patch.restX = res.rootX;
            patch.restY = res.rootY;
          }
        }
        if (nr !== undefined) {
          patch.rot = nr;
          if (cur.mode === 'rig') patch.restRot = nr;
        }
        return { ...bn, ...patch };
      });
      cur.setBonesLive(nextBones);
      if (params.recordKeys) {
        const after = useEditorStore.getState();
        const prevRoot = prevMap[res.rootId];
        if (prevRoot && (prevRoot.x !== res.rootX || prevRoot.y !== res.rootY)) {
          after.recordBoneTrack('posTracks', res.rootId, after.time, { x: res.rootX, y: res.rootY }, true);
        }
        for (const [bid, deg] of Object.entries(res.rotations)) {
          after.recordBoneTrack('tracks', bid, after.time, { v: Math.round(deg) }, true);
        }
        after.showToast(`MCP IK keyed ${res.chainIds.length}`);
      }
      return { result: res, rig: serializeRigState() };
    }

    case 'capture_frame':
      return renderContactStrip({
        animId: params.animId as string | undefined,
        t: params.t !== undefined ? Number(params.t) : undefined,
        frames: Array.isArray(params.frames) ? (params.frames as number[]) : undefined,
        showBones: params.showBones !== undefined ? Boolean(params.showBones) : true,
        width: params.width !== undefined ? Number(params.width) : undefined,
        height: params.height !== undefined ? Number(params.height) : undefined,
      });

    case 'play_preview': {
      if (params.loop !== undefined && s.loop !== Boolean(params.loop)) s.toggleFlag('loop');
      if (s.mode !== 'animate') s.setMode('animate');
      const action = String(params.action || 'play');
      if (action === 'play') s.setPlaying(true);
      else if (action === 'pause') s.setPlaying(false);
      else if (action === 'stop') s.stopPlayback();
      return { playing: useEditorStore.getState().playing, mode: useEditorStore.getState().mode };
    }

    case 'undo':
      s.undo();
      return { ok: true, undoRemaining: useEditorStore.getState().historyUndo.length };

    case 'redo':
      s.redo();
      return { ok: true, redoRemaining: useEditorStore.getState().historyRedo.length };

    case 'export_animation_json': {
      const id = resolveAnimId(params.animId as string | undefined);
      return { id, clip: cloneAnimations({ a: s.animations[id] }).a };
    }

    case 'import_animation_json': {
      const raw = params.clip as Partial<AnimationClip> | undefined;
      if (!raw || typeof raw !== 'object' || !raw.name) {
        throw new Error('clip JSON must include at least "name" and "duration".');
      }
      const dur = clamp(Number(raw.duration) || 2.0, 0.2, 30);
      const clip: AnimationClip = {
        name: String(raw.name),
        duration: dur,
        playEnd: clamp(Number(raw.playEnd ?? dur) || dur, 0.1, dur),
        tracks: raw.tracks || {},
        posTracks: raw.posTracks || {},
        scaleTracks: raw.scaleTracks || {},
        lenTracks: raw.lenTracks || {},
        zTracks: raw.zTracks || {},
      };
      s.importMocapAnimation(clip, `${countClipKeys(clip)}◆`);
      const after = useEditorStore.getState();
      return { id: after.currentAnimId, name: clip.name, duration: dur, totalKeys: countClipKeys(clip) };
    }

    case 'set_editor_mode': {
      const target = String(params.mode) as EditorMode;
      if (!['slicer', 'rig', 'animate', 'export'].includes(target)) {
        throw new Error(`Invalid mode "${target}". Use slicer, rig, animate, or export.`);
      }
      s.setMode(target);
      return { mode: useEditorStore.getState().mode };
    }

    // Sprite Editor / Slicing
    case 'get_sprite_sheet':
      return serializeSpriteSheet();

    case 'capture_sprite_editor':
      return renderSpriteEditorPreview({
        showGrid: params.showGrid !== undefined ? Boolean(params.showGrid) : true,
        showLabels: params.showLabels !== undefined ? Boolean(params.showLabels) : true,
        maxSize: params.maxSize !== undefined ? Number(params.maxSize) : undefined,
      });

    case 'auto_slice': {
      if (params.switchToSlicer !== false && s.mode !== 'slicer') s.setMode('slicer');
      s.runAutoSlice(false);
      return serializeSpriteSheet();
    }

    case 'grid_slice': {
      if (params.switchToSlicer !== false && s.mode !== 'slicer') s.setMode('slicer');
      const cols = clamp(Math.round(Number(params.cols) || 2), 1, 12);
      const rows = clamp(Math.round(Number(params.rows) || 2), 1, 12);
      s.runGridSlice(cols, rows);
      return serializeSpriteSheet();
    }

    case 'add_slice': {
      if (params.switchToSlicer !== false && s.mode !== 'slicer') s.setMode('slicer');
      const sw = s.sheetCanvas.width;
      const sh = s.sheetCanvas.height;
      const x = clamp(Math.round(Number(params.x) || 0), 0, Math.max(0, sw - 1));
      const y = clamp(Math.round(Number(params.y) || 0), 0, Math.max(0, sh - 1));
      const w = clamp(Math.round(Number(params.w) || 32), 1, Math.max(1, sw - x));
      const h = clamp(Math.round(Number(params.h) || 32), 1, Math.max(1, sh - y));
      const cur = useEditorStore.getState();
      const id = `slice_${cur.sliceCounter}`;
      const ns: SpriteSlice = {
        id,
        name: params.name ? String(params.name).trim() || id : `custom_${cur.slices.length + 1}`,
        x,
        y,
        w,
        h,
        pivotX: params.pivotX !== undefined ? clamp(Number(params.pivotX), 0, 1) : 0.5,
        pivotY: params.pivotY !== undefined ? clamp(Number(params.pivotY), 0, 1) : 0.5,
        offsetX: params.offsetX !== undefined ? Number(params.offsetX) || 0 : 0,
        offsetY: params.offsetY !== undefined ? Number(params.offsetY) || 0 : 0,
        rotation: params.rotation !== undefined ? Math.round(Number(params.rotation) || 0) : 0,
        scaleX: params.scaleX !== undefined ? clamp(Number(params.scaleX) || 1, 0.2, 3) : 1,
        scaleY: params.scaleY !== undefined ? clamp(Number(params.scaleY) || 1, 0.2, 3) : 1,
      };
      cur.replaceSlices([...cur.slices, ns], cur.sliceCounter + 1, `Added ${ns.name}`);
      cur.selectSlice(ns.id);
      return serializeSpriteSheet();
    }

    case 'set_slices': {
      if (params.switchToSlicer !== false && s.mode !== 'slicer') s.setMode('slicer');
      const cur = useEditorStore.getState();
      const sw = cur.sheetCanvas.width;
      const sh = cur.sheetCanvas.height;
      const list = (params.slices as Array<Record<string, unknown>>) || [];
      if (!list.length) throw new Error('slices array cannot be empty.');
      const replace = params.replace !== false;
      const base = replace ? [] : [...cur.slices];
      let counter = cur.sliceCounter;
      for (const item of list) {
        const x = clamp(Math.round(Number(item.x) || 0), 0, Math.max(0, sw - 1));
        const y = clamp(Math.round(Number(item.y) || 0), 0, Math.max(0, sh - 1));
        const w = clamp(Math.round(Number(item.w) || 32), 1, Math.max(1, sw - x));
        const h = clamp(Math.round(Number(item.h) || 32), 1, Math.max(1, sh - y));
        const id = `slice_${counter++}`;
        base.push({
          id,
          name: item.name ? String(item.name).trim() || id : `part_${base.length + 1}`,
          x,
          y,
          w,
          h,
          pivotX: item.pivotX !== undefined ? clamp(Number(item.pivotX), 0, 1) : 0.5,
          pivotY: item.pivotY !== undefined ? clamp(Number(item.pivotY), 0, 1) : 0.5,
          offsetX: item.offsetX !== undefined ? Number(item.offsetX) || 0 : 0,
          offsetY: item.offsetY !== undefined ? Number(item.offsetY) || 0 : 0,
          rotation: item.rotation !== undefined ? Math.round(Number(item.rotation) || 0) : 0,
          scaleX: item.scaleX !== undefined ? clamp(Number(item.scaleX) || 1, 0.2, 3) : 1,
          scaleY: item.scaleY !== undefined ? clamp(Number(item.scaleY) || 1, 0.2, 3) : 1,
        });
      }
      cur.replaceSlices(base, counter, `MCP slices: ${base.length}`);
      return serializeSpriteSheet();
    }

    case 'update_slice': {
      const sl = resolveSlice(s.slices, String(params.sliceId));
      s.selectSlice(sl.id);
      if (params.resetTransform) s.resetSliceTransform(sl.id);
      const patch: Partial<Omit<SpriteSlice, 'id'>> = {};
      if (params.name !== undefined) patch.name = String(params.name);
      if (params.x !== undefined) patch.x = Number(params.x);
      if (params.y !== undefined) patch.y = Number(params.y);
      if (params.w !== undefined) patch.w = Number(params.w);
      if (params.h !== undefined) patch.h = Number(params.h);
      if (params.offsetX !== undefined) patch.offsetX = Number(params.offsetX);
      if (params.offsetY !== undefined) patch.offsetY = Number(params.offsetY);
      if (params.rotation !== undefined) patch.rotation = Number(params.rotation);
      if (params.scaleX !== undefined) patch.scaleX = Number(params.scaleX);
      if (params.scaleY !== undefined) patch.scaleY = Number(params.scaleY);
      if (Object.keys(patch).length > 0) s.updateSlice(sl.id, patch);
      if (params.pivotX !== undefined || params.pivotY !== undefined) {
        const latest = useEditorStore.getState().slices.find((x) => x.id === sl.id) ?? sl;
        s.setSlicePivot(
          sl.id,
          params.pivotX !== undefined ? Number(params.pivotX) : latest.pivotX,
          params.pivotY !== undefined ? Number(params.pivotY) : latest.pivotY,
        );
      }
      return serializeSpriteSheet();
    }

    case 'delete_slice': {
      const sl = resolveSlice(s.slices, String(params.sliceId));
      s.deleteSliceById(sl.id);
      return serializeSpriteSheet();
    }

    case 'clear_slices': {
      s.clearSlices();
      return serializeSpriteSheet();
    }

    // Direct Rigging from Sprites
    case 'attach_sprite_to_bone': {
      const sl = resolveSlice(s.slices, String(params.sliceId));
      const bone = resolveBone(s.bones, String(params.boneId));
      const renameBone = params.renameBone !== undefined ? Boolean(params.renameBone) : true;
      s.attachSliceToBone(sl.id, bone.id, renameBone);
      return serializeRigState();
    }

    case 'create_bone': {
      const used = new Set(s.bones.map((b) => b.id));
      const sl = params.sliceId ? resolveSlice(s.slices, String(params.sliceId)) : null;
      const parent = params.parentId ? resolveBone(s.bones, String(params.parentId)) : null;
      const name = (params.name ? String(params.name).trim() : '') || (sl ? sl.name : `Bone_${s.boneCounter}`);
      const id = slugBoneId(params.id ? String(params.id) : name, used);
      const inferred = inferTipFromSlice(sl);
      const x = Math.round(Number(params.x ?? 0));
      const y = Math.round(Number(params.y ?? 0));
      const rot = Math.round(Number(params.rot ?? 0));
      const scaleX = params.scaleX !== undefined ? clamp(Number(params.scaleX), 0.2, 3) : 1;
      const scaleY = params.scaleY !== undefined ? clamp(Number(params.scaleY), 0.2, 3) : 1;
      const length = Math.round(Number(params.length ?? inferred.length));
      const tipAngle =
        params.tipAngleDeg !== undefined ? (Number(params.tipAngleDeg) * Math.PI) / 180 : inferred.tipAngle;
      const z = Math.round(Number(params.z ?? 0));
      const nb: Bone = {
        id,
        name,
        parent: parent ? parent.id : null,
        restX: x,
        restY: y,
        x,
        y,
        length,
        restLength: length,
        tipAngle,
        restRot: rot,
        rot,
        restScaleX: scaleX,
        restScaleY: scaleY,
        scaleX,
        scaleY,
        z,
        restZ: z,
        visible: params.visible !== undefined ? Boolean(params.visible) : true,
        builtinPart: null,
        spriteId: sl ? sl.id : null,
      };
      s.replaceBonesWithHistory([...s.bones, nb], s.boneCounter + 1, `+ ${nb.name}`, params.switchToRig !== false);
      useEditorStore.getState().setSingleBone(nb.id);
      return { createdId: nb.id, rig: serializeRigState() };
    }

    case 'update_bone': {
      const bone = resolveBone(s.bones, String(params.boneId));
      const updateRest = params.setRestPose !== undefined ? Boolean(params.setRestPose) : s.mode === 'rig';
      const nextBones = s.bones.map((b) => {
        if (b.id !== bone.id) return b;
        const patch: Partial<Bone> = {};
        if (params.name !== undefined && String(params.name).trim()) patch.name = String(params.name).trim();
        if (params.x !== undefined) {
          patch.x = Math.round(Number(params.x));
          if (updateRest) patch.restX = patch.x;
        }
        if (params.y !== undefined) {
          patch.y = Math.round(Number(params.y));
          if (updateRest) patch.restY = patch.y;
        }
        if (params.rot !== undefined) {
          patch.rot = Math.round(Number(params.rot));
          if (updateRest) patch.restRot = patch.rot;
        }
        if (params.scaleX !== undefined) {
          patch.scaleX = clamp(Number(params.scaleX), 0.2, 3);
          if (updateRest) patch.restScaleX = patch.scaleX;
        }
        if (params.scaleY !== undefined) {
          patch.scaleY = clamp(Number(params.scaleY), 0.2, 3);
          if (updateRest) patch.restScaleY = patch.scaleY;
        }
        if (params.length !== undefined) {
          patch.length = clamp(Math.round(Number(params.length)), 0, 220);
          if (updateRest) patch.restLength = patch.length;
        }
        if (params.tipAngleDeg !== undefined) {
          patch.tipAngle = (Number(params.tipAngleDeg) * Math.PI) / 180;
        }
        if (params.z !== undefined) {
          patch.z = clamp(Math.round(Number(params.z)), -999, 999);
          if (updateRest) patch.restZ = patch.z;
        }
        if (params.visible !== undefined) patch.visible = Boolean(params.visible);
        return { ...b, ...patch };
      });
      s.replaceBonesWithHistory(nextBones, undefined, `Updated ${bone.name}`);
      return serializeRigState();
    }

    case 'reparent_bone': {
      const bone = resolveBone(s.bones, String(params.boneId));
      const newParent =
        params.newParentId === null || params.newParentId === ''
          ? null
          : resolveBone(s.bones, String(params.newParentId));
      if (newParent && (newParent.id === bone.id || isDescendant(s.bones, newParent.id, bone.id))) {
        throw new Error(`Cannot parent "${bone.name}" to itself or its own descendant "${newParent.name}".`);
      }
      s.reparentBonePreserveWorld(bone.id, newParent ? newParent.id : null);
      return serializeRigState();
    }

    case 'delete_bone': {
      const bone = resolveBone(s.bones, String(params.boneId));
      s.deleteBoneSubtree([bone.id]);
      return serializeRigState();
    }

    case 'clear_rig': {
      s.clearRig();
      return serializeRigState();
    }

    case 'load_demo_rig': {
      s.loadDemoRig();
      return serializeRigState();
    }

    case 'build_rig_from_slices': {
      const specs = (params.bones as Array<Record<string, unknown>>) || [];
      if (!specs.length) throw new Error('bones array cannot be empty.');
      const replace = params.replace !== false;
      const existingBones = replace ? [] : [...s.bones];
      const usedIds = new Set(existingBones.map((b) => b.id));
      const keyToId = new Map<string, string>();
      for (const eb of existingBones) {
        keyToId.set(eb.id.toLowerCase(), eb.id);
        keyToId.set(eb.name.toLowerCase(), eb.id);
      }

      // First pass: assign deterministic IDs so forward/unordered parent references work cleanly
      const prepared = specs.map((sp, idx) => {
        const sl = sp.slice ? resolveSlice(s.slices, String(sp.slice)) : null;
        const rawName = (sp.name ? String(sp.name).trim() : '') || (sl ? sl.name : `Bone_${idx + 1}`);
        const rawKey = sp.key ? String(sp.key).trim() : rawName;
        const id = slugBoneId(sp.key ? String(sp.key) : rawName, usedIds);
        keyToId.set(rawKey.toLowerCase(), id);
        keyToId.set(rawName.toLowerCase(), id);
        keyToId.set(id.toLowerCase(), id);
        return { sp, sl, name: rawName, id };
      });

      const created: Bone[] = prepared.map(({ sp, sl, name, id }) => {
        let parentId: string | null = null;
        if (sp.parent !== undefined && sp.parent !== null && String(sp.parent).trim() !== '') {
          const pRef = String(sp.parent).trim().toLowerCase();
          parentId = keyToId.get(pRef) ?? null;
          if (!parentId) throw new Error(`Parent "${sp.parent}" for bone "${name}" not found.`);
        }
        const inferred = inferTipFromSlice(sl);
        const x = Math.round(Number(sp.x ?? 0));
        const y = Math.round(Number(sp.y ?? 0));
        const rot = Math.round(Number(sp.rot ?? 0));
        const scaleX = sp.scaleX !== undefined ? clamp(Number(sp.scaleX), 0.2, 3) : 1;
        const scaleY = sp.scaleY !== undefined ? clamp(Number(sp.scaleY), 0.2, 3) : 1;
        const length = Math.round(Number(sp.length ?? inferred.length));
        const tipAngle =
          sp.tipAngleDeg !== undefined ? (Number(sp.tipAngleDeg) * Math.PI) / 180 : inferred.tipAngle;
        const z = Math.round(Number(sp.z ?? 0));
        return {
          id,
          name,
          parent: parentId,
          restX: x,
          restY: y,
          x,
          y,
          length,
          restLength: length,
          tipAngle,
          restRot: rot,
          rot,
          restScaleX: scaleX,
          restScaleY: scaleY,
          scaleX,
          scaleY,
          z,
          restZ: z,
          visible: sp.visible !== undefined ? Boolean(sp.visible) : true,
          builtinPart: null,
          spriteId: sl ? sl.id : null,
        };
      });

      const nextBones = [...existingBones, ...created];
      // Validate no cycles introduced
      for (const b of created) {
        if (b.parent && (b.parent === b.id || isDescendant(nextBones, b.parent, b.id))) {
          throw new Error(`Hierarchy cycle detected involving bone "${b.name}".`);
        }
      }
      s.replaceBonesWithHistory(
        nextBones,
        s.boneCounter + created.length,
        `MCP rigged ${created.length} bones`,
        params.switchToRig !== false,
      );
      if (created[0]) useEditorStore.getState().setSingleBone(created[0].id);
      return {
        createdIds: created.map((b) => b.id),
        rig: serializeRigState(),
      };
    }

    // VFX Tools
    case 'list_vfx_presets':
      return VFX_PRESETS.map((p) => ({
        id: p.id,
        label: p.label,
        defaultName: p.defaultName,
        color: p.color,
      }));

    case 'add_vfx_preset': {
      const presetId = String(params.presetId) as VfxPresetId;
      const target = params.boneId ? resolveBone(s.bones, String(params.boneId)).id : s.selectedBoneId;
      const createdId = s.addVfxPreset(presetId, target, Boolean(params.asChild), {
        startTime: params.startTime !== undefined ? Number(params.startTime) : undefined,
        color: params.color ? String(params.color) : undefined,
      });
      if (!createdId) throw new Error(`Unknown VFX preset "${presetId}". Call list_vfx_presets first.`);
      return { boneId: createdId, rig: serializeRigState() };
    }

    case 'update_bone_vfx': {
      const bone = resolveBone(s.bones, String(params.boneId));
      s.pushHistory();
      s.updateBoneFx(bone.id, {
        opacity: params.opacity !== undefined ? Number(params.opacity) : undefined,
        tint: params.tint !== undefined ? (params.tint === null ? null : String(params.tint)) : undefined,
        tintStrength: params.tintStrength !== undefined ? Number(params.tintStrength) : undefined,
        blendMode: params.blendMode ? (String(params.blendMode) as BoneBlendMode) : undefined,
        vfx: params.vfx as BoneVfxConfig | undefined,
      });
      return serializeRigState();
    }

    // -----------------------------------------------------------------------
    // Folders & Projects (Neon Cloud)
    // -----------------------------------------------------------------------
    case 'list_folders': {
      await requireSignedIn();
      const [folders, projects] = await Promise.all([apiListFolders(), apiListProjects()]);
      const counts: Record<string, number> = {};
      let uncategorizedCount = 0;
      for (const p of projects) {
        if (p.folderId) counts[p.folderId] = (counts[p.folderId] || 0) + 1;
        else uncategorizedCount++;
      }
      return {
        folders: folders.map((f) => ({ ...f, projectCount: counts[f.id] || 0 })),
        uncategorizedCount,
        totalProjects: projects.length,
      };
    }

    case 'create_folder': {
      await requireSignedIn();
      const name = String(params.name ?? '').trim();
      if (!name) throw new Error('Folder name is required.');
      const folder = await apiCreateFolder(name);
      notifyCloudChanged();
      return { folder };
    }

    case 'rename_folder': {
      await requireSignedIn();
      const name = String(params.name ?? '').trim();
      if (!name) throw new Error('New folder name is required.');
      const target = await resolveFolder(String(params.folder ?? ''));
      const folder = await apiRenameFolder(target.id, name);
      notifyCloudChanged();
      return { folder };
    }

    case 'delete_folder': {
      await requireSignedIn();
      const target = await resolveFolder(String(params.folder ?? ''));
      await apiDeleteFolder(target.id);
      if (useEditorStore.getState().activeProjectFolderId === target.id) {
        useEditorStore.setState({ activeProjectFolderId: null });
      }
      notifyCloudChanged();
      return { deleted: true, folderId: target.id, name: target.name };
    }

    case 'get_active_project': {
      const tok = await getAuthToken();
      const cur = useEditorStore.getState();
      return {
        signedIn: !!tok,
        showHome: cur.showHome,
        activeProjectId: cur.activeProjectId,
        activeProjectName: cur.activeProjectName,
        activeProjectFolderId: cur.activeProjectFolderId,
        saveStatus: cur.saveStatus,
        saveError: cur.saveError,
      };
    }

    case 'list_projects': {
      await requireSignedIn();
      const [folders, allProjects] = await Promise.all([apiListFolders(), apiListProjects()]);
      const folderFilterRaw = params.folder !== undefined ? String(params.folder).trim() : '';
      let filtered = allProjects;
      if (folderFilterRaw && folderFilterRaw.toLowerCase() !== 'all') {
        if (folderFilterRaw.toLowerCase() === 'uncategorized') {
          filtered = filtered.filter((p) => !p.folderId);
        } else {
          const targetFolder = await resolveFolder(folderFilterRaw);
          filtered = filtered.filter((p) => p.folderId === targetFolder.id);
        }
      }
      const searchQ = params.search ? String(params.search).trim().toLowerCase() : '';
      if (searchQ) {
        filtered = filtered.filter((p) => p.name.toLowerCase().includes(searchQ));
      }
      const folderNameById: Record<string, string> = {};
      for (const f of folders) folderNameById[f.id] = f.name;
      const cur = useEditorStore.getState();
      return {
        activeProjectId: cur.activeProjectId,
        showHome: cur.showHome,
        projects: filtered.map((p) => ({
          id: p.id,
          name: p.name,
          folderId: p.folderId,
          folderName: p.folderId ? (folderNameById[p.folderId] ?? null) : null,
          boneCount: p.boneCount,
          sliceCount: p.sliceCount,
          animCount: p.animCount,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        })),
      };
    }

    case 'create_project': {
      await requireSignedIn();
      const name = String(params.name ?? '').trim();
      if (!name) throw new Error('Project name is required.');
      const template = params.template === 'blank' ? 'blank' : 'demo';
      let folderId: string | null = null;
      if (params.folder !== undefined && params.folder !== null) {
        const fRef = String(params.folder).trim();
        if (fRef && fRef.toLowerCase() !== 'uncategorized') {
          folderId = (await resolveFolder(fRef)).id;
        }
      }
      const meta = await s.createCloudProject(name, folderId, template);
      notifyCloudChanged();
      return { project: meta };
    }

    case 'open_project': {
      await requireSignedIn();
      const target = await resolveProject(String(params.project ?? ''));
      const cur = useEditorStore.getState();
      if (cur.activeProjectId && cur.activeProjectId !== target.id && (cur.saveStatus === 'dirty' || cur.saveStatus === 'error')) {
        await cur.saveCurrentProject(true);
      }
      await useEditorStore.getState().openCloudProject(target.id);
      return {
        opened: true,
        project: {
          id: target.id,
          name: target.name,
          folderId: target.folderId,
        },
        state: serializeRigState(),
      };
    }

    case 'save_project': {
      await requireSignedIn();
      const cur = useEditorStore.getState();
      if (!cur.activeProjectId) {
        throw new Error('No active cloud project is open (currently in offline/demo mode or on Home screen).');
      }
      const ok = await cur.saveCurrentProject(false);
      if (!ok) {
        throw new Error(useEditorStore.getState().saveError || 'Failed to save project.');
      }
      notifyCloudChanged();
      const after = useEditorStore.getState();
      return {
        saved: true,
        projectId: after.activeProjectId,
        name: after.activeProjectName,
        saveStatus: after.saveStatus,
      };
    }

    case 'update_project': {
      await requireSignedIn();
      const cur = useEditorStore.getState();
      const targetId =
        params.project !== undefined && String(params.project).trim()
          ? (await resolveProject(String(params.project))).id
          : cur.activeProjectId;
      if (!targetId) {
        throw new Error('No project specified and no active cloud project is open.');
      }

      const patch: { name?: string; folderId?: string | null } = {};
      if (params.name !== undefined) {
        const nextName = String(params.name).trim();
        if (!nextName) throw new Error('Project name cannot be empty.');
        patch.name = nextName;
      }
      if (params.folder !== undefined) {
        if (params.folder === null || String(params.folder).trim() === '' || String(params.folder).trim().toLowerCase() === 'uncategorized') {
          patch.folderId = null;
        } else {
          patch.folderId = (await resolveFolder(String(params.folder))).id;
        }
      }
      if (patch.name === undefined && patch.folderId === undefined) {
        throw new Error('Provide name and/or folder to update.');
      }

      const updated = await apiUpdateProject(targetId, patch);
      if (useEditorStore.getState().activeProjectId === targetId) {
        useEditorStore.setState({
          activeProjectName: updated.name,
          activeProjectFolderId: updated.folderId,
          saveStatus: 'saved',
        });
      }
      notifyCloudChanged();
      return { project: updated };
    }

    case 'delete_project': {
      await requireSignedIn();
      const target = await resolveProject(String(params.project ?? ''));
      await apiDeleteProject(target.id);
      if (useEditorStore.getState().activeProjectId === target.id) {
        useEditorStore.setState({
          activeProjectId: null,
          activeProjectFolderId: null,
          activeProjectName: 'Demo Robot',
          saveStatus: 'idle',
          saveError: '',
          showHome: true,
        });
      }
      notifyCloudChanged();
      return { deleted: true, projectId: target.id, name: target.name };
    }

    case 'go_home': {
      await useEditorStore.getState().openHome();
      notifyCloudChanged();
      return { showHome: true };
    }

    default:
      throw new Error(`Unknown MCP method "${method}".`);
  }
}

export function disconnectMcp(): void {
  manualClose = true;
  clearTimers();
  if (socket) {
    try {
      socket.close();
    } catch {
      // ignore
    }
    socket = null;
  }
  emit({ status: 'disconnected', lastError: '' });
}

export function connectMcp(overrideUrl?: string): void {
  const targetUrl = (overrideUrl ?? state.url).trim() || DEFAULT_MCP_WS_URL;
  setMcpUrl(targetUrl);
  manualClose = false;
  clearTimers();
  if (socket) {
    try {
      socket.close();
    } catch {
      // ignore
    }
    socket = null;
  }

  emit({ status: 'connecting', lastError: '' });
  let ws: WebSocket;
  let hadError = false;
  try {
    ws = new WebSocket(targetUrl);
  } catch (err) {
    emit({ status: 'error', lastError: err instanceof Error ? err.message : 'Invalid WebSocket URL' });
    return;
  }
  socket = ws;

  ws.onopen = () => {
    hadError = false;
    emit({ status: 'connected', lastError: '' });
    ws.send(JSON.stringify({ type: 'ready' }));
    pingTimer = window.setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, 20000);
  };

  ws.onmessage = async (ev) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    if (msg.type === 'rpc_req' && typeof msg.id === 'number' && typeof msg.method === 'string') {
      const id = msg.id;
      const method = msg.method;
      const params = (msg.params as Record<string, unknown>) || {};
      emit({ lastCommand: method });
      try {
        const result = await handleRpc(method, params);
        // Ensure pose sync when caller changed keys without switching frames
        if (method === 'set_keyframes' || method === 'delete_keyframes') {
          const cur = useEditorStore.getState();
          const clip = cur.animations[cur.currentAnimId];
          if (clip && cur.mode === 'animate') {
            cur.setBonesLive(applyPoseToBones(cur.bones, clip, cur.time, cur.easing));
          }
        }
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'rpc_res', id, ok: true, result }));
        }
      } catch (err) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'rpc_res',
              id,
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            }),
          );
        }
      }
    }
  };

  ws.onerror = () => {
    hadError = true;
    emit({ status: 'error', lastError: 'Cannot reach bridge' });
  };

  ws.onclose = () => {
    clearTimers();
    if (socket === ws) socket = null;
    if (manualClose) {
      emit({ status: 'disconnected' });
      return;
    }
    emit({ status: hadError ? 'error' : 'disconnected' });
    if (state.autoConnect) {
      reconnectTimer = window.setTimeout(() => connectMcp(state.url), 3500);
    }
  };
}

export function initMcpAutoConnect(): void {
  if (state.autoConnect && !socket) {
    connectMcp(state.url);
  }
}
