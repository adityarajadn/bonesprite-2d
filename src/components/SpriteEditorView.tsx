import { useEffect, useRef, useState } from 'react';
import { PIVOT_PRESETS } from '../data/defaults';
import { createDemoSpriteSheetCanvas } from '../engine/demoArt';
import { clamp, distToSeg, normalizeDeg, snapAngle, snapOrthogonal } from '../engine/math';
import { AXIS_X, AXIS_Y, AXIS_Z, ROT_COLOR, drawSliceThumbnail, drawTag } from '../engine/renderer';
import { useEditorStore } from '../store/useEditorStore';
import { PanelResizer } from './PanelResizer';
import type { SpriteEditorTool, SpriteSlice } from '../types/editor';

type SliceHandle = 'anchor' | 'tx' | 'ty' | 'txy' | 'sx' | 'sy' | 'sz' | 'rot';
type TransformProp = 'offsetX' | 'offsetY' | 'rotation' | 'scaleX' | 'scaleY' | 'scaleZ';

interface SliceGizmo {
  ox: number;
  oy: number;
  ux: { x: number; y: number };
  uy: { x: number; y: number };
  uz: { x: number; y: number };
  txEnd: { x: number; y: number };
  tyEnd: { x: number; y: number };
  sxEnd: { x: number; y: number };
  syEnd: { x: number; y: number };
  szEnd: { x: number; y: number };
  rotRadius: number;
  rotKnob: { x: number; y: number };
}

type SliceDragState =
  | { mode: 'create'; x0: number; y0: number; x1: number; y1: number }
  | { mode: 'anchor'; sliceId: string; startCX: number; startCY: number }
  | {
      mode: 'tx' | 'ty' | 'txy';
      sliceId: string;
      startX: number;
      startY: number;
      startOffsetX: number;
      startOffsetY: number;
      startCX: number;
      startCY: number;
    }
  | {
      mode: 'sx' | 'sy' | 'sz';
      sliceId: string;
      startX: number;
      startY: number;
      startSX: number;
      startSY: number;
      ux: { x: number; y: number };
      uy: { x: number; y: number };
      uz: { x: number; y: number };
    }
  | {
      mode: 'rot';
      sliceId: string;
      cx: number;
      cy: number;
      startRot: number;
      prevPtrAngle: number;
      accumDeg: number;
    };

interface SnapGuide {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  label: string;
  tagX: number;
  tagY: number;
}

const SLICE_TOOLS: Array<{ id: SpriteEditorTool; glyph: string; label: string; title: string }> = [
  { id: 'transform', glyph: '✛', label: 'Transform', title: 'Transform sprite' },
  { id: 'scale', glyph: '⤢', label: 'Scale', title: 'Scale sprite' },
  { id: 'rotation', glyph: '↻', label: 'Rotation', title: 'Rotate sprite' },
];

function isSliceTransformed(s: SpriteSlice): boolean {
  return s.offsetX !== 0 || s.offsetY !== 0 || s.rotation !== 0 || s.scaleX !== 1 || s.scaleY !== 1;
}

function getSliceCenter(s: SpriteSlice): { cx: number; cy: number } {
  return {
    cx: s.x + s.w * s.pivotX + s.offsetX,
    cy: s.y + s.h * s.pivotY + s.offsetY,
  };
}

function canvasToSliceLocal(pt: { x: number; y: number }, s: SpriteSlice): { lx: number; ly: number } {
  const { cx, cy } = getSliceCenter(s);
  const rad = (-s.rotation * Math.PI) / 180;
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = dx * cos - dy * sin;
  const ry = dx * sin + dy * cos;
  return {
    lx: rx / (s.scaleX || 1) + s.w * s.pivotX,
    ly: ry / (s.scaleY || 1) + s.h * s.pivotY,
  };
}

function hitTestSlice(pt: { x: number; y: number }, slices: SpriteSlice[]): SpriteSlice | undefined {
  return [...slices].reverse().find((s) => {
    const { lx, ly } = canvasToSliceLocal(pt, s);
    return lx >= 0 && lx <= s.w && ly >= 0 && ly <= s.h;
  });
}

function getSliceBoundsAABB(s: SpriteSlice): { minX: number; minY: number; maxX: number; maxY: number } {
  const { cx, cy } = getSliceCenter(s);
  const rad = (s.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const x0 = -s.w * s.pivotX * s.scaleX;
  const y0 = -s.h * s.pivotY * s.scaleY;
  const x1 = x0 + s.w * s.scaleX;
  const y1 = y0 + s.h * s.scaleY;
  const corners = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [lx, ly] of corners) {
    const wx = cx + lx * cos - ly * sin;
    const wy = cy + lx * sin + ly * cos;
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
  }
  return { minX, minY, maxX, maxY };
}

function getSliceGizmo(s: SpriteSlice): SliceGizmo {
  const { cx, cy } = getSliceCenter(s);
  const rad = (s.rotation * Math.PI) / 180;
  const ux = { x: Math.cos(rad), y: Math.sin(rad) };
  const uy = { x: -Math.sin(rad), y: Math.cos(rad) };
  const zl = Math.hypot(ux.x + uy.x, ux.y + uy.y) || 1;
  const uz = { x: (ux.x + uy.x) / zl, y: (ux.y + uy.y) / zl };
  const arm = 46;
  const rotRadius = 46;
  const ka = rad - Math.PI / 2;
  return {
    ox: cx,
    oy: cy,
    ux,
    uy,
    uz,
    txEnd: { x: cx + arm, y: cy },
    tyEnd: { x: cx, y: cy - arm },
    sxEnd: { x: cx + ux.x * arm, y: cy + ux.y * arm },
    syEnd: { x: cx + uy.x * arm, y: cy + uy.y * arm },
    szEnd: { x: cx + uz.x * (arm + 4), y: cy + uz.y * (arm + 4) },
    rotRadius,
    rotKnob: { x: cx + Math.cos(ka) * rotRadius, y: cy + Math.sin(ka) * rotRadius },
  };
}

function hitTestSliceGizmo(
  pt: { x: number; y: number },
  s: SpriteSlice,
  tool: SpriteEditorTool,
  tolScale: number,
): SliceHandle | null {
  const g = getSliceGizmo(s);
  const distPivot = Math.hypot(pt.x - g.ox, pt.y - g.oy);

  if (tool === 'transform') {
    if (distPivot <= 9 * tolScale) return 'anchor';
    if (distToSeg(pt.x, pt.y, g.ox + 11, g.oy, g.txEnd.x + 8, g.txEnd.y) <= 9 * tolScale) return 'tx';
    if (distToSeg(pt.x, pt.y, g.ox, g.oy - 11, g.tyEnd.x, g.tyEnd.y - 8) <= 9 * tolScale) return 'ty';
    const { lx, ly } = canvasToSliceLocal(pt, s);
    if (lx >= 0 && lx <= s.w && ly >= 0 && ly <= s.h) return 'txy';
    return null;
  }

  if (tool === 'scale') {
    if (
      Math.hypot(pt.x - g.szEnd.x, pt.y - g.szEnd.y) <= 12 * tolScale ||
      distToSeg(pt.x, pt.y, g.ox + g.uz.x * 12, g.oy + g.uz.y * 12, g.szEnd.x, g.szEnd.y) <= 8 * tolScale
    ) {
      return 'sz';
    }
    if (
      Math.hypot(pt.x - g.sxEnd.x, pt.y - g.sxEnd.y) <= 12 * tolScale ||
      distToSeg(pt.x, pt.y, g.ox + g.ux.x * 10, g.oy + g.ux.y * 10, g.sxEnd.x, g.sxEnd.y) <= 8 * tolScale
    ) {
      return 'sx';
    }
    if (
      Math.hypot(pt.x - g.syEnd.x, pt.y - g.syEnd.y) <= 12 * tolScale ||
      distToSeg(pt.x, pt.y, g.ox + g.uy.x * 10, g.oy + g.uy.y * 10, g.syEnd.x, g.syEnd.y) <= 8 * tolScale
    ) {
      return 'sy';
    }
    if (distPivot <= 11 * tolScale) return 'anchor';
    return null;
  }

  // rotation
  if (
    Math.hypot(pt.x - g.rotKnob.x, pt.y - g.rotKnob.y) <= 13 * tolScale ||
    Math.abs(distPivot - g.rotRadius) <= 10 * tolScale
  ) {
    return 'rot';
  }
  if (distPivot <= 11 * tolScale) return 'anchor';
  return null;
}

function SliceThumb({ slice, sheetCanvas, sheetVersion }: { slice: SpriteSlice; sheetCanvas: HTMLCanvasElement; sheetVersion: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    drawSliceThumbnail(ctx, c.width, c.height, sheetCanvas, slice);
  }, [slice, sheetCanvas, sheetVersion]);
  return <canvas ref={ref} width={64} height={46} className="checker-bg" />;
}

export function SpriteEditorView() {
  const sheetCanvas = useEditorStore((s) => s.sheetCanvas);
  const sheetVersion = useEditorStore((s) => s.sheetVersion);
  const slices = useEditorStore((s) => s.slices);
  const selectedSliceId = useEditorStore((s) => s.selectedSliceId);
  const manualSliceMode = useEditorStore((s) => s.manualSliceMode);

  const setSheetCanvas = useEditorStore((s) => s.setSheetCanvas);
  const runAutoSlice = useEditorStore((s) => s.runAutoSlice);
  const runGridSlice = useEditorStore((s) => s.runGridSlice);
  const addManualSlice = useEditorStore((s) => s.addManualSlice);
  const clearSlices = useEditorStore((s) => s.clearSlices);
  const selectSlice = useEditorStore((s) => s.selectSlice);
  const renameSlice = useEditorStore((s) => s.renameSlice);
  const setSlicePivot = useEditorStore((s) => s.setSlicePivot);
  const setSliceTransform = useEditorStore((s) => s.setSliceTransform);
  const resetSliceTransform = useEditorStore((s) => s.resetSliceTransform);
  const deleteSelectedSlice = useEditorStore((s) => s.deleteSelectedSlice);
  const toggleFlag = useEditorStore((s) => s.toggleFlag);
  const setMode = useEditorStore((s) => s.setMode);
  const setLeftTab = useEditorStore((s) => s.setLeftTab);
  const showToast = useEditorStore((s) => s.showToast);
  const panelSizes = useEditorStore((s) => s.panelSizes);
  const setPanelSize = useEditorStore((s) => s.setPanelSize);
  const resetPanelSize = useEditorStore((s) => s.resetPanelSize);

  const [cols, setCols] = useState(4);
  const [rows, setRows] = useState(2);
  const [tool, setTool] = useState<SpriteEditorTool>('transform');
  const [hoverHandle, setHoverHandle] = useState<SliceHandle | null>(null);
  const [snapGuide, setSnapGuide] = useState<SnapGuide | null>(null);
  const [editing, setEditing] = useState<{ prop: TransformProp; text: string } | null>(null);
  const [draftRect, setDraftRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [fileDragOver, setFileDragOver] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<SliceDragState | null>(null);
  const shiftHeldRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const fileDragDepthRef = useRef(0);

  const sel = slices.find((s) => s.id === selectedSliceId) ?? null;

  const applyDragAt = (d: SliceDragState, pt: { x: number; y: number }, useShift: boolean) => {
    const c = canvasRef.current;
    if (!c) return;
    if (d.mode === 'create') {
      d.x1 = pt.x;
      d.y1 = pt.y;
      setDraftRect({ x0: d.x0, y0: d.y0, x1: pt.x, y1: pt.y });
      setSnapGuide(null);
      return;
    }

    const store = useEditorStore.getState();
    const target = store.slices.find((s) => s.id === d.sliceId);
    if (!target) return;

    if (d.mode === 'anchor') {
      let tx = pt.x;
      let ty = pt.y;
      if (useShift) {
        const snap = snapOrthogonal(d.startCX, d.startCY, pt.x, pt.y);
        tx = snap.x;
        ty = snap.y;
        setSnapGuide({
          x0: d.startCX,
          y0: d.startCY,
          x1: tx,
          y1: ty,
          label: snap.axis,
          tagX: tx,
          tagY: ty - 16,
        });
      } else {
        setSnapGuide(null);
      }
      const { lx, ly } = canvasToSliceLocal({ x: tx, y: ty }, target);
      store.setSlicePivot(target.id, lx / Math.max(1, target.w), ly / Math.max(1, target.h));
      return;
    }

    if (d.mode === 'tx' || d.mode === 'ty' || d.mode === 'txy') {
      let dx = d.mode === 'ty' ? 0 : pt.x - d.startX;
      let dy = d.mode === 'tx' ? 0 : pt.y - d.startY;
      if (d.mode === 'txy' && useShift) {
        const snap = snapOrthogonal(0, 0, dx, dy);
        dx = snap.x;
        dy = snap.y;
        const clampedCX = clamp(d.startCX + dx, 0, c.width);
        const clampedCY = clamp(d.startCY + dy, 0, c.height);
        setSnapGuide({
          x0: d.startCX,
          y0: d.startCY,
          x1: clampedCX,
          y1: clampedCY,
          label: snap.axis,
          tagX: clampedCX,
          tagY: clampedCY - 16,
        });
      } else {
        setSnapGuide(null);
      }
      const clampedCX = clamp(d.startCX + dx, 0, c.width);
      const clampedCY = clamp(d.startCY + dy, 0, c.height);
      store.setSliceTransform(target.id, {
        offsetX: Math.round(d.startOffsetX + (clampedCX - d.startCX)),
        offsetY: Math.round(d.startOffsetY + (clampedCY - d.startCY)),
      });
      return;
    }

    if (d.mode === 'sx') {
      const dx = pt.x - d.startX;
      const dy = pt.y - d.startY;
      const delta = (dx * d.ux.x + dy * d.ux.y) / 55;
      store.setSliceTransform(target.id, { scaleX: Math.round(clamp(d.startSX + delta, 0.2, 3) * 100) / 100 });
      setSnapGuide(null);
      return;
    }

    if (d.mode === 'sy') {
      const dx = pt.x - d.startX;
      const dy = pt.y - d.startY;
      const delta = (dx * d.uy.x + dy * d.uy.y) / 55;
      store.setSliceTransform(target.id, { scaleY: Math.round(clamp(d.startSY + delta, 0.2, 3) * 100) / 100 });
      setSnapGuide(null);
      return;
    }

    if (d.mode === 'sz') {
      const dx = pt.x - d.startX;
      const dy = pt.y - d.startY;
      const rat = clamp(1 + (dx * d.uz.x + dy * d.uz.y) / 60, 0.2, 3);
      store.setSliceTransform(target.id, {
        scaleX: Math.round(clamp(d.startSX * rat, 0.2, 3) * 100) / 100,
        scaleY: Math.round(clamp(d.startSY * rat, 0.2, 3) * 100) / 100,
      });
      setSnapGuide(null);
      return;
    }

    if (d.mode === 'rot') {
      const ca = Math.atan2(pt.y - d.cy, pt.x - d.cx);
      let step = ca - d.prevPtrAngle;
      if (step > Math.PI) step -= Math.PI * 2;
      if (step < -Math.PI) step += Math.PI * 2;
      d.prevPtrAngle = ca;
      d.accumDeg += (step * 180) / Math.PI;
      const rawRot = normalizeDeg(d.startRot + d.accumDeg);
      const nextRot = useShift ? snapAngle(rawRot, 90) : Math.round(rawRot);
      store.setSliceTransform(target.id, { rotation: nextRot });
      if (useShift) {
        setSnapGuide({
          x0: d.cx,
          y0: d.cy,
          x1: d.cx,
          y1: d.cy,
          label: `SNAP ${nextRot}°`,
          tagX: d.cx,
          tagY: d.cy - 60,
        });
      } else {
        setSnapGuide(null);
      }
    }
  };

  useEffect(() => {
    const onKeyChange = (e: KeyboardEvent) => {
      if (shiftHeldRef.current === e.shiftKey) return;
      shiftHeldRef.current = e.shiftKey;
      if (dragRef.current && lastPtRef.current) {
        applyDragAt(dragRef.current, lastPtRef.current, e.shiftKey);
      }
    };
    const onBlur = () => {
      shiftHeldRef.current = false;
      setSnapGuide(null);
    };
    window.addEventListener('keydown', onKeyChange);
    window.addEventListener('keyup', onKeyChange);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyChange);
      window.removeEventListener('keyup', onKeyChange);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== sheetCanvas.width || canvas.height !== sheetCanvas.height) {
      canvas.width = sheetCanvas.width;
      canvas.height = sheetCanvas.height;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(sheetCanvas, 0, 0);

    const transformed = slices.filter(isSliceTransformed);
    // Clear original regions for transformed slices so they don't ghost underneath
    for (const s of transformed) {
      ctx.clearRect(s.x, s.y, s.w, s.h);
    }
    // Draw transformed source outline faintly for selected transformed slice
    if (sel && isSliceTransformed(sel)) {
      ctx.save();
      ctx.strokeStyle = 'rgba(148,163,184,0.48)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);
      ctx.restore();
    }
    // Draw transformed sprites (selected drawn last so it sits on top)
    const drawOrder = [
      ...transformed.filter((s) => s.id !== selectedSliceId),
      ...transformed.filter((s) => s.id === selectedSliceId),
    ];
    for (const s of drawOrder) {
      const { cx, cy } = getSliceCenter(s);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((s.rotation * Math.PI) / 180);
      ctx.scale(s.scaleX, s.scaleY);
      ctx.drawImage(sheetCanvas, s.x, s.y, s.w, s.h, -s.w * s.pivotX, -s.h * s.pivotY, s.w, s.h);
      ctx.restore();
    }

    // Draw bounding boxes, labels, and anchors
    for (const s of slices) {
      const isSel = s.id === selectedSliceId;
      const { cx, cy } = getSliceCenter(s);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((s.rotation * Math.PI) / 180);
      ctx.scale(s.scaleX, s.scaleY);
      const rx = -s.w * s.pivotX;
      const ry = -s.h * s.pivotY;
      ctx.fillStyle = isSel ? 'rgba(59,130,246,0.16)' : 'rgba(148,163,184,0.08)';
      ctx.fillRect(rx, ry, s.w, s.h);
      ctx.strokeStyle = isSel ? '#3b82f6' : 'rgba(100,116,139,0.85)';
      ctx.lineWidth = (isSel ? 2.2 : 1.2) / Math.max(0.2, Math.min(Math.abs(s.scaleX), Math.abs(s.scaleY)));
      ctx.setLineDash(isSel ? [] : [4, 3]);
      ctx.strokeRect(rx, ry, s.w, s.h);
      ctx.restore();

      const bb = getSliceBoundsAABB(s);
      ctx.save();
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      const tw = ctx.measureText(s.name).width + 8;
      ctx.fillStyle = isSel ? '#2563eb' : 'rgba(15,23,42,0.75)';
      const lx = clamp(bb.minX, 0, Math.max(0, canvas.width - tw));
      const ly = Math.max(0, bb.minY - 16);
      ctx.fillRect(lx, ly, tw, 16);
      ctx.fillStyle = '#fff';
      ctx.fillText(s.name, lx + 4, ly + 12);

      ctx.beginPath();
      ctx.arc(cx, cy, isSel ? 7 : 4, 0, Math.PI * 2);
      ctx.fillStyle = isSel ? 'rgba(245,158,11,0.4)' : 'rgba(255,255,255,0.6)';
      ctx.fill();
      ctx.strokeStyle = isSel ? '#f59e0b' : '#0f172a';
      ctx.lineWidth = isSel ? 2 : 1.2;
      ctx.stroke();
      if (isSel) {
        ctx.beginPath();
        ctx.moveTo(cx - 11, cy);
        ctx.lineTo(cx + 11, cy);
        ctx.moveTo(cx, cy - 11);
        ctx.lineTo(cx, cy + 11);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Active transform gizmo for selected slice
    if (sel && !manualSliceMode) {
      const g = getSliceGizmo(sel);
      const dragMode = dragRef.current?.mode;
      const ah =
        dragMode && dragMode !== 'create' ? dragMode : hoverHandle;
      ctx.save();
      if (tool === 'transform') {
        ctx.beginPath();
        ctx.moveTo(g.ox, g.oy);
        ctx.lineTo(g.txEnd.x, g.txEnd.y);
        ctx.strokeStyle = AXIS_X;
        ctx.lineWidth = ah === 'tx' || ah === 'txy' ? 3.8 : 2.5;
        ctx.stroke();
        drawTag(ctx, 'X', g.txEnd.x + 12, g.txEnd.y, AXIS_X);

        ctx.beginPath();
        ctx.moveTo(g.ox, g.oy);
        ctx.lineTo(g.tyEnd.x, g.tyEnd.y);
        ctx.strokeStyle = AXIS_Y;
        ctx.lineWidth = ah === 'ty' || ah === 'txy' ? 3.8 : 2.5;
        ctx.stroke();
        drawTag(ctx, 'Y', g.tyEnd.x, g.tyEnd.y - 12, AXIS_Y);
      } else if (tool === 'scale') {
        ctx.beginPath();
        ctx.moveTo(g.ox, g.oy);
        ctx.lineTo(g.ox + g.ux.x * 28, g.oy + g.ux.y * 28);
        ctx.lineTo(g.ox + g.uz.x * 34, g.oy + g.uz.y * 34);
        ctx.lineTo(g.ox + g.uy.x * 28, g.oy + g.uy.y * 28);
        ctx.closePath();
        ctx.fillStyle = ah === 'sz' ? 'rgba(59,130,246,0.34)' : 'rgba(59,130,246,0.14)';
        ctx.fill();
        const axes: Array<[{ x: number; y: number }, string, string, boolean]> = [
          [g.sxEnd, AXIS_X, 'X', ah === 'sx' || ah === 'sz'],
          [g.syEnd, AXIS_Y, 'Y', ah === 'sy' || ah === 'sz'],
          [g.szEnd, AXIS_Z, 'Z(XY)', ah === 'sz'],
        ];
        for (const [end, col, lbl, act] of axes) {
          ctx.beginPath();
          ctx.moveTo(g.ox, g.oy);
          ctx.lineTo(end.x, end.y);
          ctx.strokeStyle = col;
          ctx.lineWidth = act ? 3.6 : 2.4;
          ctx.stroke();
          ctx.fillStyle = col;
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.2;
          ctx.fillRect(end.x - 5, end.y - 5, 10, 10);
          ctx.strokeRect(end.x - 5, end.y - 5, 10, 10);
          drawTag(ctx, lbl, end.x + (lbl === 'Z(XY)' ? 23 : 13), end.y - (lbl === 'Y' ? 13 : 0), col);
        }
      } else if (tool === 'rotation') {
        const hr = ah === 'rot';
        ctx.beginPath();
        ctx.arc(g.ox, g.oy, g.rotRadius, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(15,23,42,0.5)';
        ctx.lineWidth = hr ? 6 : 4.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(g.ox, g.oy, g.rotRadius, 0, Math.PI * 2);
        ctx.strokeStyle = hr ? '#fbbf24' : ROT_COLOR;
        ctx.lineWidth = hr ? 3.8 : 2.4;
        ctx.stroke();
        ctx.beginPath();
        ctx.setLineDash([4, 3]);
        ctx.moveTo(g.ox, g.oy);
        ctx.lineTo(g.rotKnob.x, g.rotKnob.y);
        ctx.strokeStyle = ROT_COLOR;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(g.rotKnob.x, g.rotKnob.y, hr ? 8 : 6, 0, Math.PI * 2);
        ctx.fillStyle = hr ? '#fff' : ROT_COLOR;
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        drawTag(ctx, `${Math.round(sel.rotation)}°`, g.ox, g.oy - g.rotRadius - 13, '#b45309');
      }
      ctx.restore();
    }

    if (snapGuide) {
      ctx.save();
      if (snapGuide.x0 !== snapGuide.x1 || snapGuide.y0 !== snapGuide.y1) {
        ctx.beginPath();
        ctx.setLineDash([4, 3]);
        ctx.moveTo(snapGuide.x0, snapGuide.y0);
        ctx.lineTo(snapGuide.x1, snapGuide.y1);
        ctx.strokeStyle = '#06b6d4';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      drawTag(
        ctx,
        snapGuide.label,
        clamp(snapGuide.tagX, 28, Math.max(28, canvas.width - 28)),
        clamp(snapGuide.tagY, 12, Math.max(12, canvas.height - 12)),
        '#0891b2',
      );
      ctx.restore();
    }

    if (draftRect) {
      const rx = Math.min(draftRect.x0, draftRect.x1);
      const ry = Math.min(draftRect.y0, draftRect.y1);
      ctx.save();
      ctx.fillStyle = 'rgba(34,197,94,0.18)';
      ctx.fillRect(rx, ry, Math.abs(draftRect.x1 - draftRect.x0), Math.abs(draftRect.y1 - draftRect.y0));
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(rx, ry, Math.abs(draftRect.x1 - draftRect.x0), Math.abs(draftRect.y1 - draftRect.y0));
      ctx.restore();
    }
  }, [sheetCanvas, sheetVersion, slices, selectedSliceId, sel, manualSliceMode, tool, hoverHandle, snapGuide, draftRect]);

  const coords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return {
      x: clamp((e.clientX - r.left) * (c.width / r.width), 0, c.width),
      y: clamp((e.clientY - r.top) * (c.height / r.height), 0, c.height),
      tolScale: clamp(c.width / Math.max(1, r.width), 0.75, 2.5),
    };
  };

  const cursorForHandle = (h: SliceHandle | null): string => {
    if (manualSliceMode) return 'crosshair';
    if (!h) return 'default';
    if (h === 'anchor') return 'crosshair';
    if (h === 'rot') return 'grab';
    return 'move';
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    shiftHeldRef.current = e.shiftKey;
    const { x, y, tolScale } = coords(e);
    const pt = { x, y };
    lastPtRef.current = pt;

    if (manualSliceMode) {
      dragRef.current = { mode: 'create', x0: x, y0: y, x1: x, y1: y };
      setDraftRect({ x0: x, y0: y, x1: x, y1: y });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (sel) {
      const h = hitTestSliceGizmo(pt, sel, tool, tolScale);
      if (h) {
        const g = getSliceGizmo(sel);
        if (h === 'anchor') {
          dragRef.current = { mode: 'anchor', sliceId: sel.id, startCX: g.ox, startCY: g.oy };
        } else if (h === 'tx' || h === 'ty' || h === 'txy') {
          dragRef.current = {
            mode: h,
            sliceId: sel.id,
            startX: x,
            startY: y,
            startOffsetX: sel.offsetX,
            startOffsetY: sel.offsetY,
            startCX: g.ox,
            startCY: g.oy,
          };
        } else if (h === 'sx' || h === 'sy' || h === 'sz') {
          dragRef.current = {
            mode: h,
            sliceId: sel.id,
            startX: x,
            startY: y,
            startSX: sel.scaleX,
            startSY: sel.scaleY,
            ux: g.ux,
            uy: g.uy,
            uz: g.uz,
          };
        } else {
          dragRef.current = {
            mode: 'rot',
            sliceId: sel.id,
            cx: g.ox,
            cy: g.oy,
            startRot: sel.rotation,
            prevPtrAngle: Math.atan2(y - g.oy, x - g.ox),
            accumDeg: 0,
          };
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }

    const hit = hitTestSlice(pt, slices);
    if (hit) {
      selectSlice(hit.id);
      const { cx, cy } = getSliceCenter(hit);
      if (Math.hypot(x - cx, y - cy) <= 10 * tolScale) {
        dragRef.current = { mode: 'anchor', sliceId: hit.id, startCX: cx, startCY: cy };
        e.currentTarget.setPointerCapture(e.pointerId);
      } else if (tool === 'transform') {
        dragRef.current = {
          mode: 'txy',
          sliceId: hit.id,
          startX: x,
          startY: y,
          startOffsetX: hit.offsetX,
          startOffsetY: hit.offsetY,
          startCX: cx,
          startCY: cy,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    shiftHeldRef.current = e.shiftKey;
    const { x, y, tolScale } = coords(e);
    const pt = { x, y };
    lastPtRef.current = pt;
    const d = dragRef.current;

    if (!d) {
      const h = sel && !manualSliceMode ? hitTestSliceGizmo(pt, sel, tool, tolScale) : null;
      if (h !== hoverHandle) setHoverHandle(h);
      e.currentTarget.style.cursor = cursorForHandle(h);
      return;
    }

    applyDragAt(d, pt, e.shiftKey);
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDraftRect(null);
    setSnapGuide(null);
    if (d?.mode === 'create') {
      const w = Math.abs(d.x1 - d.x0);
      const h = Math.abs(d.y1 - d.y0);
      if (w >= 10 && h >= 10) {
        addManualSlice(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), w, h);
      }
    }
  };

  const startPivotScrub = (key: 'pivotX' | 'pivotY', e: React.PointerEvent<HTMLSpanElement>) => {
    if (!sel) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startVal = sel[key];
    const sliceId = sel.id;
    const onMove = (ev: PointerEvent) => {
      const cur = useEditorStore.getState().slices.find((s) => s.id === sliceId);
      if (!cur) return;
      const factor = ev.shiftKey ? 0.2 : 1;
      const nv = clamp(startVal + (ev.clientX - startX) * 0.005 * factor, 0, 1);
      setSlicePivot(sliceId, key === 'pivotX' ? nv : cur.pivotX, key === 'pivotY' ? nv : cur.pivotY);
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  const applyTransformProp = (sliceId: string, prop: TransformProp, val: number) => {
    if (Number.isNaN(val)) return;
    if (prop === 'scaleZ') {
      const nv = Math.round(clamp(val, 0.2, 3) * 100) / 100;
      setSliceTransform(sliceId, { scaleX: nv, scaleY: nv });
    } else if (prop === 'scaleX' || prop === 'scaleY') {
      const nv = Math.round(clamp(val, 0.2, 3) * 100) / 100;
      setSliceTransform(sliceId, { [prop]: nv });
    } else if (prop === 'rotation') {
      setSliceTransform(sliceId, { rotation: val });
    } else {
      setSliceTransform(sliceId, { [prop]: Math.round(val) });
    }
  };

  const startTransformScrub = (prop: TransformProp, startVal: number, e: React.PointerEvent<HTMLSpanElement>) => {
    if (!sel) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const sliceId = sel.id;
    const isScale = prop.startsWith('scale');
    const sens = isScale ? 0.01 : 0.7;
    const onMove = (ev: PointerEvent) => {
      const factor = ev.shiftKey ? 0.2 : 1;
      const nv = startVal + (ev.clientX - startX) * sens * factor;
      applyTransformProp(sliceId, prop, isScale ? Math.round(nv * 100) / 100 : Math.round(nv));
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  const renderTransformField = (
    prop: TransformProp,
    id: string,
    label: string,
    color: string,
    step: number,
    value: number | string,
    defVal: number,
  ) => {
    const numVal = typeof value === 'string' ? parseFloat(value) : value;
    const isEditing = editing?.prop === prop;
    const displayVal = sel ? (isEditing ? editing.text : value) : '';
    const showReset = !!sel && Math.abs(numVal - defVal) >= 0.005;
    return (
      <div key={prop} className="num-field">
        <span
          className="scrub-lbl"
          style={{ color }}
          onPointerDown={(e) => startTransformScrub(prop, numVal, e)}
        >
          {label}
        </span>
        <input
          id={id}
          type="number"
          step={step}
          disabled={!sel}
          value={displayVal}
          onFocus={() => setEditing({ prop, text: String(value) })}
          onChange={(e) => {
            const raw = e.target.value;
            setEditing({ prop, text: raw });
            const parsed = parseFloat(raw);
            if (sel && !Number.isNaN(parsed)) applyTransformProp(sel.id, prop, parsed);
          }}
          onBlur={(e) => {
            const parsed = parseFloat(e.target.value);
            setEditing(null);
            if (sel && !Number.isNaN(parsed)) applyTransformProp(sel.id, prop, parsed);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        {showReset && sel && (
          <button
            type="button"
            className="rst-btn"
            aria-label={`Reset ${label}`}
            onClick={() => {
              applyTransformProp(sel.id, prop, defVal);
              showToast(`${label} → ${defVal}`);
            }}
          >
            ↺
          </button>
        )}
      </div>
    );
  };

  const loadSheetFile = (f: File) => {
    const isImage = f.type.startsWith('image/') || /\.(png|webp|jpe?g|gif)$/i.test(f.name);
    if (!isImage) {
      showToast('Drop PNG / image file');
      return;
    }
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      const sc = Math.min(1, 720 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * sc);
      c.height = Math.round(img.height * sc);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      setSheetCanvas(c, true);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      showToast('Failed to load image');
    };
    img.src = url;
  };

  const onFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) loadSheetFile(f);
  };

  const onStageDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    fileDragDepthRef.current += 1;
    setFileDragOver(true);
  };

  const onStageDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const onStageDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1);
    if (fileDragDepthRef.current === 0) setFileDragOver(false);
  };

  const onStageDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.files?.length) {
      fileDragDepthRef.current = 0;
      setFileDragOver(false);
      return;
    }
    e.preventDefault();
    fileDragDepthRef.current = 0;
    setFileDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) loadSheetFile(f);
  };

  const matchPreset = sel
    ? PIVOT_PRESETS.find((p) => Math.abs(p.x - sel.pivotX) < 0.04 && Math.abs(p.y - sel.pivotY) < 0.04)
    : null;
  const selTransformed = !!sel && isSliceTransformed(sel);
  const scaleZ = sel ? (sel.scaleX + sel.scaleY) / 2 : 1;

  return (
    <section
      className="slicer-grid"
      style={{ gridTemplateColumns: `minmax(280px, 1fr) 6px ${panelSizes.slicerRightW}px` }}
    >
      <div
        className="panel"
        onDragEnter={onStageDragEnter}
        onDragOver={onStageDragOver}
        onDragLeave={onStageDragLeave}
        onDrop={onStageDrop}
      >
        <div className="panel-header">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <label className="btn" style={{ cursor: 'pointer' }}>
              Upload PNG
              <input id="slicerFileInput" type="file" accept="image/png,image/webp,image/*" hidden onChange={onFileUpload} />
            </label>
            <button id="autoSliceBtn" type="button" className="btn btn-primary" onClick={() => runAutoSlice(false)}>
              Auto Slice
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 6px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--content)' }}>
              <span style={{ color: 'var(--muted-foreground)' }}>Grid</span>
              <input type="number" min={1} max={12} value={cols} onChange={(e) => setCols(parseInt(e.target.value, 10) || 4)} className="text-input mono" style={{ width: 34, padding: '2px 4px', textAlign: 'center' }} />
              <span>×</span>
              <input type="number" min={1} max={12} value={rows} onChange={(e) => setRows(parseInt(e.target.value, 10) || 2)} className="text-input mono" style={{ width: 34, padding: '2px 4px', textAlign: 'center' }} />
              <button type="button" className="btn btn-sm" onClick={() => runGridSlice(cols, rows)}>Apply</button>
            </div>
            <button
              id="manualSliceToolBtn"
              type="button"
              className={`btn ${manualSliceMode ? 'btn-success' : ''}`}
              onClick={() => toggleFlag('manualSliceMode')}
            >
              Manual Select: {manualSliceMode ? 'ON' : 'OFF'}
            </button>
          </div>
          <button type="button" className="btn btn-ghost btn-danger-text" onClick={clearSlices}>
            Clear
          </button>
        </div>

        <div className={`slicer-stage checker-bg ${fileDragOver ? 'drag-over' : ''}`}>
          <div className="viewport-toolbar">
            {SLICE_TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                title={t.title}
                className={`tool-btn ${!manualSliceMode && tool === t.id ? 'active' : ''}`}
                onClick={() => {
                  setTool(t.id);
                  if (manualSliceMode) toggleFlag('manualSliceMode');
                }}
              >
                <span>{t.glyph}</span>
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          <canvas
            ref={canvasRef}
            id="slicerCanvas"
            className="slicer-canvas"
            style={{ cursor: cursorForHandle(hoverHandle) }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={() => {
              if (!dragRef.current) setHoverHandle(null);
            }}
          />

          {fileDragOver && (
            <div id="slicerDropOverlay" className="slicer-drop-overlay">
              <span>Drop Image</span>
            </div>
          )}
        </div>

        <div className="panel-footer">
          <span className="mono">{sheetCanvas.width} × {sheetCanvas.height} px · {slices.length} slices</span>
        </div>
      </div>

      <PanelResizer
        direction="col"
        invert
        label="Resize sprite editor panel"
        value={panelSizes.slicerRightW}
        onChange={(v) => setPanelSize('slicerRightW', v)}
        onReset={() => resetPanelSize('slicerRightW')}
      />

      <aside className="panel">
        <div className="panel-header">
          <span className="panel-title">Slice &amp; Anchor Point</span>
          <span className="mono" style={{ color: 'var(--muted-foreground)' }}>{slices.length} parts</span>
        </div>

        <div style={{ padding: 11, borderBottom: '1px solid var(--border)', background: 'var(--content)', display: 'flex', flexDirection: 'column', gap: 11, opacity: sel ? 1 : 0.5 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              id="sliceNameInput"
              type="text"
              className="text-input"
              placeholder="Part name"
              value={sel?.name ?? ''}
              disabled={!sel}
              onChange={(e) => sel && renameSlice(sel.id, e.target.value)}
            />
            <button type="button" className="btn btn-danger-text" disabled={!sel} onClick={deleteSelectedSlice}>
              Hapus
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="anchor-grid-box" aria-label="Anchor Point 3x3 Grid">
              <div className="anchor-cross" />
              <div className="anchor-dots">
                {PIVOT_PRESETS.map((p) => {
                  const active = !!sel && Math.abs(p.x - sel.pivotX) < 0.04 && Math.abs(p.y - sel.pivotY) < 0.04;
                  return (
                    <button
                      key={p.name}
                      type="button"
                      title={p.name}
                      className={`anchor-dot ${active ? 'active' : ''}`}
                      style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                      onClick={() => {
                        if (!sel) return;
                        setSlicePivot(sel.id, p.x, p.y);
                        showToast(`${sel.name} → ${p.name}`);
                      }}
                    />
                  );
                })}
              </div>
            </div>

            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontWeight: 600 }}>
                {sel ? (matchPreset ? matchPreset.name : `Custom (${sel.pivotX.toFixed(2)}, ${sel.pivotY.toFixed(2)})`) : '—'}
              </div>
              <div className="grid-2">
                <div className="num-field">
                  <span className="scrub-lbl" onPointerDown={(e) => startPivotScrub('pivotX', e)}>X</span>
                  <input
                    type="number"
                    step={0.02}
                    min={0}
                    max={1}
                    disabled={!sel}
                    value={sel ? sel.pivotX.toFixed(2) : ''}
                    onChange={(e) => sel && setSlicePivot(sel.id, parseFloat(e.target.value) || 0, sel.pivotY)}
                  />
                </div>
                <div className="num-field">
                  <span className="scrub-lbl" onPointerDown={(e) => startPivotScrub('pivotY', e)}>Y</span>
                  <input
                    type="number"
                    step={0.02}
                    min={0}
                    max={1}
                    disabled={!sel}
                    value={sel ? sel.pivotY.toFixed(2) : ''}
                    onChange={(e) => sel && setSlicePivot(sel.id, sel.pivotX, parseFloat(e.target.value) || 0)}
                  />
                </div>
              </div>
              <div className="mono" style={{ color: 'var(--muted-foreground)', fontSize: 11 }}>
                {sel ? `${sel.x},${sel.y} · ${sel.w}×${sel.h}px` : '—'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 7, paddingTop: 9, borderTop: '1px solid var(--border)' }}>
            <div className="insp-label-row">
              <span className="insp-label">Transform (px) / Rotate (°)</span>
              {selTransformed && sel && (
                <button
                  type="button"
                  style={{ color: 'var(--primary)', fontWeight: 600, fontSize: 11 }}
                  onClick={() => {
                    resetSliceTransform(sel.id);
                    showToast(`${sel.name} reset`);
                  }}
                >
                  ↺ Reset
                </button>
              )}
            </div>
            <div className="grid-3">
              {renderTransformField('offsetX', 'sliceOffsetXNum', 'X', AXIS_X, 1, sel ? Math.round(sel.offsetX) : 0, 0)}
              {renderTransformField('offsetY', 'sliceOffsetYNum', 'Y', AXIS_Y, 1, sel ? Math.round(sel.offsetY) : 0, 0)}
              {renderTransformField('rotation', 'sliceRotNum', '°', ROT_COLOR, 1, sel ? Math.round(sel.rotation) : 0, 0)}
            </div>
            <span className="insp-label">Scale (×)</span>
            <div className="grid-3">
              {renderTransformField('scaleX', 'sliceScaleXNum', 'X', AXIS_X, 0.05, sel ? sel.scaleX.toFixed(2) : '1.00', 1)}
              {renderTransformField('scaleY', 'sliceScaleYNum', 'Y', AXIS_Y, 0.05, sel ? sel.scaleY.toFixed(2) : '1.00', 1)}
              {renderTransformField('scaleZ', 'sliceScaleZNum', 'Z', AXIS_Z, 0.05, scaleZ.toFixed(2), 1)}
            </div>
          </div>
        </div>

        <div className="assets-grid thin-scroll" style={{ flex: 1, minHeight: 0, maxHeight: 'none' }}>
          {slices.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`asset-card ${s.id === selectedSliceId ? 'active' : ''}`}
              onClick={() => selectSlice(s.id)}
            >
              <SliceThumb slice={s} sheetCanvas={sheetCanvas} sheetVersion={sheetVersion} />
              <span>{s.name}</span>
            </button>
          ))}
        </div>

        <div className="panel-footer">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setSheetCanvas(createDemoSpriteSheetCanvas(), true)}
          >
            Reset Demo
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setLeftTab('assets');
              setMode('rig');
            }}
          >
            Setup / Rig →
          </button>
        </div>
      </aside>
    </section>
  );
}
