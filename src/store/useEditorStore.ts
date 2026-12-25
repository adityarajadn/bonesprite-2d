import { create } from 'zustand';
import {
  ANIM_STORAGE_KEY,
  BUILTIN_ANIM_IDS,
  DEFAULT_ANIMATIONS,
  INITIAL_BONES,
  cloneAnimations,
  cloneBones,
} from '../data/defaults';
import { autoSliceCanvas, createDemoSpriteSheetCanvas, gridSliceCanvas } from '../engine/demoArt';
import {
  ApiError,
  createProject as apiCreateProject,
  getProject as apiGetProject,
  loadImageToCanvas,
  makeBlankSheetCanvas,
  updateProject as apiUpdateProject,
  type FolderRole,
  type ProjectMeta,
  type ProjectPayload,
} from '../lib/projectsApi';
import { drawCharacter } from '../engine/renderer';
import {
  buildBoneMap,
  computeWorldTransforms,
  getSubtreeBones,
  isDescendant,
} from '../engine/hierarchy';
import { clamp, computePoseForTime, getPlayEnd, normalizeDeg } from '../engine/math';
import {
  VFX_PRESETS,
  preloadVfxTexture,
  type VfxPresetId,
} from '../engine/vfx';
import {
  ALL_TRACK_KEYS,
  type AnimationClip,
  type Bone,
  type BoneBlendMode,
  type BoneContextMenuState,
  type BoneVfxConfig,
  type ClipboardKeyEntry,
  type EasingMode,
  type EditorMode,
  type FocusPane,
  type HistorySnapshot,
  type KeyContextMenuState,
  type LeftTab,
  type MetaTab,
  type PanelSizes,
  type SpriteSlice,
  type TrackKey,
  type VfxTextureAsset,
  type ViewportTool,
} from '../types/editor';

function loadInitialAnimations(): Record<string, AnimationClip> {
  const anims = cloneAnimations(DEFAULT_ANIMATIONS);
  try {
    const raw = localStorage.getItem(ANIM_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, Partial<AnimationClip>>;
      Object.entries(parsed || {}).forEach(([id, data]) => {
        if (data && typeof data === 'object' && data.name) {
          const dur = clamp(Number(data.duration) || 2.0, 0.2, 30);
          anims[id] = {
            name: String(data.name),
            duration: dur,
            playEnd: clamp(Number(data.playEnd ?? dur) || dur, 0.1, dur),
            tracks: data.tracks || {},
            posTracks: data.posTracks || {},
            scaleTracks: data.scaleTracks || {},
            lenTracks: data.lenTracks || {},
            zTracks: data.zTracks || {},
            alphaTracks: data.alphaTracks || {},
            tintTracks: data.tintTracks || {},
            spriteTracks: data.spriteTracks || {},
          };
        }
      });
    }
  } catch {
    // ignore storage errors
  }
  return anims;
}

function persistCustomAnimations(animations: Record<string, AnimationClip>): void {
  try {
    const custom: Record<string, AnimationClip> = {};
    Object.entries(animations).forEach(([id, data]) => {
      if (!BUILTIN_ANIM_IDS.has(id)) custom[id] = data;
    });
    localStorage.setItem(ANIM_STORAGE_KEY, JSON.stringify(custom));
  } catch {
    // ignore storage errors
  }
}

const THEME_STORAGE_KEY = 'bs2d_theme';

function loadInitialTheme(): 'light' | 'dark' {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function applyThemeToDocument(theme: 'light' | 'dark'): void {
  if (typeof document === 'undefined') return;
  if (theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
  else document.documentElement.removeAttribute('data-theme');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#1e2228' : '#7d929e');
}

const PANEL_SIZES_STORAGE_KEY = 'bs2d_panel_sizes';

export const DEFAULT_PANEL_SIZES: PanelSizes = {
  leftW: 242,
  rightW: 274,
  timelineH: 238,
  slicerRightW: 330,
  exportLeftW: 260,
  exportRightW: 440,
};

export const PANEL_SIZE_BOUNDS: Record<keyof PanelSizes, [number, number]> = {
  leftW: [180, 500],
  rightW: [220, 520],
  timelineH: [120, 560],
  slicerRightW: [240, 620],
  exportLeftW: [200, 480],
  exportRightW: [240, 780],
};

function loadInitialPanelSizes(): PanelSizes {
  const out: PanelSizes = { ...DEFAULT_PANEL_SIZES };
  try {
    const raw = localStorage.getItem(PANEL_SIZES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<keyof PanelSizes, number>>;
      (Object.keys(DEFAULT_PANEL_SIZES) as Array<keyof PanelSizes>).forEach((k) => {
        const v = Number(parsed?.[k]);
        if (Number.isFinite(v)) {
          const [minV, maxV] = PANEL_SIZE_BOUNDS[k];
          out[k] = clamp(Math.round(v), minV, maxV);
        }
      });
    }
  } catch {
    // ignore storage errors
  }
  return out;
}

function persistPanelSizes(sizes: PanelSizes): void {
  try {
    localStorage.setItem(PANEL_SIZES_STORAGE_KEY, JSON.stringify(sizes));
  } catch {
    // ignore storage errors
  }
}

let toastTimer: number | null = null;
const initialSheet = createDemoSpriteSheetCanvas();
const initialSliceRes = autoSliceCanvas(initialSheet, 1);
const initialAnimations = loadInitialAnimations();
const initialTheme = loadInitialTheme();
const initialPanelSizes = loadInitialPanelSizes();
applyThemeToDocument(initialTheme);

export function applyPoseToBones(
  bones: Bone[],
  anim: AnimationClip,
  t: number,
  easing: EasingMode,
): Bone[] {
  const pose = computePoseForTime(bones, anim, t, easing);
  return bones.map((b) => {
    const p = pose[b.id];
    if (!p) return b;
    return {
      ...b,
      rot: p.rot,
      x: p.x,
      y: p.y,
      scaleX: p.scaleX,
      scaleY: p.scaleY,
      length: p.length,
      z: p.z,
      opacity: p.opacity,
      tintStrength: p.tintStrength,
      spriteId: p.spriteId,
    };
  });
}

function getDefaultPayloadForTrack(b: Bone, track: TrackKey): Record<string, number | string | null> {
  if (track === 'tracks') return { v: Math.round(b.restRot) };
  if (track === 'posTracks') return { x: Math.round(b.restX), y: Math.round(b.restY) };
  if (track === 'scaleTracks') {
    return {
      sx: Math.round(b.restScaleX * 100) / 100,
      sy: Math.round(b.restScaleY * 100) / 100,
    };
  }
  if (track === 'lenTracks') return { v: Math.round(b.restLength ?? b.length) };
  if (track === 'zTracks') return { v: Math.round(b.restZ ?? 0) };
  if (track === 'alphaTracks') return { v: Number((b.restOpacity ?? b.opacity ?? 1).toFixed(2)) };
  if (track === 'tintTracks') return { v: Number((b.restTintStrength ?? b.tintStrength ?? 0).toFixed(2)) };
  return { spriteId: b.restSpriteId !== undefined ? b.restSpriteId : b.spriteId };
}

function upsertKeyInAnim(
  anim: AnimationClip,
  track: TrackKey,
  bid: string,
  time: number,
  payload: Record<string, number | string | null>,
  defaultAtZero?: Record<string, number | string | null>,
): { anim: AnimationClip; addedZero: boolean } {
  const rt = Math.round(time * 20) / 20;
  const trackMap = (anim[track] || {}) as Record<string, Array<{ t: number }>>;
  const prevList = trackMap[bid] || [];
  const nextList = prevList.map((k) => ({ ...k }));
  let addedZero = false;
  if (rt >= 0.03 && defaultAtZero && !nextList.some((k) => Math.abs(k.t) < 0.03)) {
    nextList.push({ t: 0, ...defaultAtZero } as never);
    addedZero = true;
  }
  const exIdx = nextList.findIndex((k) => Math.abs(k.t - rt) < 0.03);
  if (exIdx >= 0) {
    nextList[exIdx] = { ...nextList[exIdx], ...payload } as never;
  } else {
    nextList.push({ t: rt, ...payload } as never);
  }
  nextList.sort((a, b) => a.t - b.t);
  return {
    anim: {
      ...anim,
      [track]: { ...trackMap, [bid]: nextList },
    },
    addedZero,
  };
}

function makeSnapshot(s: EditorState): HistorySnapshot {
  return {
    bones: cloneBones(s.bones),
    animations: cloneAnimations(s.animations),
    selectedBoneId: s.selectedBoneId,
    selectedBoneIds: [...s.selectedBoneIds],
    selectedKeys: [...s.selectedKeys],
  };
}

const MAX_HISTORY = 45;

export interface EditorState {
  showHome: boolean;
  activeProjectId: string | null;
  activeProjectName: string;
  activeProjectFolderId: string | null;
  activeProjectRole: FolderRole;
  activeProjectUpdatedAt: string | null;
  saveConflict: boolean;
  saveStatus: 'idle' | 'dirty' | 'saving' | 'saved' | 'error';
  saveError: string;
  loadingProject: boolean;
  mode: EditorMode;
  theme: 'light' | 'dark';
  panelSizes: PanelSizes;
  activeTool: ViewportTool;
  leftTab: LeftTab;
  metaTab: MetaTab;
  sheetCanvas: HTMLCanvasElement;
  sheetVersion: number;
  slices: SpriteSlice[];
  selectedSliceId: string | null;
  manualSliceMode: boolean;
  sliceCounter: number;

  vfxTextures: Record<string, VfxTextureAsset>;
  vfxTextureCounter: number;
  vfxTexVersion: number;

  bones: Bone[];
  boneCounter: number;
  selectedBoneId: string | null;
  selectedBoneIds: string[];
  chainParentId: string | null;
  parentSourceId: string | null;
  parentHoverId: string | null;

  animations: Record<string, AnimationClip>;
  currentAnimId: string;
  time: number;
  playing: boolean;
  recording: boolean;
  loop: boolean;
  easing: EasingMode;
  selectedKeys: string[];

  clipboardBones: Bone[] | null;
  clipboardKeys: ClipboardKeyEntry[] | null;
  lastFocusPane: FocusPane;

  panX: number;
  panY: number;
  zoom: number;
  ikLock: boolean;
  ikChainLen: number;
  ikPullRoot: boolean;
  showBones: boolean;
  showGizmo: boolean;
  showOnion: boolean;
  onionPrev: number;
  onionNext: number;
  onionStep: number;

  boneCtxMenu: BoneContextMenuState | null;
  keyCtxMenu: KeyContextMenuState | null;
  newAnimModalOpen: boolean;
  mocapModalOpen: boolean;
  toast: string;

  historyUndo: HistorySnapshot[];
  historyRedo: HistorySnapshot[];

  // Actions
  showToast: (msg: string) => void;
  openHome: () => Promise<void>;
  openOfflineDemo: () => void;
  createCloudProject: (name: string, folderId: string | null, template: 'demo' | 'blank') => Promise<ProjectMeta>;
  openCloudProject: (id: string) => Promise<void>;
  saveCurrentProject: (silent?: boolean) => Promise<boolean>;
  markProjectDirty: () => void;
  renameActiveProject: (name: string) => void;
  setActiveProjectFolder: (folderId: string | null) => void;
  setMode: (mode: EditorMode) => void;
  toggleTheme: () => void;
  setPanelSize: (key: keyof PanelSizes, value: number) => void;
  resetPanelSize: (key: keyof PanelSizes) => void;
  addVfxTexture: (asset: Omit<VfxTextureAsset, 'id'>) => string;
  removeVfxTexture: (id: string) => void;
  bumpVfxTexVersion: () => void;
  setActiveTool: (tool: ViewportTool) => void;
  setLeftTab: (tab: LeftTab) => void;
  setMetaTab: (tab: MetaTab) => void;
  setLastFocusPane: (pane: FocusPane) => void;
  setPanZoom: (panX: number, panY: number, zoom: number) => void;
  resetView: () => void;
  toggleFlag: (key: 'ikLock' | 'showBones' | 'showGizmo' | 'showOnion' | 'recording' | 'loop' | 'manualSliceMode') => void;
  setOnionSettings: (patch: Partial<{ onionPrev: number; onionNext: number; onionStep: number }>) => void;
  setIkSettings: (patch: Partial<{ ikChainLen: number; ikPullRoot: boolean }>) => void;
  setBoneCtxMenu: (menu: BoneContextMenuState | null) => void;
  setKeyCtxMenu: (menu: KeyContextMenuState | null) => void;
  closeMenus: () => void;
  setNewAnimModalOpen: (open: boolean) => void;
  setMocapModalOpen: (open: boolean) => void;

  captureSnap: () => HistorySnapshot;
  pushHistory: (preSnap?: HistorySnapshot) => void;
  undo: () => void;
  redo: () => void;

  // Slicer
  setSheetCanvas: (canvas: HTMLCanvasElement, autoSlice?: boolean) => void;
  runAutoSlice: (silent?: boolean) => void;
  runGridSlice: (cols: number, rows: number) => void;
  addManualSlice: (x: number, y: number, w: number, h: number) => void;
  clearSlices: () => void;
  selectSlice: (id: string | null) => void;
  renameSlice: (id: string, name: string) => void;
  setSlicePivot: (id: string, pivotX: number, pivotY: number) => void;
  setSliceTransform: (
    id: string,
    patch: Partial<Pick<SpriteSlice, 'offsetX' | 'offsetY' | 'rotation' | 'scaleX' | 'scaleY'>>,
  ) => void;
  resetSliceTransform: (id: string) => void;
  deleteSelectedSlice: () => void;
  deleteSliceById: (id: string) => void;
  updateSlice: (
    id: string,
    patch: Partial<Omit<SpriteSlice, 'id'>>,
  ) => void;
  replaceSlices: (slices: SpriteSlice[], nextCounter: number, toastMsg?: string) => void;
  attachSliceToSelectedBone: (sliceId: string) => void;
  attachSliceToBone: (sliceId: string, boneId: string, renameBone?: boolean) => void;

  // Bones & Rig
  setSingleBone: (id: string | null) => void;
  toggleSelectBone: (id: string) => void;
  setSelectedBones: (ids: string[], primaryId?: string | null) => void;
  selectAllBones: () => void;
  setBonesLive: (bones: Bone[]) => void;
  replaceBonesWithHistory: (bones: Bone[], nextCounter?: number, toastMsg?: string, switchToRig?: boolean) => void;
  updateBoneFx: (
    boneId: string,
    patch: {
      opacity?: number;
      tint?: string | null;
      tintStrength?: number;
      blendMode?: BoneBlendMode;
      vfx?: BoneVfxConfig;
      setRest?: boolean;
    },
  ) => void;
  addVfxPreset: (
    presetId: VfxPresetId,
    targetBoneId?: string | null,
    asChild?: boolean,
    opts?: { startTime?: number; color?: string },
  ) => string | null;
  setChainParentId: (id: string | null) => void;
  setParentSourceId: (id: string | null) => void;
  setParentHoverId: (id: string | null) => void;
  renameBone: (id: string, name: string) => void;
  toggleBoneVisible: (ids: string[]) => void;
  addBoneAtWorld: (lx: number, ly: number, parentId: string | null) => void;
  addChildBoneUnder: (parentId: string | null) => void;
  reparentBonePreserveWorld: (
    boneId: string,
    newParentId: string | null,
    insertRefId?: string | null,
    insertPos?: 'before' | 'after',
  ) => void;
  deleteBoneSubtree: (targetIds: string[]) => void;
  resetBonesTransform: (ids: string[]) => void;
  resetPoseToRest: () => void;
  clearRig: () => void;
  loadDemoRig: () => void;
  copyBoneSubtree: (id: string) => void;
  cutBoneSubtree: (id: string) => void;
  pasteBoneSubtree: (parentId: string | null) => void;
  duplicateBoneSubtree: (id: string) => void;

  // Timeline & Animation
  selectAnimation: (id: string) => void;
  createAnimation: (name: string, duration: number) => void;
  importMocapAnimation: (clip: AnimationClip, detail?: string) => void;
  replaceAnimationClip: (id: string, clip: AnimationClip, toastMsg?: string) => void;
  deleteAnimation: (id: string) => void;
  setTime: (t: number, stopPlaying?: boolean) => void;
  setPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  stopPlayback: () => void;
  setAnimPlayEnd: (playEnd: number, commit?: boolean, preSnap?: HistorySnapshot) => void;
  setAnimDuration: (duration: number) => void;
  setSelectedKeys: (keys: string[]) => void;
  toggleSelectKey: (kId: string) => void;
  selectAllKeys: () => void;
  recordBoneTrack: (
    track: TrackKey,
    boneId: string,
    t: number,
    payload: Record<string, number | string | null>,
    silent?: boolean,
  ) => void;
  addPoseKeyForSelected: () => void;
  deleteSelectedKeyframes: () => void;
  copySelectedKeyframes: (silent?: boolean) => boolean;
  cutSelectedKeyframes: () => void;
  pasteKeyframesAt: (targetTime: number, sourceEntries?: ClipboardKeyEntry[] | null) => void;
  duplicateSelectedKeyframes: () => void;
  setAnimLive: (anim: AnimationClip, selectedKeys: string[]) => void;
}

function renderProjectThumbnail(
  bones: Bone[],
  sheetCanvas: HTMLCanvasElement,
  slices: SpriteSlice[],
  vfxTextures: Record<string, EditorState['vfxTextures'][string]>,
): string {
  try {
    const c = document.createElement('canvas');
    c.width = 240;
    c.height = 150;
    const ctx = c.getContext('2d');
    if (!ctx) return '';
    if (bones.length > 0) {
      drawCharacter(ctx, bones, 120, 88, 0.72, {
        sheetCanvas,
        slices,
        showBones: false,
        drawGizmoFlag: false,
        vfxTextures,
      });
    } else if (sheetCanvas.width > 0 && sheetCanvas.height > 0) {
      const fit = Math.min(208 / sheetCanvas.width, 124 / sheetCanvas.height);
      const dw = sheetCanvas.width * fit;
      const dh = sheetCanvas.height * fit;
      ctx.drawImage(sheetCanvas, (240 - dw) * 0.5, (150 - dh) * 0.5, dw, dh);
    }
    return c.toDataURL('image/png');
  } catch {
    return '';
  }
}

function serializePayload(s: EditorState): ProjectPayload {
  let sheetDataUrl = '';
  try {
    sheetDataUrl = s.sheetCanvas.toDataURL('image/png');
  } catch {
    sheetDataUrl = '';
  }
  return {
    sheetDataUrl,
    slices: s.slices,
    sliceCounter: s.sliceCounter,
    bones: cloneBones(s.bones),
    boneCounter: s.boneCounter,
    animations: cloneAnimations(s.animations),
    currentAnimId: s.currentAnimId,
    vfxTextures: s.vfxTextures,
    vfxTextureCounter: s.vfxTextureCounter,
    ikChainLen: s.ikChainLen,
    ikPullRoot: s.ikPullRoot,
    onionPrev: s.onionPrev,
    onionNext: s.onionNext,
    onionStep: s.onionStep,
  };
}

export const useEditorStore = create<EditorState>((set, get) => ({
  showHome: true,
  activeProjectId: null,
  activeProjectName: 'Demo Robot',
  activeProjectFolderId: null,
  activeProjectRole: 'owner',
  activeProjectUpdatedAt: null,
  saveConflict: false,
  saveStatus: 'idle',
  saveError: '',
  loadingProject: false,
  mode: 'rig',
  theme: initialTheme,
  panelSizes: initialPanelSizes,
  activeTool: 'transform',
  leftTab: 'hierarchy',
  metaTab: 'json',
  sheetCanvas: initialSheet,
  sheetVersion: 1,
  slices: initialSliceRes.slices,
  selectedSliceId: initialSliceRes.slices[0]?.id ?? null,
  manualSliceMode: false,
  sliceCounter: initialSliceRes.nextCounter,

  vfxTextures: {},
  vfxTextureCounter: 1,
  vfxTexVersion: 1,

  bones: applyPoseToBones(cloneBones(INITIAL_BONES), initialAnimations.wave, 0.45, 'easeInOut'),
  boneCounter: 1,
  selectedBoneId: 'shin_l',
  selectedBoneIds: ['shin_l'],
  chainParentId: null,
  parentSourceId: null,
  parentHoverId: null,

  animations: initialAnimations,
  currentAnimId: 'wave',
  time: 0.45,
  playing: false,
  recording: true,
  loop: true,
  easing: 'easeInOut',
  selectedKeys: [],

  clipboardBones: null,
  clipboardKeys: null,
  lastFocusPane: 'viewport',

  panX: 0,
  panY: 0,
  zoom: 1.0,
  ikLock: true,
  ikChainLen: 2,
  ikPullRoot: false,
  showBones: true,
  showGizmo: true,
  showOnion: false,
  onionPrev: 2,
  onionNext: 2,
  onionStep: 0.1,

  boneCtxMenu: null,
  keyCtxMenu: null,
  newAnimModalOpen: false,
  mocapModalOpen: false,
  toast: '',

  historyUndo: [],
  historyRedo: [],

  showToast: (msg) => {
    if (toastTimer) window.clearTimeout(toastTimer);
    set({ toast: msg });
    toastTimer = window.setTimeout(() => set({ toast: '' }), 2200);
  },

  openHome: async () => {
    const s = get();
    set({ playing: false, boneCtxMenu: null, keyCtxMenu: null });
    if (
      s.activeProjectId &&
      s.activeProjectRole !== 'viewer' &&
      !s.saveConflict &&
      (s.saveStatus === 'dirty' || s.saveStatus === 'error')
    ) {
      await s.saveCurrentProject(true);
    }
    set({ showHome: true });
  },

  openOfflineDemo: () => {
    const demoSheet = createDemoSpriteSheetCanvas();
    const demoSlice = autoSliceCanvas(demoSheet, 1);
    const demoAnims = cloneAnimations(DEFAULT_ANIMATIONS);
    set({
      showHome: false,
      activeProjectId: null,
      activeProjectName: 'Demo Robot (Offline)',
      activeProjectFolderId: null,
      activeProjectRole: 'owner',
      activeProjectUpdatedAt: null,
      saveConflict: false,
      saveStatus: 'idle',
      saveError: '',
      loadingProject: false,
      mode: 'rig',
      sheetCanvas: demoSheet,
      sheetVersion: get().sheetVersion + 1,
      slices: demoSlice.slices,
      selectedSliceId: demoSlice.slices[0]?.id ?? null,
      sliceCounter: demoSlice.nextCounter,
      vfxTextures: {},
      vfxTextureCounter: 1,
      vfxTexVersion: get().vfxTexVersion + 1,
      bones: cloneBones(INITIAL_BONES),
      boneCounter: 1,
      selectedBoneId: 'shin_l',
      selectedBoneIds: ['shin_l'],
      animations: demoAnims,
      currentAnimId: 'wave',
      time: 0,
      playing: false,
      selectedKeys: [],
      historyUndo: [],
      historyRedo: [],
      panX: 0,
      panY: 0,
      zoom: 1,
      ikChainLen: 2,
      ikPullRoot: false,
    });
  },

  createCloudProject: async (name, folderId, template) => {
    const trimmed = name.trim() || 'Untitled Project';
    const isDemo = template === 'demo';
    const sheet = isDemo ? createDemoSpriteSheetCanvas() : makeBlankSheetCanvas(512, 512);
    const sliceRes = isDemo ? autoSliceCanvas(sheet, 1) : { slices: [], nextCounter: 1 };
    const bones = isDemo ? cloneBones(INITIAL_BONES) : [];
    const anims = isDemo
      ? cloneAnimations(DEFAULT_ANIMATIONS)
      : {
          idle: {
            name: 'Idle',
            duration: 2.0,
            playEnd: 2.0,
            tracks: {},
            posTracks: {},
            scaleTracks: {},
            lenTracks: {},
            zTracks: {},
            alphaTracks: {},
            tintTracks: {},
            spriteTracks: {},
          },
        };
    const defaultAnimId = isDemo ? 'wave' : 'idle';
    const thumbnail = renderProjectThumbnail(bones, sheet, sliceRes.slices, {});
    const payload: ProjectPayload = {
      sheetDataUrl: sheet.toDataURL('image/png'),
      slices: sliceRes.slices,
      sliceCounter: sliceRes.nextCounter,
      bones,
      boneCounter: 1,
      animations: anims,
      currentAnimId: defaultAnimId,
      vfxTextures: {},
      vfxTextureCounter: 1,
      ikChainLen: 2,
      ikPullRoot: false,
      onionPrev: 2,
      onionNext: 2,
      onionStep: 0.1,
    };

    const meta = await apiCreateProject({
      name: trimmed,
      folderId,
      thumbnail,
      boneCount: bones.length,
      sliceCount: sliceRes.slices.length,
      animCount: Object.keys(anims).length,
      data: payload,
    });

    set({
      loadingProject: true,
      showHome: false,
      activeProjectId: meta.id,
      activeProjectName: meta.name,
      activeProjectFolderId: meta.folderId,
      activeProjectRole: meta.role ?? 'owner',
      activeProjectUpdatedAt: meta.updatedAt,
      saveConflict: false,
      saveStatus: 'saved',
      saveError: '',
      mode: isDemo ? 'rig' : 'slicer',
      sheetCanvas: sheet,
      sheetVersion: get().sheetVersion + 1,
      slices: sliceRes.slices,
      selectedSliceId: sliceRes.slices[0]?.id ?? null,
      sliceCounter: sliceRes.nextCounter,
      vfxTextures: {},
      vfxTextureCounter: 1,
      vfxTexVersion: get().vfxTexVersion + 1,
      bones,
      boneCounter: 1,
      selectedBoneId: bones[0]?.id ?? null,
      selectedBoneIds: bones[0] ? [bones[0].id] : [],
      animations: anims,
      currentAnimId: defaultAnimId,
      time: 0,
      playing: false,
      selectedKeys: [],
      historyUndo: [],
      historyRedo: [],
      panX: 0,
      panY: 0,
      zoom: 1,
      ikChainLen: 2,
      ikPullRoot: false,
      onionPrev: 2,
      onionNext: 2,
      onionStep: 0.1,
    });
    window.setTimeout(() => set({ loadingProject: false }), 50);
    get().showToast(`Created: ${meta.name}`);
    return meta;
  },

  openCloudProject: async (id) => {
    set({ loadingProject: true });
    try {
      const rec = await apiGetProject(id);
      const d = rec.data;
      const sheet = d.sheetDataUrl ? await loadImageToCanvas(d.sheetDataUrl) : makeBlankSheetCanvas(512, 512);
      const textures = d.vfxTextures || {};
      Object.values(textures).forEach((tex) => {
        if (tex?.dataUrl) preloadVfxTexture(tex.dataUrl);
      });
      const fallbackAnims = cloneAnimations(DEFAULT_ANIMATIONS);
      const anims = d.animations && Object.keys(d.animations).length > 0 ? d.animations : fallbackAnims;
      const animId = anims[d.currentAnimId] ? d.currentAnimId : Object.keys(anims)[0];
      const bones = Array.isArray(d.bones) ? d.bones : [];
      const slices = Array.isArray(d.slices) ? d.slices : [];
      const role = rec.role ?? 'owner';

      set({
        showHome: false,
        activeProjectId: rec.id,
        activeProjectName: rec.name,
        activeProjectFolderId: rec.folderId ?? null,
        activeProjectRole: role,
        activeProjectUpdatedAt: rec.updatedAt,
        saveConflict: false,
        saveStatus: 'saved',
        saveError: '',
        mode: bones.length > 0 ? 'rig' : 'slicer',
        sheetCanvas: sheet,
        sheetVersion: get().sheetVersion + 1,
        slices,
        selectedSliceId: slices[0]?.id ?? null,
        sliceCounter: Number(d.sliceCounter) || slices.length + 1,
        vfxTextures: textures,
        vfxTextureCounter: Number(d.vfxTextureCounter) || Object.keys(textures).length + 1,
        vfxTexVersion: get().vfxTexVersion + 1,
        bones,
        boneCounter: Number(d.boneCounter) || bones.length + 1,
        selectedBoneId: bones[0]?.id ?? null,
        selectedBoneIds: bones[0] ? [bones[0].id] : [],
        animations: anims,
        currentAnimId: animId,
        time: 0,
        playing: false,
        selectedKeys: [],
        historyUndo: [],
        historyRedo: [],
        panX: 0,
        panY: 0,
        zoom: 1,
        ikChainLen: d.ikChainLen !== undefined ? d.ikChainLen : 2,
        ikPullRoot: !!d.ikPullRoot,
        onionPrev: d.onionPrev !== undefined ? d.onionPrev : 2,
        onionNext: d.onionNext !== undefined ? d.onionNext : 2,
        onionStep: d.onionStep !== undefined ? d.onionStep : 0.1,
      });
      get().showToast(role === 'viewer' ? `Opened (View Only): ${rec.name}` : `Opened: ${rec.name}`);
    } finally {
      window.setTimeout(() => set({ loadingProject: false }), 50);
    }
  },

  saveCurrentProject: async (silent = false) => {
    const s = get();
    if (!s.activeProjectId || s.loadingProject) return false;
    if (s.activeProjectRole === 'viewer') {
      if (!silent) s.showToast('View-only project cannot be saved');
      return false;
    }
    set({ saveStatus: 'saving', saveError: '' });
    try {
      const payload = serializePayload(s);
      const thumbnail = renderProjectThumbnail(s.bones, s.sheetCanvas, s.slices, s.vfxTextures);
      const updated = await apiUpdateProject(s.activeProjectId, {
        name: s.activeProjectName.trim() || 'Untitled Project',
        thumbnail,
        boneCount: s.bones.length,
        sliceCount: s.slices.length,
        animCount: Object.keys(s.animations).length,
        data: payload,
        expectedUpdatedAt: s.activeProjectUpdatedAt ?? undefined,
      });
      set({
        saveStatus: 'saved',
        saveError: '',
        saveConflict: false,
        activeProjectUpdatedAt: updated.updatedAt,
      });
      if (!silent) s.showToast('Saved to cloud');
      return true;
    } catch (err) {
      const isConflict = err instanceof ApiError && err.status === 409;
      const msg = err instanceof Error ? err.message : 'Save failed';
      set({ saveStatus: 'error', saveError: msg, saveConflict: isConflict });
      s.showToast(isConflict ? 'Conflict: reload latest version' : !silent ? `Save failed: ${msg}` : msg);
      return false;
    }
  },

  markProjectDirty: () => {
    const s = get();
    if (!s.activeProjectId || s.loadingProject || s.activeProjectRole === 'viewer') return;
    if (s.saveStatus !== 'dirty' && !s.saveConflict) set({ saveStatus: 'dirty' });
  },

  renameActiveProject: (name) => {
    if (get().activeProjectRole === 'viewer') return;
    set({ activeProjectName: name });
    get().markProjectDirty();
  },

  setActiveProjectFolder: (folderId) => {
    if (get().activeProjectRole === 'viewer') return;
    set({ activeProjectFolderId: folderId });
    get().markProjectDirty();
  },

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    applyThemeToDocument(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    set({ theme: next });
  },

  setPanelSize: (key, value) => {
    const [minV, maxV] = PANEL_SIZE_BOUNDS[key];
    const clamped = clamp(Math.round(value), minV, maxV);
    const cur = get().panelSizes;
    if (cur[key] === clamped) return;
    const next = { ...cur, [key]: clamped };
    persistPanelSizes(next);
    set({ panelSizes: next });
  },

  resetPanelSize: (key) => {
    const next = { ...get().panelSizes, [key]: DEFAULT_PANEL_SIZES[key] };
    persistPanelSizes(next);
    set({ panelSizes: next });
  },

  addVfxTexture: (asset) => {
    const s = get();
    const id = `tex_${s.vfxTextureCounter}`;
    set({
      vfxTextures: {
        ...s.vfxTextures,
        [id]: { id, ...asset },
      },
      vfxTextureCounter: s.vfxTextureCounter + 1,
      vfxTexVersion: s.vfxTexVersion + 1,
    });
    return id;
  },

  removeVfxTexture: (id) => {
    const s = get();
    if (!s.vfxTextures[id]) return;
    const nextTextures = { ...s.vfxTextures };
    delete nextTextures[id];
    const nextBones = s.bones.map((b) => {
      if (!b.vfx) return b;
      const vfx = { ...b.vfx };
      let changed = false;
      if (vfx.trail?.textureId === id) {
        vfx.trail = { ...vfx.trail, textureId: null };
        changed = true;
      }
      if (vfx.particles?.textureId === id) {
        vfx.particles = { ...vfx.particles, textureId: null };
        changed = true;
      }
      if (vfx.ring?.textureId === id) {
        vfx.ring = { ...vfx.ring, textureId: null };
        changed = true;
      }
      return changed ? { ...b, vfx } : b;
    });
    set({
      vfxTextures: nextTextures,
      bones: nextBones,
      vfxTexVersion: s.vfxTexVersion + 1,
    });
    s.showToast('Texture removed');
  },

  bumpVfxTexVersion: () => set((s) => ({ vfxTexVersion: s.vfxTexVersion + 1 })),

  setMode: (mode) => {
    const s = get();
    let bones = s.bones;
    let activeTool = s.activeTool;
    let playing = s.playing;
    if (mode === 'rig') {
      playing = false;
      bones = bones.map((b) => ({
        ...b,
        rot: b.restRot,
        x: b.restX,
        y: b.restY,
        scaleX: b.restScaleX,
        scaleY: b.restScaleY,
        length: b.restLength ?? b.length,
        z: b.restZ ?? b.z,
      }));
    } else if (mode === 'animate') {
      if (activeTool === 'addbone' || activeTool === 'parent') activeTool = 'transform';
      const anim = s.animations[s.currentAnimId];
      if (anim) bones = applyPoseToBones(bones, anim, s.time, s.easing);
    }
    set({
      mode,
      bones,
      activeTool,
      playing,
      chainParentId: null,
      parentSourceId: null,
      parentHoverId: null,
      boneCtxMenu: null,
      keyCtxMenu: null,
    });
  },

  setActiveTool: (tool) => {
    const s = get();
    set({
      activeTool: tool,
      chainParentId: tool === 'addbone' ? s.chainParentId : null,
      parentSourceId: tool === 'parent' && s.selectedBoneIds.length === 1 ? s.selectedBoneId : null,
      parentHoverId: null,
      showGizmo: true,
    });
  },

  setLeftTab: (leftTab) => set({ leftTab }),
  setMetaTab: (metaTab) => set({ metaTab }),
  setLastFocusPane: (lastFocusPane) => set({ lastFocusPane }),
  setPanZoom: (panX, panY, zoom) => set({ panX, panY, zoom }),
  resetView: () => set({ panX: 0, panY: 0, zoom: 1.0 }),
  toggleFlag: (key) => set((s) => ({ [key]: !s[key] } as Partial<EditorState>)),
  setOnionSettings: (patch) =>
    set((s) => ({
      onionPrev: patch.onionPrev !== undefined && Number.isFinite(patch.onionPrev) ? clamp(Math.round(patch.onionPrev), 0, 8) : s.onionPrev,
      onionNext: patch.onionNext !== undefined && Number.isFinite(patch.onionNext) ? clamp(Math.round(patch.onionNext), 0, 8) : s.onionNext,
      onionStep: patch.onionStep !== undefined && Number.isFinite(patch.onionStep) ? clamp(Math.round(patch.onionStep * 20) / 20, 0.05, 0.5) : s.onionStep,
    })),
  setIkSettings: (patch) =>
    set((s) => ({
      ikChainLen:
        patch.ikChainLen !== undefined && Number.isFinite(patch.ikChainLen)
          ? patch.ikChainLen <= 0
            ? 0
            : clamp(Math.round(patch.ikChainLen), 2, 12)
          : s.ikChainLen,
      ikPullRoot: patch.ikPullRoot !== undefined ? patch.ikPullRoot : s.ikPullRoot,
    })),
  setBoneCtxMenu: (boneCtxMenu) => set({ boneCtxMenu, keyCtxMenu: null }),
  setKeyCtxMenu: (keyCtxMenu) => set({ keyCtxMenu, boneCtxMenu: null }),
  closeMenus: () => set({ boneCtxMenu: null, keyCtxMenu: null }),
  setNewAnimModalOpen: (newAnimModalOpen) => set({ newAnimModalOpen }),
  setMocapModalOpen: (mocapModalOpen) => set({ mocapModalOpen }),

  captureSnap: () => makeSnapshot(get()),

  pushHistory: (preSnap) => {
    const s = get();
    const snap = preSnap ?? makeSnapshot(s);
    const prev = s.historyUndo[s.historyUndo.length - 1];
    if (prev && JSON.stringify(prev) === JSON.stringify(snap)) return;
    const nextUndo = [...s.historyUndo, snap];
    if (nextUndo.length > MAX_HISTORY) nextUndo.shift();
    persistCustomAnimations(s.animations);
    set({ historyUndo: nextUndo, historyRedo: [] });
  },

  undo: () => {
    const s = get();
    if (!s.historyUndo.length) {
      s.showToast('Undo empty');
      return;
    }
    const current = makeSnapshot(s);
    const target = s.historyUndo[s.historyUndo.length - 1];
    const nextAnims = cloneAnimations(target.animations);
    const nextAnimId = nextAnims[s.currentAnimId] ? s.currentAnimId : Object.keys(nextAnims)[0] || 'wave';
    const nextTime = clamp(s.time, 0, nextAnims[nextAnimId].duration);
    const nextBones =
      s.mode === 'animate'
        ? applyPoseToBones(cloneBones(target.bones), nextAnims[nextAnimId], nextTime, s.easing)
        : cloneBones(target.bones);
    persistCustomAnimations(nextAnims);
    set({
      bones: nextBones,
      animations: nextAnims,
      currentAnimId: nextAnimId,
      time: nextTime,
      selectedBoneId: target.selectedBoneId,
      selectedBoneIds: [...target.selectedBoneIds],
      selectedKeys: [...target.selectedKeys],
      chainParentId: null,
      parentSourceId: null,
      parentHoverId: null,
      historyUndo: s.historyUndo.slice(0, -1),
      historyRedo: [...s.historyRedo, current],
    });
    s.showToast(`↶ Undo (${s.historyUndo.length - 1})`);
  },

  redo: () => {
    const s = get();
    if (!s.historyRedo.length) {
      s.showToast('Redo empty');
      return;
    }
    const current = makeSnapshot(s);
    const target = s.historyRedo[s.historyRedo.length - 1];
    const nextAnims = cloneAnimations(target.animations);
    const nextAnimId = nextAnims[s.currentAnimId] ? s.currentAnimId : Object.keys(nextAnims)[0] || 'wave';
    const nextTime = clamp(s.time, 0, nextAnims[nextAnimId].duration);
    const nextBones =
      s.mode === 'animate'
        ? applyPoseToBones(cloneBones(target.bones), nextAnims[nextAnimId], nextTime, s.easing)
        : cloneBones(target.bones);
    persistCustomAnimations(nextAnims);
    set({
      bones: nextBones,
      animations: nextAnims,
      currentAnimId: nextAnimId,
      time: nextTime,
      selectedBoneId: target.selectedBoneId,
      selectedBoneIds: [...target.selectedBoneIds],
      selectedKeys: [...target.selectedKeys],
      chainParentId: null,
      parentSourceId: null,
      parentHoverId: null,
      historyUndo: [...s.historyUndo, current],
      historyRedo: s.historyRedo.slice(0, -1),
    });
    s.showToast(`↷ Redo (${s.historyRedo.length - 1})`);
  },

  // Slicer
  setSheetCanvas: (canvas, shouldSlice = true) => {
    if (shouldSlice) {
      const res = autoSliceCanvas(canvas, get().sliceCounter);
      set({
        sheetCanvas: canvas,
        sheetVersion: get().sheetVersion + 1,
        slices: res.slices,
        sliceCounter: res.nextCounter,
        selectedSliceId: res.slices[0]?.id ?? null,
      });
      get().showToast(`Auto Slice: ${res.slices.length}`);
    } else {
      set({ sheetCanvas: canvas, sheetVersion: get().sheetVersion + 1 });
    }
  },

  runAutoSlice: (silent = false) => {
    const s = get();
    const res = autoSliceCanvas(s.sheetCanvas, s.sliceCounter);
    set({ slices: res.slices, sliceCounter: res.nextCounter, selectedSliceId: res.slices[0]?.id ?? null });
    if (!silent) s.showToast(`Auto Slice: ${res.slices.length}`);
  },

  runGridSlice: (cols, rows) => {
    const s = get();
    const c = clamp(cols || 4, 1, 12);
    const r = clamp(rows || 2, 1, 12);
    const res = gridSliceCanvas(s.sheetCanvas, c, r, s.sliceCounter);
    set({ slices: res.slices, sliceCounter: res.nextCounter, selectedSliceId: res.slices[0]?.id ?? null });
    s.showToast(`Grid ${c}×${r}`);
  },

  addManualSlice: (x, y, w, h) => {
    const s = get();
    const ns: SpriteSlice = {
      id: `slice_${s.sliceCounter}`,
      name: `custom_${s.slices.length + 1}`,
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(w),
      h: Math.round(h),
      pivotX: 0.5,
      pivotY: 0.5,
      offsetX: 0,
      offsetY: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
    };
    set({
      slices: [...s.slices, ns],
      sliceCounter: s.sliceCounter + 1,
      selectedSliceId: ns.id,
    });
    s.showToast(`Added ${ns.name}`);
  },

  clearSlices: () => set({ slices: [], selectedSliceId: null }),
  selectSlice: (selectedSliceId) => set({ selectedSliceId }),

  renameSlice: (id, name) => {
    set((s) => ({
      slices: s.slices.map((sl) => (sl.id === id ? { ...sl, name } : sl)),
      bones: s.bones.map((bn) => (bn.spriteId === id ? { ...bn, name } : bn)),
    }));
  },

  setSlicePivot: (id, pivotX, pivotY) => {
    set((s) => ({
      slices: s.slices.map((sl) => {
        if (sl.id !== id) return sl;
        const npX = clamp(pivotX, 0, 1);
        const npY = clamp(pivotY, 0, 1);
        const dpX = (npX - sl.pivotX) * sl.w;
        const dpY = (npY - sl.pivotY) * sl.h;
        if (sl.rotation === 0 && sl.scaleX === 1 && sl.scaleY === 1) {
          return { ...sl, pivotX: npX, pivotY: npY };
        }
        const rad = (sl.rotation * Math.PI) / 180;
        const sxp = dpX * sl.scaleX;
        const syp = dpY * sl.scaleY;
        const wx = sxp * Math.cos(rad) - syp * Math.sin(rad);
        const wy = sxp * Math.sin(rad) + syp * Math.cos(rad);
        return {
          ...sl,
          pivotX: npX,
          pivotY: npY,
          offsetX: sl.offsetX + wx - dpX,
          offsetY: sl.offsetY + wy - dpY,
        };
      }),
    }));
  },

  setSliceTransform: (id, patch) => {
    set((s) => ({
      slices: s.slices.map((sl) => {
        if (sl.id !== id) return sl;
        return {
          ...sl,
          offsetX: patch.offsetX !== undefined && Number.isFinite(patch.offsetX) ? patch.offsetX : sl.offsetX,
          offsetY: patch.offsetY !== undefined && Number.isFinite(patch.offsetY) ? patch.offsetY : sl.offsetY,
          rotation: patch.rotation !== undefined && Number.isFinite(patch.rotation) ? Math.round(normalizeDeg(patch.rotation)) : sl.rotation,
          scaleX: patch.scaleX !== undefined && Number.isFinite(patch.scaleX) ? clamp(patch.scaleX, 0.2, 3) : sl.scaleX,
          scaleY: patch.scaleY !== undefined && Number.isFinite(patch.scaleY) ? clamp(patch.scaleY, 0.2, 3) : sl.scaleY,
        };
      }),
    }));
  },

  resetSliceTransform: (id) => {
    set((s) => ({
      slices: s.slices.map((sl) =>
        sl.id === id ? { ...sl, offsetX: 0, offsetY: 0, rotation: 0, scaleX: 1, scaleY: 1 } : sl,
      ),
    }));
  },

  deleteSelectedSlice: () => {
    const s = get();
    const delId = s.selectedSliceId;
    if (!delId) return;
    s.deleteSliceById(delId);
  },

  deleteSliceById: (delId) => {
    const s = get();
    const nextSlices = s.slices.filter((sl) => sl.id !== delId);
    set({
      slices: nextSlices,
      selectedSliceId: s.selectedSliceId === delId ? (nextSlices[0]?.id ?? null) : s.selectedSliceId,
      bones: s.bones.map((bn) => (bn.spriteId === delId ? { ...bn, spriteId: null } : bn)),
    });
  },

  updateSlice: (id, patch) => {
    set((s) => {
      const sheetW = s.sheetCanvas.width;
      const sheetH = s.sheetCanvas.height;
      const nextSlices = s.slices.map((sl) => {
        if (sl.id !== id) return sl;
        const nx = patch.x !== undefined ? clamp(Math.round(patch.x), 0, Math.max(0, sheetW - 1)) : sl.x;
        const ny = patch.y !== undefined ? clamp(Math.round(patch.y), 0, Math.max(0, sheetH - 1)) : sl.y;
        const nw = patch.w !== undefined ? clamp(Math.round(patch.w), 1, Math.max(1, sheetW - nx)) : clamp(sl.w, 1, Math.max(1, sheetW - nx));
        const nh = patch.h !== undefined ? clamp(Math.round(patch.h), 1, Math.max(1, sheetH - ny)) : clamp(sl.h, 1, Math.max(1, sheetH - ny));
        return {
          ...sl,
          name: patch.name !== undefined && patch.name.trim() ? patch.name.trim() : sl.name,
          x: nx,
          y: ny,
          w: nw,
          h: nh,
          pivotX: patch.pivotX !== undefined && Number.isFinite(patch.pivotX) ? clamp(patch.pivotX, 0, 1) : sl.pivotX,
          pivotY: patch.pivotY !== undefined && Number.isFinite(patch.pivotY) ? clamp(patch.pivotY, 0, 1) : sl.pivotY,
          offsetX: patch.offsetX !== undefined && Number.isFinite(patch.offsetX) ? patch.offsetX : sl.offsetX,
          offsetY: patch.offsetY !== undefined && Number.isFinite(patch.offsetY) ? patch.offsetY : sl.offsetY,
          rotation: patch.rotation !== undefined && Number.isFinite(patch.rotation) ? Math.round(normalizeDeg(patch.rotation)) : sl.rotation,
          scaleX: patch.scaleX !== undefined && Number.isFinite(patch.scaleX) ? clamp(patch.scaleX, 0.2, 3) : sl.scaleX,
          scaleY: patch.scaleY !== undefined && Number.isFinite(patch.scaleY) ? clamp(patch.scaleY, 0.2, 3) : sl.scaleY,
        };
      });
      const renamed = patch.name !== undefined && patch.name.trim() ? patch.name.trim() : null;
      return {
        slices: nextSlices,
        bones: renamed ? s.bones.map((bn) => (bn.spriteId === id ? { ...bn, name: renamed } : bn)) : s.bones,
      };
    });
  },

  replaceSlices: (nextSlices, nextCounter, toastMsg) => {
    const s = get();
    const validIds = new Set(nextSlices.map((sl) => sl.id));
    set({
      slices: nextSlices,
      sliceCounter: nextCounter,
      selectedSliceId: s.selectedSliceId && validIds.has(s.selectedSliceId) ? s.selectedSliceId : (nextSlices[0]?.id ?? null),
      bones: s.bones.map((bn) => (bn.spriteId && !validIds.has(bn.spriteId) ? { ...bn, spriteId: null } : bn)),
    });
    if (toastMsg) s.showToast(toastMsg);
  },

  attachSliceToSelectedBone: (sliceId) => {
    const s = get();
    if (!s.selectedBoneId) {
      s.showToast('Pilih bone dulu.');
      return;
    }
    s.attachSliceToBone(sliceId, s.selectedBoneId, true);
  },

  attachSliceToBone: (sliceId, boneId, renameBone = true) => {
    const s = get();
    const sl = s.slices.find((x) => x.id === sliceId);
    if (!sl) return;
    if (!s.bones.some((b) => b.id === boneId)) return;
    s.pushHistory();
    set({
      bones: s.bones.map((bn) =>
        bn.id === boneId
          ? { ...bn, spriteId: sl.id, restSpriteId: sl.id, builtinPart: null, name: renameBone ? sl.name : bn.name }
          : bn,
      ),
    });
    s.showToast(`${sl.name} → bone`);
  },

  // Bones & Rig
  setSingleBone: (id) => set({ selectedBoneId: id, selectedBoneIds: id ? [id] : [] }),

  toggleSelectBone: (id) => {
    const s = get();
    const has = s.selectedBoneIds.includes(id);
    if (has && s.selectedBoneIds.length > 1) {
      const next = s.selectedBoneIds.filter((x) => x !== id);
      set({ selectedBoneIds: next, selectedBoneId: next[0] ?? null });
    } else if (!has) {
      set({ selectedBoneIds: [...s.selectedBoneIds, id], selectedBoneId: id });
    } else {
      set({ selectedBoneId: id });
    }
  },

  setSelectedBones: (ids, primaryId) => {
    set({ selectedBoneIds: ids, selectedBoneId: primaryId !== undefined ? primaryId : (ids[0] ?? null) });
  },

  selectAllBones: () => {
    const s = get();
    set({ selectedBoneIds: s.bones.map((b) => b.id), selectedBoneId: s.bones[0]?.id ?? null });
    s.showToast(`${s.bones.length} bones`);
  },

  setBonesLive: (bones) => set({ bones }),

  replaceBonesWithHistory: (bones, nextCounter, toastMsg, switchToRig = false) => {
    const s = get();
    s.pushHistory();
    const keepSelected = s.selectedBoneId && bones.some((b) => b.id === s.selectedBoneId) ? s.selectedBoneId : (bones[0]?.id ?? null);
    set({
      bones,
      boneCounter: nextCounter ?? s.boneCounter,
      selectedBoneId: keepSelected,
      selectedBoneIds: keepSelected ? [keepSelected] : [],
      chainParentId: null,
      parentSourceId: null,
      parentHoverId: null,
      mode: switchToRig ? 'rig' : s.mode,
      playing: switchToRig ? false : s.playing,
    });
    if (toastMsg) s.showToast(toastMsg);
  },

  updateBoneFx: (boneId, patch) => {
    const s = get();
    const updateRest = patch.setRest ?? s.mode === 'rig';
    set({
      bones: s.bones.map((b) => {
        if (b.id !== boneId) return b;
        const next: Bone = { ...b };
        if (patch.opacity !== undefined) {
          next.opacity = clamp(patch.opacity, 0, 1);
          if (updateRest) next.restOpacity = next.opacity;
        }
        if (patch.tint !== undefined) next.tint = patch.tint;
        if (patch.tintStrength !== undefined) {
          next.tintStrength = clamp(patch.tintStrength, 0, 1);
          if (updateRest) next.restTintStrength = next.tintStrength;
        }
        if (patch.blendMode !== undefined) next.blendMode = patch.blendMode;
        if (patch.vfx !== undefined) {
          next.vfx = {
            ...b.vfx,
            ...patch.vfx,
          };
        }
        return next;
      }),
    });
  },

  addVfxPreset: (presetId, targetBoneId, asChild = false, opts) => {
    const preset = VFX_PRESETS.find((p) => p.id === presetId);
    if (!preset) return null;
    const s = get();
    const startTime = opts?.startTime !== undefined ? Math.max(0, Math.round(opts.startTime * 20) / 20) : Math.round(s.time * 20) / 20;
    const seed = Math.floor(Math.random() * 900000) + 1000;
    const cfg = preset.createVfx(startTime, seed);
    if (opts?.color) {
      if (cfg.vfx.trail) cfg.vfx.trail.color = opts.color;
      if (cfg.vfx.particles) cfg.vfx.particles.colorStart = opts.color;
      if (cfg.vfx.ring) cfg.vfx.ring.color = opts.color;
    }

    const resolvedTarget = targetBoneId !== undefined ? targetBoneId : s.selectedBoneId;
    const targetBone = resolvedTarget ? buildBoneMap(s.bones)[resolvedTarget] : undefined;

    s.pushHistory();

    // Slash Arc naturally attaches directly to the swinging bone without altering its sprite blend mode.
    if (targetBone && !asChild && preset.id === 'slash_arc') {
      set({
        bones: s.bones.map((b) =>
          b.id === targetBone.id
            ? { ...b, vfx: { ...b.vfx, ...cfg.vfx } }
            : b,
        ),
        selectedBoneId: targetBone.id,
        selectedBoneIds: [targetBone.id],
      });
      s.showToast(`+ ${preset.label} → ${targetBone.name}`);
      return targetBone.id;
    }

    // Spawn a dedicated child VFX emitter bone when target already has sprite/builtin art (so body stays opaque/normal).
    const id = `vfx_${s.boneCounter}`;
    const name = `${preset.defaultName}_${s.boneCounter}`;
    const lx = targetBone ? Math.round(Math.cos(targetBone.tipAngle) * targetBone.length) : 0;
    const ly = targetBone ? Math.round(Math.sin(targetBone.tipAngle) * targetBone.length) : 0;
    const newBone: Bone = {
      id,
      name,
      parent: targetBone ? targetBone.id : null,
      restX: lx,
      restY: ly,
      x: lx,
      y: ly,
      length: 0,
      restLength: 0,
      tipAngle: -Math.PI / 2,
      restRot: 0,
      rot: 0,
      restScaleX: 1,
      restScaleY: 1,
      scaleX: 1,
      scaleY: 1,
      z: 10,
      restZ: 10,
      visible: true,
      builtinPart: null,
      spriteId: null,
      blendMode: cfg.blendMode,
      opacity: 1,
      restOpacity: 1,
      vfx: cfg.vfx,
    };
    set({
      bones: [...s.bones, newBone],
      boneCounter: s.boneCounter + 1,
      selectedBoneId: id,
      selectedBoneIds: [id],
    });
    s.showToast(`+ ${preset.label}`);
    return id;
  },

  setChainParentId: (chainParentId) => set({ chainParentId }),
  setParentSourceId: (parentSourceId) => set({ parentSourceId }),
  setParentHoverId: (parentHoverId) => set({ parentHoverId }),

  renameBone: (id, name) => set((s) => ({ bones: s.bones.map((b) => (b.id === id ? { ...b, name } : b)) })),

  toggleBoneVisible: (ids) => {
    const idSet = new Set(ids);
    get().pushHistory();
    set((s) => ({ bones: s.bones.map((b) => (idSet.has(b.id) ? { ...b, visible: !b.visible } : b)) }));
  },

  addBoneAtWorld: (lx, ly, parentId) => {
    const s = get();
    s.pushHistory();
    const id = `bone_${s.boneCounter}`;
    const name = `Bone_${s.boneCounter}`;
    if (!parentId) {
      const newBone: Bone = {
        id, name, parent: null, restX: lx, restY: ly, x: lx, y: ly,
        length: 28, restLength: 28, tipAngle: -Math.PI / 2,
        restRot: 0, rot: 0, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1,
        z: 0, visible: true, builtinPart: null, spriteId: null,
      };
      set({ bones: [...s.bones, newBone], boneCounter: s.boneCounter + 1, chainParentId: id, selectedBoneId: id, selectedBoneIds: [id] });
      return;
    }
    const len = Math.max(18, Math.round(Math.hypot(lx, ly)));
    const ang = Math.atan2(ly, lx);
    const updatedBones = s.bones.map((b) =>
      b.id === parentId ? { ...b, length: len, restLength: len, tipAngle: ang } : b,
    );
    const newBone: Bone = {
      id, name, parent: parentId, restX: lx, restY: ly, x: lx, y: ly,
      length: 26, restLength: 26, tipAngle: ang,
      restRot: 0, rot: 0, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1,
      z: 0, visible: true, builtinPart: null, spriteId: null,
    };
    set({ bones: [...updatedBones, newBone], boneCounter: s.boneCounter + 1, chainParentId: id, selectedBoneId: id, selectedBoneIds: [id] });
  },

  addChildBoneUnder: (parentId) => {
    const s = get();
    s.pushHistory();
    const id = `bone_${s.boneCounter}`;
    const name = `Bone_${s.boneCounter}`;
    const parent = parentId ? buildBoneMap(s.bones)[parentId] : undefined;
    const lx = parent ? Math.round(Math.cos(parent.tipAngle) * Math.max(24, parent.length)) : 0;
    const ly = parent ? Math.round(Math.sin(parent.tipAngle) * Math.max(24, parent.length)) : 0;
    const newBone: Bone = {
      id, name, parent: parent ? parent.id : null, restX: lx, restY: ly, x: lx, y: ly,
      length: parent ? 28 : 32, restLength: parent ? 28 : 32,
      tipAngle: parent ? parent.tipAngle : -Math.PI / 2,
      restRot: 0, rot: 0, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1,
      z: 0, visible: true, builtinPart: null, spriteId: null,
    };
    set({ bones: [...s.bones, newBone], boneCounter: s.boneCounter + 1, selectedBoneId: id, selectedBoneIds: [id] });
    s.showToast(`+ ${name}`);
  },

  reparentBonePreserveWorld: (boneId, newParentId, insertRefId = null, insertPos = 'after') => {
    const s = get();
    if (boneId === newParentId || (newParentId && isDescendant(s.bones, newParentId, boneId))) {
      s.showToast('Cannot parent to own descendant');
      return;
    }
    const map = buildBoneMap(s.bones);
    const orig = map[boneId];
    if (!orig) return;
    s.pushHistory();

    const world = computeWorldTransforms(s.bones, 0, 0, 1.0);
    const bw = world[boneId];
    let updated: Bone = { ...orig };

    if (orig.parent !== newParentId && bw) {
      if (!newParentId) {
        updated.parent = null;
        updated.x = Math.round(bw.x);
        updated.y = Math.round(bw.y);
        updated.rot = Math.round((bw.angle * 180) / Math.PI);
      } else {
        const pw = world[newParentId];
        const dx = bw.x - pw.x;
        const dy = bw.y - pw.y;
        const cos = Math.cos(-pw.angle);
        const sin = Math.sin(-pw.angle);
        updated.parent = newParentId;
        updated.x = Math.round((dx * cos - dy * sin) / pw.sx);
        updated.y = Math.round((dx * sin + dy * cos) / pw.sy);
        let deg = ((bw.angle - pw.angle) * 180) / Math.PI;
        while (deg > 180) deg -= 360;
        while (deg < -180) deg += 360;
        updated.rot = Math.round(deg);
      }
      updated.restX = updated.x;
      updated.restY = updated.y;
      updated.restRot = updated.rot;
    }

    let nextBones = s.bones.map((b) => (b.id === boneId ? updated : b));
    if (insertRefId && insertRefId !== boneId) {
      nextBones = nextBones.filter((x) => x.id !== boneId);
      const idx = nextBones.findIndex((x) => x.id === insertRefId);
      if (idx < 0) nextBones.push(updated);
      else nextBones.splice(insertPos === 'before' ? idx : idx + 1, 0, updated);
    }

    set({ bones: nextBones });
    const targetName = newParentId ? map[newParentId]?.name : 'Root';
    s.showToast(`${orig.name} → ${targetName}`);
  },

  deleteBoneSubtree: (targetIds) => {
    if (!targetIds.length) return;
    const s = get();
    s.pushHistory();
    const rm = new Set<string>();
    for (const tid of targetIds) {
      for (const b of getSubtreeBones(s.bones, tid)) rm.add(b.id);
    }
    const nextBones = s.bones.filter((b) => !rm.has(b.id));
    set({
      bones: nextBones,
      selectedBoneId: nextBones[0]?.id ?? null,
      selectedBoneIds: nextBones[0] ? [nextBones[0].id] : [],
      chainParentId: null,
      parentSourceId: null,
      parentHoverId: null,
    });
    s.showToast(`Deleted ${rm.size} bone`);
  },

  resetBonesTransform: (ids) => {
    const idSet = new Set(ids);
    get().pushHistory();
    set((s) => ({
      bones: s.bones.map((b) =>
        idSet.has(b.id)
          ? { ...b, rot: 0, restRot: 0, scaleX: 1, scaleY: 1, restScaleX: 1, restScaleY: 1 }
          : b,
      ),
    }));
    get().showToast('Transform reset');
  },

  resetPoseToRest: () => {
    const s = get();
    s.pushHistory();
    let nextBones = s.bones.map((b) => ({
      ...b,
      rot: b.restRot,
      x: b.restX,
      y: b.restY,
      scaleX: b.restScaleX,
      scaleY: b.restScaleY,
      length: b.restLength ?? b.length,
      z: b.restZ ?? b.z,
    }));
    if (s.mode === 'animate') {
      const anim = s.animations[s.currentAnimId];
      if (anim) nextBones = applyPoseToBones(nextBones, anim, s.time, s.easing);
    }
    set({ bones: nextBones });
  },

  clearRig: () => {
    const s = get();
    s.pushHistory();
    set({
      bones: [],
      selectedBoneId: null,
      selectedBoneIds: [],
      chainParentId: null,
      parentSourceId: null,
      parentHoverId: null,
      activeTool: 'addbone',
      mode: 'rig',
      playing: false,
    });
    s.showToast('Rig cleared');
  },

  loadDemoRig: () => {
    const s = get();
    s.pushHistory();
    let bones = cloneBones(INITIAL_BONES);
    if (s.mode === 'animate') {
      const anim = s.animations[s.currentAnimId];
      if (anim) bones = applyPoseToBones(bones, anim, s.time, s.easing);
    }
    set({
      bones,
      selectedBoneId: 'shin_l',
      selectedBoneIds: ['shin_l'],
      chainParentId: null,
      parentSourceId: null,
      parentHoverId: null,
      activeTool: 'transform',
    });
  },

  copyBoneSubtree: (id) => {
    const s = get();
    const b = buildBoneMap(s.bones)[id];
    if (!b) return;
    const sub = cloneBones(getSubtreeBones(s.bones, id));
    set({ clipboardBones: sub });
    s.showToast(`Copied ${b.name}`);
  },

  cutBoneSubtree: (id) => {
    const s = get();
    const b = buildBoneMap(s.bones)[id];
    if (!b) return;
    const sub = cloneBones(getSubtreeBones(s.bones, id));
    set({ clipboardBones: sub });
    s.deleteBoneSubtree([id]);
    s.showToast(`Cut ${b.name}`);
  },

  pasteBoneSubtree: (parentId) => {
    const s = get();
    if (!s.clipboardBones?.length) return;
    s.pushHistory();
    const rootOld = s.clipboardBones[0];
    let counter = s.boneCounter;
    const remap: Record<string, string> = {};
    for (const b of s.clipboardBones) remap[b.id] = `bone_${counter++}`;
    const clones: Bone[] = s.clipboardBones.map((b) => {
      const isRoot = b.id === rootOld.id;
      return {
        ...b,
        id: remap[b.id],
        name: `${b.name}_copy`,
        parent: isRoot ? parentId : (b.parent ? remap[b.parent] : parentId),
        x: b.x + (isRoot ? 16 : 0),
        y: b.y + (isRoot ? 16 : 0),
        restX: b.restX + (isRoot ? 16 : 0),
        restY: b.restY + (isRoot ? 16 : 0),
      };
    });
    set({
      bones: [...s.bones, ...clones],
      boneCounter: counter,
      selectedBoneId: clones[0].id,
      selectedBoneIds: [clones[0].id],
    });
    s.showToast(`Pasted ${clones[0].name}`);
  },

  duplicateBoneSubtree: (id) => {
    const s = get();
    const b = buildBoneMap(s.bones)[id];
    if (!b) return;
    const sub = cloneBones(getSubtreeBones(s.bones, id));
    s.pushHistory();
    const rootOld = sub[0];
    let counter = s.boneCounter;
    const remap: Record<string, string> = {};
    for (const x of sub) remap[x.id] = `bone_${counter++}`;
    const clones: Bone[] = sub.map((x) => {
      const isRoot = x.id === rootOld.id;
      return {
        ...x,
        id: remap[x.id],
        name: `${x.name}_copy`,
        parent: isRoot ? b.parent : (x.parent ? remap[x.parent] : b.parent),
        x: x.x + (isRoot ? 20 : 0),
        y: x.y + (isRoot ? 12 : 0),
        restX: x.restX + (isRoot ? 20 : 0),
        restY: x.restY + (isRoot ? 12 : 0),
      };
    });
    set({
      bones: [...s.bones, ...clones],
      boneCounter: counter,
      selectedBoneId: clones[0].id,
      selectedBoneIds: [clones[0].id],
    });
    s.showToast(`Duplicated ${b.name}`);
  },

  // Timeline & Animation
  selectAnimation: (id) => {
    const s = get();
    const anim = s.animations[id];
    if (!anim) return;
    set({
      currentAnimId: id,
      selectedKeys: [],
      time: 0,
      playing: false,
      bones: applyPoseToBones(s.bones, anim, 0, s.easing),
    });
  },

  createAnimation: (rawName, rawDur) => {
    const name = rawName.trim();
    if (!name) return;
    const s = get();
    const dur = clamp(Number.isNaN(rawDur) ? 2.0 : Math.round(rawDur * 10) / 10, 0.2, 30);
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'anim';
    let id = slug;
    let idx = 2;
    while (s.animations[id]) id = `${slug}_${idx++}`;
    s.pushHistory();
    const nextAnims: Record<string, AnimationClip> = {
      ...s.animations,
      [id]: { name, duration: dur, playEnd: dur, tracks: {}, posTracks: {}, scaleTracks: {}, lenTracks: {}, zTracks: {} },
    };
    persistCustomAnimations(nextAnims);
    set({
      animations: nextAnims,
      currentAnimId: id,
      selectedKeys: [],
      time: 0,
      playing: false,
      mode: 'animate',
      newAnimModalOpen: false,
      bones: applyPoseToBones(s.bones, nextAnims[id], 0, s.easing),
    });
    s.showToast(`Created "${name}" (${dur.toFixed(1)}s)`);
  },

  importMocapAnimation: (clip, detail) => {
    const name = clip.name.trim() || 'Mocap';
    const s = get();
    const dur = clamp(Math.round(clip.duration * 20) / 20, 0.2, 30);
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'mocap';
    let id = slug;
    let idx = 2;
    while (s.animations[id]) id = `${slug}_${idx++}`;
    s.pushHistory();
    const nextClip: AnimationClip = {
      ...clip,
      name,
      duration: dur,
      playEnd: clamp(clip.playEnd ?? dur, 0.1, dur),
    };
    const nextAnims: Record<string, AnimationClip> = {
      ...s.animations,
      [id]: nextClip,
    };
    persistCustomAnimations(nextAnims);
    set({
      animations: nextAnims,
      currentAnimId: id,
      selectedKeys: [],
      time: 0,
      playing: false,
      mode: 'animate',
      mocapModalOpen: false,
      bones: applyPoseToBones(s.bones, nextClip, 0, s.easing),
    });
    s.showToast(detail ? `Mocap "${name}" (${detail})` : `Mocap "${name}" (${dur.toFixed(1)}s)`);
  },

  replaceAnimationClip: (id, clip, toastMsg) => {
    const s = get();
    if (!s.animations[id]) return;
    s.pushHistory();
    const nextAnims = { ...s.animations, [id]: clip };
    persistCustomAnimations(nextAnims);
    const isCur = s.currentAnimId === id;
    set({
      animations: nextAnims,
      bones: isCur && s.mode === 'animate' ? applyPoseToBones(s.bones, clip, s.time, s.easing) : s.bones,
    });
    if (toastMsg) s.showToast(toastMsg);
  },

  deleteAnimation: (id) => {
    const s = get();
    const keys = Object.keys(s.animations);
    if (BUILTIN_ANIM_IDS.has(id) || keys.length <= 1) return;
    const delName = s.animations[id]?.name || id;
    s.pushHistory();
    const nextAnims = { ...s.animations };
    delete nextAnims[id];
    const nextId = s.currentAnimId === id ? Object.keys(nextAnims)[0] : s.currentAnimId;
    persistCustomAnimations(nextAnims);
    set({
      animations: nextAnims,
      currentAnimId: nextId,
      selectedKeys: [],
      time: 0,
      playing: false,
      bones: applyPoseToBones(s.bones, nextAnims[nextId], 0, s.easing),
    });
    s.showToast(`Deleted "${delName}"`);
  },

  setTime: (t, stopPlaying = false) => {
    const s = get();
    const anim = s.animations[s.currentAnimId];
    const nextT = clamp(t, 0, anim.duration);
    set({
      time: nextT,
      playing: stopPlaying ? false : s.playing,
      bones: applyPoseToBones(s.bones, anim, nextT, s.easing),
    });
  },

  setPlaying: (playing) => set({ playing }),

  togglePlay: () => {
    const s = get();
    const anim = s.animations[s.currentAnimId];
    const endT = getPlayEnd(anim);
    const nextPlaying = !s.playing;
    const nextTime = nextPlaying && s.time >= endT - 0.01 ? 0 : s.time;
    set({
      mode: s.mode === 'rig' ? 'animate' : s.mode,
      playing: nextPlaying,
      time: nextTime,
      bones: applyPoseToBones(s.bones, anim, nextTime, s.easing),
    });
  },

  stopPlayback: () => {
    const s = get();
    const anim = s.animations[s.currentAnimId];
    set({ playing: false, time: 0, bones: applyPoseToBones(s.bones, anim, 0, s.easing) });
  },

  setAnimPlayEnd: (playEnd, commit = true, preSnap) => {
    const s = get();
    const anim = s.animations[s.currentAnimId];
    const nextEnd = clamp(Math.round(playEnd * 20) / 20, 0.1, anim.duration);
    if (commit) s.pushHistory(preSnap);
    const nextAnims = { ...s.animations, [s.currentAnimId]: { ...anim, playEnd: nextEnd } };
    if (commit) persistCustomAnimations(nextAnims);
    set({ animations: nextAnims });
    if (commit) s.showToast(`End ${nextEnd.toFixed(2)}s`);
  },

  setAnimDuration: (rawDur) => {
    const s = get();
    const anim = s.animations[s.currentAnimId];
    const oldDur = anim.duration;
    const oldEnd = getPlayEnd(anim);
    const nextDur = clamp(Math.round(rawDur * 10) / 10, 0.2, 30);
    s.pushHistory();
    const nextEnd = Math.abs(oldEnd - oldDur) < 0.01 || oldEnd > nextDur ? nextDur : oldEnd;
    const nextTime = Math.min(s.time, nextDur);
    const nextAnim = { ...anim, duration: nextDur, playEnd: nextEnd };
    const nextAnims = { ...s.animations, [s.currentAnimId]: nextAnim };
    persistCustomAnimations(nextAnims);
    set({
      animations: nextAnims,
      time: nextTime,
      bones: s.mode === 'animate' ? applyPoseToBones(s.bones, nextAnim, nextTime, s.easing) : s.bones,
    });
    s.showToast(`Dur ${nextDur.toFixed(1)}s`);
  },

  setSelectedKeys: (selectedKeys) => set({ selectedKeys }),

  toggleSelectKey: (kId) => {
    const s = get();
    const exists = s.selectedKeys.includes(kId);
    set({
      selectedKeys: exists
        ? s.selectedKeys.filter((x) => x !== kId)
        : [...s.selectedKeys, kId],
    });
  },

  selectAllKeys: () => {
    const s = get();
    const anim = s.animations[s.currentAnimId];
    const ids = new Set<string>();
    ALL_TRACK_KEYS.forEach((track) => {
      Object.entries(anim[track] || {}).forEach(([bid, list]) => {
        (list as unknown as Array<{ t: number }>).forEach((k) => ids.add(`${bid}|${k.t.toFixed(2)}`));
      });
    });
    set({ selectedKeys: [...ids] });
    s.showToast(`${ids.size}◆`);
  },

  recordBoneTrack: (track, boneId, t, payload, silent = false) => {
    const s = get();
    const anim = s.animations[s.currentAnimId];
    const bone = buildBoneMap(s.bones)[boneId];
    const defaultAtZero = bone ? getDefaultPayloadForTrack(bone, track) : undefined;
    const { anim: nextAnim, addedZero } = upsertKeyInAnim(anim, track, boneId, t, payload, defaultAtZero);
    const nextAnims = { ...s.animations, [s.currentAnimId]: nextAnim };
    persistCustomAnimations(nextAnims);
    set({ animations: nextAnims });
    if (!silent) {
      const bName = bone?.name ?? boneId;
      const rt = (Math.round(t * 20) / 20).toFixed(2);
      s.showToast(addedZero ? `${bName} @ 0.00s + ${rt}s` : `${bName} @ ${rt}s`);
    }
  },

  addPoseKeyForSelected: () => {
    const s = get();
    const selSet = new Set(s.selectedBoneIds);
    const sel = s.bones.filter((b) => selSet.has(b.id));
    if (!sel.length) return;
    s.pushHistory();
    let anim = s.animations[s.currentAnimId];
    let addedZeroAny = false;
    for (const b of sel) {
      const r1 = upsertKeyInAnim(anim, 'tracks', b.id, s.time, { v: Math.round(b.rot) }, getDefaultPayloadForTrack(b, 'tracks'));
      anim = r1.anim;
      const r2 = upsertKeyInAnim(anim, 'posTracks', b.id, s.time, { x: Math.round(b.x), y: Math.round(b.y) }, getDefaultPayloadForTrack(b, 'posTracks'));
      anim = r2.anim;
      const r3 = upsertKeyInAnim(
        anim,
        'scaleTracks',
        b.id,
        s.time,
        {
          sx: Math.round(b.scaleX * 100) / 100,
          sy: Math.round(b.scaleY * 100) / 100,
        },
        getDefaultPayloadForTrack(b, 'scaleTracks'),
      );
      anim = r3.anim;
      if (r1.addedZero || r2.addedZero || r3.addedZero) addedZeroAny = true;
    }
    const nextAnims = { ...s.animations, [s.currentAnimId]: anim };
    persistCustomAnimations(nextAnims);
    set({ animations: nextAnims });
    s.showToast(addedZeroAny ? `${sel.length} pose @ 0.00s + ${s.time.toFixed(2)}s` : `${sel.length} pose @ ${s.time.toFixed(2)}s`);
  },

  deleteSelectedKeyframes: () => {
    const s = get();
    const anim = cloneAnimations({ a: s.animations[s.currentAnimId] }).a;
    if (!s.selectedKeys.length) {
      const bid = s.selectedBoneId;
      if (!bid) return;
      const pre = makeSnapshot(s);
      let rm = 0;
      ALL_TRACK_KEYS.forEach((track) => {
        const list = anim[track]?.[bid];
        if (!list) return;
        const idx = list.findIndex((k) => Math.abs(k.t - s.time) < 0.06);
        if (idx >= 0) {
          list.splice(idx, 1);
          rm++;
        }
      });
      if (rm) {
        s.pushHistory(pre);
        const nextAnims = { ...s.animations, [s.currentAnimId]: anim };
        persistCustomAnimations(nextAnims);
        set({ animations: nextAnims, bones: applyPoseToBones(s.bones, anim, s.time, s.easing) });
        s.showToast('Keyframe deleted');
      }
      return;
    }

    s.pushHistory();
    const selSet = new Set(s.selectedKeys);
    ALL_TRACK_KEYS.forEach((track) => {
      const map = anim[track];
      if (!map) return;
      Object.keys(map).forEach((bid) => {
        map[bid] = map[bid].filter((k) => !selSet.has(`${bid}|${k.t.toFixed(2)}`)) as never;
      });
    });
    const nextAnims = { ...s.animations, [s.currentAnimId]: anim };
    persistCustomAnimations(nextAnims);
    set({
      animations: nextAnims,
      selectedKeys: [],
      bones: applyPoseToBones(s.bones, anim, s.time, s.easing),
    });
    s.showToast(`Deleted ${selSet.size}◆`);
  },

  copySelectedKeyframes: (silent = false) => {
    const s = get();
    if (!s.selectedKeys.length) {
      if (!silent) s.showToast('Select keyframe first');
      return false;
    }
    const anim = s.animations[s.currentAnimId];
    const selSet = new Set(s.selectedKeys);
    const raw: Array<{ track: TrackKey; boneId: string; t: number; data: ClipboardKeyEntry['data'] }> = [];
    let minT = Infinity;
    ALL_TRACK_KEYS.forEach((track) => {
      Object.entries(anim[track] || {}).forEach(([boneId, list]) => {
        (list as unknown as Array<{ t: number }>).forEach((k) => {
          if (selSet.has(`${boneId}|${k.t.toFixed(2)}`)) {
            if (k.t < minT) minT = k.t;
            raw.push({ track, boneId, t: k.t, data: JSON.parse(JSON.stringify(k)) });
          }
        });
      });
    });
    const entries: ClipboardKeyEntry[] = raw.map((e) => ({
      track: e.track,
      boneId: e.boneId,
      dt: e.t - minT,
      data: e.data,
    }));
    set({ clipboardKeys: entries });
    if (!silent) s.showToast(`Copied ${s.selectedKeys.length}◆`);
    return true;
  },

  cutSelectedKeyframes: () => {
    const s = get();
    const count = s.selectedKeys.length;
    if (!s.copySelectedKeyframes(true)) {
      s.showToast('Select keyframe first');
      return;
    }
    s.deleteSelectedKeyframes();
    s.showToast(`Cut ${count}◆`);
  },

  pasteKeyframesAt: (targetTime, sourceEntries) => {
    const s = get();
    const entries = sourceEntries ?? s.clipboardKeys;
    if (!entries?.length) {
      s.showToast('Clipboard empty');
      return;
    }
    s.pushHistory();
    const anim = cloneAnimations({ a: s.animations[s.currentAnimId] }).a;
    const oldDur = anim.duration;
    const oldEnd = getPlayEnd(anim);
    const startT = Math.max(0, Math.round(targetTime * 20) / 20);
    const maxSpan = Math.max(...entries.map((e) => e.dt));
    if (startT + maxSpan > anim.duration) {
      const nextDur = clamp(Math.ceil((startT + maxSpan) * 10) / 10, 0.2, 30);
      anim.duration = nextDur;
      if (Math.abs(oldEnd - oldDur) < 0.01) anim.playEnd = nextDur;
    }
    const nextSel = new Set<string>();
    entries.forEach((e) => {
      if (!anim[e.track]) anim[e.track] = {};
      const trackMap = anim[e.track] as unknown as Record<string, Array<Record<string, unknown>>>;
      if (!trackMap[e.boneId]) trackMap[e.boneId] = [];
      const nt = clamp(Math.round((startT + e.dt) * 20) / 20, 0, anim.duration);
      const list = trackMap[e.boneId];
      const exIdx = list.findIndex((k) => Math.abs((k.t as number) - nt) < 0.03);
      const payload = { ...(JSON.parse(JSON.stringify(e.data)) as Record<string, unknown>), t: nt };
      if (exIdx >= 0) list[exIdx] = payload;
      else {
        list.push(payload);
        list.sort((a, b) => (a.t as number) - (b.t as number));
      }
      nextSel.add(`${e.boneId}|${nt.toFixed(2)}`);
    });
    const nextTime = clamp(startT, 0, anim.duration);
    const nextAnims = { ...s.animations, [s.currentAnimId]: anim };
    persistCustomAnimations(nextAnims);
    set({
      animations: nextAnims,
      selectedKeys: [...nextSel],
      time: nextTime,
      bones: applyPoseToBones(s.bones, anim, nextTime, s.easing),
    });
    s.showToast(`Pasted ${nextSel.size}◆ @ ${startT.toFixed(2)}s`);
  },

  duplicateSelectedKeyframes: () => {
    const s = get();
    if (!s.selectedKeys.length) {
      s.showToast('Select keyframe first');
      return;
    }
    const anim = s.animations[s.currentAnimId];
    const selSet = new Set(s.selectedKeys);
    const raw: Array<{ track: TrackKey; boneId: string; t: number; data: ClipboardKeyEntry['data'] }> = [];
    let minT = Infinity;
    let maxT = -Infinity;
    ALL_TRACK_KEYS.forEach((track) => {
      Object.entries(anim[track] || {}).forEach(([boneId, list]) => {
        (list as unknown as Array<{ t: number }>).forEach((k) => {
          if (selSet.has(`${boneId}|${k.t.toFixed(2)}`)) {
            if (k.t < minT) minT = k.t;
            if (k.t > maxT) maxT = k.t;
            raw.push({ track, boneId, t: k.t, data: JSON.parse(JSON.stringify(k)) });
          }
        });
      });
    });
    const entries: ClipboardKeyEntry[] = raw.map((e) => ({
      track: e.track,
      boneId: e.boneId,
      dt: e.t - minT,
      data: e.data,
    }));
    const targetStart = Math.min(30, Math.round((s.selectedKeys.length > 1 ? maxT + 0.15 : minT + 0.2) * 20) / 20);
    s.pasteKeyframesAt(targetStart, entries);
    s.showToast(`Duplicated ${entries.length ? get().selectedKeys.length : 0}◆`);
  },

  setAnimLive: (anim, selectedKeys) => {
    const s = get();
    set({
      animations: { ...s.animations, [s.currentAnimId]: anim },
      selectedKeys,
      bones: applyPoseToBones(s.bones, anim, s.time, s.easing),
    });
  },
}));
