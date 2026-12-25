import { useEffect, useMemo, useRef, useState } from 'react';
import { clamp, computePoseForTime, getPlayEnd } from '../engine/math';
import {
  computeCharacterBounds,
  drawCharacter,
  renderSpriteSheetToCanvas,
} from '../engine/renderer';
import { useEditorStore } from '../store/useEditorStore';
import { PanelResizer } from './PanelResizer';

const MIN_FRAMES = 1;
const MAX_FRAMES = 30;

export function ExportView() {
  const animations = useEditorStore((s) => s.animations);
  const currentAnimId = useEditorStore((s) => s.currentAnimId);
  const bones = useEditorStore((s) => s.bones);
  const sheetCanvas = useEditorStore((s) => s.sheetCanvas);
  const slices = useEditorStore((s) => s.slices);
  const easing = useEditorStore((s) => s.easing);
  const vfxTextures = useEditorStore((s) => s.vfxTextures);
  const vfxTexVersion = useEditorStore((s) => s.vfxTexVersion);
  const panelSizes = useEditorStore((s) => s.panelSizes);
  const setPanelSize = useEditorStore((s) => s.setPanelSize);
  const resetPanelSize = useEditorStore((s) => s.resetPanelSize);

  const [animId, setAnimId] = useState(currentAnimId);
  const [frames, setFrames] = useState(8);
  const [framesDraft, setFramesDraft] = useState('8');
  const [editingFrames, setEditingFrames] = useState(false);
  const [layout, setLayout] = useState<'grid' | 'strip'>('grid');
  const [cellMode, setCellMode] = useState<'matchAll' | 'single'>('matchAll');
  const [previewGrid, setPreviewGrid] = useState(false);
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const [previewTime, setPreviewTime] = useState(0);
  const [resLabel, setResLabel] = useState('—');

  const sheetCanvasRef = useRef<HTMLCanvasElement>(null);
  const animCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewTimeRef = useRef(0);
  const resolvedAnimId = animations[animId] ? animId : currentAnimId;
  const activeAnim = animations[resolvedAnimId];
  const activeDur = activeAnim ? getPlayEnd(activeAnim) : 2;

  // Compute stable union bounding box so live animation preview stays centered without jitter or clipping.
  const previewBounds = useMemo(() => {
    if (!activeAnim || !bones.length) {
      return { minX: -80, minY: -120, maxX: 80, maxY: 100 };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const include = (bb: { minX: number; minY: number; maxX: number; maxY: number }) => {
      if (bb.minX < minX) minX = bb.minX;
      if (bb.minY < minY) minY = bb.minY;
      if (bb.maxX > maxX) maxX = bb.maxX;
      if (bb.maxY > maxY) maxY = bb.maxY;
    };
    const steps = 16;
    const clips = cellMode === 'matchAll' ? Object.values(animations) : [activeAnim];
    for (const clip of clips) {
      const endT = getPlayEnd(clip);
      for (let i = 0; i <= steps; i++) {
        const t = (endT * i) / steps;
        include(computeCharacterBounds(bones, slices, computePoseForTime(bones, clip, t, easing)));
      }
    }
    if (!Number.isFinite(minX)) return { minX: -80, minY: -120, maxX: 80, maxY: 100 };
    return { minX, minY, maxX, maxY };
  }, [activeAnim, animations, bones, slices, easing, cellMode]);

  useEffect(() => {
    previewTimeRef.current = 0;
    setPreviewTime(0);
  }, [resolvedAnimId]);

  // Render sprite sheet preview in right panel.
  useEffect(() => {
    const c = sheetCanvasRef.current;
    const anim = animations[resolvedAnimId];
    if (!c || !anim) return;
    const res = renderSpriteSheetToCanvas(
      c,
      bones,
      sheetCanvas,
      slices,
      resolvedAnimId,
      anim,
      frames,
      layout,
      easing,
      { drawGuides: previewGrid, cellMode, allAnimations: animations, vfxTextures },
    );
    setResLabel(`${res.sw} × ${res.sh} px`);
  }, [animations, resolvedAnimId, bones, sheetCanvas, slices, frames, layout, easing, previewGrid, cellMode, vfxTextures, vfxTexVersion]);

  // Live animation preview playback inside center viewport.
  useEffect(() => {
    const drawFrame = (t: number) => {
      const canvas = animCanvasRef.current;
      const anim = animations[resolvedAnimId];
      if (!canvas || !anim) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(120, Math.round(rect.width));
      const h = Math.max(120, Math.round(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const bw = Math.max(24, previewBounds.maxX - previewBounds.minX);
      const bh = Math.max(24, previewBounds.maxY - previewBounds.minY);
      const fit = clamp(Math.min((w - 56) / bw, (h - 56) / bh), 0.2, 1.5);
      const midX = (previewBounds.minX + previewBounds.maxX) * 0.5;
      const midY = (previewBounds.minY + previewBounds.maxY) * 0.5;
      const rx = w * 0.5 - midX * fit;
      const ry = h * 0.5 - midY * fit;

      const pose = computePoseForTime(bones, anim, t, easing);
      drawCharacter(ctx, bones, rx, ry, fit, {
        sheetCanvas,
        slices,
        poseOverride: pose,
        showBones: false,
        drawGizmoFlag: false,
        anim,
        time: t,
        easing,
        vfxTextures,
      });
    };

    let raf = 0;
    let lastTs = performance.now();
    let lastUiUpdate = 0;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => drawFrame(previewTimeRef.current)) : null;
    if (ro && animCanvasRef.current) ro.observe(animCanvasRef.current);

    drawFrame(previewTimeRef.current);

    const tick = (ts: number) => {
      const dt = Math.min(0.1, (ts - lastTs) / 1000);
      lastTs = ts;
      if (previewPlaying && activeDur > 0.01) {
        previewTimeRef.current = (previewTimeRef.current + dt) % activeDur;
        if (ts - lastUiUpdate > 60) {
          setPreviewTime(previewTimeRef.current);
          lastUiUpdate = ts;
        }
      }
      drawFrame(previewTimeRef.current);
      if (previewPlaying) raf = requestAnimationFrame(tick);
    };
    if (previewPlaying) raf = requestAnimationFrame(tick);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [animations, resolvedAnimId, activeDur, bones, sheetCanvas, slices, easing, previewBounds, previewPlaying, vfxTextures, vfxTexVersion]);

  const commitFrames = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    const next = Number.isNaN(parsed) ? frames : clamp(parsed, MIN_FRAMES, MAX_FRAMES);
    setFrames(next);
    setFramesDraft(String(next));
    setEditingFrames(false);
    return next;
  };

  const downloadPng = () => {
    const anim = animations[resolvedAnimId];
    if (!anim) return;
    const activeFrames = editingFrames ? commitFrames(framesDraft) : frames;
    // Always export to a fresh offscreen canvas with drawGuides=false so the PNG never contains #0/#1 labels or grid lines.
    const exportCanvas = document.createElement('canvas');
    renderSpriteSheetToCanvas(
      exportCanvas,
      bones,
      sheetCanvas,
      slices,
      resolvedAnimId,
      anim,
      activeFrames,
      layout,
      easing,
      { drawGuides: false, cellMode, allAnimations: animations, vfxTextures },
    );
    const a = document.createElement('a');
    a.download = `spritesheet_${resolvedAnimId}.png`;
    a.href = exportCanvas.toDataURL('image/png');
    a.click();
  };

  return (
    <section
      className="export-grid"
      style={{
        gridTemplateColumns: `${panelSizes.exportLeftW}px 6px minmax(240px, 1fr) 6px ${panelSizes.exportRightW}px`,
      }}
    >
      <aside className="panel" style={{ padding: 10, gap: 11 }}>
        <div className="panel-title" style={{ paddingBottom: 7, borderBottom: '2px solid var(--border)' }}>
          Sprite Sheet
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="insp-label">Animasi</span>
          <select id="expAnimSelect" className="select-input" value={resolvedAnimId} onChange={(e) => setAnimId(e.target.value)}>
            {Object.entries(animations).map(([id, data]) => (
              <option key={id} value={id}>{data.name}</option>
            ))}
          </select>
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: '94px minmax(0, 1fr)', gap: 6 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="insp-label" style={{ whiteSpace: 'nowrap' }}>Frames (1–{MAX_FRAMES})</span>
            <input
              id="expFramesInput"
              type="number"
              min={MIN_FRAMES}
              max={MAX_FRAMES}
              value={editingFrames ? framesDraft : String(frames)}
              onFocus={() => {
                setEditingFrames(true);
                setFramesDraft(String(frames));
              }}
              onChange={(e) => {
                const raw = e.target.value;
                setFramesDraft(raw);
                const parsed = Number.parseInt(raw, 10);
                if (!Number.isNaN(parsed)) setFrames(clamp(parsed, MIN_FRAMES, MAX_FRAMES));
              }}
              onBlur={(e) => commitFrames(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              className="text-input mono"
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="insp-label">Layout</span>
            <select className="select-input" value={layout} onChange={(e) => setLayout(e.target.value as 'grid' | 'strip')}>
              <option value="grid">Grid (4 kolom)</option>
              <option value="strip">Horizontal Strip</option>
            </select>
          </label>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="insp-label">Cell Size (1:1)</span>
          <select
            id="expCellModeSelect"
            className="select-input"
            value={cellMode}
            onChange={(e) => setCellMode(e.target.value as 'matchAll' | 'single')}
          >
            <option value="matchAll">Match All Anims (1:1)</option>
            <option value="single">Fit This Anim (1:1)</option>
          </select>
        </label>

        <label className="mocap-check" style={{ color: 'var(--muted-foreground)' }}>
          <input
            id="expPreviewGridCheck"
            type="checkbox"
            checked={previewGrid}
            onChange={(e) => setPreviewGrid(e.target.checked)}
          />
          <span>Preview Grid</span>
        </label>

        <button id="downloadSheetBtn" type="button" className="btn btn-primary" style={{ padding: '8px 12px' }} onClick={downloadPng}>
          Download PNG
        </button>
      </aside>

      <PanelResizer
        direction="col"
        label="Resize export settings panel"
        value={panelSizes.exportLeftW}
        onChange={(v) => setPanelSize('exportLeftW', v)}
        onReset={() => resetPanelSize('exportLeftW')}
      />

      <div className="panel">
        <div className="panel-header panel-header-muted">
          <span className="panel-title">Animation Preview</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
              {previewTime.toFixed(2)}s / {activeDur.toFixed(2)}s
            </span>
            <button
              id="expPreviewPlayBtn"
              type="button"
              className={`btn btn-icon ${previewPlaying ? 'btn-success' : ''}`}
              title={previewPlaying ? 'Pause preview' : 'Play preview'}
              aria-label={previewPlaying ? 'Pause preview' : 'Play preview'}
              onClick={() => setPreviewPlaying((p) => !p)}
            >
              {previewPlaying ? (
                <svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor" aria-hidden="true">
                  <rect x="0" y="0" width="3" height="12" />
                  <rect x="7" y="0" width="3" height="12" />
                </svg>
              ) : (
                <svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor" aria-hidden="true">
                  <polygon points="0,0 10,6 0,12" />
                </svg>
              )}
            </button>
          </div>
        </div>
        <div className="viewport-stage checker-bg">
          <canvas ref={animCanvasRef} id="exportAnimCanvas" className="viewport-canvas" />
        </div>
      </div>

      <PanelResizer
        direction="col"
        invert
        label="Resize sprite sheet preview panel"
        value={panelSizes.exportRightW}
        onChange={(v) => setPanelSize('exportRightW', v)}
        onReset={() => resetPanelSize('exportRightW')}
      />

      <aside className="panel">
        <div className="panel-header panel-header-muted">
          <span className="panel-title">Sprite Sheet Preview</span>
          <span className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{resLabel}</span>
        </div>
        <div className="export-sheet-body checker-bg thin-scroll">
          <canvas ref={sheetCanvasRef} id="spriteSheetCanvas" className="export-sheet-canvas" />
        </div>
      </aside>
    </section>
  );
}
