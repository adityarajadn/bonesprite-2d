import { useEditorStore } from '../store/useEditorStore';

export function Toast() {
  const toast = useEditorStore((s) => s.toast);
  if (!toast) return null;
  return (
    <div id="toastFloat" className="toast-float" role="status" aria-live="polite">
      {toast}
    </div>
  );
}
