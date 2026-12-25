import { useRef } from 'react';

interface PanelResizerProps {
  direction: 'col' | 'row';
  value: number;
  invert?: boolean;
  label: string;
  onChange: (nextVal: number) => void;
  onReset: () => void;
}

export function PanelResizer({
  direction,
  value,
  invert = false,
  label,
  onChange,
  onReset,
}: PanelResizerProps) {
  const dragRef = useRef<{ startPos: number; startVal: number } | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    dragRef.current = {
      startPos: direction === 'col' ? e.clientX : e.clientY,
      startVal: value,
    };
    el.classList.add('dragging');
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = direction === 'col' ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      const curPos = direction === 'col' ? ev.clientX : ev.clientY;
      const delta = curPos - dragRef.current.startPos;
      onChange(dragRef.current.startVal + (invert ? -delta : delta));
    };

    const onUp = () => {
      dragRef.current = null;
      el.classList.remove('dragging');
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };

    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  };

  return (
    <div
      role="separator"
      aria-orientation={direction === 'col' ? 'vertical' : 'horizontal'}
      aria-label={label}
      title={`${label} (double-click to reset)`}
      className={`panel-resizer panel-resizer-${direction}`}
      onPointerDown={onPointerDown}
      onDoubleClick={onReset}
    />
  );
}
