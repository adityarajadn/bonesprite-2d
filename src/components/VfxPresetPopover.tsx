import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { VFX_PRESETS } from '../engine/vfx';
import { useEditorStore } from '../store/useEditorStore';

export function VfxPresetPopover() {
  const addVfxPreset = useEditorStore((s) => s.addVfxPreset);
  const selectedBoneId = useEditorStore((s) => s.selectedBoneId);
  const setMode = useEditorStore((s) => s.setMode);
  const mode = useEditorStore((s) => s.mode);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [pos]);

  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (pos) {
      setPos(null);
      return;
    }
    const r = btnRef.current!.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - 220)),
      top: r.bottom + 6,
    });
  };

  return (
    <>
      <button
        ref={btnRef}
        id="vfxPresetBtn"
        type="button"
        className="btn btn-sm"
        style={{ color: 'var(--cyan)', fontWeight: 600 }}
        onClick={toggle}
        title="Add VFX Preset"
      >
        <Sparkles size={12} /> + VFX
      </button>

      {pos && (
        <div
          id="vfxPresetMenu"
          className="popover-menu"
          style={{ left: pos.left, top: pos.top, width: 208 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="popover-header">VFX Presets</div>
          {VFX_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="popover-item"
              onClick={() => {
                addVfxPreset(p.id, selectedBoneId);
                if (mode === 'rig') setMode('animate');
                setPos(null);
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 8, height: 8, borderRadius: 999, background: p.color, flexShrink: 0 }} />
                <span>{p.label}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
