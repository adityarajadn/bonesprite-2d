import { useEffect, useRef, useState } from 'react';
import { Video } from 'lucide-react';
import { BUILTIN_ANIM_IDS, cloneAnimations } from '../data/defaults';
import { getOrderedBones } from '../engine/hierarchy';
import { clamp, getPlayEnd } from '../engine/math';
import { useEditorStore } from '../store/useEditorStore';
import { McpPopover } from './McpPopover';
import { ALL_TRACK_KEYS, type AnimationClip } from '../types/editor';

export function TimelinePanel() {
  const mode = useEditorStore((s) => s.mode);
  const bones = useEditorStore((s) => s.bones);
  const animations = useEditorStore((s) => s.animations);
  const currentAnimId = useEditorStore((s) => s.currentAnimId);
  const time = useEditorStore((s) => s.time);
  const playing = useEditorStore((s) => s.playing);
  const recording = useEditorStore((s) => s.recording);
  const loop = useEditorStore((s) => s.loop);
  const selectedBoneIds = useEditorStore((s) => s.selectedBoneIds);
  const selectedKeys = useEditorStore((s) => s.selectedKeys);
  const panelSizes = useEditorStore((s) => s.panelSizes);

  const setLastFocusPane = useEditorStore((s) => s.setLastFocusPane);
  const togglePlay = useEditorStore((s) => s.togglePlay);
  const stopPlayback = useEditorStore((s) => s.stopPlayback);
  const toggleFlag = useEditorStore((s) => s.toggleFlag);
  const setTime = useEditorStore((s) => s.setTime);
  const addPoseKeyForSelected = useEditorStore((s) => s.addPoseKeyForSelected);
  const deleteSelectedKeyframes = useEditorStore((s) => s.deleteSelectedKeyframes);
  const setAnimPlayEnd = useEditorStore((s) => s.setAnimPlayEnd);
  const setAnimDuration = useEditorStore((s) => s.setAnimDuration);
  const selectAnimation = useEditorStore((s) => s.selectAnimation);
  const deleteAnimation = useEditorStore((s) => s.deleteAnimation);
  const setNewAnimModalOpen = useEditorStore((s) => s.setNewAnimModalOpen);
  const setMocapModalOpen = useEditorStore((s) => s.setMocapModalOpen);
  const setSingleBone = useEditorStore((s) => s.setSingleBone);
  const toggleSelectKey = useEditorStore((s) => s.toggleSelectKey);
  const setSelectedKeys = useEditorStore((s) => s.setSelectedKeys);
  const setKeyCtxMenu = useEditorStore((s) => s.setKeyCtxMenu);
  const setAnimLive = useEditorStore((s) => s.setAnimLive);
  const captureSnap = useEditorStore((s) => s.captureSnap);
  const pushHistory = useEditorStore((s) => s.pushHistory);
  const showToast = useEditorStore((s) => s.showToast);

  const [dropdownPos, setDropdownPos] = useState<{ left: number; top: number } | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [rangeRect, setRangeRect] = useState<{ leftPct: number; widthPct: number; top: number; height: number } | null>(null);
  const [endDraft, setEndDraft] = useState('');
  const [durDraft, setDurDraft] = useState('');
  const [editingEnd, setEditingEnd] = useState(false);
  const [editingDur, setEditingDur] = useState(false);

  const dropdownBtnRef = useRef<HTMLButtonElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const tracksWrapRef = useRef<HTMLDivElement>(null);

  const anim = animations[currentAnimId];
  const dur = anim.duration;
  const playEnd = getPlayEnd(anim);
  const pct = clamp((time / dur) * 100, 0, 100);
  const endPct = clamp((playEnd / dur) * 100, 0, 100);
  const ordered = getOrderedBones(bones);
  const selKeySet = new Set(selectedKeys);

  // Close dropdown on outside click
  useEffect(() => {
    if (!dropdownPos) return;
    const onDocClick = () => setDropdownPos(null);
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [dropdownPos]);

  // Compute multi-keyframe range highlight block (ONLY when selected keyframes span DIFFERENT timestamps!)
  useEffect(() => {
    if (!selectedKeys.length) {
      setRangeRect(null);
      return;
    }
    let minT = Infinity;
    let maxT = -Infinity;
    const selBones = new Set<string>();
    for (const kId of selectedKeys) {
      const sep = kId.lastIndexOf('|');
      if (sep < 0) continue;
      const bid = kId.slice(0, sep);
      const t = parseFloat(kId.slice(sep + 1));
      if (Number.isNaN(t)) continue;
      selBones.add(bid);
      if (t < minT) minT = t;
      if (t > maxT) maxT = t;
    }
    if (!Number.isFinite(minT) || maxT - minT <= 0.001) {
      setRangeRect(null);
      return;
    }
    let topY = Infinity;
    let botY = -Infinity;
    tracksWrapRef.current?.querySelectorAll<HTMLDivElement>('[data-bone-id]').forEach((row) => {
      if (selBones.has(row.dataset.boneId || '')) {
        topY = Math.min(topY, row.offsetTop);
        botY = Math.max(botY, row.offsetTop + row.offsetHeight);
      }
    });
    if (!Number.isFinite(topY)) {
      setRangeRect(null);
      return;
    }
    const leftPct = clamp((minT / dur) * 100, 0, 100);
    const widthPct = clamp(((maxT - minT) / dur) * 100, 0, 100 - leftPct);
    setRangeRect({ leftPct, widthPct, top: topY, height: Math.max(1, botY - topY) });
  }, [selectedKeys, dur, bones, mode]);

  const toggleDropdown = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (dropdownPos) {
      setDropdownPos(null);
      return;
    }
    const r = dropdownBtnRef.current!.getBoundingClientRect();
    const estH = Object.keys(animations).length * 30 + 44;
    const top = r.top - estH - 6 >= 8 ? r.top - estH - 6 : Math.min(window.innerHeight - estH - 8, r.bottom + 6);
    setDropdownPos({ left: Math.min(window.innerWidth - 232, Math.max(8, r.left)), top });
  };

  const startScrubRuler = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2 || (e.target as HTMLElement).closest('[data-end-handle]')) return;
    setLastFocusPane('timeline');
    const ruler = rulerRef.current!;
    const updateAt = (clientX: number) => {
      const r = ruler.getBoundingClientRect();
      setTime(clamp((clientX - r.left) / Math.max(1, r.width), 0, 1) * dur, true);
    };
    updateAt(e.clientX);
    const onMove = (ev: PointerEvent) => updateAt(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startEndDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setLastFocusPane('timeline');
    const ruler = rulerRef.current!;
    const rRect = ruler.getBoundingClientRect();
    const preSnap = captureSnap();
    let lastEnd = playEnd;
    const onMove = (ev: PointerEvent) => {
      const frac = clamp((ev.clientX - rRect.left) / Math.max(1, rRect.width), 0, 1);
      const nextEnd = clamp(Math.round(frac * dur * 20) / 20, 0.1, dur);
      if (Math.abs(nextEnd - lastEnd) >= 0.001) {
        lastEnd = nextEnd;
        setAnimPlayEnd(nextEnd, false);
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (JSON.stringify(captureSnap()) !== JSON.stringify(preSnap)) {
        pushHistory(preSnap);
        showToast(`End ${lastEnd.toFixed(2)}s`);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startKeyframeDrag = (e: React.PointerEvent<HTMLButtonElement>, boneId: string, clickedT: number, clickedKeyId: string, laneWidth: number) => {
    const state = useEditorStore.getState();
    const curAnim = state.animations[state.currentAnimId];
    const origAnim = cloneAnimations({ a: curAnim }).a;
    const preSnap = state.captureSnap();
    const origSel = [...state.selectedKeys];
    const origSet = new Set(origSel);
    const startX = e.clientX;
    let moved = false;
    let lastDt = 0;
    let lastRatio = 1;

    const selTimes = origSel.map((s) => parseFloat(s.slice(s.lastIndexOf('|') + 1)));
    const anchorT = Math.min(...selTimes);
    const maxT = Math.max(...selTimes);
    const origSpan = maxT - anchorT;
    const isStretch = origSel.length > 1 && origSpan > 0.001 && clickedT > anchorT + 0.001;
    const origGrabOffset = isStretch ? clickedT - anchorT : 1;
    const maxRatio = isStretch ? (curAnim.duration - anchorT) / origSpan : 1;
    const minDt = -anchorT;
    const maxDt = curAnim.duration - maxT;

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - startX) < 4) return;
      moved = true;
      const rawDt = ((ev.clientX - startX) / Math.max(100, laneWidth)) * curAnim.duration;
      const nextSel = new Set<string>();
      const nextAnim: AnimationClip = {
        ...origAnim,
        tracks: {},
        posTracks: {},
        scaleTracks: {},
        lenTracks: {},
        zTracks: {},
        alphaTracks: {},
        tintTracks: {},
        spriteTracks: {},
      };

      let dt = 0;
      let ratio = 1;
      if (isStretch) {
        const targetGrabT = clamp(clickedT + rawDt, anchorT + 0.05, curAnim.duration);
        ratio = clamp((targetGrabT - anchorT) / origGrabOffset, 0.1, maxRatio);
        lastRatio = ratio;
      } else {
        dt = clamp(Math.round(rawDt * 20) / 20, minDt, maxDt);
        lastDt = dt;
      }

      ALL_TRACK_KEYS.forEach((tk) => {
        const nextMap: Record<string, unknown[]> = {};
        Object.entries(origAnim[tk] || {}).forEach(([bid, list]) => {
          const typedList = list as unknown as Array<{ t: number } & Record<string, number>>;
          nextMap[bid] = typedList
            .map((k: { t: number } & Record<string, number>) => {
              const keyId = `${bid}|${k.t.toFixed(2)}`;
              if (origSet.has(keyId)) {
                const nt = isStretch
                  ? clamp(Math.round((anchorT + (k.t - anchorT) * ratio) * 20) / 20, 0, curAnim.duration)
                  : clamp(Math.round((k.t + dt) * 20) / 20, 0, curAnim.duration);
                nextSel.add(`${bid}|${nt.toFixed(2)}`);
                return { ...k, t: nt };
              }
              return { ...k };
            })
            .sort((a: { t: number }, b: { t: number }) => a.t - b.t);
        });
        nextAnim[tk] = nextMap as never;
      });

      setAnimLive(nextAnim, [...nextSel]);
      if (isStretch) showToast(`×${ratio.toFixed(2)} (anchor ${anchorT.toFixed(2)}s)`);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (moved && isStretch && Math.abs(lastRatio - 1) > 0.005) {
        pushHistory(preSnap);
        showToast(`${useEditorStore.getState().selectedKeys.length}◆ ×${lastRatio.toFixed(2)}`);
      } else if (moved && !isStretch && Math.abs(lastDt) > 0.001) {
        pushHistory(preSnap);
        showToast(`${useEditorStore.getState().selectedKeys.length}◆ ${lastDt >= 0 ? '+' : ''}${lastDt.toFixed(2)}s`);
      } else if (!moved) {
        setSelectedKeys([clickedKeyId]);
        setSingleBone(boneId);
        setTime(clickedT, true);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const onTracksPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2 || (e.target as HTMLElement).closest('.key-diamond') || (e.target as HTMLElement).closest('button')) return;
    const lane = (e.target as HTMLElement).closest('.tl-lane') as HTMLElement | null;
    if (!lane) return;
    setLastFocusPane('timeline');
    const wrap = tracksWrapRef.current!;
    const wrapRect = wrap.getBoundingClientRect();
    const laneRect = lane.getBoundingClientRect();
    const x0 = e.clientX - wrapRect.left;
    const y0 = e.clientY - wrapRect.top;
    const additive = e.shiftKey;
    const baseSel = additive ? [...selectedKeys] : [];
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const x1 = ev.clientX - wrapRect.left;
      const y1 = ev.clientY - wrapRect.top;
      if (!moved && Math.hypot(x1 - x0, y1 - y0) > 5) moved = true;
      if (!moved) return;
      const rx = Math.min(x0, x1);
      const ry = Math.min(y0, y1);
      const rw = Math.abs(x1 - x0);
      const rh = Math.abs(y1 - y0);
      setMarquee({ x: rx, y: ry, w: rw, h: rh });

      const bx0 = wrapRect.left + rx;
      const by0 = wrapRect.top + ry;
      const bx1 = bx0 + rw;
      const by1 = by0 + rh;
      const next = new Set(baseSel);
      wrap.querySelectorAll<HTMLButtonElement>('.key-diamond').forEach((dot) => {
        const dr = dot.getBoundingClientRect();
        const cx = dr.left + dr.width / 2;
        const cy = dr.top + dr.height / 2;
        if (cx >= bx0 && cx <= bx1 && cy >= by0 && cy <= by1 && dot.dataset.kid) {
          next.add(dot.dataset.kid);
        }
      });
      setSelectedKeys([...next]);
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setMarquee(null);
      if (!moved) {
        if (!additive) setSelectedKeys([]);
        setTime(clamp((ev.clientX - laneRect.left) / Math.max(1, laneRect.width), 0, 1) * dur, true);
      } else {
        showToast(`${useEditorStore.getState().selectedKeys.length}◆`);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <section
      id="timelinePanel"
      className={`panel timeline-panel ${mode === 'rig' ? 'timeline-dim' : ''}`}
      style={{ height: panelSizes.timelineH }}
      onPointerDown={() => setLastFocusPane('timeline')}
    >
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <span className="panel-title">AnimationPlayer</span>

          <button
            ref={dropdownBtnRef}
            id="animDropdownBtn"
            type="button"
            className="btn"
            style={{ minWidth: 112, justifyContent: 'space-between' }}
            onClick={toggleDropdown}
          >
            <span className="truncate">{anim.name}</span>
            <span style={{ color: 'var(--muted-foreground)' }}>▾</span>
          </button>

          <button
            id="playBtn"
            type="button"
            className="btn btn-success btn-icon"
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={togglePlay}
          >
            {playing ? (
              <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" shapeRendering="crispEdges">
                <rect x="3" y="2" width="4" height="12" />
                <rect x="9" y="2" width="4" height="12" />
              </svg>
            ) : (
              <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" shapeRendering="crispEdges">
                <polygon points="4,2 14,8 4,14" />
              </svg>
            )}
          </button>

          <button
            id="stopBtn"
            type="button"
            className="btn btn-icon"
            title="Stop"
            aria-label="Stop"
            onClick={stopPlayback}
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" shapeRendering="crispEdges">
              <rect x="3" y="3" width="10" height="10" />
            </svg>
          </button>

          <button
            id="recBtn"
            type="button"
            className={`btn btn-icon ${recording ? 'btn-danger' : ''}`}
            title={recording ? 'Record: ON (R)' : 'Record: OFF (R)'}
            aria-label="Record"
            onClick={() => toggleFlag('recording')}
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill={recording ? 'currentColor' : 'var(--error)'}>
              <circle cx="8" cy="8" r="5" />
            </svg>
          </button>

          <button
            type="button"
            className="btn btn-yellow btn-icon"
            title="Add Key Pose (K)"
            aria-label="Add Keyframe"
            onClick={addPoseKeyForSelected}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" shapeRendering="crispEdges">
              <polygon points="6.5,2.5 11.5,8 6.5,13.5 1.5,8" fill="currentColor" stroke="none" />
              <line x1="13" y1="3" x2="13" y2="8" />
              <line x1="10.5" y1="5.5" x2="15.5" y2="5.5" />
            </svg>
          </button>

          <button
            type="button"
            className="btn btn-icon btn-del-hover"
            title="Hapus Keyframe (Del)"
            aria-label="Hapus Keyframe"
            onClick={deleteSelectedKeyframes}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" shapeRendering="crispEdges">
              <path d="M2 4h12" />
              <path d="M6 2h4v2H6z" />
              <path d="M4 4h8v10H4z" />
            </svg>
          </button>

          <button
            id="mocapBtn"
            type="button"
            className="btn btn-icon"
            onClick={() => setMocapModalOpen(true)}
            title="Video Mocap"
            aria-label="Video Mocap"
          >
            <Video size={14} />
          </button>

          <McpPopover />
          {selectedKeys.length > 0 && <span className="badge-count">{selectedKeys.length}◆</span>}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            id="loopBtn"
            type="button"
            className={`btn btn-icon ${loop ? 'btn-success' : 'btn-icon-off'}`}
            title={loop ? 'Loop: ON' : 'Loop: OFF'}
            aria-label="Toggle Loop"
            onClick={() => toggleFlag('loop')}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="square" strokeLinejoin="miter">
              <path d="M17 2l4 4-4 4" />
              <path d="M3 11v-5h18" />
              <path d="M7 22l-4-4 4-4" />
              <path d="M21 13v5H3" />
            </svg>
          </button>

          <div className="timeline-clock">
            <span style={{ width: 38, textAlign: 'right' }}>{time.toFixed(2)}s</span>
            <span style={{ color: 'var(--muted-foreground)' }}>|</span>
            <span style={{ fontWeight: 700 }}>End</span>
            <input
              id="playEndInput"
              type="number"
              step={0.1}
              min={0.1}
              max={dur}
              value={editingEnd ? endDraft : playEnd.toFixed(1)}
              onFocus={() => {
                setEditingEnd(true);
                setEndDraft(playEnd.toFixed(1));
              }}
              onChange={(e) => setEndDraft(e.target.value)}
              onBlur={() => {
                setEditingEnd(false);
                const val = parseFloat(endDraft);
                if (!Number.isNaN(val)) setAnimPlayEnd(val, true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
            />
            <span style={{ color: 'var(--muted-foreground)' }}>/</span>
            <span style={{ color: 'var(--muted-foreground)' }}>Dur</span>
            <input
              id="durationInput"
              type="number"
              step={0.1}
              min={0.2}
              max={30}
              value={editingDur ? durDraft : dur.toFixed(1)}
              onFocus={() => {
                setEditingDur(true);
                setDurDraft(dur.toFixed(1));
              }}
              onChange={(e) => setDurDraft(e.target.value)}
              onBlur={() => {
                setEditingDur(false);
                const val = parseFloat(durDraft);
                if (!Number.isNaN(val)) setAnimDuration(val);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
            />
            <span style={{ color: 'var(--muted-foreground)' }}>s</span>
          </div>
        </div>
      </div>

      <div className="tl-scroll thin-scroll">
        <div className="tl-inner">
          <div className="tl-ruler-row">
            <div className="tl-label-col px-label" style={{ color: 'var(--muted-foreground)' }}>Tracks</div>
            <div ref={rulerRef} id="timelineRuler" className="tl-ruler" onPointerDown={startScrubRuler}>
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="tl-tick" style={{ left: `${(i / 8) * 100}%` }}>
                  <span>{((dur / 8) * i).toFixed(1)}s</span>
                  <span />
                </div>
              ))}
              {endPct < 99.9 && (
                <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${endPct}%`, right: 0, background: 'rgba(100,116,139,0.22)', pointerEvents: 'none' }} />
              )}
              {rangeRect && (
                <div className="tl-ruler-range" style={{ left: `${rangeRect.leftPct}%`, width: `${rangeRect.widthPct}%` }} />
              )}
              <div data-end-handle="1" className="tl-end-handle" style={{ left: `${endPct}%` }} onPointerDown={startEndDrag}>
                <div className="tl-end-cap">◀</div>
                <div className="tl-end-line" />
              </div>
              <div className="tl-playhead" style={{ left: `${pct}%` }}>
                <div className="tl-playhead-cap" />
              </div>
            </div>
          </div>

          <div ref={tracksWrapRef} className="tl-tracks-wrap" onPointerDown={onTracksPointerDown}>
            {ordered.map(({ bone: b }) => {
              const isSel = selectedBoneIds.includes(b.id);
              const merged = new Map<string, { t: number; extra: boolean }>();
              (anim.tracks[b.id] || []).forEach((k) => merged.set(k.t.toFixed(2), { t: k.t, extra: false }));
              (anim.posTracks[b.id] || []).forEach((k) => merged.set(k.t.toFixed(2), { t: k.t, extra: true }));
              (anim.scaleTracks[b.id] || []).forEach((k) => merged.set(k.t.toFixed(2), { t: k.t, extra: true }));
              (anim.lenTracks?.[b.id] || []).forEach((k) => merged.set(k.t.toFixed(2), { t: k.t, extra: true }));
              (anim.zTracks?.[b.id] || []).forEach((k) => merged.set(k.t.toFixed(2), { t: k.t, extra: true }));
              (anim.alphaTracks?.[b.id] || []).forEach((k) => merged.set(k.t.toFixed(2), { t: k.t, extra: true }));
              (anim.tintTracks?.[b.id] || []).forEach((k) => merged.set(k.t.toFixed(2), { t: k.t, extra: true }));
              (anim.spriteTracks?.[b.id] || []).forEach((k) => merged.set(k.t.toFixed(2), { t: k.t, extra: true }));

              return (
                <div key={b.id} data-bone-id={b.id} className={`tl-row ${isSel ? 'selected' : ''}`}>
                  <button
                    type="button"
                    className={`tl-row-btn ${isSel ? 'selected' : ''}`}
                    onClick={() => {
                      setLastFocusPane('timeline');
                      setSingleBone(b.id);
                    }}
                  >
                    <span className="truncate">{b.name}</span>
                  </button>

                  <div
                    className="tl-lane"
                    onContextMenu={(e) => {
                      if ((e.target as HTMLElement).closest('.key-diamond')) return;
                      e.preventDefault();
                      const lr = e.currentTarget.getBoundingClientRect();
                      const tClick = Math.round(clamp((e.clientX - lr.left) / Math.max(1, lr.width), 0, 1) * dur * 20) / 20;
                      setLastFocusPane('timeline');
                      setKeyCtxMenu({ x: e.clientX, y: e.clientY, boneId: b.id, t: tClick, hasKey: false });
                    }}
                  >
                    {endPct < 99.9 && (
                      <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${endPct}%`, right: 0, background: 'rgba(100,116,139,0.16)', borderLeft: '2px dashed var(--warning)', pointerEvents: 'none', zIndex: 1 }} />
                    )}
                    <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${pct}%`, width: 1, background: 'var(--error)', opacity: 0.6, pointerEvents: 'none', zIndex: 10 }} />

                    {[...merged.entries()].map(([tKey, info]) => {
                      const kId = `${b.id}|${tKey}`;
                      const isKeySel = selKeySet.has(kId);
                      const atHead = Math.abs(info.t - time) < 0.04;
                      const cls = isKeySel ? 'selected' : atHead ? 'at-head' : info.extra ? 'extra' : 'rot';
                      return (
                        <button
                          key={kId}
                          type="button"
                          data-kid={kId}
                          title={`${b.name} @ ${tKey}s`}
                          className={`key-diamond ${cls}`}
                          style={{ left: `${clamp((info.t / dur) * 100, 0, 100)}%` }}
                          onPointerDown={(e) => {
                            if (e.button === 2) return;
                            e.stopPropagation();
                            setLastFocusPane('timeline');
                            if (e.shiftKey) {
                              toggleSelectKey(kId);
                              return;
                            }
                            if (!selKeySet.has(kId)) setSelectedKeys([kId]);
                            const laneEl = e.currentTarget.closest('.tl-lane') as HTMLElement;
                            startKeyframeDrag(e, b.id, info.t, kId, laneEl.getBoundingClientRect().width);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setLastFocusPane('timeline');
                            if (!selKeySet.has(kId)) setSelectedKeys([kId]);
                            setKeyCtxMenu({ x: e.clientX, y: e.clientY, boneId: b.id, t: info.t, hasKey: true });
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {rangeRect && (
              <div className="tl-range-overlay">
                <div
                  className="tl-range-block"
                  style={{
                    left: `${rangeRect.leftPct}%`,
                    width: `${rangeRect.widthPct}%`,
                    top: rangeRect.top,
                    height: rangeRect.height,
                  }}
                />
              </div>
            )}

            {marquee && (
              <div
                className="marquee-box"
                style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
              />
            )}
          </div>
        </div>
      </div>

      {dropdownPos && (
        <div
          id="animDropdownMenu"
          className="popover-menu"
          style={{ left: dropdownPos.left, top: dropdownPos.top, width: 224 }}
          onClick={(e) => e.stopPropagation()}
        >
          {Object.entries(animations).map(([id, data]) => {
            const isAct = id === currentAnimId;
            return (
              <div
                key={id}
                className={`popover-item ${isAct ? 'active' : ''}`}
                style={{ cursor: 'pointer' }}
                onClick={() => {
                  selectAnimation(id);
                  setDropdownPos(null);
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, flex: 1 }}>
                  <span style={{ width: 6, height: 6, borderRadius: 999, background: isAct ? 'var(--primary)' : 'transparent', flexShrink: 0 }} />
                  <span className="truncate">{data.name}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                  <span className="mono" style={{ color: 'var(--muted-foreground)' }}>{data.duration.toFixed(1)}s</span>
                  {!BUILTIN_ANIM_IDS.has(id) && Object.keys(animations).length > 1 && (
                    <button
                      type="button"
                      style={{ color: 'var(--muted-foreground)', fontWeight: 700, padding: '0 4px' }}
                      aria-label={`Delete ${data.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteAnimation(id);
                        setDropdownPos(null);
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <div className="popover-sep" />
          <button
            type="button"
            className="popover-item"
            style={{ color: 'var(--primary)', fontWeight: 600 }}
            onClick={() => {
              setDropdownPos(null);
              setNewAnimModalOpen(true);
            }}
          >
            <span>＋ Create New Animation</span>
          </button>
        </div>
      )}
    </section>
  );
}
