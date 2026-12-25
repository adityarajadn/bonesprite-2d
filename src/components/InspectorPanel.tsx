import { useState } from 'react';
import { buildBoneMap, solveChainIK } from '../engine/hierarchy';
import { clamp } from '../engine/math';
import { runtimeRefs } from '../engine/runtimeRefs';
import { useEditorStore } from '../store/useEditorStore';
import { BoneVfxSection } from './BoneVfxSection';

type NumProp = 'posX' | 'posY' | 'rot' | 'z' | 'scaleX' | 'scaleY' | 'scaleZ' | 'boneLen';

interface FieldDef {
  prop: NumProp;
  id: string;
  label: string;
  color?: string;
  step: number;
  value: number | string;
  defVal: number;
  min?: number;
  max?: number;
}

export function InspectorPanel() {
  const bones = useEditorStore((s) => s.bones);
  const selectedBoneId = useEditorStore((s) => s.selectedBoneId);
  const selectedBoneIds = useEditorStore((s) => s.selectedBoneIds);
  const ikLock = useEditorStore((s) => s.ikLock);
  const time = useEditorStore((s) => s.time);
  const [editing, setEditing] = useState<{ prop: NumProp; text: string } | null>(null);

  const renameBone = useEditorStore((s) => s.renameBone);
  const deleteBoneSubtree = useEditorStore((s) => s.deleteBoneSubtree);
  const setBonesLive = useEditorStore((s) => s.setBonesLive);
  const pushHistory = useEditorStore((s) => s.pushHistory);
  const captureSnap = useEditorStore((s) => s.captureSnap);
  const recordBoneTrack = useEditorStore((s) => s.recordBoneTrack);
  const showToast = useEditorStore((s) => s.showToast);

  const bMap = buildBoneMap(bones);
  const b = selectedBoneId ? bMap[selectedBoneId] : null;
  const p = b?.parent ? bMap[b.parent] : null;
  const useIK = !!b && selectedBoneIds.length === 1 && ikLock && !!p;
  const pw = p ? runtimeRefs.lastWorld[p.id] : undefined;
  const bw = b ? runtimeRefs.lastWorld[b.id] : undefined;

  const dx = b ? (useIK && pw && bw ? Math.round((bw.x - pw.x) / pw.vpScale) : Math.round(b.x)) : 0;
  const dy = b ? (useIK && pw && bw ? Math.round((bw.y - pw.y) / pw.vpScale) : Math.round(b.y)) : 0;
  const sz = b ? (b.scaleX + b.scaleY) / 2 : 1;
  const curLen = b ? Math.round(b.length || 0) : 0;
  const defLen = b ? Math.round(b.restLength ?? curLen) : 0;

  const applyProp = (prop: NumProp, val: number, commit: boolean) => {
    const s = useEditorStore.getState();
    const cur = s.selectedBoneId ? buildBoneMap(s.bones)[s.selectedBoneId] : null;
    if (!cur || Number.isNaN(val)) return;

    if (prop === 'posX' || prop === 'posY') {
      const parentW = cur.parent ? runtimeRefs.lastWorld[cur.parent] : undefined;
      const boneW = runtimeRefs.lastWorld[cur.id];
      if (s.selectedBoneIds.length === 1 && s.ikLock && parentW && boneW && cur.parent) {
        const curDX = (boneW.x - parentW.x) / parentW.vpScale;
        const curDY = (boneW.y - parentW.y) / parentW.vpScale;
        const tdx = prop === 'posX' ? val : curDX;
        const tdy = prop === 'posY' ? val : curDY;
        const res = solveChainIK(
          s.bones,
          runtimeRefs.lastWorld,
          cur.id,
          parentW.x + tdx * parentW.vpScale,
          parentW.y + tdy * parentW.vpScale,
          parentW.vpScale,
          s.ikPullRoot ? 1 : 0,
          { maxChainBones: s.ikChainLen, pullRoot: s.ikPullRoot },
        );
        if (res) {
          const prevMap = buildBoneMap(s.bones);
          const nextBones = s.bones.map((bn) => {
            const nextRot = res.rotations[bn.id];
            const moveRoot = bn.id === res.rootId && res.rootMoved;
            if (!moveRoot && nextRot === undefined) return bn;
            const patch: Partial<typeof bn> = {};
            if (moveRoot) {
              patch.x = res.rootX;
              patch.y = res.rootY;
              if (s.mode === 'rig') {
                patch.restX = res.rootX;
                patch.restY = res.rootY;
              }
            }
            if (nextRot !== undefined) {
              patch.rot = nextRot;
              if (s.mode === 'rig') patch.restRot = nextRot;
            }
            return { ...bn, ...patch };
          });
          setBonesLive(nextBones);
          if (commit && s.mode === 'animate' && s.recording) {
            const prevRoot = prevMap[res.rootId];
            if (res.rootMoved && prevRoot && (prevRoot.x !== res.rootX || prevRoot.y !== res.rootY)) {
              recordBoneTrack('posTracks', res.rootId, s.time, { x: Math.round(res.rootX), y: Math.round(res.rootY) }, true);
            }
            for (const [bid, deg] of Object.entries(res.rotations)) {
              if (Math.round(prevMap[bid]?.rot ?? 0) !== Math.round(deg)) {
                recordBoneTrack('tracks', bid, s.time, { v: Math.round(deg) }, true);
              }
            }
          }
        }
      } else {
        const nx = prop === 'posX' ? val : cur.x;
        const ny = prop === 'posY' ? val : cur.y;
        setBonesLive(
          s.bones.map((bn) =>
            bn.id === cur.id ? (s.mode === 'rig' ? { ...bn, x: nx, y: ny, restX: nx, restY: ny } : { ...bn, x: nx, y: ny }) : bn,
          ),
        );
        if (commit && s.mode === 'animate' && s.recording) {
          recordBoneTrack('posTracks', cur.id, s.time, { x: Math.round(nx), y: Math.round(ny) });
        }
      }
    } else if (prop === 'rot') {
      setBonesLive(
        s.bones.map((bn) =>
          bn.id === cur.id ? (s.mode === 'rig' ? { ...bn, rot: val, restRot: val } : { ...bn, rot: val }) : bn,
        ),
      );
      if (commit && s.mode === 'animate' && s.recording) {
        recordBoneTrack('tracks', cur.id, s.time, { v: Math.round(val) });
      }
    } else if (prop === 'z') {
      const nz = clamp(Math.round(val), -999, 999);
      setBonesLive(
        s.bones.map((bn) =>
          bn.id === cur.id ? (s.mode === 'rig' ? { ...bn, z: nz, restZ: nz } : { ...bn, z: nz }) : bn,
        ),
      );
      if (commit && s.mode === 'animate' && s.recording) {
        recordBoneTrack('zTracks', cur.id, s.time, { v: nz });
      }
    } else if (prop === 'boneLen') {
      const ta = cur.tipAngle ?? Math.PI / 2;
      const oldLen = cur.length || 0;
      const oldTipLX = Math.cos(ta) * oldLen;
      const oldTipLY = Math.sin(ta) * oldLen;
      const newLen = clamp(Math.round(val), 0, 220);
      const movedChildren: Array<{ id: string; x: number; y: number }> = [];
      const nextBones = s.bones.map((bn) => {
        if (bn.id === cur.id) return { ...bn, length: newLen };
        if (bn.parent === cur.id && oldLen > 0 && Math.hypot(bn.x - oldTipLX, bn.y - oldTipLY) <= 7) {
          const nx = Math.round(Math.cos(ta) * newLen);
          const ny = Math.round(Math.sin(ta) * newLen);
          movedChildren.push({ id: bn.id, x: nx, y: ny });
          return s.mode === 'rig' ? { ...bn, x: nx, y: ny, restX: nx, restY: ny } : { ...bn, x: nx, y: ny };
        }
        return bn;
      });
      setBonesLive(nextBones);
      if (commit && s.mode === 'animate' && s.recording) {
        recordBoneTrack('lenTracks', cur.id, s.time, { v: newLen });
        for (const mc of movedChildren) {
          recordBoneTrack('posTracks', mc.id, s.time, { x: mc.x, y: mc.y }, true);
        }
      }
    } else if (prop === 'scaleX' || prop === 'scaleY' || prop === 'scaleZ') {
      const nx = prop === 'scaleY' ? cur.scaleX : clamp(val, 0.2, 3);
      const ny = prop === 'scaleX' ? cur.scaleY : clamp(val, 0.2, 3);
      setBonesLive(
        s.bones.map((bn) =>
          bn.id === cur.id
            ? s.mode === 'rig'
              ? { ...bn, scaleX: nx, scaleY: ny, restScaleX: nx, restScaleY: ny }
              : { ...bn, scaleX: nx, scaleY: ny }
            : bn,
        ),
      );
      if (commit && s.mode === 'animate' && s.recording) {
        recordBoneTrack('scaleTracks', cur.id, s.time, {
          sx: Math.round(nx * 100) / 100,
          sy: Math.round(ny * 100) / 100,
        });
      }
    }
  };

  const startScrub = (prop: NumProp, startVal: number, e: React.PointerEvent<HTMLSpanElement>) => {
    if (!b) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const preSnap = captureSnap();
    const startX = e.clientX;
    const isScale = prop.startsWith('scale');
    const sens = isScale ? 0.01 : prop === 'z' ? 0.15 : 0.7;
    let lastVal = startVal;
    const onMove = (ev: PointerEvent) => {
      const factor = ev.shiftKey ? 0.2 : 1;
      lastVal = startVal + (ev.clientX - startX) * sens * factor;
      applyProp(prop, isScale ? Math.round(lastVal * 100) / 100 : Math.round(lastVal), false);
    };
    const onUp = () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      applyProp(prop, isScale ? Math.round(lastVal * 100) / 100 : Math.round(lastVal), true);
      if (JSON.stringify(captureSnap()) !== JSON.stringify(preSnap)) pushHistory(preSnap);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
  };

  const keyPos = () => {
    if (!b) return;
    pushHistory();
    if (ikLock && b.parent && bMap[b.parent]) {
      recordBoneTrack('tracks', b.parent, time, { v: Math.round(bMap[b.parent].rot) });
    } else {
      recordBoneTrack('posTracks', b.id, time, { x: Math.round(b.x), y: Math.round(b.y) });
    }
  };

  const keyRot = () => {
    if (!b) return;
    pushHistory();
    recordBoneTrack('tracks', b.id, time, { v: Math.round(b.rot) });
  };

  const keyScale = () => {
    if (!b) return;
    pushHistory();
    recordBoneTrack('scaleTracks', b.id, time, {
      sx: Math.round(b.scaleX * 100) / 100,
      sy: Math.round(b.scaleY * 100) / 100,
    });
  };

  const keyLen = () => {
    if (!b) return;
    pushHistory();
    recordBoneTrack('lenTracks', b.id, time, { v: Math.round(b.length || 0) });
  };

  const keyZ = () => {
    if (!b) return;
    pushHistory();
    recordBoneTrack('zTracks', b.id, time, { v: Math.round(b.z || 0) });
  };

  const renderField = (f: FieldDef, onKey: () => void, keyTitle: string, labelNode?: React.ReactNode) => {
    const numVal = typeof f.value === 'string' ? parseFloat(f.value) : f.value;
    const isEditing = editing?.prop === f.prop;
    const displayVal = b ? (isEditing ? editing.text : f.value) : '';
    const showReset = !!b && Math.abs(numVal - f.defVal) >= 0.005;
    return (
      <div key={f.prop} className="insp-field-row">
        <div className="num-field">
          <span
            className="scrub-lbl"
            title={f.label}
            onPointerDown={(e) => startScrub(f.prop, numVal, e)}
          >
            {labelNode ?? f.label}
          </span>
          <input
            id={f.id}
            type="number"
            step={f.step}
            min={f.min}
            max={f.max}
            disabled={!b}
            value={displayVal}
            onFocus={() => setEditing({ prop: f.prop, text: String(f.value) })}
            onChange={(e) => {
              const raw = e.target.value;
              setEditing({ prop: f.prop, text: raw });
              const parsed = parseFloat(raw);
              if (!Number.isNaN(parsed)) applyProp(f.prop, parsed, false);
            }}
            onBlur={(e) => {
              const parsed = parseFloat(e.target.value);
              setEditing(null);
              if (!Number.isNaN(parsed)) applyProp(f.prop, parsed, true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
          />
          {showReset && (
            <button
              type="button"
              className="rst-btn"
              aria-label={`Reset ${f.label}`}
              onClick={() => {
                pushHistory();
                applyProp(f.prop, f.defVal, true);
                showToast(`${f.label} → ${f.defVal}`);
              }}
            >
              ↺
            </button>
          )}
        </div>
        <button
          type="button"
          className="key-mini-btn key-field-btn"
          disabled={!b}
          aria-label={`Add keyframe ${keyTitle}`}
          title={`Add keyframe ${keyTitle} @ ${time.toFixed(2)}s`}
          onClick={onKey}
        >
          ◆
        </button>
      </div>
    );
  };

  const hasVfx = !!(b?.vfx?.trail?.enabled || b?.vfx?.particles?.enabled || b?.vfx?.ring?.enabled);

  return (
    <aside className="panel" style={{ opacity: b ? 1 : 0.72 }}>
      <div className="panel-header panel-header-muted">
        <span className="panel-title">Inspector</span>
        {hasVfx && <span className="vfx-badge">VFX ON</span>}
      </div>

      <div className="insp-body thin-scroll">
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <input
            id="inspNameInput"
            type="text"
            className="text-input"
            style={{ fontWeight: 700, height: 28 }}
            disabled={!b}
            value={b?.name ?? ''}
            onChange={(e) => b && renameBone(b.id, e.target.value)}
          />
          <button
            type="button"
            className="btn btn-icon btn-del-hover"
            disabled={!b}
            title="Hapus"
            aria-label="Hapus"
            onClick={() => deleteBoneSubtree(selectedBoneIds)}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" shapeRendering="crispEdges">
              <path d="M2 4h12" />
              <path d="M6 2h4v2H6z" />
              <path d="M4 4h8v10H4z" />
              <line x1="6.5" y1="7" x2="6.5" y2="11.5" />
              <line x1="9.5" y1="7" x2="9.5" y2="11.5" />
            </svg>
          </button>
        </div>

        <div className="insp-section">
          <div className="insp-label-row">
            <span className="insp-label">Transform (px)</span>
            <span className="insp-label" style={{ opacity: 0.8 }}>{p ? `↳ ${p.name}` : b ? 'Root' : '—'}</span>
          </div>
          <div className="grid-2">
            {renderField({ prop: 'posX', id: 'posXNum', label: 'X', step: 1, value: dx, defVal: 0 }, keyPos, 'Transform X')}
            {renderField({ prop: 'posY', id: 'posYNum', label: 'Y', step: 1, value: dy, defVal: 0 }, keyPos, 'Transform Y')}
          </div>
        </div>

        <div className="insp-section">
          <span className="insp-label">Rotation (°)</span>
          {renderField(
            { prop: 'rot', id: 'rotNum', label: 'Rotation', step: 1, value: b ? Math.round(b.rot) : 0, defVal: 0 },
            keyRot,
            'Rotation',
            (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="square" strokeLinejoin="miter">
                <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
                <path d="M21 3v5h-5" />
              </svg>
            ),
          )}
        </div>

        <div className="insp-section">
          <span className="insp-label">Scale (×)</span>
          <div className="grid-2">
            {renderField({ prop: 'scaleX', id: 'scaleXNum', label: 'X', step: 0.05, value: b ? b.scaleX.toFixed(2) : '1.00', defVal: 1 }, keyScale, 'Scale X')}
            {renderField({ prop: 'scaleY', id: 'scaleYNum', label: 'Y', step: 0.05, value: b ? b.scaleY.toFixed(2) : '1.00', defVal: 1 }, keyScale, 'Scale Y')}
          </div>
          {renderField({ prop: 'scaleZ', id: 'scaleZNum', label: 'Z', step: 0.05, value: sz.toFixed(2), defVal: 1 }, keyScale, 'Scale Z')}
        </div>

        <div className="insp-section">
          <span className="insp-label">Bone Length (px)</span>
          {renderField({ prop: 'boneLen', id: 'boneLenNum', label: 'L', step: 1, value: curLen, defVal: defLen, min: 0, max: 220 }, keyLen, 'Bone Length')}
        </div>

        <div className="insp-section">
          <div className="insp-label-row">
            <span className="insp-label">Sprite Order</span>
            <span style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>Tinggi = atas</span>
          </div>
          {renderField({ prop: 'z', id: 'zNum', label: 'Z', step: 1, value: b?.z ?? 0, defVal: 0, min: -999, max: 999 }, keyZ, 'Sprite Order')}
        </div>

        {b && <BoneVfxSection bone={b} />}
      </div>
    </aside>
  );
}
