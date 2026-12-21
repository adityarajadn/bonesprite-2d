import { useEffect, useRef, useState } from 'react';
import { renderSpriteSheetToCanvas } from '../engine/renderer';
import { useEditorStore } from '../store/useEditorStore';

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
  const [pad, setPad] = useState(8);
  const [layout, setLayout] = useState<'grid' | 'strip'>('grid');
  const [meta, setMeta] = useState({ res: '—', summary: '—', json: '', csv: '' });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const resolvedAnimId = animations[animId] ? animId : currentAnimId;

  useEffect(() => {
    const c = canvasRef.current;
    const anim = animations[resolvedAnimId];
    if (!c || !anim) return;
    const res = renderSpriteSheetToCanvas(c, bones, sheetCanvas, slices, resolvedAnimId, anim, frames, pad, layout, easing);
    setMeta({
      res: `${res.sw} × ${res.sh} px`,
      summary: `${res.cols}×${res.rows} · ${res.fw}×${res.fh}px · ${res.activeDur.toFixed(2)}s / ${anim.duration.toFixed(1)}s`,
      json: res.jsonPreview,
      csv: res.csvPreview,
    });
  }, [animations, resolvedAnimId, bones, sheetCanvas, slices, frames, pad, layout, easing]);

  const downloadPng = () => {
    const c = canvasRef.current;
    if (!c) return;
    const a = document.createElement('a');
    a.download = `spritesheet_${resolvedAnimId}.png`;
    a.href = c.toDataURL('image/png');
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

        <div className="grid-2">
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontWeight: 600 }}>Frames</span>
            <input type="number" min={2} max={24} value={frames} onChange={(e) => setFrames(parseInt(e.target.value, 10) || 8)} className="text-input mono" />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontWeight: 600 }}>Padding (px)</span>
            <input type="number" min={0} max={24} value={pad} onChange={(e) => setPad(parseInt(e.target.value, 10) || 0)} className="text-input mono" />
          </label>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontWeight: 600 }}>Layout</span>
          <select className="select-input" value={layout} onChange={(e) => setLayout(e.target.value as 'grid' | 'strip')}>
            <option value="grid">Grid (4 kolom)</option>
            <option value="strip">Horizontal Strip</option>
          </select>
        </label>

        <div className="mono" style={{ padding: 8, borderRadius: 8, background: 'var(--content)', border: '1px solid var(--card-border)', color: 'var(--muted-foreground)' }}>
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
