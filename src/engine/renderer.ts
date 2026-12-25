import type {
  AnimationClip,
  Bone,
  BuiltinPartKey,
  EasingMode,
  PoseOverride,
  SpriteSlice,
  VfxTextureAsset,
  ViewportTool,
  WorldTransform,
} from '../types/editor';
import { drawBuiltinPart, drawRoundRect } from './demoArt';
import {
  buildBoneMap,
  computeWorldTransforms,
  getBoneTip,
  getGizmoGeom,
  getIKChain,
  getSelectionAnchor,
  isDescendant,
} from './hierarchy';
import { clamp, computePoseForTime, distToSeg, getPlayEnd } from './math';
import {
  blendModeToCanvasOp,
  drawBoneParticles,
  drawBoneRing,
  drawBoneTrail,
} from './vfx';

export const AXIS_X = '#ef4444';
export const AXIS_Y = '#22c55e';
export const AXIS_Z = '#3b82f6';
export const ROT_COLOR = '#f59e0b';

export const getThemeColor = (name: string, fallback: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export function hitTestGizmo(
  px: number,
  py: number,
  bones: Bone[],
  selectedIds: string[],
  primaryId: string | null,
  world: Record<string, WorldTransform>,
  activeTool: ViewportTool,
  showGizmo: boolean,
): 'tx' | 'ty' | 'txy' | 'sx' | 'sy' | 'sz' | 'rot' | null {
  if (!showGizmo || activeTool === 'addbone' || activeTool === 'parent') return null;
  const anchor = getSelectionAnchor(bones, selectedIds, primaryId, world);
  if (!anchor) return null;
  const g = getGizmoGeom(anchor.bone, anchor, anchor.isMulti);
  if (activeTool === 'transform') {
    if (Math.abs(px - g.ox) <= 13 && Math.abs(py - g.oy) <= 13) return 'txy';
    if (distToSeg(px, py, g.ox + 12, g.oy, g.txEnd.x + 8, g.txEnd.y) <= 11) return 'tx';
    if (distToSeg(px, py, g.ox, g.oy - 12, g.tyEnd.x, g.tyEnd.y - 8) <= 11) return 'ty';
  } else if (activeTool === 'scale') {
    if (Math.hypot(px - g.szEnd.x, py - g.szEnd.y) <= 14 || distToSeg(px, py, g.ox + g.uz.x * 14, g.oy + g.uz.y * 14, g.szEnd.x, g.szEnd.y) <= 9) return 'sz';
    if (Math.hypot(px - g.sxEnd.x, py - g.sxEnd.y) <= 14 || distToSeg(px, py, g.ox + g.ux.x * 12, g.oy + g.ux.y * 12, g.sxEnd.x, g.sxEnd.y) <= 9) return 'sx';
    if (Math.hypot(px - g.syEnd.x, py - g.syEnd.y) <= 14 || distToSeg(px, py, g.ox + g.uy.x * 12, g.oy + g.uy.y * 12, g.syEnd.x, g.syEnd.y) <= 9) return 'sy';
  } else if (activeTool === 'rotation') {
    if (Math.hypot(px - g.rotKnob.x, py - g.rotKnob.y) <= 15 || Math.abs(Math.hypot(px - g.ox, py - g.oy) - g.rotRadius) <= 12) return 'rot';
  }
  return null;
}

export function hitTestBoneTip(
  px: number,
  py: number,
  bones: Bone[],
  selectedIds: string[],
  primaryId: string | null,
  world: Record<string, WorldTransform>,
  activeTool: ViewportTool,
  showBones: boolean,
): 'boneLen' | null {
  if (!showBones || activeTool === 'addbone' || activeTool === 'parent') return null;
  if (selectedIds.length !== 1 || !primaryId) return null;
  const b = buildBoneMap(bones)[primaryId];
  if (!b || !b.visible || !(b.length > 0) || !world[b.id]) return null;
  const tip = getBoneTip(b, world[b.id]);
  return Math.hypot(px - tip.x, py - tip.y) <= 12 ? 'boneLen' : null;
}

export function hitTestBone(
  px: number,
  py: number,
  bones: Bone[],
  world: Record<string, WorldTransform>,
): string | null {
  let best: string | null = null;
  let score = 18;
  for (const b of bones) {
    if (!b.visible) continue;
    const t = world[b.id];
    if (!t) continue;
    const dd = Math.hypot(px - t.x, py - t.y);
    if (dd < score) {
      score = dd;
      best = b.id;
    }
    if (b.length > 0) {
      const tip = getBoneTip(b, t);
      const ds = distToSeg(px, py, t.x, t.y, tip.x, tip.y);
      if (ds < 13 && ds < score) {
        score = ds;
        best = b.id;
      }
    }
  }
  return best;
}

export function drawSliceThumbnail(
  ctx: CanvasRenderingContext2D,
  tw: number,
  th: number,
  sheetCanvas: HTMLCanvasElement,
  slice: SpriteSlice,
): void {
  ctx.clearRect(0, 0, tw, th);
  const rad = ((slice.rotation || 0) * Math.PI) / 180;
  const sx = slice.scaleX ?? 1;
  const sy = slice.scaleY ?? 1;
  const sw = Math.max(1, slice.w) * Math.abs(sx);
  const sh = Math.max(1, slice.h) * Math.abs(sy);
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));
  const bbW = Math.max(1, sw * absCos + sh * absSin);
  const bbH = Math.max(1, sw * absSin + sh * absCos);
  const fit = Math.min((tw - 6) / bbW, (th - 6) / bbH);
  const lx = (0.5 - slice.pivotX) * slice.w * sx;
  const ly = (0.5 - slice.pivotY) * slice.h * sy;
  const rcx = lx * Math.cos(rad) - ly * Math.sin(rad);
  const rcy = lx * Math.sin(rad) + ly * Math.cos(rad);
  const px = tw / 2 - rcx * fit;
  const py = th / 2 - rcy * fit;

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(rad);
  ctx.scale(sx * fit, sy * fit);
  ctx.drawImage(
    sheetCanvas,
    slice.x,
    slice.y,
    slice.w,
    slice.h,
    -slice.w * slice.pivotX,
    -slice.h * slice.pivotY,
    slice.w,
    slice.h,
  );
  ctx.restore();

  ctx.beginPath();
  ctx.arc(px, py, 3, 0, Math.PI * 2);
  ctx.fillStyle = '#f59e0b';
  ctx.fill();
}

export function drawTag(ctx: CanvasRenderingContext2D, txt: string, x: number, y: number, bg: string): void {
  ctx.save();
  ctx.font = 'bold 11px "JetBrains Mono", ui-monospace, monospace';
  const w = ctx.measureText(txt).width + 10;
  ctx.fillStyle = bg;
  drawRoundRect(ctx, x - w / 2, y - 9, w, 18, 5);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(txt, x, y);
  ctx.restore();
}

export interface DrawCharacterOpts {
  sheetCanvas: HTMLCanvasElement;
  slices: SpriteSlice[];
  poseOverride?: Record<string, PoseOverride> | null;
  showBones?: boolean;
  showGizmo?: boolean;
  isGhost?: boolean;
  selectedIds?: string[];
  primaryId?: string | null;
  activeTool?: ViewportTool;
  ikLock?: boolean;
  ikChainLen?: number;
  chainParentId?: string | null;
  parentSourceId?: string | null;
  parentHoverId?: string | null;
  hoverHandle?: string | null;
  dragHandle?: string | null;
  dragIkMode?: boolean;
  dragTargetX?: number;
  dragTargetY?: number;
  dragAccumDeg?: number;
  drawGizmoFlag?: boolean;
  anim?: AnimationClip | null;
  time?: number;
  easing?: EasingMode;
  vfxTextures?: Record<string, VfxTextureAsset>;
}

let onionOffscreen: HTMLCanvasElement | null = null;
let tintOffscreen: HTMLCanvasElement | null = null;

/**
 * Renders a pose silhouette tinted cleanly in red (previous) or blue (next)
 * using an offscreen canvas with source-atop compositing so custom PNG sprites
 * and built-in vector parts share identical crisp onion-skin tinting.
 */
export function drawTintedGhost(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number,
  bones: Bone[],
  rootX: number,
  rootY: number,
  scaleFactor: number,
  opts: Omit<DrawCharacterOpts, 'isGhost' | 'showBones' | 'drawGizmoFlag'>,
  tintColor: string,
  alpha: number,
): void {
  const pw = Math.max(1, Math.round(width * dpr));
  const ph = Math.max(1, Math.round(height * dpr));
  if (!onionOffscreen) onionOffscreen = document.createElement('canvas');
  if (onionOffscreen.width !== pw || onionOffscreen.height !== ph) {
    onionOffscreen.width = pw;
    onionOffscreen.height = ph;
  }
  const octx = onionOffscreen.getContext('2d');
  if (!octx) return;

  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  octx.globalCompositeOperation = 'source-over';
  octx.globalAlpha = 1;
  octx.clearRect(0, 0, width, height);

  drawCharacter(octx, bones, rootX, rootY, scaleFactor, {
    ...opts,
    isGhost: false,
    showBones: false,
    drawGizmoFlag: false,
    anim: null,
  });

  octx.globalCompositeOperation = 'source-atop';
  octx.fillStyle = tintColor;
  octx.globalAlpha = 0.78;
  octx.fillRect(0, 0, width, height);
  octx.globalCompositeOperation = 'source-over';
  octx.globalAlpha = 1;

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0.04, 0.8);
  ctx.drawImage(onionOffscreen, 0, 0, width, height);
  ctx.restore();
}

export function drawCharacter(
  ctx: CanvasRenderingContext2D,
  bones: Bone[],
  rootX: number,
  rootY: number,
  scaleFactor: number,
  opts: DrawCharacterOpts,
): Record<string, WorldTransform> {
  const {
    sheetCanvas,
    slices,
    poseOverride = null,
    showBones = false,
    showGizmo = true,
    isGhost = false,
    selectedIds = [],
    primaryId = null,
    activeTool = 'transform',
    ikLock = true,
    ikChainLen = 2,
    chainParentId = null,
    parentSourceId = null,
    parentHoverId = null,
    hoverHandle = null,
    dragHandle = null,
    dragIkMode = false,
    dragTargetX = 0,
    dragTargetY = 0,
    dragAccumDeg = 0,
    drawGizmoFlag = false,
    anim = null,
    time = 0,
    easing = 'easeInOut',
    vfxTextures,
  } = opts;

  const texCtx = { vfxTextures, sheetCanvas, slices };
  const world = computeWorldTransforms(bones, rootX, rootY, scaleFactor, poseOverride);
  const sMap: Record<string, SpriteSlice> = {};
  for (const s of slices) sMap[s.id] = s;
  const selSet = new Set(selectedIds);
  const primaryColor = getThemeColor('--primary', '#478cbf');
  const boneLineColor = getThemeColor('--foreground', '#e2e7f0');

  // Layer order: driven purely by Sprite Order (z) — higher value renders on top.
  const sorted = bones
    .map((bone, idx) => ({ bone, idx, z: Math.round(poseOverride?.[bone.id]?.z ?? bone.z ?? 0) }))
    .sort((a, b) => a.z - b.z || a.idx - b.idx)
    .map((entry) => entry.bone);

  // Draw motion trail ribbons behind sprites when animation context is available.
  if (!isGhost && anim) {
    for (const b of sorted) {
      if (!b.visible || !b.vfx?.trail?.enabled) continue;
      const op = clamp(poseOverride?.[b.id]?.opacity ?? b.opacity ?? 1, 0, 1);
      if (op <= 0.01) continue;
      drawBoneTrail(ctx, bones, anim, time, easing, b, b.vfx.trail, rootX, rootY, scaleFactor, op, texCtx);
    }
  }

  for (const b of sorted) {
    if (!b.visible || !world[b.id]) continue;
    const t = world[b.id];
    const po = poseOverride?.[b.id];
    const op = isGhost ? 0.25 : clamp(po?.opacity ?? b.opacity ?? 1, 0, 1);
    const activeSpriteId = po ? po.spriteId : b.spriteId;
    const tintStr = !isGhost && b.tint ? clamp(po?.tintStrength ?? b.tintStrength ?? 0, 0, 1) : 0;

    if (op > 0.005) {
      const renderPart = (targetCtx: CanvasRenderingContext2D) => {
        if (activeSpriteId && sMap[activeSpriteId]) {
          const s = sMap[activeSpriteId];
          if (s.rotation) targetCtx.rotate((s.rotation * Math.PI) / 180);
          if (s.scaleX !== 1 || s.scaleY !== 1) targetCtx.scale(s.scaleX, s.scaleY);
          targetCtx.drawImage(sheetCanvas, s.x, s.y, s.w, s.h, -s.w * s.pivotX, -s.h * s.pivotY, s.w, s.h);
        } else if (b.builtinPart && !po?.spriteId) {
          drawBuiltinPart(targetCtx, b.builtinPart, isGhost, primaryColor);
        }
      };

      const hasArt = !!((activeSpriteId && sMap[activeSpriteId]) || (b.builtinPart && !po?.spriteId));
      if (hasArt) {
        ctx.save();
        if (!isGhost) ctx.globalCompositeOperation = blendModeToCanvasOp(b.blendMode);
        ctx.globalAlpha = op;
        if (tintStr > 0.01 && b.tint) {
          // Composite bone silhouette onto reusable scratch canvas so tint/hit-flash never bleeds.
          const pad = 220;
          if (!tintOffscreen) tintOffscreen = document.createElement('canvas');
          if (tintOffscreen.width !== pad || tintOffscreen.height !== pad) {
            tintOffscreen.width = pad;
            tintOffscreen.height = pad;
          }
          const tctx = tintOffscreen.getContext('2d')!;
          tctx.setTransform(1, 0, 0, 1, 0, 0);
          tctx.globalCompositeOperation = 'source-over';
          tctx.globalAlpha = 1;
          tctx.clearRect(0, 0, pad, pad);
          tctx.save();
          tctx.translate(pad / 2, pad / 2);
          tctx.rotate(t.angle);
          tctx.scale(t.sx, t.sy);
          renderPart(tctx);
          tctx.restore();
          tctx.globalCompositeOperation = 'source-atop';
          tctx.fillStyle = b.tint;
          tctx.globalAlpha = tintStr;
          tctx.fillRect(0, 0, pad, pad);
          tctx.globalCompositeOperation = 'source-over';
          tctx.globalAlpha = 1;
          ctx.drawImage(tintOffscreen, t.x - pad / 2, t.y - pad / 2);
        } else {
          ctx.translate(t.x, t.y);
          ctx.rotate(t.angle);
          ctx.scale(t.sx, t.sy);
          renderPart(ctx);
        }
        ctx.restore();
      }
    }

    // Draw deterministic VFX particles and expanding shockwave rings anchored to this bone.
    if (!isGhost && op > 0.005) {
      if (b.vfx?.ring?.enabled) drawBoneRing(ctx, t, time, b.vfx.ring, scaleFactor, op, texCtx);
      if (b.vfx?.particles?.enabled) drawBoneParticles(ctx, t, time, b.vfx.particles, scaleFactor, op, texCtx);
    }
  }

  if (showBones && !isGhost) {
    for (const b of bones) {
      const t = world[b.id];
      if (!t) continue;
      const isSel = selSet.has(b.id);
      const isPrimary = b.id === primaryId;
      const isChain = b.id === chainParentId && activeTool === 'addbone';
      const isParSrc = b.id === parentSourceId && activeTool === 'parent';
      const isParHov = b.id === parentHoverId && activeTool === 'parent';
      const parInvalid = isParHov && !!parentSourceId && isDescendant(bones, b.id, parentSourceId);

      if (b.parent && world[b.parent]) {
        const pt = world[b.parent];
        ctx.beginPath();
        ctx.setLineDash([3, 3]);
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(t.x, t.y);
        ctx.strokeStyle = isSel ? primaryColor : 'rgba(148,163,184,0.65)';
        ctx.lineWidth = isSel ? 1.8 : 1.1;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (b.length > 0) {
        const tip = getBoneTip(b, t);
        const dx = tip.x - t.x;
        const dy = tip.y - t.y;
        const d = Math.hypot(dx, dy) || 1;
        const nx = -dy / d;
        const ny = dx / d;
        const mx = t.x + dx * 0.26;
        const my = t.y + dy * 0.26;
        const w = Math.max(5, Math.min(9, d * 0.17));
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.lineTo(mx + nx * w, my + ny * w);
        ctx.lineTo(tip.x, tip.y);
        ctx.lineTo(mx - nx * w, my - ny * w);
        ctx.closePath();
        ctx.fillStyle = isParHov
          ? parInvalid ? 'rgba(239,68,68,0.34)' : 'rgba(34,197,94,0.36)'
          : isParSrc ? 'rgba(245,158,11,0.36)'
          : isChain ? 'rgba(34,197,94,0.34)'
          : isSel ? 'rgba(59,130,246,0.36)'
          : 'rgba(148,163,184,0.18)';
        ctx.fill();
        ctx.strokeStyle = isParHov
          ? parInvalid ? '#ef4444' : '#22c55e'
          : isParSrc ? '#f59e0b'
          : isChain ? '#22c55e'
          : isSel ? primaryColor
          : boneLineColor;
        ctx.lineWidth = isSel || isChain || isParSrc || isParHov ? 2.2 : 1.2;
        ctx.stroke();
      }

      if (isParSrc || isParHov) {
        ctx.beginPath();
        ctx.arc(t.x, t.y, 12, 0, Math.PI * 2);
        ctx.strokeStyle = parInvalid ? '#ef4444' : isParHov ? '#22c55e' : '#f59e0b';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(t.x, t.y, isPrimary || isChain || isParSrc || isParHov ? 6.5 : isSel ? 5.5 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = isParHov
        ? parInvalid ? '#ef4444' : '#22c55e'
        : isParSrc ? '#f59e0b'
        : isChain ? '#22c55e'
        : isPrimary ? ROT_COLOR
        : isSel ? '#60a5fa'
        : '#fff';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Cyan bone length resize handle on single selected bone
      if (isPrimary && selSet.size === 1 && activeTool !== 'addbone' && activeTool !== 'parent' && b.length > 0 && b.visible) {
        const tip = getBoneTip(b, t);
        const activeLen = hoverHandle === 'boneLen' || dragHandle === 'boneLen';
        const hs = activeLen ? 7 : 5.5;
        ctx.save();
        ctx.translate(tip.x, tip.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = activeLen ? '#fff' : '#06b6d4';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.6;
        ctx.fillRect(-hs, -hs, hs * 2, hs * 2);
        ctx.strokeRect(-hs, -hs, hs * 2, hs * 2);
        ctx.restore();
        if (activeLen) drawTag(ctx, `${Math.round(b.length)}px`, tip.x, tip.y - 18, '#0891b2');
      }
    }
  }

  if (drawGizmoFlag && !isGhost && showGizmo && activeTool !== 'addbone' && activeTool !== 'parent') {
    const anchor = getSelectionAnchor(bones, selectedIds, primaryId, world);
    if (anchor) {
      const b = anchor.bone;
      const isMulti = anchor.isMulti;
      const g = getGizmoGeom(b, anchor, isMulti);
      const ah = dragHandle || hoverHandle;
      const useIK = !isMulti && ikLock && !!b.parent && !!world[b.parent];
      ctx.save();

      if (activeTool === 'transform') {
        if (useIK && b.parent) {
          const chain = getIKChain(bones, b.id, ikChainLen).filter((cb) => !!world[cb.id]);
          const rootB = chain[0];
          const rootW = rootB ? world[rootB.id] : undefined;
          let reach = 0;
          for (let i = 0; i < chain.length - 1; i++) {
            const p1 = world[chain[i].id];
            const p2 = world[chain[i + 1].id];
            reach += Math.hypot(p2.x - p1.x, p2.y - p1.y);
          }
          if (rootW && reach > 1) {
            ctx.beginPath();
            ctx.arc(rootW.x, rootW.y, reach, 0, Math.PI * 2);
            ctx.setLineDash([5, 5]);
            ctx.strokeStyle = 'rgba(71, 140, 191, 0.34)';
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.setLineDash([]);
          }
          ctx.beginPath();
          chain.forEach((cb, i) => {
            const cw = world[cb.id];
            if (i === 0) ctx.moveTo(cw.x, cw.y);
            else ctx.lineTo(cw.x, cw.y);
          });
          ctx.strokeStyle = 'rgba(86, 155, 208, 0.9)';
          ctx.lineWidth = 2.4;
          ctx.stroke();
          chain.forEach((cb, i) => {
            if (i === chain.length - 1) return;
            const cw = world[cb.id];
            ctx.beginPath();
            ctx.arc(cw.x, cw.y, i === 0 ? 10 : 7, 0, Math.PI * 2);
            ctx.strokeStyle = i === 0 ? '#569bd0' : 'rgba(86, 155, 208, 0.85)';
            ctx.lineWidth = i === 0 ? 2.4 : 1.8;
            ctx.stroke();
          });
          if (dragIkMode && rootW) {
            ctx.beginPath();
            ctx.setLineDash([3, 3]);
            ctx.moveTo(rootW.x, rootW.y);
            ctx.lineTo(dragTargetX, dragTargetY);
            ctx.strokeStyle = 'rgba(216, 155, 60, 0.78)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.setLineDash([]);
            drawTag(
              ctx,
              `IK Chain: ${rootB.name} → ${b.name} (${chain.length})`,
              rootW.x,
              rootW.y - 24,
              '#2f6690',
            );
          }
        } else if (isMulti) {
          drawTag(ctx, `${selSet.size} bones`, g.ox, g.oy - 82, '#478cbf');
        }
        ctx.beginPath(); ctx.moveTo(g.ox, g.oy); ctx.lineTo(g.txEnd.x, g.txEnd.y); ctx.strokeStyle = AXIS_X; ctx.lineWidth = ah === 'tx' || ah === 'txy' ? 4 : 2.8; ctx.stroke();
        drawTag(ctx, 'X', g.txEnd.x + 15, g.txEnd.y, AXIS_X);
        ctx.beginPath(); ctx.moveTo(g.ox, g.oy); ctx.lineTo(g.tyEnd.x, g.tyEnd.y); ctx.strokeStyle = AXIS_Y; ctx.lineWidth = ah === 'ty' || ah === 'txy' ? 4 : 2.8; ctx.stroke();
        drawTag(ctx, 'Y', g.tyEnd.x, g.tyEnd.y - 15, AXIS_Y);
        ctx.fillStyle = ah === 'txy' ? 'rgba(245,158,11,0.85)' : 'rgba(245,158,11,0.45)';
        ctx.strokeStyle = ROT_COLOR;
        ctx.lineWidth = 2;
        ctx.fillRect(g.ox - 8, g.oy - 8, 16, 16);
        ctx.strokeRect(g.ox - 8, g.oy - 8, 16, 16);
      } else if (activeTool === 'scale') {
        if (isMulti) drawTag(ctx, `Scale ${selSet.size}`, g.ox, g.oy - 72, '#2563eb');
        ctx.beginPath();
        ctx.moveTo(g.ox, g.oy);
        ctx.lineTo(g.ox + g.ux.x * 34, g.oy + g.ux.y * 34);
        ctx.lineTo(g.ox + g.uz.x * 42, g.oy + g.uz.y * 42);
        ctx.lineTo(g.ox + g.uy.x * 34, g.oy + g.uy.y * 34);
        ctx.closePath();
        ctx.fillStyle = ah === 'sz' ? 'rgba(59,130,246,0.34)' : 'rgba(59,130,246,0.14)';
        ctx.fill();
        const axes: Array<[{ x: number; y: number }, string, string, boolean]> = [
          [g.sxEnd, AXIS_X, 'X', ah === 'sx' || ah === 'sz'],
          [g.syEnd, AXIS_Y, 'Y', ah === 'sy' || ah === 'sz'],
          [g.szEnd, AXIS_Z, 'Z(XY)', ah === 'sz'],
        ];
        for (const [end, col, lbl, act] of axes) {
          ctx.beginPath(); ctx.moveTo(g.ox, g.oy); ctx.lineTo(end.x, end.y); ctx.strokeStyle = col; ctx.lineWidth = act ? 3.8 : 2.6; ctx.stroke();
          ctx.fillStyle = col; ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1.2; ctx.fillRect(end.x - 6, end.y - 6, 12, 12); ctx.strokeRect(end.x - 6, end.y - 6, 12, 12);
          drawTag(ctx, lbl, end.x + (lbl === 'Z(XY)' ? 24 : 14), end.y - (lbl === 'Y' ? 14 : 0), col);
        }
      } else if (activeTool === 'rotation') {
        const hr = ah === 'rot';
        ctx.beginPath(); ctx.arc(g.ox, g.oy, g.rotRadius, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(15,23,42,0.5)'; ctx.lineWidth = hr ? 7 : 5; ctx.stroke();
        ctx.beginPath(); ctx.arc(g.ox, g.oy, g.rotRadius, 0, Math.PI * 2); ctx.strokeStyle = hr ? '#fbbf24' : ROT_COLOR; ctx.lineWidth = hr ? 4 : 2.6; ctx.stroke();
        ctx.beginPath(); ctx.setLineDash([4, 3]); ctx.moveTo(g.ox, g.oy); ctx.lineTo(g.rotKnob.x, g.rotKnob.y); ctx.strokeStyle = ROT_COLOR; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(g.rotKnob.x, g.rotKnob.y, hr ? 9 : 7, 0, Math.PI * 2); ctx.fillStyle = hr ? '#fff' : ROT_COLOR; ctx.fill(); ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2; ctx.stroke();
        const degLbl = isMulti
          ? `${dragHandle === 'rot' ? (dragAccumDeg >= 0 ? '+' : '') + Math.round(dragAccumDeg) + '° · ' : ''}${selSet.size} bones`
          : `${Math.round(b.rot)}°`;
        drawTag(ctx, degLbl, g.ox, g.oy - g.rotRadius - 14, '#b45309');
      }
      ctx.restore();
    }
  }

  return world;
}

export interface SpriteSheetResult {
  sw: number;
  sh: number;
  cols: number;
  rows: number;
  fw: number;
  fh: number;
  originX: number;
  originY: number;
  activeDur: number;
  jsonPreview: string;
  csvPreview: string;
}

export interface RenderSpriteSheetOpts {
  drawGuides?: boolean;
  cellMode?: 'matchAll' | 'single';
  allAnimations?: Record<string, AnimationClip>;
  vfxTextures?: Record<string, VfxTextureAsset>;
}

const BUILTIN_PART_BOUNDS: Record<BuiltinPartKey, [number, number, number, number]> = {
  pelvis: [-21, -11, 21, 13],
  torso: [-25, -55, 25, 3],
  head: [-22, -63, 22, 7],
  upper_arm_l: [-10, -7, 10, 39],
  upper_arm_r: [-10, -7, 10, 39],
  forearm_l: [-9, -6, 9, 43],
  forearm_r: [-9, -6, 9, 43],
  thigh_l: [-11, -7, 11, 45],
  thigh_r: [-11, -7, 11, 45],
  shin_l: [-10, -6, 18, 50],
  shin_r: [-10, -6, 18, 50],
};

export function computeCharacterBounds(
  bones: Bone[],
  slices: SpriteSlice[],
  poseOverride: Record<string, PoseOverride>,
): { minX: number; minY: number; maxX: number; maxY: number } {
  const world = computeWorldTransforms(bones, 0, 0, 1.0, poseOverride);
  const sMap: Record<string, SpriteSlice> = {};
  for (const s of slices) sMap[s.id] = s;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includeRect = (
    t: WorldTransform,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    extraRotRad = 0,
    extraSX = 1,
    extraSY = 1,
  ) => {
    const cosB = Math.cos(t.angle);
    const sinB = Math.sin(t.angle);
    const cosS = Math.cos(extraRotRad);
    const sinS = Math.sin(extraRotRad);
    const corners: Array<[number, number]> = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ];
    for (const [cx, cy] of corners) {
      const lx = cx * extraSX;
      const ly = cy * extraSY;
      const rx = lx * cosS - ly * sinS;
      const ry = lx * sinS + ly * cosS;
      const bx = rx * t.sx;
      const by = ry * t.sy;
      const wx = t.x + bx * cosB - by * sinB;
      const wy = t.y + bx * sinB + by * cosB;
      if (wx < minX) minX = wx;
      if (wy < minY) minY = wy;
      if (wx > maxX) maxX = wx;
      if (wy > maxY) maxY = wy;
    }
  };

  for (const b of bones) {
    if (!b.visible) continue;
    const t = world[b.id];
    if (!t) continue;
    const activeSpriteId = poseOverride[b.id]?.spriteId ?? b.spriteId;
    if (activeSpriteId && sMap[activeSpriteId]) {
      const s = sMap[activeSpriteId];
      const x0 = -s.w * s.pivotX;
      const y0 = -s.h * s.pivotY;
      includeRect(
        t,
        x0,
        y0,
        x0 + s.w,
        y0 + s.h,
        ((s.rotation || 0) * Math.PI) / 180,
        s.scaleX ?? 1,
        s.scaleY ?? 1,
      );
    } else if (b.builtinPart && !poseOverride[b.id]?.spriteId) {
      const [x0, y0, x1, y1] = BUILTIN_PART_BOUNDS[b.builtinPart];
      includeRect(t, x0, y0, x1, y1);
    }

    if (b.vfx?.ring?.enabled) {
      const r = b.vfx.ring.radiusEnd + b.vfx.ring.thickness;
      if (t.x - r < minX) minX = t.x - r;
      if (t.y - r < minY) minY = t.y - r;
      if (t.x + r > maxX) maxX = t.x + r;
      if (t.y + r > maxY) maxY = t.y + r;
    }
    if (b.vfx?.particles?.enabled) {
      const p = b.vfx.particles;
      const spread = p.speed * p.lifetime * 0.65 + Math.max(p.sizeStart, p.sizeEnd);
      const gravY = 0.5 * p.gravity * p.lifetime * p.lifetime;
      if (t.x - spread < minX) minX = t.x - spread;
      if (t.x + spread > maxX) maxX = t.x + spread;
      if (t.y - spread + Math.min(0, gravY) < minY) minY = t.y - spread + Math.min(0, gravY);
      if (t.y + spread + Math.max(0, gravY) > maxY) maxY = t.y + spread + Math.max(0, gravY);
    }
    if (b.vfx?.trail?.enabled) {
      const pad = b.vfx.trail.width + 24;
      if (t.x - pad < minX) minX = t.x - pad;
      if (t.y - pad < minY) minY = t.y - pad;
      if (t.x + pad > maxX) maxX = t.x + pad;
      if (t.y + pad > maxY) maxY = t.y + pad;
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: -50, minY: -50, maxX: 50, maxY: 50 };
  }
  return { minX, minY, maxX, maxY };
}

export function renderSpriteSheetToCanvas(
  canvas: HTMLCanvasElement,
  bones: Bone[],
  sheetCanvas: HTMLCanvasElement,
  slices: SpriteSlice[],
  animId: string,
  anim: AnimationClip,
  framesInput: number,
  layout: 'grid' | 'strip',
  easing: EasingMode,
  opts: RenderSpriteSheetOpts = {},
): SpriteSheetResult {
  const drawGuides = opts.drawGuides ?? false;
  const cellMode = opts.cellMode ?? 'matchAll';
  const activeDur = getPlayEnd(anim);
  const frames = clamp(Math.round(framesInput || 8), 1, 30);
  const poses: Array<{ t: number; pose: Record<string, PoseOverride> }> = [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includeBounds = (bb: { minX: number; minY: number; maxX: number; maxY: number }) => {
    if (bb.minX < minX) minX = bb.minX;
    if (bb.minY < minY) minY = bb.minY;
    if (bb.maxX > maxX) maxX = bb.maxX;
    if (bb.maxY > maxY) maxY = bb.maxY;
  };

  for (let i = 0; i < frames; i++) {
    const t = frames === 1 ? 0 : (activeDur * i) / frames;
    const pose = computePoseForTime(bones, anim, t, easing);
    poses.push({ t, pose });
    includeBounds(computeCharacterBounds(bones, slices, pose));
  }

  // Match-all-animations mode computes one union cell at exact 1:1 scale so wide attacks
  // never shrink relative to idle and root origin (0,0) stays locked in the same pixel spot.
  if (cellMode === 'matchAll' && opts.allAnimations) {
    const sampleSteps = Math.max(frames, 12);
    for (const [id, clip] of Object.entries(opts.allAnimations)) {
      if (id === animId) continue;
      const clipEnd = getPlayEnd(clip);
      for (let i = 0; i < sampleSteps; i++) {
        const t = (clipEnd * i) / sampleSteps;
        includeBounds(computeCharacterBounds(bones, slices, computePoseForTime(bones, clip, t, easing)));
      }
      includeBounds(computeCharacterBounds(bones, slices, computePoseForTime(bones, clip, clipEnd, easing)));
    }
  }

  const safety = 4; // 4px margin around bounds so edge strokes are never clipped
  const originX = Math.ceil(safety - minX);
  const originY = Math.ceil(safety - minY);
  const fw = Math.max(16, Math.ceil(maxX - minX + safety * 2));
  const fh = Math.max(16, Math.ceil(maxY - minY + safety * 2));

  const cols = layout === 'strip' ? frames : Math.min(4, frames);
  const rows = Math.ceil(frames / cols);
  const sw = cols * fw;
  const sh = rows * fh;

  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, sw, sh);

  const metaFrames: Array<{ name: string; x: number; y: number; w: number; h: number; t: number }> = [];
  for (let i = 0; i < frames; i++) {
    const ox = (i % cols) * fw;
    const oy = Math.floor(i / cols) * fh;
    const { t, pose } = poses[i];

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, fw, fh);
    ctx.clip();
    drawCharacter(ctx, bones, ox + originX, oy + originY, 1.0, {
      sheetCanvas,
      slices,
      poseOverride: pose,
      showBones: false,
      drawGizmoFlag: false,
      anim,
      time: t,
      easing,
      vfxTextures: opts.vfxTextures,
    });
    ctx.restore();

    if (drawGuides) {
      ctx.strokeStyle = 'rgba(141,150,169,0.35)';
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(ox + 0.5, oy + 0.5, fw - 1, fh - 1);
      ctx.setLineDash([]);
      ctx.fillStyle = getThemeColor('--muted-foreground', '#8d96a9');
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.fillText(`#${i}`, ox + 6, oy + 14);
    }

    metaFrames.push({
      name: `${animId}_${String(i).padStart(2, '0')}`,
      x: ox,
      y: oy,
      w: fw,
      h: fh,
      t: Number(t.toFixed(2)),
    });
  }

  const jsonPreview = JSON.stringify(
    {
      image: `spritesheet_${animId}.png`,
      scale: 1,
      cellMode,
      size: { w: sw, h: sh },
      frameSize: { w: fw, h: fh },
      origin: { x: originX, y: originY },
      activeRangeSec: [0, Number(activeDur.toFixed(2))],
      fps: Math.max(1, Math.round(frames / Math.max(0.01, activeDur))),
      frames: metaFrames,
    },
    null,
    2,
  );

  const csvRows = [
    'time_sec,bone_id,rotation_deg',
    ...Object.entries(anim.tracks).flatMap(([bid, ks]) =>
      ks.filter((k) => k.t <= activeDur + 0.001).map((k) => `${k.t.toFixed(2)},${bid},${k.v}`),
    ),
  ];

  return {
    sw,
    sh,
    cols,
    rows,
    fw,
    fh,
    originX,
    originY,
    activeDur,
    jsonPreview,
    csvPreview: csvRows.join('\n'),
  };
}
