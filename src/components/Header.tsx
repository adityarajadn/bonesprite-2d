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
  const theme = useEditorStore((s) => s.theme);
  const setMode = useEditorStore((s) => s.setMode);
  const toggleTheme = useEditorStore((s) => s.toggleTheme);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const canUndo = useEditorStore((s) => s.historyUndo.length > 0);
  const canRedo = useEditorStore((s) => s.historyRedo.length > 0);

  return (
    <header className="app-header">
      <div className="header-left">
        <button
          id="themeToggleBtn"
          type="button"
          className="btn btn-icon"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
          aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {theme === 'dark' ? (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" shapeRendering="crispEdges">
              <rect x="5.5" y="5.5" width="5" height="5" fill="currentColor" stroke="none" />
              <line x1="8" y1="1" x2="8" y2="3.2" />
              <line x1="8" y1="12.8" x2="8" y2="15" />
              <line x1="1" y1="8" x2="3.2" y2="8" />
              <line x1="12.8" y1="8" x2="15" y2="8" />
              <line x1="3" y1="3" x2="4.6" y2="4.6" />
              <line x1="11.4" y1="11.4" x2="13" y2="13" />
              <line x1="13" y1="3" x2="11.4" y2="4.6" />
              <line x1="4.6" y1="11.4" x2="3" y2="13" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" shapeRendering="crispEdges">
              <path d="M9 1a7 7 0 1 0 6 10.6A5.5 5.5 0 0 1 9 1z" />
            </svg>
          )}
        </button>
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
        <button id="undoBtn" type="button" className="btn btn-sm" disabled={!canUndo} onClick={undo} title="Undo (Ctrl+Z)">
          <Undo2 size={13} /> Undo
        </button>
        <button id="redoBtn" type="button" className="btn btn-sm" disabled={!canRedo} onClick={redo} title="Redo (Ctrl+Y)">
          <Redo2 size={13} /> Redo
        </button>
      </div>
    </header>
  );
}
