import { useEffect, useRef, useState } from 'react';
import {
  buildBoneMap,
  getBoneTip,
  getGizmoGeom,
  getIKChain,
  getSelectionAnchor,
  getTopSelectedBones,
  isDescendant,
  solveChainIK,
} from '../engine/hierarchy';
import { clamp, computePoseForTime, getPlayEnd, normalizeDeg, snapAngle, snapOrthogonal } from '../engine/math';
import {
  drawCharacter,
  drawTag,
  drawTintedGhost,
  getThemeColor,
  hitTestBone,
  hitTestBoneTip,
  hitTestGizmo,
} from '../engine/renderer';
import { runtimeRefs } from '../engine/runtimeRefs';
import { useEditorStore } from '../store/useEditorStore';
import { VfxPresetPopover } from './VfxPresetPopover';
import type { Bone, HistorySnapshot, ViewportTool, WorldTransform } from '../types/editor';

interface DragItem {
  boneId: string;
  startX: number;
  startY: number;
  startRot: number;
  startSX: number;
  startSY: number;
  parentAngle: number;
  parentSX: number;
  parentSY: number;
}

interface ActiveDrag {
  handle: 'tx' | 'ty' | 'txy' | 'sx' | 'sy' | 'sz' | 'rot' | 'boneLen';
  boneId: string;
  isMulti: boolean;
  ikMode: boolean;
  preSnap: HistorySnapshot;
  startBones: Bone[];
  startWorld: Record<string, WorldTransform>;
  vpScale: number;
  ikChainIds: string[];
  items: DragItem[];
  startPX: number;
  startPY: number;
  startWorldX: number;
  startWorldY: number;
  ox: number;
  oy: number;
  ux: { x: number; y: number };
  uy: { x: number; y: number };
  uz: { x: number; y: number };
  prevPtrAngle: number;
  accumDeg: number;
  targetX: number;
  targetY: number;
  originX: number;
  originY: number;
  worldAngle: number;
  ta: number;
  axisScale: number;
  tipChildren: string[];
}

const TOOLS: Array<{ id: ViewportTool; label: string; title: string }> = [
  { id: 'transform', label: 'Transform', title: 'Transform (1)' },
  { id: 'scale', label: 'Scale', title: 'Scale (2)' },
  { id: 'rotation', label: 'Rotation', title: 'Rotation (3)' },
  { id: 'addbone', label: 'Bone', title: 'Add Bone (4)' },
  { id: 'parent', label: 'Parent', title: 'Parent (5)' },
];

export function Viewport2D() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<ActiveDrag | null>(null);
  const panRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const parentDragRef = useRef(false);
  const marqueeRef = useRef<{ x0: number; y0: number; x1: number; y1: number; additive: boolean } | null>(null);
  const cursorRef = useRef<{ x: number; y: number } | null>(null);
  const hoverHandleRef = useRef<string | null>(null);
  const shiftHeldRef = useRef(false);
  const snapGuideRef = useRef<{ x0: number; y0: number; x1: number; y1: number; label: string; tagX: number; tagY: number } | null>(null);

  const showBones = useEditorStore((s) => s.showBones);
  const showGizmo = useEditorStore((s) => s.showGizmo);
  const showOnion = useEditorStore((s) => s.showOnion);
  const onionPrev = useEditorStore((s) => s.onionPrev);
  const onionNext = useEditorStore((s) => s.onionNext);
  const onionStep = useEditorStore((s) => s.onionStep);
  const ikLock = useEditorStore((s) => s.ikLock);
  const ikChainLen = useEditorStore((s) => s.ikChainLen);
  const ikPullRoot = useEditorStore((s) => s.ikPullRoot);
  const zoom = useEditorStore((s) => s.zoom);
  const activeTool = useEditorStore((s) => s.activeTool);
  const mode = useEditorStore((s) => s.mode);
  const recording = useEditorStore((s) => s.recording);
  const time = useEditorStore((s) => s.time);
  const currentAnimId = useEditorStore((s) => s.currentAnimId);
  const animations = useEditorStore((s) => s.animations);
  const bones = useEditorStore((s) => s.bones);
  const chainParentId = useEditorStore((s) => s.chainParentId);
  const parentSourceId = useEditorStore((s) => s.parentSourceId);

  const toggleFlag = useEditorStore((s) => s.toggleFlag);
  const setOnionSettings = useEditorStore((s) => s.setOnionSettings);
  const setIkSettings = useEditorStore((s) => s.setIkSettings);
  const [onionPopPos, setOnionPopPos] = useState<{ left: number; top: number } | null>(null);
  const [ikPopPos, setIkPopPos] = useState<{ left: number; top: number } | null>(null);
  const onionBtnRef = useRef<HTMLButtonElement>(null);
  const ikBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!onionPopPos) return;
    const close = () => setOnionPopPos(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [onionPopPos]);

  useEffect(() => {
    if (!ikPopPos) return;
    const close = () => setIkPopPos(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [ikPopPos]);
  const resetView = useEditorStore((s) => s.resetView);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setChainParentId = useEditorStore((s) => s.setChainParentId);
  const setParentSourceId = useEditorStore((s) => s.setParentSourceId);
  const setParentHoverId = useEditorStore((s) => s.setParentHoverId);
  const reparentBonePreserveWorld = useEditorStore((s) => s.reparentBonePreserveWorld);
  const setSingleBone = useEditorStore((s) => s.setSingleBone);

  const bMap = buildBoneMap(bones);
  const anim = animations[currentAnimId];
  const playEnd = anim ? getPlayEnd(anim) : 2.0;

  const drawNow = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const s = useEditorStore.getState();
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(200, Math.round(rect.width));
    const h = Math.max(200, Math.round(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const cx = w / 2 + s.panX;
    const cy = h * 0.59 + s.panY;
    runtimeRefs.lastVP = { cx, cy };

    ctx.strokeStyle = 'rgba(141, 150, 169, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, cy + 92 * s.zoom);
    ctx.lineTo(w, cy + 92 * s.zoom);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.stroke();

    if (!s.bones.length) {
      runtimeRefs.lastWorld = {};
      ctx.fillStyle = getThemeColor('--muted-foreground', '#64748b');
      ctx.font = '13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('+', cx, cy);
      return;
    }

    const curAnim = s.animations[s.currentAnimId];
    if (s.showOnion && s.mode === 'animate' && curAnim) {
      const step = clamp(s.onionStep || 0.1, 0.05, 0.5);
      // Draw farthest frames first so nearer ghost frames stay clearer on top.
      for (let i = s.onionPrev; i >= 1; i--) {
        const gt = s.time - i * step;
        if (gt < -0.001) continue;
        const alpha = 0.12 + 0.30 * (1 - (i - 1) / Math.max(1, s.onionPrev));
        drawTintedGhost(
          ctx,
          w,
          h,
          dpr,
          s.bones,
          cx,
          cy,
          s.zoom,
          {
            sheetCanvas: s.sheetCanvas,
            slices: s.slices,
            poseOverride: computePoseForTime(s.bones, curAnim, Math.max(0, gt), s.easing),
          },
          '#ef4444',
          alpha,
        );
      }
      for (let i = s.onionNext; i >= 1; i--) {
        const gt = s.time + i * step;
        if (gt > curAnim.duration + 0.001) continue;
        const alpha = 0.12 + 0.30 * (1 - (i - 1) / Math.max(1, s.onionNext));
        drawTintedGhost(
          ctx,
          w,
          h,
          dpr,
          s.bones,
          cx,
          cy,
          s.zoom,
          {
            sheetCanvas: s.sheetCanvas,
            slices: s.slices,
            poseOverride: computePoseForTime(s.bones, curAnim, Math.min(curAnim.duration, gt), s.easing),
          },
          '#3b82f6',
          alpha,
        );
      }
    }

    const world = drawCharacter(ctx, s.bones, cx, cy, s.zoom, {
      sheetCanvas: s.sheetCanvas,
      slices: s.slices,
      showBones: s.showBones,
      showGizmo: s.showGizmo,
      selectedIds: s.selectedBoneIds,
      primaryId: s.selectedBoneId,
      activeTool: s.activeTool,
      ikLock: s.ikLock,
      ikChainLen: s.ikChainLen,
      chainParentId: s.chainParentId,
      parentSourceId: s.parentSourceId,
      parentHoverId: s.parentHoverId,
      hoverHandle: hoverHandleRef.current,
      dragHandle: dragRef.current?.handle ?? null,
      dragIkMode: dragRef.current?.ikMode ?? false,
      dragTargetX: dragRef.current?.targetX ?? 0,
      dragTargetY: dragRef.current?.targetY ?? 0,
      dragAccumDeg: dragRef.current?.accumDeg ?? 0,
      drawGizmoFlag: true,
      anim: s.mode === 'animate' ? curAnim : null,
      time: s.time,
      easing: s.easing,
      vfxTextures: s.vfxTextures,
    });
    runtimeRefs.lastWorld = world;

    if (s.activeTool === 'addbone' && s.chainParentId && world[s.chainParentId] && cursorRef.current) {
      const pt = world[s.chainParentId];
      const raw = cursorRef.current;
      const snap = shiftHeldRef.current ? snapOrthogonal(pt.x, pt.y, raw.x, raw.y) : null;
      const tx = snap ? snap.x : raw.x;
      const ty = snap ? snap.y : raw.y;
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([5, 4]);
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(tx, ty);
      ctx.strokeStyle = snap ? '#06b6d4' : '#22c55e';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.setLineDash([]);
      if (snap) {
        ctx.beginPath();
        ctx.arc(tx, ty, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#06b6d4';
        ctx.fill();
        const deg = Math.round((Math.atan2(ty - pt.y, tx - pt.x) * 180) / Math.PI);
        drawTag(ctx, `${snap.axis} ${deg}°`, tx, ty - 18, '#0891b2');
      }
      ctx.restore();
    }

    if (snapGuideRef.current) {
      const sg = snapGuideRef.current;
      ctx.save();
      if (sg.x0 !== sg.x1 || sg.y0 !== sg.y1) {
        ctx.beginPath();
        ctx.setLineDash([4, 3]);
        ctx.moveTo(sg.x0, sg.y0);
        ctx.lineTo(sg.x1, sg.y1);
        ctx.strokeStyle = '#06b6d4';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      drawTag(ctx, sg.label, sg.tagX, sg.tagY, '#0891b2');
      ctx.restore();
    }

    if (s.activeTool === 'parent' && s.parentSourceId && world[s.parentSourceId]) {
      const sp = world[s.parentSourceId];
      const map = buildBoneMap(s.bones);
      const hovB = s.parentHoverId ? map[s.parentHoverId] : null;
      const hp = hovB ? world[hovB.id] : null;
      const targetPt = hp || cursorRef.current;
      if (targetPt) {
        const invalid = !!hovB && isDescendant(s.bones, hovB.id, s.parentSourceId);
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([6, 4]);
        ctx.moveTo(sp.x, sp.y);
        ctx.lineTo(targetPt.x, targetPt.y);
        ctx.strokeStyle = invalid ? '#ef4444' : hp ? '#22c55e' : '#f59e0b';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.restore();
        if (hp && hovB) {
          drawTag(ctx, invalid ? 'Invalid' : `→ ${hovB.name}`, hp.x, hp.y - 22, invalid ? '#b91c1c' : '#15803d');
        }
      }
    }

    if (marqueeRef.current) {
      const m = marqueeRef.current;
      const rx = Math.min(m.x0, m.x1);
      const ry = Math.min(m.y0, m.y1);
      ctx.save();
      ctx.fillStyle = 'rgba(59,130,246,0.16)';
      ctx.fillRect(rx, ry, Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
      ctx.strokeStyle = getThemeColor('--primary', '#3b82f6');
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(rx, ry, Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
      ctx.restore();
    }
  };

  const applyActiveDrag = (d: ActiveDrag, px: number, py: number, useShift: boolean) => {
    const s = useEditorStore.getState();
    if (d.handle === 'boneLen') {
      snapGuideRef.current = null;
      let tipAngle = d.ta;
      let rawLen: number;
      if (useShift) {
        tipAngle = Math.atan2(py - d.originY, px - d.originX) - d.worldAngle;
        rawLen = Math.hypot(px - d.originX, py - d.originY) / Math.max(0.05, d.axisScale);
      } else {
        const dirX = Math.cos(d.worldAngle + d.ta);
        const dirY = Math.sin(d.worldAngle + d.ta);
        rawLen = ((px - d.originX) * dirX + (py - d.originY) * dirY) / Math.max(0.05, d.axisScale);
      }
      const newLen = clamp(Math.round(rawLen), 10, 220);
      const tcSet = new Set(d.tipChildren);
      const nextBones: Bone[] = s.bones.map((bn) => {
        if (bn.id === d.boneId) return { ...bn, length: newLen, tipAngle };
        if (tcSet.has(bn.id)) {
          const nx = Math.round(Math.cos(tipAngle) * newLen);
          const ny = Math.round(Math.sin(tipAngle) * newLen);
          return s.mode === 'rig' ? { ...bn, x: nx, y: ny, restX: nx, restY: ny } : { ...bn, x: nx, y: ny };
        }
        return bn;
      });
      s.setBonesLive(nextBones);
      return;
    }

    const dx = px - d.startPX;
    const dy = py - d.startPY;
    const itemMap = new Map(d.items.map((it) => [it.boneId, it]));

    if (d.handle === 'tx' || d.handle === 'ty' || d.handle === 'txy') {
      let sdx = d.handle === 'ty' ? 0 : dx;
      let sdy = d.handle === 'tx' ? 0 : dy;
      if (d.handle === 'txy' && useShift) {
        const snap = snapOrthogonal(0, 0, dx, dy);
        sdx = snap.x;
        sdy = snap.y;
        snapGuideRef.current = {
          x0: d.startWorldX,
          y0: d.startWorldY,
          x1: d.startWorldX + sdx,
          y1: d.startWorldY + sdy,
          label: snap.axis,
          tagX: d.startWorldX + sdx,
          tagY: d.startWorldY + sdy - 18,
        };
      } else {
        snapGuideRef.current = null;
      }
      if (d.ikMode) {
        d.targetX = d.startWorldX + sdx;
        d.targetY = d.startWorldY + sdy;
        const res = solveChainIK(
          d.startBones,
          d.startWorld,
          d.boneId,
          d.targetX,
          d.targetY,
          d.vpScale,
          s.ikPullRoot ? 1 : 0,
          { maxChainBones: s.ikChainLen, pullRoot: s.ikPullRoot },
        );
        if (res) {
          d.ikChainIds = res.chainIds;
          s.setBonesLive(
            d.startBones.map((bn) => {
              const nextRot = res.rotations[bn.id];
              const moveRoot = bn.id === res.rootId && res.rootMoved;
              if (!moveRoot && nextRot === undefined) return bn;
              const patch: Partial<Bone> = {};
              if (moveRoot) {
                patch.x = res.rootX;
                patch.y = res.rootY;
                if (s.mode === 'rig') {
                  patch.restX = res.rootX;
                  patch.restY = res.rootY;
                }
              }
              if (nextRot !== undefined) {
                patch.rot = nextRot;
                if (s.mode === 'rig') patch.restRot = nextRot;
              }
              return { ...bn, ...patch };
            }),
          );
        }
      } else {
        s.setBonesLive(
          s.bones.map((bn) => {
            const it = itemMap.get(bn.id);
            if (!it) return bn;
            const cos = Math.cos(-it.parentAngle);
            const sin = Math.sin(-it.parentAngle);
            const nx = Math.round(it.startX + (sdx * cos - sdy * sin) / it.parentSX);
            const ny = Math.round(it.startY + (sdx * sin + sdy * cos) / it.parentSY);
            return s.mode === 'rig' ? { ...bn, x: nx, y: ny, restX: nx, restY: ny } : { ...bn, x: nx, y: ny };
          }),
        );
      }
    } else if (d.handle === 'sx') {
      snapGuideRef.current = null;
      const delta = (dx * d.ux.x + dy * d.ux.y) / 65;
      s.setBonesLive(
        s.bones.map((bn) => {
          const it = itemMap.get(bn.id);
          if (!it) return bn;
          const sx = clamp(it.startSX + delta, 0.2, 3);
          return s.mode === 'rig' ? { ...bn, scaleX: sx, restScaleX: sx } : { ...bn, scaleX: sx };
        }),
      );
    } else if (d.handle === 'sy') {
      snapGuideRef.current = null;
      const delta = (dx * d.uy.x + dy * d.uy.y) / 65;
      s.setBonesLive(
        s.bones.map((bn) => {
          const it = itemMap.get(bn.id);
          if (!it) return bn;
          const sy = clamp(it.startSY + delta, 0.2, 3);
          return s.mode === 'rig' ? { ...bn, scaleY: sy, restScaleY: sy } : { ...bn, scaleY: sy };
        }),
      );
    } else if (d.handle === 'sz') {
      snapGuideRef.current = null;
      const rat = clamp(1 + (dx * d.uz.x + dy * d.uz.y) / 75, 0.2, 3);
      s.setBonesLive(
        s.bones.map((bn) => {
          const it = itemMap.get(bn.id);
          if (!it) return bn;
          const sx = clamp(it.startSX * rat, 0.2, 3);
          const sy = clamp(it.startSY * rat, 0.2, 3);
          return s.mode === 'rig' ? { ...bn, scaleX: sx, scaleY: sy, restScaleX: sx, restScaleY: sy } : { ...bn, scaleX: sx, scaleY: sy };
        }),
      );
    } else if (d.handle === 'rot') {
      const ca = Math.atan2(py - d.oy, px - d.ox);
      let step = ca - d.prevPtrAngle;
      if (step > Math.PI) step -= Math.PI * 2;
      if (step < -Math.PI) step += Math.PI * 2;
      d.prevPtrAngle = ca;
      d.accumDeg += (step * 180) / Math.PI;
      let snapLabel = '';
      s.setBonesLive(
        s.bones.map((bn) => {
          const it = itemMap.get(bn.id);
          if (!it) return bn;
          const nr = normalizeDeg(it.startRot + d.accumDeg);
          const rot = useShift ? snapAngle(nr, 90) : Math.round(nr);
          if (useShift && bn.id === d.boneId) snapLabel = `SNAP ${rot}°`;
          return s.mode === 'rig' ? { ...bn, rot, restRot: rot } : { ...bn, rot };
        }),
      );
      if (useShift) {
        snapGuideRef.current = {
          x0: d.ox,
          y0: d.oy,
          x1: d.ox,
          y1: d.oy,
          label: snapLabel || `SNAP ${snapAngle(d.accumDeg, 90)}°`,
          tagX: d.ox,
          tagY: d.oy - 76,
        };
      } else {
        snapGuideRef.current = null;
      }
    }
  };

  useEffect(() => {
    const unsub = useEditorStore.subscribe(() => drawNow());
    drawNow();
    const onResize = () => drawNow();
    const onKeyChange = (e: KeyboardEvent) => {
      if (shiftHeldRef.current === e.shiftKey) return;
      shiftHeldRef.current = e.shiftKey;
      if (dragRef.current && cursorRef.current) {
        applyActiveDrag(dragRef.current, cursorRef.current.x, cursorRef.current.y, e.shiftKey);
      }
      drawNow();
    };
    const onBlur = () => {
      if (shiftHeldRef.current || snapGuideRef.current) {
        shiftHeldRef.current = false;
        snapGuideRef.current = null;
        drawNow();
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyChange);
    window.addEventListener('keyup', onKeyChange);
    window.addEventListener('blur', onBlur);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => drawNow()) : null;
    if (ro && canvasRef.current) ro.observe(canvasRef.current);
    return () => {
      unsub();
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyChange);
      window.removeEventListener('keyup', onKeyChange);
      window.removeEventListener('blur', onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const s = useEditorStore.getState();
      s.setPanZoom(s.panX, s.panY, clamp(s.zoom * (e.deltaY < 0 ? 1.09 : 0.92), 0.4, 2.5));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    shiftHeldRef.current = e.shiftKey;
    const s = useEditorStore.getState();
    s.closeMenus();
    s.setLastFocusPane('viewport');
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;

    if (e.button === 1) {
      e.preventDefault();
      panRef.current = { x: e.clientX, y: e.clientY, ox: s.panX, oy: s.panY };
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.style.cursor = 'grabbing';
      return;
    }
    if (e.button === 2) return;

    const world = runtimeRefs.lastWorld;
    const vp = runtimeRefs.lastVP;

    if (s.activeTool === 'addbone') {
      const hit = hitTestBone(px, py, s.bones, world);
      if (hit && !s.chainParentId) {
        s.setChainParentId(hit);
        s.setSingleBone(hit);
        return;
      }
      if (hit && s.chainParentId === hit) {
        s.setChainParentId(null);
        return;
      }
      if (!s.chainParentId || !world[s.chainParentId]) {
        const lx = Math.round((px - vp.cx) / s.zoom);
        const ly = Math.round((py - vp.cy) / s.zoom);
        s.addBoneAtWorld(lx, ly, null);
      } else {
        const pw = world[s.chainParentId];
        const useShift = e.shiftKey || shiftHeldRef.current;
        const snapped = useShift ? snapOrthogonal(pw.x, pw.y, px, py) : { x: px, y: py };
        const dx = snapped.x - pw.x;
        const dy = snapped.y - pw.y;
        const cos = Math.cos(-pw.angle);
        const sin = Math.sin(-pw.angle);
        const lx = Math.round((dx * cos - dy * sin) / pw.sx);
        const ly = Math.round((dx * sin + dy * cos) / pw.sy);
        s.addBoneAtWorld(lx, ly, s.chainParentId);
      }
      return;
    }

    if (s.activeTool === 'parent') {
      const hit = hitTestBone(px, py, s.bones, world);
      if (!s.parentSourceId) {
        if (hit) {
          s.setParentSourceId(hit);
          s.setSingleBone(hit);
          parentDragRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        return;
      }
      if (hit === s.parentSourceId) {
        parentDragRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      if (hit) {
        const srcId = s.parentSourceId;
        if (isDescendant(s.bones, hit, srcId)) {
          s.showToast('Cannot parent to own descendant');
          return;
        }
        s.reparentBonePreserveWorld(srcId, hit);
        s.setParentSourceId(null);
        s.setParentHoverId(null);
        s.setActiveTool('transform');
        s.setSingleBone(srcId);
      }
      return;
    }

    const handle =
      s.activeTool === 'rotation'
        ? hitTestGizmo(px, py, s.bones, s.selectedBoneIds, s.selectedBoneId, world, s.activeTool, s.showGizmo) ||
          hitTestBoneTip(px, py, s.bones, s.selectedBoneIds, s.selectedBoneId, world, s.activeTool, s.showBones)
        : hitTestBoneTip(px, py, s.bones, s.selectedBoneIds, s.selectedBoneId, world, s.activeTool, s.showBones) ||
          hitTestGizmo(px, py, s.bones, s.selectedBoneIds, s.selectedBoneId, world, s.activeTool, s.showGizmo);

    if (handle === 'boneLen' && s.selectedBoneId) {
      const b = buildBoneMap(s.bones)[s.selectedBoneId];
      const t = world[b.id];
      const ta = b.tipAngle ?? Math.PI / 2;
      const axisScale = Math.abs(Math.cos(ta)) > 0.5 ? t.sx : t.sy;
      const oldTipLX = Math.cos(ta) * b.length;
      const oldTipLY = Math.sin(ta) * b.length;
      const tipChildren = s.bones
        .filter((c) => c.parent === b.id && Math.hypot(c.x - oldTipLX, c.y - oldTipLY) <= 7)
        .map((c) => c.id);
      dragRef.current = {
        handle: 'boneLen',
        boneId: b.id,
        isMulti: false,
        ikMode: false,
        preSnap: s.captureSnap(),
        startBones: s.bones,
        startWorld: world,
        vpScale: s.zoom,
        ikChainIds: [],
        items: [],
        startPX: px,
        startPY: py,
        startWorldX: 0,
        startWorldY: 0,
        ox: t.x,
        oy: t.y,
        ux: { x: 1, y: 0 },
        uy: { x: 0, y: 1 },
        uz: { x: 0.707, y: 0.707 },
        prevPtrAngle: 0,
        accumDeg: 0,
        targetX: 0,
        targetY: 0,
        originX: t.x,
        originY: t.y,
        worldAngle: t.angle,
        ta,
        axisScale,
        tipChildren,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      drawNow();
      return;
    }

    if (handle) {
      const anchor = getSelectionAnchor(s.bones, s.selectedBoneIds, s.selectedBoneId, world);
      if (!anchor) return;
      const g = getGizmoGeom(anchor.bone, anchor, anchor.isMulti);
      const useIK = !anchor.isMulti && s.ikLock && !!anchor.bone.parent && (handle === 'tx' || handle === 'ty' || handle === 'txy');
      const targetBones =
        handle === 'tx' || handle === 'ty' || handle === 'txy'
          ? getTopSelectedBones(s.bones, s.selectedBoneIds)
          : s.bones.filter((bn) => s.selectedBoneIds.includes(bn.id));
      const items: DragItem[] = targetBones.map((bn) => {
        const tw = world[bn.id] || { parentAngle: 0, parentSX: 1, parentSY: 1 };
        return {
          boneId: bn.id,
          startX: bn.x,
          startY: bn.y,
          startRot: bn.rot,
          startSX: bn.scaleX,
          startSY: bn.scaleY,
          parentAngle: tw.parentAngle || 0,
          parentSX: tw.parentSX || 1,
          parentSY: tw.parentSY || 1,
        };
      });
      const chainIds = useIK ? getIKChain(s.bones, anchor.bone.id, s.ikChainLen).map((cb) => cb.id) : [];
      dragRef.current = {
        handle,
        boneId: anchor.bone.id,
        isMulti: anchor.isMulti,
        ikMode: useIK,
        preSnap: s.captureSnap(),
        startBones: s.bones.map((bn) => ({ ...bn })),
        startWorld: { ...world },
        vpScale: s.zoom,
        ikChainIds: chainIds,
        items,
        startPX: px,
        startPY: py,
        startWorldX: anchor.x,
        startWorldY: anchor.y,
        ox: g.ox,
        oy: g.oy,
        ux: g.ux,
        uy: g.uy,
        uz: g.uz,
        prevPtrAngle: Math.atan2(py - g.oy, px - g.ox),
        accumDeg: 0,
        targetX: anchor.x,
        targetY: anchor.y,
        originX: 0,
        originY: 0,
        worldAngle: 0,
        ta: 0,
        axisScale: 1,
        tipChildren: [],
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      drawNow();
      return;
    }

    const hit = hitTestBone(px, py, s.bones, world);
    if (hit) {
      s.setPlaying(false);
      if (e.shiftKey) s.toggleSelectBone(hit);
      else s.setSingleBone(hit);
      return;
    }

    s.setPlaying(false);
    marqueeRef.current = { x0: px, y0: py, x1: px, y1: py, additive: e.shiftKey };
    e.currentTarget.setPointerCapture(e.pointerId);
    drawNow();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    shiftHeldRef.current = e.shiftKey;
    const s = useEditorStore.getState();
    if (panRef.current) {
      const p = panRef.current;
      s.setPanZoom(p.ox + (e.clientX - p.x), p.oy + (e.clientY - p.y), s.zoom);
      return;
    }

    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    cursorRef.current = { x: px, y: py };

    if (marqueeRef.current) {
      marqueeRef.current.x1 = px;
      marqueeRef.current.y1 = py;
      drawNow();
      return;
    }
    if (s.activeTool === 'addbone') {
      e.currentTarget.style.cursor = 'crosshair';
      drawNow();
      return;
    }
    if (s.activeTool === 'parent') {
      const hit = hitTestBone(px, py, s.bones, runtimeRefs.lastWorld);
      const nextHov = hit && hit !== s.parentSourceId ? hit : null;
      if (nextHov !== s.parentHoverId) s.setParentHoverId(nextHov);
      e.currentTarget.style.cursor = nextHov
        ? s.parentSourceId && isDescendant(s.bones, nextHov, s.parentSourceId)
          ? 'not-allowed'
          : 'cell'
        : 'crosshair';
      drawNow();
      return;
    }

    const d = dragRef.current;
    if (!d) {
      const world = runtimeRefs.lastWorld;
      const h =
        s.activeTool === 'rotation'
          ? hitTestGizmo(px, py, s.bones, s.selectedBoneIds, s.selectedBoneId, world, s.activeTool, s.showGizmo) ||
            hitTestBoneTip(px, py, s.bones, s.selectedBoneIds, s.selectedBoneId, world, s.activeTool, s.showBones)
          : hitTestBoneTip(px, py, s.bones, s.selectedBoneIds, s.selectedBoneId, world, s.activeTool, s.showBones) ||
            hitTestGizmo(px, py, s.bones, s.selectedBoneIds, s.selectedBoneId, world, s.activeTool, s.showGizmo);
      if (h !== hoverHandleRef.current) {
        hoverHandleRef.current = h;
        e.currentTarget.style.cursor = h === 'boneLen' ? 'ns-resize' : h ? (h === 'rot' ? 'grab' : 'move') : 'default';
        drawNow();
      }
      return;
    }

    applyActiveDrag(d, px, py, e.shiftKey);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = useEditorStore.getState();
    if (panRef.current) {
      panRef.current = null;
      e.currentTarget.style.cursor = 'default';
      return;
    }
    if (parentDragRef.current) {
      parentDragRef.current = false;
      const r = e.currentTarget.getBoundingClientRect();
      const hit = hitTestBone(e.clientX - r.left, e.clientY - r.top, s.bones, runtimeRefs.lastWorld);
      if (hit && s.parentSourceId && hit !== s.parentSourceId) {
        const srcId = s.parentSourceId;
        if (isDescendant(s.bones, hit, srcId)) {
          s.showToast('Cannot parent to own descendant');
        } else {
          s.reparentBonePreserveWorld(srcId, hit);
          s.setParentSourceId(null);
          s.setParentHoverId(null);
          s.setActiveTool('transform');
          s.setSingleBone(srcId);
        }
      }
      return;
    }
    if (marqueeRef.current) {
      const m = marqueeRef.current;
      marqueeRef.current = null;
      const minX = Math.min(m.x0, m.x1);
      const maxX = Math.max(m.x0, m.x1);
      const minY = Math.min(m.y0, m.y1);
      const maxY = Math.max(m.y0, m.y1);
      const moved = Math.hypot(m.x1 - m.x0, m.y1 - m.y0) > 5;
      if (moved) {
        const next = new Set(m.additive ? s.selectedBoneIds : []);
        for (const b of s.bones) {
          if (!b.visible) continue;
          const t = runtimeRefs.lastWorld[b.id];
          if (!t) continue;
          const hitJoint = t.x >= minX && t.x <= maxX && t.y >= minY && t.y <= maxY;
          let hitMid = false;
          if (b.length > 0) {
            const tip = getBoneTip(b, t);
            const mx = (t.x + tip.x) / 2;
            const my = (t.y + tip.y) / 2;
            hitMid = mx >= minX && mx <= maxX && my >= minY && my <= maxY;
          }
          if (hitJoint || hitMid) next.add(b.id);
        }
        const arr = [...next];
        s.setSelectedBones(arr, arr[0] ?? null);
        if (arr.length) s.showToast(`${arr.length} bones`);
      } else if (!m.additive) {
        s.setSingleBone(null);
      }
      drawNow();
      return;
    }

    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    snapGuideRef.current = null;
    const afterSnap = s.captureSnap();
    if (JSON.stringify(afterSnap) !== JSON.stringify(d.preSnap)) {
      s.pushHistory(d.preSnap);
      const map = buildBoneMap(s.bones);
      if (d.handle === 'boneLen') {
        const b = map[d.boneId];
        if (b) {
          if (s.mode === 'animate' && s.recording) {
            for (const cid of d.tipChildren) {
              const ch = map[cid];
              if (ch) s.recordBoneTrack('posTracks', ch.id, s.time, { x: Math.round(ch.x), y: Math.round(ch.y) }, true);
            }
          }
          s.showToast(`${b.name}: ${b.length}px`);
        }
      } else if (s.mode === 'animate' && s.recording) {
        if (d.ikMode) {
          const startMap = buildBoneMap(d.startBones);
          const rootId = d.ikChainIds[0];
          let keyed = 0;
          if (rootId && map[rootId] && startMap[rootId]) {
            const rb = map[rootId];
            const sb = startMap[rootId];
            if (Math.round(rb.x) !== Math.round(sb.x) || Math.round(rb.y) !== Math.round(sb.y)) {
              s.recordBoneTrack('posTracks', rootId, s.time, { x: Math.round(rb.x), y: Math.round(rb.y) }, true);
              keyed++;
            }
          }
          for (const cid of d.ikChainIds) {
            if (cid === d.boneId) continue;
            const b = map[cid];
            const sb = startMap[cid];
            if (b && sb && Math.round(b.rot) !== Math.round(sb.rot)) {
              s.recordBoneTrack('tracks', cid, s.time, { v: Math.round(b.rot) }, true);
              keyed++;
            }
          }
          if (keyed > 0) s.showToast(`IK keyed ${keyed} @ ${s.time.toFixed(2)}s`);
        } else {
          for (const it of d.items) {
            const b = map[it.boneId];
            if (!b) continue;
            if (d.handle === 'tx' || d.handle === 'ty' || d.handle === 'txy') {
              s.recordBoneTrack('posTracks', b.id, s.time, { x: Math.round(b.x), y: Math.round(b.y) }, true);
            } else if (d.handle === 'sx' || d.handle === 'sy' || d.handle === 'sz') {
              s.recordBoneTrack('scaleTracks', b.id, s.time, {
                sx: Math.round(b.scaleX * 100) / 100,
                sy: Math.round(b.scaleY * 100) / 100,
              }, true);
            } else if (d.handle === 'rot') {
              s.recordBoneTrack('tracks', b.id, s.time, { v: Math.round(b.rot) }, true);
            }
          }
          s.showToast(`Keyed ${d.items.length} @ ${s.time.toFixed(2)}s`);
        }
      }
    }
    drawNow();
  };

  const onContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const s = useEditorStore.getState();
    s.setLastFocusPane('viewport');
    if (s.activeTool === 'addbone' && s.chainParentId) {
      s.setChainParentId(null);
      return;
    }
    if (s.activeTool === 'parent') {
      s.setParentSourceId(null);
      s.setParentHoverId(null);
      s.setActiveTool('transform');
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    const hit = hitTestBone(e.clientX - r.left, e.clientY - r.top, s.bones, runtimeRefs.lastWorld);
    const target = hit || s.selectedBoneId;
    if (target) {
      if (!s.selectedBoneIds.includes(target)) s.setSingleBone(target);
      s.setBoneCtxMenu({ x: e.clientX, y: e.clientY, boneId: target });
    }
  };

  const parSrc = parentSourceId ? bMap[parentSourceId] : null;

  return (
    <section className="panel">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${showBones ? 'btn-yellow' : ''}`}
            onClick={() => toggleFlag('showBones')}
          >
            Bones
          </button>
          <div className="onion-split">
            <button
              id="ikToggleBtn"
              type="button"
              className={`btn btn-sm ${ikLock ? 'btn-yellow' : ''}`}
              onClick={() => toggleFlag('ikLock')}
            >
              IK Lock
            </button>
            <button
              ref={ikBtnRef}
              id="ikSettingsBtn"
              type="button"
              className={`btn btn-sm ${ikLock ? 'btn-yellow' : ''}`}
              aria-label="IK settings"
              onClick={(e) => {
                e.stopPropagation();
                setOnionPopPos(null);
                if (ikPopPos) {
                  setIkPopPos(null);
                  return;
                }
                const r = ikBtnRef.current!.getBoundingClientRect();
                setIkPopPos({
                  left: Math.max(8, Math.min(r.left - 110, window.innerWidth - 218)),
                  top: r.bottom + 6,
                });
              }}
            >
              ▾
            </button>
          </div>
          <div className="onion-split">
            <button
              id="onionToggleBtn"
              type="button"
              className={`btn btn-sm ${showOnion ? 'btn-yellow' : ''}`}
              onClick={() => toggleFlag('showOnion')}
            >
              Onion
            </button>
            <button
              ref={onionBtnRef}
              id="onionSettingsBtn"
              type="button"
              className={`btn btn-sm ${showOnion ? 'btn-yellow' : ''}`}
              aria-label="Onion skin settings"
              onClick={(e) => {
                e.stopPropagation();
                setIkPopPos(null);
                if (onionPopPos) {
                  setOnionPopPos(null);
                  return;
                }
                const r = onionBtnRef.current!.getBoundingClientRect();
                setOnionPopPos({
                  left: Math.max(8, Math.min(r.left - 120, window.innerWidth - 218)),
                  top: r.bottom + 6,
                });
              }}
            >
              ▾
            </button>
          </div>
          <button
            type="button"
            className={`btn btn-sm ${showGizmo ? 'btn-yellow' : ''}`}
            onClick={() => toggleFlag('showGizmo')}
          >
            Gizmo
          </button>
          <VfxPresetPopover />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span className="zoom-box">{Math.round(zoom * 100)}%</span>
          <button type="button" className="btn btn-sm" onClick={resetView}>Reset View</button>
        </div>
      </div>

      {ikPopPos && (
        <div
          id="ikPopover"
          className="popover-menu onion-popover"
          style={{ left: ikPopPos.left, top: ikPopPos.top }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="popover-header">IK Chain</div>
          <div className="mcp-pop-body">
            <div className="mocap-field">
              <span className="insp-label">Chain Bones</span>
              <div style={{ display: 'flex', gap: 4 }}>
                {[
                  { val: 2, label: '2' },
                  { val: 3, label: '3' },
                  { val: 0, label: 'Full' },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    id={`ikChainBtn-${opt.label.toLowerCase()}`}
                    type="button"
                    className={`vfx-pill ${ikChainLen === opt.val ? 'on' : ''}`}
                    onClick={() => setIkSettings({ ikChainLen: opt.val })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <label
              className="mocap-check"
              style={{ fontSize: 11, color: 'var(--foreground)' }}
              title="Only shifts skeleton Root when pulling beyond max reach (never inside slack)"
            >
              <input
                id="ikPullRootCheck"
                type="checkbox"
                checked={ikPullRoot}
                onChange={(e) => setIkSettings({ ikPullRoot: e.target.checked })}
              />
              <span>Pull Root (past reach)</span>
            </label>
          </div>
        </div>
      )}

      {onionPopPos && (
        <div
          id="onionPopover"
          className="popover-menu onion-popover"
          style={{ left: onionPopPos.left, top: onionPopPos.top }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="popover-header">Onion Skin</div>
          <div className="mcp-pop-body">
            <div className="grid-2">
              <label className="mocap-field">
                <span className="insp-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 8, height: 8, background: '#ef4444', display: 'inline-block' }} />
                  Prev
                </span>
                <input
                  id="onionPrevInput"
                  type="number"
                  min={0}
                  max={8}
                  step={1}
                  className="text-input mono"
                  value={onionPrev}
                  onChange={(e) => {
                    const v = Number.parseInt(e.target.value, 10);
                    if (!Number.isNaN(v)) setOnionSettings({ onionPrev: v });
                  }}
                />
              </label>
              <label className="mocap-field">
                <span className="insp-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 8, height: 8, background: '#3b82f6', display: 'inline-block' }} />
                  Next
                </span>
                <input
                  id="onionNextInput"
                  type="number"
                  min={0}
                  max={8}
                  step={1}
                  className="text-input mono"
                  value={onionNext}
                  onChange={(e) => {
                    const v = Number.parseInt(e.target.value, 10);
                    if (!Number.isNaN(v)) setOnionSettings({ onionNext: v });
                  }}
                />
              </label>
            </div>
            <label className="mocap-field">
              <div className="insp-label-row">
                <span className="insp-label">Step (s)</span>
                <span className="mono">{onionStep.toFixed(2)}s</span>
              </div>
              <input
                id="onionStepInput"
                type="range"
                min={0.05}
                max={0.5}
                step={0.05}
                value={onionStep}
                onChange={(e) => setOnionSettings({ onionStep: parseFloat(e.target.value) })}
                style={{ accentColor: 'var(--sel-border)' }}
              />
            </label>
          </div>
        </div>
      )}

      <div className="viewport-stage checker-bg">
        <canvas
          ref={canvasRef}
          id="viewportCanvas"
          className="viewport-canvas"
          onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onContextMenu={onContextMenu}
        />

        <div className="viewport-toolbar">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.title}
              className={`tool-btn ${activeTool === t.id ? 'active' : ''}`}
              onClick={() => setActiveTool(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {activeTool === 'addbone' && (
          <div className="mode-pill green">
            <span>{chainParentId && bMap[chainParentId] ? `Chain: ${bMap[chainParentId].name}` : 'Bone'}</span>
            <button type="button" onClick={() => { setChainParentId(null); setActiveTool('transform'); }}>Done</button>
          </div>
        )}

        {activeTool === 'parent' && (
          <div className="mode-pill amber">
            <span>{parSrc ? `${parSrc.name} → Parent` : 'Select Child'}</span>
            {parSrc?.parent && (
              <button
                type="button"
                onClick={() => {
                  const src = parSrc.id;
                  reparentBonePreserveWorld(src, null);
                  setParentSourceId(null);
                  setParentHoverId(null);
                  setActiveTool('transform');
                  setSingleBone(src);
                }}
              >
                Root
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setParentSourceId(null);
                setParentHoverId(null);
                setActiveTool('transform');
              }}
            >
              Cancel
            </button>
          </div>
        )}

        {recording && mode === 'animate' && (
          <div className="vp-rec-badge">
            <span className="rec-dot live" /> REC
          </div>
        )}
      </div>

      <div className="panel-footer">
        <div className="vp-prog-bar">
          <div className="vp-prog-fill" style={{ width: `${clamp((time / Math.max(0.01, playEnd)) * 100, 0, 100)}%` }} />
        </div>
        <span className="mono">{time.toFixed(2)}s / {playEnd.toFixed(2)}s</span>
      </div>
    </section>
  );
}
