import { useEffect, useRef, useState } from 'react';
import { clamp } from '../engine/math';
import { renderSpriteSheetToCanvas } from '../engine/renderer';
import { useEditorStore } from '../store/useEditorStore';

const MIN_FRAMES = 1;
const MAX_FRAMES = 30;

export function ExportView() {
  const animations = useEditorStore((s) => s.animations);
  const currentAnimId = useEditorStore((s) => s.currentAnimId);
  const bones = useEditorStore((s) => s.bones);
  const sheetCanvas = useEditorStore((s) => s.sheetCanvas);
  const slices = useEditorStore((s) => s.slices);
  const easing = useEditorStore((s) => s.easing);
  const metaTab = useEditorStore((s) => s.metaTab);
  const setMetaTab = useEditorStore((s) => s.setMetaTab);

  const [animId, setAnimId] = useState(currentAnimId);
  const [frames, setFrames] = useState(8);
  const [framesDraft, setFramesDraft] = useState('8');
  const [editingFrames, setEditingFrames] = useState(false);
  const [layout, setLayout] = useState<'grid' | 'strip'>('grid');
  const [cellMode, setCellMode] = useState<'matchAll' | 'single'>('matchAll');
  const [previewGrid, setPreviewGrid] = useState(false);
  const [meta, setMeta] = useState({ res: '—', summary: '—', json: '', csv: '' });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const resolvedAnimId = animations[animId] ? animId : currentAnimId;

  useEffect(() => {
    const c = canvasRef.current;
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
      { drawGuides: previewGrid, cellMode, allAnimations: animations },
    );
    setMeta({
      res: `${res.sw} × ${res.sh} px`,
      summary: `${res.cols}×${res.rows} · ${res.fw}×${res.fh}px (1:1) · origin(${res.originX},${res.originY}) · ${res.activeDur.toFixed(2)}s`,
      json: res.jsonPreview,
      csv: res.csvPreview,
    });
  }, [animations, resolvedAnimId, bones, sheetCanvas, slices, frames, layout, easing, previewGrid, cellMode]);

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
      { drawGuides: false, cellMode, allAnimations: animations },
    );
    const a = document.createElement('a');
    a.download = `spritesheet_${resolvedAnimId}.png`;
    a.href = exportCanvas.toDataURL('image/png');
    a.click();
  };

  return (
    <section className="export-grid">
      <aside className="panel" style={{ padding: 12, gap: 11 }}>
        <div style={{ paddingBottom: 8, borderBottom: '1px solid var(--border)', fontWeight: 700, fontSize: 14 }}>
          Sprite Sheet
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontWeight: 600 }}>Animasi</span>
          <select id="expAnimSelect" className="select-input" value={resolvedAnimId} onChange={(e) => setAnimId(e.target.value)}>
            {Object.entries(animations).map(([id, data]) => (
              <option key={id} value={id}>{data.name}</option>
            ))}
          </select>
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: '94px minmax(0, 1fr)', gap: 6 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>Frames (1–{MAX_FRAMES})</span>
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
            <span style={{ fontWeight: 600 }}>Layout</span>
            <select className="select-input" value={layout} onChange={(e) => setLayout(e.target.value as 'grid' | 'strip')}>
              <option value="grid">Grid (4 kolom)</option>
              <option value="strip">Horizontal Strip</option>
            </select>
          </label>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontWeight: 600 }}>Cell Size (1:1)</span>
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

        <div className="mono" style={{ padding: 8, borderRadius: 8, background: 'var(--content)', border: '1px solid var(--card-border)', color: 'var(--muted-foreground)', fontSize: 11 }}>
          {meta.summary}
        </div>

        <button id="downloadSheetBtn" type="button" className="btn btn-primary" style={{ padding: '8px 12px' }} onClick={downloadPng}>
          Download PNG
        </button>
      </aside>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
        <div className="panel">
          <div className="panel-header">
            <span style={{ fontWeight: 600 }}>Sprite Sheet Preview</span>
            <span className="mono" style={{ color: 'var(--muted-foreground)' }}>{meta.res}</span>
          </div>
          <div className="checker-bg" style={{ padding: 16, overflowX: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 260 }}>
            <canvas ref={canvasRef} id="spriteSheetCanvas" style={{ borderRadius: 6, border: '1px solid var(--border)', maxWidth: '100%' }} />
          </div>
        </div>

        <div className="panel">
          <div className="panel-header" style={{ justifyContent: 'flex-start', gap: 4 }}>
            <button type="button" className={`btn btn-sm ${metaTab === 'json' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setMetaTab('json')}>JSON</button>
            <button type="button" className={`btn btn-sm ${metaTab === 'csv' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setMetaTab('csv')}>CSV</button>
          </div>
          <pre className="code-preview thin-scroll">{metaTab === 'json' ? meta.json : meta.csv}</pre>
        </div>
      </div>
    </section>
  );
}
