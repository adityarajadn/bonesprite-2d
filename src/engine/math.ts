import type {
  AnimationClip,
  Bone,
  EasingMode,
  PosKeyframe,
  PoseOverride,
  RotKeyframe,
  ScaleKeyframe,
  SpriteKeyframe,
} from '../types/editor';

export const clamp = (v: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, v));

export function normalizeDeg(deg: number): number {
  let d = deg;
  while (d > 180) d -= 360;
  while (d <= -180) d += 360;
  return d;
}

export function snapAngle(deg: number, step = 90): number {
  return normalizeDeg(Math.round(deg / step) * step);
}

export function snapOrthogonal(
  originX: number,
  originY: number,
  targetX: number,
  targetY: number,
): { x: number; y: number; axis: 'H' | 'V' } {
  const dx = targetX - originX;
  const dy = targetY - originY;
  if (Math.abs(dx) >= Math.abs(dy)) return { x: targetX, y: originY, axis: 'H' };
  return { x: originX, y: targetY, axis: 'V' };
}

export const distToSeg = (
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (!l2) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
};

export const easeValue = (p: number, mode: EasingMode): number => {
  if (mode === 'step') return p >= 1 ? 1 : 0;
  if (mode === 'linear') return p;
  return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
};

export const lerpAngle = (a: number, b: number, t: number): number =>
  a + (((b - a + 540) % 360) - 180) * t;

export function sampleScalar(
  ks: RotKeyframe[] | undefined,
  t: number,
  fb: number,
  easing: EasingMode,
  isAngle = false,
): number {
  if (!ks?.length) return fb;
  if (t <= ks[0].t) return ks[0].v;
  if (t >= ks[ks.length - 1].t) return ks[ks.length - 1].v;
  for (let i = 0; i < ks.length - 1; i++) {
    if (t >= ks[i].t && t <= ks[i + 1].t) {
      const p = easeValue((t - ks[i].t) / (ks[i + 1].t - ks[i].t || 0.0001), easing);
      return isAngle ? lerpAngle(ks[i].v, ks[i + 1].v, p) : ks[i].v + (ks[i + 1].v - ks[i].v) * p;
    }
  }
  return fb;
}

export function samplePos(
  ks: PosKeyframe[] | undefined,
  t: number,
  fx: number,
  fy: number,
  easing: EasingMode,
): { x: number; y: number } {
  if (!ks?.length) return { x: fx, y: fy };
  if (t <= ks[0].t) return { x: ks[0].x, y: ks[0].y };
  if (t >= ks[ks.length - 1].t) return { x: ks[ks.length - 1].x, y: ks[ks.length - 1].y };
  for (let i = 0; i < ks.length - 1; i++) {
    if (t >= ks[i].t && t <= ks[i + 1].t) {
      const p = easeValue((t - ks[i].t) / (ks[i + 1].t - ks[i].t || 0.0001), easing);
      return {
        x: ks[i].x + (ks[i + 1].x - ks[i].x) * p,
        y: ks[i].y + (ks[i + 1].y - ks[i].y) * p,
      };
    }
  }
  return { x: fx, y: fy };
}

export function sampleScale(
  ks: ScaleKeyframe[] | undefined,
  t: number,
  fsx: number,
  fsy: number,
  easing: EasingMode,
): { sx: number; sy: number } {
  if (!ks?.length) return { sx: fsx, sy: fsy };
  if (t <= ks[0].t) return { sx: ks[0].sx, sy: ks[0].sy };
  if (t >= ks[ks.length - 1].t) return { sx: ks[ks.length - 1].sx, sy: ks[ks.length - 1].sy };
  for (let i = 0; i < ks.length - 1; i++) {
    if (t >= ks[i].t && t <= ks[i + 1].t) {
      const p = easeValue((t - ks[i].t) / (ks[i + 1].t - ks[i].t || 0.0001), easing);
      return {
        sx: ks[i].sx + (ks[i + 1].sx - ks[i].sx) * p,
        sy: ks[i].sy + (ks[i + 1].sy - ks[i].sy) * p,
      };
    }
  }
  return { sx: fsx, sy: fsy };
}

export function sampleSprite(
  ks: SpriteKeyframe[] | undefined,
  t: number,
  fb: string | null,
): string | null {
  if (!ks?.length) return fb;
  if (t < ks[0].t - 0.001) return fb;
  let active = ks[0].spriteId;
  for (const k of ks) {
    if (k.t <= t + 0.001) active = k.spriteId;
    else break;
  }
  return active;
}

export function computePoseForTime(
  bones: Bone[],
  anim: AnimationClip,
  t: number,
  easing: EasingMode,
): Record<string, PoseOverride> {
  const pose: Record<string, PoseOverride> = {};
  for (const b of bones) {
    const pos = samplePos(anim.posTracks[b.id], t, b.restX, b.restY, easing);
    const sc = sampleScale(anim.scaleTracks[b.id], t, b.restScaleX, b.restScaleY, easing);
    const len = sampleScalar(anim.lenTracks?.[b.id], t, b.restLength ?? b.length, easing, false);
    const z = Math.round(sampleScalar(anim.zTracks?.[b.id], t, b.restZ ?? b.z, easing, false));
    const opacity = clamp(sampleScalar(anim.alphaTracks?.[b.id], t, b.restOpacity ?? b.opacity ?? 1, easing, false), 0, 1);
    const tintStrength = clamp(sampleScalar(anim.tintTracks?.[b.id], t, b.restTintStrength ?? b.tintStrength ?? 0, easing, false), 0, 1);
    const spriteId = sampleSprite(anim.spriteTracks?.[b.id], t, b.restSpriteId !== undefined ? b.restSpriteId : b.spriteId);
    pose[b.id] = {
      rot: sampleScalar(anim.tracks[b.id], t, b.restRot, easing, true),
      x: pos.x,
      y: pos.y,
      scaleX: sc.sx,
      scaleY: sc.sy,
      length: len,
      z,
      opacity,
      tintStrength,
      spriteId,
    };
  }
  return pose;
}

export const getPlayEnd = (anim: AnimationClip): number =>
  clamp(anim.playEnd ?? anim.duration, 0.1, anim.duration);
