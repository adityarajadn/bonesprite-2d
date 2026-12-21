import type {
  AnimationClip,
  Bone,
  EasingMode,
  PoseOverride,
  SpriteSlice,
  ViewportTool,
  WorldTransform,
} from '../types/editor';
import { drawBuiltinPart, drawRoundRect } from './demoArt';
import {
  buildBoneMap,
  computeWorldTransforms,
  getBoneTip,
  getGizmoGeom,
  getOrderedBones,
  getSelectionAnchor,
  isDescendant,
} from './hierarchy';
import { clamp, computePoseForTime, distToSeg, getPlayEnd } from './math';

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
  } = opts;

  const world = computeWorldTransforms(bones, rootX, rootY, scaleFactor, poseOverride);
  const sMap: Record<string, SpriteSlice> = {};
  for (const s of slices) sMap[s.id] = s;
  const selSet = new Set(selectedIds);
  const primaryColor = getThemeColor('--primary', '#3b82f6');
  const boneLineColor = getThemeColor('--foreground', '#f1f5f9');

  // Layer order: top row in Rig Hierarchy = drawn LAST (frontmost). Fine Z-Offset nudges explicitly.
  const orderedList = getOrderedBones(bones);
  const nOrd = orderedList.length;
  const rankMap: Record<string, number> = {};
  orderedList.forEach((it, idx) => {
    rankMap[it.bone.id] = nOrd - 1 - idx;
  });

  const sorted = [...bones].sort(
    (a, b) => ((a.z || 0) * 1000 + (rankMap[a.id] ?? 0)) - ((b.z || 0) * 1000 + (rankMap[b.id] ?? 0)),
  );

  for (const b of sorted) {
    if (!b.visible || !world[b.id]) continue;
    const t = world[b.id];
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.angle);
    ctx.scale(t.sx, t.sy);
    if (b.spriteId && sMap[b.spriteId]) {
      const s = sMap[b.spriteId];
      if (isGhost) ctx.globalAlpha = 0.25;
      ctx.drawImage(sheetCanvas, s.x, s.y, s.w, s.h, -s.w * s.pivotX, -s.h * s.pivotY, s.w, s.h);
    } else if (b.builtinPart) {
      drawBuiltinPart(ctx, b.builtinPart, isGhost, primaryColor);
    }
    ctx.restore();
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
      const bMap = buildBoneMap(bones);
      const useIK = !isMulti && ikLock && !!b.parent && !!world[b.parent];
      ctx.save();

      if (activeTool === 'transform') {
        if (useIK && b.parent) {
          const par = bMap[b.parent];
          const pw = world[b.parent];
          const len = Math.hypot(b.x * pw.sx, b.y * pw.sy);
          ctx.beginPath();
          ctx.arc(pw.x, pw.y, len, 0, Math.PI * 2);
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = 'rgba(59,130,246,0.72)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(pw.x, pw.y);
          ctx.lineTo(g.ox, g.oy);
          ctx.strokeStyle = 'rgba(59,130,246,0.85)';
          ctx.lineWidth = 2.4;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(pw.x, pw.y, 9, 0, Math.PI * 2);
          ctx.strokeStyle = '#3b82f6';
          ctx.lineWidth = 2;
          ctx.stroke();
          if (dragIkMode) {
            ctx.beginPath();
            ctx.setLineDash([3, 3]);
            ctx.moveTo(pw.x, pw.y);
            ctx.lineTo(dragTargetX, dragTargetY);
            ctx.strokeStyle = 'rgba(245,158,11,0.85)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.setLineDash([]);
          }
          drawTag(ctx, `IK: ${par.name} (${Math.round(par.rot)}° · R=${Math.round(len / pw.vpScale)})`, pw.x, pw.y - len - 14, '#1d4ed8');
        } else if (isMulti) {
          drawTag(ctx, `${selSet.size} bones`, g.ox, g.oy - 82, '#2563eb');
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
  activeDur: number;
  jsonPreview: string;
  csvPreview: string;
}

export function renderSpriteSheetToCanvas(
  canvas: HTMLCanvasElement,
  bones: Bone[],
  sheetCanvas: HTMLCanvasElement,
  slices: SpriteSlice[],
  animId: string,
  anim: AnimationClip,
  framesInput: number,
  padInput: number,
  layout: 'grid' | 'strip',
  easing: EasingMode,
): SpriteSheetResult {
  const activeDur = getPlayEnd(anim);
  const frames = clamp(framesInput || 8, 2, 24);
  const pad = clamp(padInput || 0, 0, 24);
  const fw = 148;
  const fh = 186;
  const cols = layout === 'strip' ? frames : Math.min(4, frames);
  const rows = Math.ceil(frames / cols);
  const sw = cols * fw + (cols + 1) * pad;
  const sh = rows * fh + (rows + 1) * pad;

  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, sw, sh);

  const metaFrames: Array<{ name: string; x: number; y: number; w: number; h: number; t: number }> = [];
  for (let i = 0; i < frames; i++) {
    const ox = pad + (i % cols) * (fw + pad);
    const oy = pad + Math.floor(i / cols) * (fh + pad);
    const t = (activeDur * i) / frames;
    ctx.strokeStyle = 'rgba(100,116,139,0.45)';
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(ox, oy, fw, fh);
    ctx.setLineDash([]);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, fw, fh);
    ctx.clip();
    drawCharacter(ctx, bones, ox + fw / 2, oy + fh * 0.59, 0.72, {
      sheetCanvas,
      slices,
      poseOverride: computePoseForTime(bones, anim, t, easing),
      showBones: false,
      drawGizmoFlag: false,
    });
    ctx.restore();
    ctx.fillStyle = getThemeColor('--muted-foreground', '#64748b');
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillText(`#${i}`, ox + 6, oy + 14);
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
      size: { w: sw, h: sh },
      activeRangeSec: [0, Number(activeDur.toFixed(2))],
      fps: Math.max(1, Math.round(frames / activeDur)),
      frames: metaFrames.slice(0, 4),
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
    activeDur,
    jsonPreview,
    csvPreview: csvRows.join('\n'),
  };
}
