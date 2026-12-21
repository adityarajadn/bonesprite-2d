import { useEditorStore } from '../store/useEditorStore';
import { buildBoneMap } from '../engine/hierarchy';

export function ContextMenus() {
  const boneMenu = useEditorStore((s) => s.boneCtxMenu);
  const keyMenu = useEditorStore((s) => s.keyCtxMenu);
  const bones = useEditorStore((s) => s.bones);
  const selectedBoneIds = useEditorStore((s) => s.selectedBoneIds);
  const selectedKeys = useEditorStore((s) => s.selectedKeys);
  const clipboardBones = useEditorStore((s) => s.clipboardBones);
  const clipboardKeys = useEditorStore((s) => s.clipboardKeys);
  const time = useEditorStore((s) => s.time);

  const closeMenus = useEditorStore((s) => s.closeMenus);
  const addChildBoneUnder = useEditorStore((s) => s.addChildBoneUnder);
  const reparentBonePreserveWorld = useEditorStore((s) => s.reparentBonePreserveWorld);
  const copyBoneSubtree = useEditorStore((s) => s.copyBoneSubtree);
  const cutBoneSubtree = useEditorStore((s) => s.cutBoneSubtree);
  const pasteBoneSubtree = useEditorStore((s) => s.pasteBoneSubtree);
  const duplicateBoneSubtree = useEditorStore((s) => s.duplicateBoneSubtree);
  const toggleBoneVisible = useEditorStore((s) => s.toggleBoneVisible);
  const resetBonesTransform = useEditorStore((s) => s.resetBonesTransform);
  const deleteBoneSubtree = useEditorStore((s) => s.deleteBoneSubtree);

  const setTime = useEditorStore((s) => s.setTime);
  const copySelectedKeyframes = useEditorStore((s) => s.copySelectedKeyframes);
  const cutSelectedKeyframes = useEditorStore((s) => s.cutSelectedKeyframes);
  const pasteKeyframesAt = useEditorStore((s) => s.pasteKeyframesAt);
  const duplicateSelectedKeyframes = useEditorStore((s) => s.duplicateSelectedKeyframes);
  const selectAllKeys = useEditorStore((s) => s.selectAllKeys);
  const deleteSelectedKeyframes = useEditorStore((s) => s.deleteSelectedKeyframes);

  const map = buildBoneMap(bones);

  return (
    <>
      {boneMenu && map[boneMenu.boneId] && (() => {
        const b = map[boneMenu.boneId];
        const left = Math.min(window.innerWidth - 208, boneMenu.x);
        const top = Math.min(window.innerHeight - 300, boneMenu.y);
        return (
          <div
            id="contextMenu"
            className="popover-menu"
            style={{ left, top }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="popover-header">
              {selectedBoneIds.length > 1 ? `${selectedBoneIds.length} bones` : b.name}
            </div>
            <button
              type="button"
              className="popover-item"
              onClick={() => {
                closeMenus();
                const el = document.getElementById('inspNameInput') as HTMLInputElement | null;
                el?.focus();
                el?.select();
              }}
            >
              <span>Rename</span>
              <span className="kbd">F2</span>
            </button>
            <button type="button" className="popover-item" onClick={() => { closeMenus(); addChildBoneUnder(b.id); }}>
              <span>＋ Add Child Bone</span>
            </button>
            <button
              type="button"
              className="popover-item"
              disabled={!b.parent}
              onClick={() => { closeMenus(); reparentBonePreserveWorld(b.id, null); }}
            >
              <span>↖ Unparent (Root)</span>
            </button>
            <div className="popover-sep" />
            <button type="button" className="popover-item" onClick={() => { closeMenus(); cutBoneSubtree(b.id); }}>
              <span>Cut</span><span className="kbd">Ctrl+X</span>
            </button>
            <button type="button" className="popover-item" onClick={() => { closeMenus(); copyBoneSubtree(b.id); }}>
              <span>Copy</span><span className="kbd">Ctrl+C</span>
            </button>
            <button
              type="button"
              className="popover-item"
              disabled={!clipboardBones?.length}
              onClick={() => { closeMenus(); pasteBoneSubtree(b.id); }}
            >
              <span>Paste as Child</span><span className="kbd">Ctrl+V</span>
            </button>
            <button type="button" className="popover-item" onClick={() => { closeMenus(); duplicateBoneSubtree(b.id); }}>
              <span>Duplicate</span><span className="kbd">Ctrl+D</span>
            </button>
            <div className="popover-sep" />
            <button type="button" className="popover-item" onClick={() => { closeMenus(); toggleBoneVisible(selectedBoneIds); }}>
              <span>Hide / Show</span>
            </button>
            <button type="button" className="popover-item" onClick={() => { closeMenus(); resetBonesTransform(selectedBoneIds); }}>
              <span>Reset Transform</span>
            </button>
            <button type="button" className="popover-item danger" onClick={() => { closeMenus(); deleteBoneSubtree(selectedBoneIds); }}>
              <span>Delete</span><span className="kbd">Del</span>
            </button>
          </div>
        );
      })()}

      {keyMenu && (() => {
        const b = map[keyMenu.boneId];
        const hasSel = keyMenu.hasKey || selectedKeys.length > 0;
        const left = Math.min(window.innerWidth - 220, keyMenu.x);
        const top = Math.min(window.innerHeight - 245, keyMenu.y);
        return (
          <div
            id="keyContextMenu"
            className="popover-menu"
            style={{ left, top, width: 212 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="popover-header">
              {keyMenu.hasKey
                ? selectedKeys.length > 1
                  ? `${selectedKeys.length} keyframes`
                  : `${b?.name ?? 'Bone'} @ ${keyMenu.t.toFixed(2)}s`
                : `${b?.name ?? 'Lane'} @ ${keyMenu.t.toFixed(2)}s`}
            </div>
            <button type="button" className="popover-item" onClick={() => { closeMenus(); setTime(keyMenu.t, true); }}>
              <span>⌖ Jump Playhead</span>
            </button>
            <div className="popover-sep" />
            <button type="button" className="popover-item" disabled={!hasSel} onClick={() => { closeMenus(); cutSelectedKeyframes(); }}>
              <span>Cut</span><span className="kbd">Ctrl+X</span>
            </button>
            <button type="button" className="popover-item" disabled={!hasSel} onClick={() => { closeMenus(); copySelectedKeyframes(); }}>
              <span>Copy</span><span className="kbd">Ctrl+C</span>
            </button>
            <button
              type="button"
              className="popover-item"
              disabled={!clipboardKeys?.length}
              onClick={() => { closeMenus(); pasteKeyframesAt(keyMenu.hasKey ? time : keyMenu.t); }}
            >
              <span>{keyMenu.hasKey ? `Paste (${time.toFixed(2)}s)` : `Paste (${keyMenu.t.toFixed(2)}s)`}</span>
              <span className="kbd">Ctrl+V</span>
            </button>
            <button type="button" className="popover-item" disabled={!hasSel} onClick={() => { closeMenus(); duplicateSelectedKeyframes(); }}>
              <span>Duplicate</span><span className="kbd">Ctrl+D</span>
            </button>
            <div className="popover-sep" />
            <button type="button" className="popover-item" onClick={() => { closeMenus(); selectAllKeys(); }}>
              <span>Select All Keys</span><span className="kbd">Ctrl+A</span>
            </button>
            <button type="button" className="popover-item danger" disabled={!hasSel} onClick={() => { closeMenus(); deleteSelectedKeyframes(); }}>
              <span>Delete</span><span className="kbd">Del</span>
            </button>
          </div>
        );
      })()}
    </>
  );
}
