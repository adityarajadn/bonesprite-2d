import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';

export function NewAnimModal() {
  const open = useEditorStore((s) => s.newAnimModalOpen);
  const setOpen = useEditorStore((s) => s.setNewAnimModalOpen);
  const createAnimation = useEditorStore((s) => s.createAnimation);
  const [name, setName] = useState('');
  const [dur, setDur] = useState('2.0');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setName('');
      setDur('2.0');
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  if (!open) return null;

  const submit = () => {
    if (!name.trim()) {
      inputRef.current?.focus();
      return;
    }
    createAnimation(name, parseFloat(dur));
  };

  return (
    <div
      id="newAnimModal"
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="New Animation">
        <div className="insp-label-row">
          <span style={{ fontSize: 14, fontWeight: 700 }}>New Animation</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setOpen(false)} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontWeight: 500, color: 'var(--muted-foreground)' }}>Name</span>
          <input
            ref={inputRef}
            id="newAnimNameInput"
            type="text"
            className="text-input"
            placeholder="Jump, Attack, Run..."
            maxLength={28}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              }
            }}
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontWeight: 500, color: 'var(--muted-foreground)' }}>Duration (s)</span>
          <input
            id="newAnimDurInput"
            type="number"
            step="0.1"
            min="0.2"
            max="30"
            className="text-input mono"
            value={dur}
            onChange={(e) => setDur(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              }
            }}
          />
        </label>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, paddingTop: 4 }}>
          <button type="button" className="btn" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <button id="confirmNewAnimBtn" type="button" className="btn btn-primary" onClick={submit}>
            Create
          </button>
        </div>
      </div>
    </div>
  );
}
