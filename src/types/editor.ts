export type EditorMode = 'slicer' | 'rig' | 'animate' | 'export';
export type ViewportTool = 'transform' | 'scale' | 'rotation' | 'addbone' | 'parent';
export type SpriteEditorTool = 'transform' | 'scale' | 'rotation';
export type LeftTab = 'hierarchy' | 'assets';
export type MetaTab = 'json' | 'csv';
export type EasingMode = 'easeInOut' | 'linear' | 'step';
export type FocusPane = 'viewport' | 'timeline';

export type BuiltinPartKey =
  | 'pelvis'
  | 'torso'
  | 'head'
  | 'upper_arm_l'
  | 'upper_arm_r'
  | 'forearm_l'
  | 'forearm_r'
  | 'thigh_l'
  | 'thigh_r'
  | 'shin_l'
  | 'shin_r';

export interface SpriteSlice {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  pivotX: number;
  pivotY: number;
  offsetX: number;
  offsetY: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

export interface Bone {
  id: string;
  name: string;
  parent: string | null;
  restX: number;
  restY: number;
  x: number;
  y: number;
  length: number;
  restLength: number;
  tipAngle: number;
  restRot: number;
  rot: number;
  restScaleX: number;
  restScaleY: number;
  scaleX: number;
  scaleY: number;
  z: number;
  restZ?: number;
  visible: boolean;
  builtinPart: BuiltinPartKey | null;
  spriteId: string | null;
}

export interface RotKeyframe {
  t: number;
  v: number;
}

export interface PosKeyframe {
  t: number;
  x: number;
  y: number;
}

export interface ScaleKeyframe {
  t: number;
  sx: number;
  sy: number;
}

export interface AnimationClip {
  name: string;
  duration: number;
  playEnd: number;
  tracks: Record<string, RotKeyframe[]>;
  posTracks: Record<string, PosKeyframe[]>;
  scaleTracks: Record<string, ScaleKeyframe[]>;
  lenTracks: Record<string, RotKeyframe[]>;
  zTracks: Record<string, RotKeyframe[]>;
}

export type TrackKey = 'tracks' | 'posTracks' | 'scaleTracks' | 'lenTracks' | 'zTracks';

export const ALL_TRACK_KEYS: TrackKey[] = ['tracks', 'posTracks', 'scaleTracks', 'lenTracks', 'zTracks'];

export interface ClipboardKeyEntry {
  track: TrackKey;
  boneId: string;
  dt: number;
  data: RotKeyframe | PosKeyframe | ScaleKeyframe;
}

export interface WorldTransform {
  x: number;
  y: number;
  angle: number;
  parentAngle: number;
  parentSX: number;
  parentSY: number;
  vpScale: number;
  sx: number;
  sy: number;
}

export interface PoseOverride {
  rot: number;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  length: number;
  z: number;
}

export interface OrderedBone {
  bone: Bone;
  depth: number;
}

export interface SelectionAnchor extends WorldTransform {
  isMulti: boolean;
  bone: Bone;
}

export interface BoneContextMenuState {
  x: number;
  y: number;
  boneId: string;
}

export interface KeyContextMenuState {
  x: number;
  y: number;
  boneId: string;
  t: number;
  hasKey: boolean;
}

export interface HistorySnapshot {
  bones: Bone[];
  animations: Record<string, AnimationClip>;
  selectedBoneId: string | null;
  selectedBoneIds: string[];
  selectedKeys: string[];
}

export interface PivotPreset {
  x: number;
  y: number;
  name: string;
}
