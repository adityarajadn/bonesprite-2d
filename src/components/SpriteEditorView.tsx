import { useEffect, useRef, useState } from 'react';
import { PIVOT_PRESETS } from '../data/defaults';
import { createDemoSpriteSheetCanvas } from '../engine/demoArt';
import { clamp } from '../engine/math';
import { useEditorStore } from '../store/useEditorStore';
import type { SpriteSlice } from '../types/editor';

function SliceThumb({ slice, sheetCanvas, sheetVersion }: { slice: SpriteSlice; sheetCanvas: HTMLCanvasElement; sheetVersion: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    const fit = Math.min(58 / Math.max(1, slice.w), 40 / Math.max(1, slice.h));
    const dw = slice.w * fit;
    const dh = slice.h * fit;
    const ox = (64 - dw) / 2;
    const oy = (46 - dh) / 2;
    ctx.drawImage(sheetCanvas, slice.x, slice.y, slice.w, slice.h, ox, oy, dw, dh);
    ctx.beginPath();
    ctx.arc(ox + dw * slice.pivotX, oy + dh * slice.pivotY, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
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
  const deleteSelectedSlice = useEditorStore((s) => s.deleteSelectedSlice);
  const toggleFlag = useEditorStore((s) => s.toggleFlag);
  const setMode = useEditorStore((s) => s.setMode);
  const setLeftTab = useEditorStore((s) => s.setLeftTab);
  const showToast = useEditorStore((s) => s.showToast);

  const [cols, setCols] = useState(4);
  const [rows, setRows] = useState(2);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<
    | { mode: 'create'; x0: number; y0: number; x1: number; y1: number }
    | { mode: 'anchor'; sliceId: string }
    | null
  >(null);
  const [draftRect, setDraftRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);

  const sel = slices.find((s) => s.id === selectedSliceId) ?? null;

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

    for (const s of slices) {
      const isSel = s.id === selectedSliceId;
      ctx.save();
      ctx.fillStyle = isSel ? 'rgba(59,130,246,0.16)' : 'rgba(148,163,184,0.08)';
      ctx.fillRect(s.x, s.y, s.w, s.h);
      ctx.strokeStyle = isSel ? '#3b82f6' : 'rgba(100,116,139,0.85)';
      ctx.lineWidth = isSel ? 2.2 : 1.2;
      ctx.setLineDash(isSel ? [] : [4, 3]);
      ctx.strokeRect(s.x, s.y, s.w, s.h);
      ctx.setLineDash([]);
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      const tw = ctx.measureText(s.name).width + 8;
      ctx.fillStyle = isSel ? '#2563eb' : 'rgba(15,23,42,0.75)';
      ctx.fillRect(s.x, Math.max(0, s.y - 16), tw, 16);
      ctx.fillStyle = '#fff';
      ctx.fillText(s.name, s.x + 4, Math.max(12, s.y - 4));
      const ax = s.x + s.w * s.pivotX;
      const ay = s.y + s.h * s.pivotY;
      ctx.beginPath();
      ctx.arc(ax, ay, isSel ? 7 : 4, 0, Math.PI * 2);
      ctx.fillStyle = isSel ? 'rgba(245,158,11,0.4)' : 'rgba(255,255,255,0.6)';
      ctx.fill();
      ctx.strokeStyle = isSel ? '#f59e0b' : '#0f172a';
      ctx.lineWidth = isSel ? 2 : 1.2;
      ctx.stroke();
      if (isSel) {
        ctx.beginPath();
        ctx.moveTo(ax - 11, ay);
        ctx.lineTo(ax + 11, ay);
        ctx.moveTo(ax, ay - 11);
        ctx.lineTo(ax, ay + 11);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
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
  }, [sheetCanvas, sheetVersion, slices, selectedSliceId, draftRect]);

  const coords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return {
      x: clamp((e.clientX - r.left) * (c.width / r.width), 0, c.width),
      y: clamp((e.clientY - r.top) * (c.height / r.height), 0, c.height),
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = coords(e);
    if (manualSliceMode) {
      dragRef.current = { mode: 'create', x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
      setDraftRect({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (sel && Math.hypot(pt.x - (sel.x + sel.w * sel.pivotX), pt.y - (sel.y + sel.h * sel.pivotY)) <= 14) {
      dragRef.current = { mode: 'anchor', sliceId: sel.id };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    const hit = [...slices].reverse().find((s) => pt.x >= s.x && pt.x <= s.x + s.w && pt.y >= s.y && pt.y <= s.y + s.h);
    if (hit) {
      selectSlice(hit.id);
      if (Math.hypot(pt.x - (hit.x + hit.w * hit.pivotX), pt.y - (hit.y + hit.h * hit.pivotY)) <= 14) {
        dragRef.current = { mode: 'anchor', sliceId: hit.id };
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const pt = coords(e);
    if (d.mode === 'create') {
      d.x1 = pt.x;
      d.y1 = pt.y;
      setDraftRect({ x0: d.x0, y0: d.y0, x1: pt.x, y1: pt.y });
    } else {
      const target = slices.find((s) => s.id === d.sliceId);
      if (target) {
        setSlicePivot(target.id, (pt.x - target.x) / Math.max(1, target.w), (pt.y - target.y) / Math.max(1, target.h));
      }
    }
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDraftRect(null);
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
    const onMove = (ev: PointerEvent) => {
      const nv = clamp(startVal + (ev.clientX - startX) * 0.005, 0, 1);
      setSlicePivot(sel.id, key === 'pivotX' ? nv : sel.pivotX, key === 'pivotY' ? nv : sel.pivotY);
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  const onFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const img = new Image();
    img.onload = () => {
      const sc = Math.min(1, 720 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * sc);
      c.height = Math.round(img.height * sc);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      setSheetCanvas(c, true);
    };
    img.src = URL.createObjectURL(f);
  };

  const matchPreset = sel
    ? PIVOT_PRESETS.find((p) => Math.abs(p.x - sel.pivotX) < 0.04 && Math.abs(p.y - sel.pivotY) < 0.04)
    : null;

  return (
    <section className="slicer-grid">
      <div className="panel">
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

        <div className="slicer-stage checker-bg">
          <canvas
            ref={canvasRef}
            id="slicerCanvas"
            className="slicer-canvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
          />
        </div>

        <div className="panel-footer" style={{ justifyContent: 'flex-end' }}>
          <span className="mono">{sheetCanvas.width} × {sheetCanvas.height} px · {slices.length} slices</span>
        </div>
      </div>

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
                  <span className="scrub-lbl" style={{ color: '#ef4444' }} onPointerDown={(e) => startPivotScrub('pivotX', e)}>X</span>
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
                  <span className="scrub-lbl" style={{ color: '#22c55e' }} onPointerDown={(e) => startPivotScrub('pivotY', e)}>Y</span>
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
        </div>

        <div className="assets-grid thin-scroll" style={{ flex: 1, maxHeight: 270 }}>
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
