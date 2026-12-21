import type { WorldTransform } from '../types/editor';

export const runtimeRefs = {
  lastWorld: {} as Record<string, WorldTransform>,
  lastVP: { cx: 300, cy: 220 },
  draggedBoneId: null as string | null,
};
