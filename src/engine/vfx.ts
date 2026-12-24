import type {
  AnimationClip,
  Bone,
  BoneBlendMode,
  BoneParticleConfig,
  BoneRingConfig,
  BoneTrailConfig,
  BoneVfxConfig,
  EasingMode,
  WorldTransform,
} from '../types/editor';
import { computeWorldTransforms, getBoneTip } from './hierarchy';
import { clamp, computePoseForTime } from './math';

export type VfxPresetId =
  | 'slash_arc'
  | 'impact_burst'
  | 'dust_puff'
  | 'shockwave'
  | 'energy_aura'
  | 'sparks';

export interface VfxPresetDef {
  id: VfxPresetId;
  label: string;
  defaultName: string;
  color: string;
  createVfx: (startTime: number, seed: number) => {
    blendMode: BoneBlendMode;
    tint?: string | null;
    vfx: BoneVfxConfig;
  };
}

export const VFX_PRESETS: VfxPresetDef[] = [
  {
    id: 'slash_arc',
    label: 'Slash Arc',
    defaultName: 'VFX_Slash',
    color: '#4fc3d9',
    createVfx: () => ({
      blendMode: 'additive',
      vfx: {
        trail: {
          enabled: true,
          color: '#e0f7ff',
          colorEnd: '#38bdf8',
          width: 24,
          duration: 0.24,
          samples: 14,
          useTip: true,
          blendMode: 'additive',
        },
      },
    }),
  },
  {
    id: 'impact_burst',
    label: 'Impact Burst',
    defaultName: 'VFX_Impact',
    color: '#f59e0b',
    createVfx: (startTime, seed) => ({
      blendMode: 'additive',
      vfx: {
        particles: {
          enabled: true,
          count: 18,
          lifetime: 0.45,
          speed: 175,
          spreadDeg: 360,
          angleDeg: 0,
          gravity: 160,
          sizeStart: 10,
          sizeEnd: 2,
          colorStart: '#fef08a',
          colorEnd: '#f97316',
          blendMode: 'additive',
          shape: 'spark',
          loop: false,
          startTime,
          seed,
        },
        ring: {
          enabled: true,
          startTime,
          duration: 0.3,
          radiusStart: 6,
          radiusEnd: 52,
          thickness: 5,
          color: '#fde047',
          blendMode: 'additive',
        },
      },
    }),
  },
  {
    id: 'dust_puff',
    label: 'Dust Puff',
    defaultName: 'VFX_Dust',
    color: '#94a3b8',
    createVfx: (startTime, seed) => ({
      blendMode: 'normal',
      vfx: {
        particles: {
          enabled: true,
          count: 12,
          lifetime: 0.6,
          speed: 75,
          spreadDeg: 120,
          angleDeg: -90,
          gravity: -35,
          sizeStart: 10,
          sizeEnd: 24,
          colorStart: '#cbd5e1',
          colorEnd: '#64748b',
          blendMode: 'normal',
          shape: 'circle',
          loop: false,
          startTime,
          seed,
        },
      },
    }),
  },
  {
    id: 'shockwave',
    label: 'Shockwave Ring',
    defaultName: 'VFX_Ring',
    color: '#38bdf8',
    createVfx: (startTime) => ({
      blendMode: 'additive',
      vfx: {
        ring: {
          enabled: true,
          startTime,
          duration: 0.45,
          radiusStart: 8,
          radiusEnd: 78,
          thickness: 6,
          color: '#38bdf8',
          blendMode: 'additive',
        },
      },
    }),
  },
  {
    id: 'energy_aura',
    label: 'Energy Aura',
    defaultName: 'VFX_Aura',
    color: '#a78bfa',
    createVfx: (startTime, seed) => ({
      blendMode: 'additive',
      vfx: {
        particles: {
          enabled: true,
          count: 18,
          lifetime: 0.9,
          speed: 70,
          spreadDeg: 60,
          angleDeg: -90,
          gravity: -40,
          sizeStart: 11,
          sizeEnd: 3,
          colorStart: '#c4b5fd',
          colorEnd: '#3b82f6',
          blendMode: 'additive',
          shape: 'circle',
          loop: true,
          startTime,
          seed,
        },
      },
    }),
  },
  {
    id: 'sparks',
    label: 'Sparks',
    defaultName: 'VFX_Sparks',
    color: '#fb923c',
    createVfx: (startTime, seed) => ({
      blendMode: 'additive',
      vfx: {
        particles: {
          enabled: true,
          count: 16,
          lifetime: 0.55,
          speed: 145,
          spreadDeg: 75,
          angleDeg: -45,
          gravity: 260,
          sizeStart: 8,
          sizeEnd: 2,
          colorStart: '#fff7ed',
          colorEnd: '#fb923c',
          blendMode: 'additive',
          shape: 'spark',
          loop: true,
          startTime,
          seed,
        },
      },
    }),
  },
];

export function blendModeToCanvasOp(mode?: BoneBlendMode): GlobalCompositeOperation {
  if (mode === 'additive') return 'lighter';
  if (mode === 'screen') return 'screen';
  return 'source-over';
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [255, 255, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function lerpColorCss(hexA: string, hexB: string, t: number, alpha: number): string {
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  const f = clamp(t, 0, 1);
  const r = Math.round(r1 + (r2 - r1) * f);
  const g = Math.round(g1 + (g2 - g1) * f);
  const b = Math.round(b1 + (b2 - b1) * f);
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1).toFixed(3)})`;
}

export function drawBoneTrail(
  ctx: CanvasRenderingContext2D,
  bones: Bone[],
  anim: AnimationClip,
  time: number,
  easing: EasingMode,
  bone: Bone,
  cfg: BoneTrailConfig,
  rootX: number,
  rootY: number,
  scaleFactor: number,
  opacityScale = 1,
): void {
  if (!cfg.enabled || cfg.samples < 2 || cfg.duration <= 0.01) return;
  const pts: Array<{ x: number; y: number }> = [];
  const count = clamp(Math.round(cfg.samples), 4, 28);
  for (let i = 0; i < count; i++) {
    const f = i / (count - 1);
    const st = Math.max(0, time - cfg.duration * f);
    const pose = computePoseForTime(bones, anim, st, easing);
    const w = computeWorldTransforms(bones, rootX, rootY, scaleFactor, pose);
    const tw = w[bone.id];
    if (!tw) continue;
    pts.push(cfg.useTip && (bone.length > 0 || pose[bone.id]?.length > 0) ? getBoneTip({ ...bone, length: pose[bone.id]?.length ?? bone.length }, tw) : { x: tw.x, y: tw.y });
  }
  if (pts.length < 2) return;

  // Skip degenerate dot trails when bone didn't move across sampled span.
  let moved = 0;
  for (let i = 1; i < pts.length; i++) moved += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (moved < 2) return;

  ctx.save();
  ctx.globalCompositeOperation = blendModeToCanvasOp(cfg.blendMode);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const f = i / (pts.length - 1);
    const width = Math.max(0.5, cfg.width * scaleFactor * (1 - f));
    const alpha = (1 - f) * 0.85 * opacityScale;
    ctx.strokeStyle = lerpColorCss(cfg.color, cfg.colorEnd, f, alpha);
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawBoneParticles(
  ctx: CanvasRenderingContext2D,
  worldT: WorldTransform,
  time: number,
  cfg: BoneParticleConfig,
  scaleFactor: number,
  opacityScale = 1,
): void {
  if (!cfg.enabled || cfg.count < 1 || cfg.lifetime <= 0.05) return;
  const rng = mulberry32(cfg.seed || 1);
  const count = clamp(Math.round(cfg.count), 1, 64);
  const life = clamp(cfg.lifetime, 0.1, 3);
  const baseRad = (cfg.angleDeg * Math.PI) / 180;
  const spreadRad = (cfg.spreadDeg * Math.PI) / 180;

  ctx.save();
  ctx.globalCompositeOperation = blendModeToCanvasOp(cfg.blendMode);

  for (let i = 0; i < count; i++) {
    const rPhase = rng();
    const rAngle = rng();
    const rSpeed = rng();
    const rJitter = rng();

    const rel = time - cfg.startTime;
    let age = -1;
    if (cfg.loop) {
      const shifted = rel + rPhase * life;
      age = ((shifted % life) + life) % life;
    } else {
      const birth = rJitter * Math.min(0.08, life * 0.2);
      if (rel >= birth && rel <= birth + life) age = rel - birth;
    }
    if (age < 0 || age > life) continue;

    const p = clamp(age / life, 0, 1);
    const angle = baseRad + (rAngle - 0.5) * spreadRad;
    const spd = cfg.speed * (0.45 + 0.75 * rSpeed);
    const vx = Math.cos(angle) * spd;
    const vy = Math.sin(angle) * spd;
    const px = worldT.x + vx * age * scaleFactor;
    const py = worldT.y + (vy * age + 0.5 * cfg.gravity * age * age) * scaleFactor;
    const size = Math.max(0.5, (cfg.sizeStart + (cfg.sizeEnd - cfg.sizeStart) * p) * scaleFactor);
    const alpha = (p < 0.12 ? p / 0.12 : 1 - (p - 0.12) / 0.88) * opacityScale;
    const col = lerpColorCss(cfg.colorStart, cfg.colorEnd, p, alpha);

    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    if (cfg.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(px, py, size * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (cfg.shape === 'ring') {
      ctx.lineWidth = Math.max(1, size * 0.2);
      ctx.beginPath();
      ctx.arc(px, py, size * 0.5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (cfg.shape === 'square') {
      ctx.fillRect(px - size * 0.5, py - size * 0.5, size, size);
    } else {
      // Directional elongated spark
      const curVy = vy + cfg.gravity * age;
      const moveAng = Math.atan2(curVy, vx);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(moveAng);
      ctx.lineWidth = Math.max(1, size * 0.35);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-size * 1.1, 0);
      ctx.lineTo(size * 0.9, 0);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
}

export function drawBoneRing(
  ctx: CanvasRenderingContext2D,
  worldT: WorldTransform,
  time: number,
  cfg: BoneRingConfig,
  scaleFactor: number,
  opacityScale = 1,
): void {
  if (!cfg.enabled || cfg.duration <= 0.05) return;
  const rel = time - cfg.startTime;
  if (rel < 0 || rel > cfg.duration) return;
  const p = clamp(rel / cfg.duration, 0, 1);
  const eased = 1 - Math.pow(1 - p, 2);
  const r = Math.max(1, (cfg.radiusStart + (cfg.radiusEnd - cfg.radiusStart) * eased) * scaleFactor);
  const lw = Math.max(0.8, cfg.thickness * (1 - p * 0.75) * scaleFactor);
  const alpha = (1 - p) * opacityScale;

  ctx.save();
  ctx.globalCompositeOperation = blendModeToCanvasOp(cfg.blendMode);
  ctx.strokeStyle = lerpColorCss(cfg.color, cfg.color, 0, alpha);
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(worldT.x, worldT.y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function hasBoneVfx(b: Bone): boolean {
  return !!(b.vfx?.trail?.enabled || b.vfx?.particles?.enabled || b.vfx?.ring?.enabled);
}
