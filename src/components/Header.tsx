import { Redo2, Undo2 } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import type { EditorMode } from '../types/editor';

const MODES: Array<{ id: EditorMode; label: string }> = [
  { id: 'slicer', label: 'Sprite Editor' },
  { id: 'rig', label: 'Setup / Rig' },
  { id: 'animate', label: 'Animate' },
  { id: 'export', label: 'Export' },
];

export function Header() {
  const mode = useEditorStore((s) => s.mode);
  const setMode = useEditorStore((s) => s.setMode);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const canUndo = useEditorStore((s) => s.historyUndo.length > 0);
  const canRedo = useEditorStore((s) => s.historyRedo.length > 0);

  return (
    <header className="app-header">
      <div className="brand">
        <div className="brand-icon" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="6" cy="18" r="2.5" />
            <circle cx="18" cy="6" r="2.5" />
            <path d="M8 16l8-8" />
            <path d="M4 14l2 2" />
            <path d="M18 10l2-2" />
          </svg>
        </div>
        <h1 className="brand-title">BoneSprite 2D</h1>
      </div>

      <nav className="mode-tabs" role="tablist" aria-label="Editor modes">
        {MODES.map((m) => (
          <button
            key={m.id}
            id={`tab-${m.id}`}
            type="button"
            role="tab"
            aria-selected={mode === m.id}
            className={`mode-tab ${mode === m.id ? 'active' : ''}`}
            onClick={() => setMode(m.id)}
          >
            {m.label}
          </button>
        ))}
      </nav>

      <div className="header-actions">
        <button id="undoBtn" type="button" className="btn" disabled={!canUndo} onClick={undo} title="Undo (Ctrl+Z)">
          <Undo2 size={14} /> Undo
        </button>
        <button id="redoBtn" type="button" className="btn" disabled={!canRedo} onClick={redo} title="Redo (Ctrl+Y)">
          <Redo2 size={14} /> Redo
        </button>
      </div>
    </header>
  );
}
