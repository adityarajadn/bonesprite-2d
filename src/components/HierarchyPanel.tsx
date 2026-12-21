import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { getOrderedBones, isDescendant } from '../engine/hierarchy';
import { runtimeRefs } from '../engine/runtimeRefs';
import { useEditorStore } from '../store/useEditorStore';
import type { SpriteSlice } from '../types/editor';

function AssetThumb({ slice, sheetCanvas, sheetVersion }: { slice: SpriteSlice; sheetCanvas: HTMLCanvasElement; sheetVersion: number }) {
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

export function HierarchyPanel() {
  const leftTab = useEditorStore((s) => s.leftTab);
  const setLeftTab = useEditorStore((s) => s.setLeftTab);
  const bones = useEditorStore((s) => s.bones);
  const selectedBoneId = useEditorStore((s) => s.selectedBoneId);
  const selectedBoneIds = useEditorStore((s) => s.selectedBoneIds);
  const slices = useEditorStore((s) => s.slices);
  const sheetCanvas = useEditorStore((s) => s.sheetCanvas);
  const sheetVersion = useEditorStore((s) => s.sheetVersion);

  const setSingleBone = useEditorStore((s) => s.setSingleBone);
  const toggleSelectBone = useEditorStore((s) => s.toggleSelectBone);
  const toggleBoneVisible = useEditorStore((s) => s.toggleBoneVisible);
  const reparentBonePreserveWorld = useEditorStore((s) => s.reparentBonePreserveWorld);
  const attachSliceToSelectedBone = useEditorStore((s) => s.attachSliceToSelectedBone);
  const setBoneCtxMenu = useEditorStore((s) => s.setBoneCtxMenu);
  const setLastFocusPane = useEditorStore((s) => s.setLastFocusPane);
  const resetPoseToRest = useEditorStore((s) => s.resetPoseToRest);
  const clearRig = useEditorStore((s) => s.clearRig);
  const loadDemoRig = useEditorStore((s) => s.loadDemoRig);

  const [rootOver, setRootOver] = useState(false);
  const [dropState, setDropState] = useState<{ id: string; zone: 'before' | 'after' | 'inside' } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const ordered = getOrderedBones(bones);

  return (
    <aside className="panel">
      <div className="subtabs">
        <button type="button" className={`subtab ${leftTab === 'hierarchy' ? 'active' : ''}`} onClick={() => setLeftTab('hierarchy')}>
          Rig Hierarchy
        </button>
        <button type="button" className={`subtab ${leftTab === 'assets' ? 'active' : ''}`} onClick={() => setLeftTab('assets')}>
          Sprite Parts
        </button>
      </div>

      {leftTab === 'hierarchy' ? (
        <>
          <div
            id="rootDropZone"
            className={`root-drop ${rootOver ? 'over' : ''}`}
            onDragOver={(e) => {
              if (!runtimeRefs.draggedBoneId) return;
              e.preventDefault();
              setRootOver(true);
            }}
            onDragLeave={() => setRootOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setRootOver(false);
              const src = runtimeRefs.draggedBoneId;
              runtimeRefs.draggedBoneId = null;
              setDraggingId(null);
              if (src) reparentBonePreserveWorld(src, null);
            }}
          >
            Root
          </div>

          <div className="hierarchy-list thin-scroll">
            {ordered.map(({ bone: b, depth }, idx) => {
              const isPrimary = b.id === selectedBoneId;
              const isSel = selectedBoneIds.includes(b.id);
              const ds = dropState?.id === b.id ? dropState.zone : null;
              return (
                <div
                  key={b.id}
                  draggable
                  className={`hier-row ${isPrimary ? 'primary' : isSel ? 'selected' : ''} ${draggingId === b.id ? 'dragging' : ''} ${ds ? `drop-${ds}` : ''}`}
                  style={{ paddingLeft: 8 + depth * 12 }}
                  onClick={(e) => {
                    setLastFocusPane('viewport');
                    if (e.shiftKey) toggleSelectBone(b.id);
                    else setSingleBone(b.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setLastFocusPane('viewport');
                    if (!selectedBoneIds.includes(b.id)) setSingleBone(b.id);
                    setBoneCtxMenu({ x: e.clientX, y: e.clientY, boneId: b.id });
                  }}
                  onDragStart={(e) => {
                    runtimeRefs.draggedBoneId = b.id;
                    setDraggingId(b.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', b.id);
                  }}
                  onDragEnd={() => {
                    runtimeRefs.draggedBoneId = null;
                    setDraggingId(null);
                    setDropState(null);
                    setRootOver(false);
                  }}
                  onDragOver={(e) => {
                    const src = runtimeRefs.draggedBoneId;
                    if (!src || src === b.id || isDescendant(bones, b.id, src)) return;
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    const frac = (e.clientY - r.top) / Math.max(1, r.height);
                    const zone: 'before' | 'after' | 'inside' = frac < 0.25 ? 'before' : frac > 0.75 ? 'after' : 'inside';
                    setDropState({ id: b.id, zone });
                  }}
                  onDragLeave={() => setDropState((prev) => (prev?.id === b.id ? null : prev))}
                  onDrop={(e) => {
                    e.preventDefault();
                    const src = runtimeRefs.draggedBoneId;
                    const r = e.currentTarget.getBoundingClientRect();
                    const frac = (e.clientY - r.top) / Math.max(1, r.height);
                    runtimeRefs.draggedBoneId = null;
                    setDraggingId(null);
                    setDropState(null);
                    if (!src || src === b.id) return;
                    if (frac < 0.25) reparentBonePreserveWorld(src, b.parent, b.id, 'before');
                    else if (frac > 0.75) reparentBonePreserveWorld(src, b.parent, b.id, 'after');
                    else reparentBonePreserveWorld(src, b.id);
                  }}
                >
                  <div className="hier-name">
                    <span style={{ opacity: 0.7 }}>{depth > 0 ? '└' : '◆'}</span>
                    <span className="truncate">{b.name}</span>
                  </div>
                  <div className="hier-meta">
                    {b.z !== 0 && (
                      <span className="mono" style={{ color: 'var(--warning)' }}>
                        {b.z > 0 ? `+${b.z}` : b.z}
                      </span>
                    )}
                    <span className="mono" style={{ opacity: 0.65 }}>#{idx + 1}</span>
                    <button
                      type="button"
                      aria-label={b.visible ? 'Hide' : 'Show'}
                      style={{ color: 'inherit', display: 'flex', opacity: b.visible ? 0.85 : 0.45 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleBoneVisible([b.id]);
                      }}
                    >
                      {b.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                    </button>
                  </div>
                </div>
              );
            })}
            {!bones.length && (
              <div style={{ padding: 16, textAlign: 'center', color: 'var(--muted-foreground)' }}>—</div>
            )}
          </div>
        </>
      ) : (
        <div className="assets-grid thin-scroll" style={{ flex: 1 }}>
          {slices.map((s) => (
            <button
              key={s.id}
              type="button"
              className="asset-card"
              onClick={() => attachSliceToSelectedBone(s.id)}
            >
              <AssetThumb slice={s} sheetCanvas={sheetCanvas} sheetVersion={sheetVersion} />
              <span>{s.name}</span>
            </button>
          ))}
        </div>
      )}

      <div className="left-bottom-stack">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px', color: 'var(--muted-foreground)' }}>
          <span className="mono">{bones.length} Bones</span>
          <button type="button" style={{ color: 'var(--primary)', fontWeight: 600 }} onClick={resetPoseToRest}>
            Reset Pose
          </button>
        </div>
        <div className="grid-2">
          <button type="button" className="btn btn-danger-text" onClick={clearRig}>Clear Rig</button>
          <button type="button" className="btn" onClick={loadDemoRig}>Demo Robot</button>
        </div>
      </div>
    </aside>
  );
}
