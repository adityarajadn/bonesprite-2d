import { BUILTIN_ANIM_IDS, cloneAnimations } from '../data/defaults';
import {
  buildBoneMap,
  computeWorldTransforms,
  getBoneTip,
  solveChainIK,
} from './hierarchy';
import { clamp, computePoseForTime, getPlayEnd } from './math';
import { drawCharacter, drawTag } from './renderer';
import { applyPoseToBones, useEditorStore } from '../store/useEditorStore';
import {
  ALL_TRACK_KEYS,
  type AnimationClip,
  type Bone,
  type PosKeyframe,
  type RotKeyframe,
  type ScaleKeyframe,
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

function serializeRigState() {
  const s = useEditorStore.getState();
  const world = computeWorldTransforms(s.bones, 0, 0, 1);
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

function handleRpc(method: string, params: Record<string, unknown> = {}): unknown {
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
        if (replaceTracks && !cleared.has(clearKey)) {
          next[tk][bone.id] = [];
          cleared.add(clearKey);
        }
        if (!next[tk][bone.id]) next[tk][bone.id] = [];

        if (tk === 'tracks' || tk === 'lenTracks' || tk === 'zTracks') {
          const list = next[tk][bone.id] as RotKeyframe[];
          const v = tk === 'tracks' ? Math.round(Number(raw.v ?? 0)) : Math.round(Number(raw.v ?? 0));
          const idx = list.findIndex((k) => Math.abs(k.t - t) < 0.03);
          const item: RotKeyframe = { t, v };
          if (idx >= 0) list[idx] = item;
          else {
            list.push(item);
            list.sort((a, b) => a.t - b.t);
          }
        } else if (tk === 'posTracks') {
          const list = next[tk][bone.id] as PosKeyframe[];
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
          const list = next[tk][bone.id] as ScaleKeyframe[];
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
        const boneIds = targetBone ? [targetBone.id] : Object.keys(next[tk]);
        for (const bid of boneIds) {
          const list = next[tk][bid];
          if (!list) continue;
          const prevLen = list.length;
          if (targetT === null) {
            delete next[tk][bid];
            removed += prevLen;
          } else {
            const kept = (list as Array<{ t: number }>).filter((k) => Math.abs(k.t - targetT) > 0.04);
            removed += prevLen - kept.length;
            next[tk][bid] = kept as never;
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
      const res = solveChainIK(
        cur.bones,
        world,
        bone.id,
        targetX,
        targetY,
        1,
        params.rootFollow !== undefined ? clamp(Number(params.rootFollow), 0, 1) : 0.25,
      );
      if (!res) throw new Error(`Bone "${bone.name}" has no ancestor chain for IK.`);
      cur.pushHistory();
      const prevMap = buildBoneMap(cur.bones);
      const nextBones = cur.bones.map((bn) => {
        const nr = res.rotations[bn.id];
        const isRoot = bn.id === res.rootId;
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

  ws.onmessage = (ev) => {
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
        const result = handleRpc(method, params);
        // Ensure pose sync when caller changed keys without switching frames
        if (method === 'set_keyframes' || method === 'delete_keyframes') {
          const cur = useEditorStore.getState();
          const clip = cur.animations[cur.currentAnimId];
          if (clip && cur.mode === 'animate') {
            cur.setBonesLive(applyPoseToBones(cur.bones, clip, cur.time, cur.easing));
          }
        }
        ws.send(JSON.stringify({ type: 'rpc_res', id, ok: true, result }));
      } catch (err) {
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
