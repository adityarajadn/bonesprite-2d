import { useEffect, useRef } from 'react';
import { ContextMenus } from './components/ContextMenu';
import { ExportView } from './components/ExportView';
import { Header } from './components/Header';
import { HierarchyPanel } from './components/HierarchyPanel';
import { HomeView } from './components/HomeView';
import { InspectorPanel } from './components/InspectorPanel';
import { MocapModal } from './components/MocapModal';
import { NewAnimModal } from './components/NewAnimModal';
import { PanelResizer } from './components/PanelResizer';
import { SpriteEditorView } from './components/SpriteEditorView';
import { TimelinePanel } from './components/TimelinePanel';
import { Toast } from './components/Toast';
import { Viewport2D } from './components/Viewport2D';
import { getPlayEnd } from './engine/math';
import { initMcpAutoConnect } from './engine/mcpBridge';
import { useEditorStore } from './store/useEditorStore';

export function App() {
  const showHome = useEditorStore((s) => s.showHome);
  const mode = useEditorStore((s) => s.mode);
  const panelSizes = useEditorStore((s) => s.panelSizes);
  const setPanelSize = useEditorStore((s) => s.setPanelSize);
  const resetPanelSize = useEditorStore((s) => s.resetPanelSize);
  const autoSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    initMcpAutoConnect();
  }, []);

  // Debounced cloud auto-save whenever editable project slices change.
  useEffect(() => {
    const unsub = useEditorStore.subscribe((state, prev) => {
      if (
        !state.activeProjectId ||
        state.loadingProject ||
        state.showHome ||
        state.activeProjectRole === 'viewer' ||
        state.saveConflict
      ) {
        return;
      }
      if (state.activeProjectId !== prev.activeProjectId) return;
      const changed =
        state.bones !== prev.bones ||
        state.slices !== prev.slices ||
        state.animations !== prev.animations ||
        state.sheetVersion !== prev.sheetVersion ||
        state.vfxTextures !== prev.vfxTextures ||
        state.ikChainLen !== prev.ikChainLen ||
        state.ikPullRoot !== prev.ikPullRoot ||
        state.onionPrev !== prev.onionPrev ||
        state.onionNext !== prev.onionNext ||
        state.onionStep !== prev.onionStep ||
        state.activeProjectName !== prev.activeProjectName;
      if (!changed) return;
      // Ignore pure playback pose ticks while playing; auto-save runs on edits or when stopped.
      if (state.playing) return;
      state.markProjectDirty();
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = window.setTimeout(() => {
        const cur = useEditorStore.getState();
        if (
          cur.activeProjectId &&
          cur.activeProjectRole !== 'viewer' &&
          !cur.saveConflict &&
          cur.saveStatus === 'dirty' &&
          !cur.playing
        ) {
          void cur.saveCurrentProject(true);
        }
      }, 1500);
    });
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const s = useEditorStore.getState();
      if (
        s.activeProjectId &&
        s.activeProjectRole !== 'viewer' &&
        (s.saveStatus === 'dirty' || s.saveStatus === 'saving')
      ) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      unsub();
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, []);

  // 60fps animation playback loop
  useEffect(() => {
    let raf = 0;
    let lastTs = performance.now();
    const tick = (ts: number) => {
      const s = useEditorStore.getState();
      if (!s.showHome && s.playing && s.mode === 'animate') {
        const dt = (ts - lastTs) / 1000;
        const anim = s.animations[s.currentAnimId];
        const endT = getPlayEnd(anim);
        let nextT = s.time + dt;
        let stillPlaying = true;
        if (nextT > endT) {
          if (s.loop) nextT %= endT;
          else {
            nextT = endT;
            stillPlaying = false;
          }
        }
        s.setTime(nextT, !stillPlaying);
      }
      lastTs = ts;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Global keyboard shortcuts & outside-click menu close
  useEffect(() => {
    const onClick = () => useEditorStore.getState().closeMenus();
    const onKeyDown = (e: KeyboardEvent) => {
      const s = useEditorStore.getState();
      if (s.showHome) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 's') {
        e.preventDefault();
        if (s.activeProjectId) void s.saveCurrentProject(false);
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (e.key === 'Escape') {
        s.closeMenus();
        s.setNewAnimModalOpen(false);
        s.setMocapModalOpen(false);
        s.setChainParentId(null);
        s.setParentSourceId(null);
        s.setParentHoverId(null);
        if (s.activeTool === 'addbone' || s.activeTool === 'parent') s.setActiveTool('transform');
        return;
      }

      if (mod && k === 'z' && !e.shiftKey) {
        e.preventDefault();
        s.undo();
        return;
      }
      if ((mod && k === 'y') || (mod && k === 'z' && e.shiftKey)) {
        e.preventDefault();
        s.redo();
        return;
      }
      if (mod && k === 'a') {
        e.preventDefault();
        if (s.lastFocusPane === 'timeline') s.selectAllKeys();
        else s.selectAllBones();
        return;
      }
      if (mod && (k === 'c' || k === 'x' || k === 'v' || k === 'd')) {
        if (s.lastFocusPane === 'timeline') {
          e.preventDefault();
          if (k === 'c') s.copySelectedKeyframes();
          else if (k === 'x') s.cutSelectedKeyframes();
          else if (k === 'v') s.pasteKeyframesAt(s.time);
          else if (k === 'd') s.duplicateSelectedKeyframes();
          return;
        }
        if (s.selectedBoneId) {
          e.preventDefault();
          if (k === 'c') s.copyBoneSubtree(s.selectedBoneId);
          else if (k === 'x') s.cutBoneSubtree(s.selectedBoneId);
          else if (k === 'v') s.pasteBoneSubtree(s.selectedBoneId);
          else if (k === 'd') s.duplicateBoneSubtree(s.selectedBoneId);
          return;
        }
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (s.lastFocusPane === 'timeline' && s.selectedKeys.length > 0) s.deleteSelectedKeyframes();
        else if (s.selectedBoneIds.length > 0) s.deleteBoneSubtree(s.selectedBoneIds);
      } else if (e.key === 'F2' && s.selectedBoneId) {
        const el = document.getElementById('inspNameInput') as HTMLInputElement | null;
        el?.focus();
        el?.select();
      } else if (e.key === '1') s.setActiveTool('transform');
      else if (e.key === '2') s.setActiveTool('scale');
      else if (e.key === '3') s.setActiveTool('rotation');
      else if (e.key === '4') s.setActiveTool('addbone');
      else if (e.key === '5') s.setActiveTool('parent');
      else if (e.code === 'Space' && s.mode !== 'slicer') {
        e.preventDefault();
        s.togglePlay();
      } else if (k === 'r') s.toggleFlag('recording');
      else if (k === 'k') s.addPoseKeyForSelected();
    };

    window.addEventListener('click', onClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  if (showHome) {
    return (
      <div className="app-shell">
        <HomeView />
        <Toast />
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Header />

      {mode === 'slicer' && <SpriteEditorView />}

      {(mode === 'rig' || mode === 'animate') && (
        <div className="editor-workspace">
          <div
            className="editor-grid"
            style={{
              gridTemplateColumns: `${panelSizes.leftW}px 6px minmax(260px, 1fr) 6px ${panelSizes.rightW}px`,
            }}
          >
            <HierarchyPanel />
            <PanelResizer
              direction="col"
              label="Resize hierarchy panel"
              value={panelSizes.leftW}
              onChange={(v) => setPanelSize('leftW', v)}
              onReset={() => resetPanelSize('leftW')}
            />
            <Viewport2D />
            <PanelResizer
              direction="col"
              invert
              label="Resize inspector panel"
              value={panelSizes.rightW}
              onChange={(v) => setPanelSize('rightW', v)}
              onReset={() => resetPanelSize('rightW')}
            />
            <InspectorPanel />
          </div>
          <PanelResizer
            direction="row"
            invert
            label="Resize timeline panel"
            value={panelSizes.timelineH}
            onChange={(v) => setPanelSize('timelineH', v)}
            onReset={() => resetPanelSize('timelineH')}
          />
          <TimelinePanel />
        </div>
      )}

      {mode === 'export' && <ExportView />}

      <ContextMenus />
      <NewAnimModal />
      <MocapModal />
      <Toast />
    </div>
  );
}

export default App;
