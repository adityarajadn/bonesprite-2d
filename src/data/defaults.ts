import type { AnimationClip, Bone, PivotPreset } from '../types/editor';

export const BUILTIN_ANIM_IDS = new Set(['wave', 'walk', 'idle']);
export const ANIM_STORAGE_KEY = 'bonesprite_custom_anims_v1';

export const PIVOT_PRESETS: PivotPreset[] = [
  { x: 0, y: 0, name: 'Top Left' },
  { x: 0.5, y: 0, name: 'Top Center' },
  { x: 1, y: 0, name: 'Top Right' },
  { x: 0, y: 0.5, name: 'Middle Left' },
  { x: 0.5, y: 0.5, name: 'Middle Center' },
  { x: 1, y: 0.5, name: 'Middle Right' },
  { x: 0, y: 1, name: 'Bottom Left' },
  { x: 0.5, y: 1, name: 'Bottom Center' },
  { x: 1, y: 1, name: 'Bottom Right' },
];

export const INITIAL_BONES: Bone[] = [
  { id: 'pelvis', name: 'Pelvis (Root)', parent: null, restX: 0, restY: 0, x: 0, y: 0, length: 0, restLength: 0, tipAngle: Math.PI / 2, restRot: 0, rot: 0, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1, z: 0, visible: true, builtinPart: 'pelvis', spriteId: null },
  { id: 'thigh_l', name: 'Thigh_L', parent: 'pelvis', restX: -13, restY: 8, x: -13, y: 8, length: 42, restLength: 42, tipAngle: Math.PI / 2, restRot: 6, rot: 6, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1, z: 0, visible: true, builtinPart: 'thigh_l', spriteId: null },
  { id: 'shin_l', name: 'Shin_L', parent: 'thigh_l', restX: 0, restY: 42, x: 0, y: 42, length: 42, restLength: 42, tipAngle: Math.PI / 2, restRot: -4, rot: -4, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1, z: 0, visible: true, builtinPart: 'shin_l', spriteId: null },
  { id: 'thigh_r', name: 'Thigh_R', parent: 'pelvis', restX: 13, restY: 8, x: 13, y: 8, length: 42, restLength: 42, tipAngle: Math.PI / 2, restRot: -6, rot: -6, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1, z: 0, visible: true, builtinPart: 'thigh_r', spriteId: null },
  { id: 'shin_r', name: 'Shin_R', parent: 'thigh_r', restX: 0, restY: 42, x: 0, y: 42, length: 42, restLength: 42, tipAngle: Math.PI / 2, restRot: 4, rot: 4, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1, z: 0, visible: true, builtinPart: 'shin_r', spriteId: null },
  { id: 'torso', name: 'Torso', parent: 'pelvis', restX: 0, restY: -12, x: 0, y: -12, length: 58, restLength: 58, tipAngle: -Math.PI / 2, restRot: 0, rot: 0, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1, z: 0, visible: true, builtinPart: 'torso', spriteId: null },
  { id: 'upper_arm_l', name: 'UpperArm_L', parent: 'torso', restX: -24, restY: -44, x: -24, y: -44, length: 34, restLength: 34, tipAngle: Math.PI / 2, restRot: 18, rot: 18, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1, z: 0, visible: true, builtinPart: 'upper_arm_l', spriteId: null },
  { id: 'forearm_l', name: 'Forearm_L', parent: 'upper_arm_l', restX: 0, restY: 34, x: 0, y: 34, length: 30, restLength: 30, tipAngle: Math.PI / 2, restRot: -12, rot: -12, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1, z: 0, visible: true, builtinPart: 'forearm_l', spriteId: null },
  { id: 'head', name: 'Head', parent: 'torso', restX: 0, restY: -60, x: 0, y: -60, length: 34, restLength: 34, tipAngle: -Math.PI / 2, restRot: 0, rot: 0, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1, z: 0, visible: true, builtinPart: 'head', spriteId: null },
  { id: 'upper_arm_r', name: 'UpperArm_R', parent: 'torso', restX: 24, restY: -44, x: 24, y: -44, length: 34, restLength: 34, tipAngle: Math.PI / 2, restRot: -30, rot: -30, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1, z: 0, visible: true, builtinPart: 'upper_arm_r', spriteId: null },
  { id: 'forearm_r', name: 'Forearm_R', parent: 'upper_arm_r', restX: 0, restY: 34, x: 0, y: 34, length: 30, restLength: 30, tipAngle: Math.PI / 2, restRot: -25, rot: -25, restScaleX: 1, restScaleY: 1, scaleX: 1, scaleY: 1, z: 0, visible: true, builtinPart: 'forearm_r', spriteId: null },
];

export const DEFAULT_ANIMATIONS: Record<string, AnimationClip> = {
  wave: {
    name: 'Wave',
    duration: 2.0,
    playEnd: 2.0,
    tracks: {
      torso: [{ t: 0, v: -2 }, { t: 1, v: 4 }, { t: 2, v: -2 }],
      head: [{ t: 0, v: -4 }, { t: 1, v: 6 }, { t: 2, v: -4 }],
      upper_arm_r: [{ t: 0, v: -24 }, { t: 0.45, v: -122 }, { t: 1.55, v: -122 }, { t: 2, v: -24 }],
      forearm_r: [{ t: 0, v: -10 }, { t: 0.45, v: -36 }, { t: 0.72, v: 18 }, { t: 1, v: -40 }, { t: 1.28, v: 18 }, { t: 1.55, v: -36 }, { t: 2, v: -10 }],
      upper_arm_l: [{ t: 0, v: 14 }, { t: 1, v: 22 }, { t: 2, v: 14 }],
      forearm_l: [{ t: 0, v: -10 }, { t: 1, v: -18 }, { t: 2, v: -10 }],
    },
    posTracks: {},
    scaleTracks: {},
    lenTracks: {},
    zTracks: {},
  },
  walk: {
    name: 'Walk',
    duration: 1.2,
    playEnd: 1.2,
    tracks: {
      torso: [{ t: 0, v: 5 }, { t: 0.6, v: 8 }, { t: 1.2, v: 5 }],
      thigh_l: [{ t: 0, v: 32 }, { t: 0.6, v: -28 }, { t: 1.2, v: 32 }],
      shin_l: [{ t: 0, v: -10 }, { t: 0.3, v: -42 }, { t: 0.6, v: -6 }, { t: 0.9, v: -16 }, { t: 1.2, v: -10 }],
      thigh_r: [{ t: 0, v: -28 }, { t: 0.6, v: 32 }, { t: 1.2, v: -28 }],
      shin_r: [{ t: 0, v: -6 }, { t: 0.3, v: -16 }, { t: 0.6, v: -10 }, { t: 0.9, v: -42 }, { t: 1.2, v: -6 }],
      upper_arm_l: [{ t: 0, v: -28 }, { t: 0.6, v: 30 }, { t: 1.2, v: -28 }],
      upper_arm_r: [{ t: 0, v: 30 }, { t: 0.6, v: -28 }, { t: 1.2, v: 30 }],
    },
    posTracks: {},
    scaleTracks: {},
    lenTracks: {},
    zTracks: {},
  },
  idle: {
    name: 'Idle',
    duration: 2.0,
    playEnd: 2.0,
    tracks: {
      torso: [{ t: 0, v: 0 }, { t: 1, v: 3 }, { t: 2, v: 0 }],
      head: [{ t: 0, v: 0 }, { t: 1, v: -4 }, { t: 2, v: 0 }],
      upper_arm_l: [{ t: 0, v: 14 }, { t: 1, v: 20 }, { t: 2, v: 14 }],
      upper_arm_r: [{ t: 0, v: -14 }, { t: 1, v: -20 }, { t: 2, v: -14 }],
    },
    posTracks: {},
    scaleTracks: {},
    lenTracks: {},
    zTracks: {},
  },
};

export const cloneBones = (bones: Bone[]): Bone[] => JSON.parse(JSON.stringify(bones));
export const cloneAnimations = (anims: Record<string, AnimationClip>): Record<string, AnimationClip> =>
  JSON.parse(JSON.stringify(anims));
