import type { Bone, OrderedBone, PoseOverride, SelectionAnchor, WorldTransform } from '../types/editor';

export function buildBoneMap(bones: Bone[]): Record<string, Bone> {
  const map: Record<string, Bone> = {};
  for (const b of bones) map[b.id] = b;
  return map;
}

export function isDescendant(bones: Bone[], candidateId: string, ancestorId: string): boolean {
  const map = buildBoneMap(bones);
  let cur = map[candidateId];
  const seen = new Set<string>();
  while (cur && cur.parent && !seen.has(cur.id)) {
    if (cur.parent === ancestorId) return true;
    seen.add(cur.id);
    cur = map[cur.parent];
  }
  return false;
}

export function getOrderedBones(bones: Bone[]): OrderedBone[] {
  const map = buildBoneMap(bones);
  const children: Record<string, Bone[]> = {};
  for (const b of bones) {
    const pk = b.parent && map[b.parent] ? b.parent : '__root__';
    if (!children[pk]) children[pk] = [];
    children[pk].push(b);
  }
  const out: OrderedBone[] = [];
  const walk = (pk: string, depth: number) => {
    for (const b of children[pk] || []) {
      out.push({ bone: b, depth });
      walk(b.id, depth + 1);
    }
  };
  walk('__root__', 0);
  return out;
}

export function getSubtreeBones(bones: Bone[], rootId: string): Bone[] {
  const ids = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const b of bones) {
      if (b.parent && ids.has(b.parent) && !ids.has(b.id)) {
        ids.add(b.id);
        added = true;
      }
    }
  }
  return bones.filter((b) => ids.has(b.id));
}

export function getTopSelectedBones(bones: Bone[], selectedIds: string[]): Bone[] {
  const selSet = new Set(selectedIds);
  const map = buildBoneMap(bones);
  return bones
    .filter((b) => selSet.has(b.id))
    .filter((b) => {
      let cur = b.parent ? map[b.parent] : undefined;
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        if (selSet.has(cur.id)) return false;
        seen.add(cur.id);
        cur = cur.parent ? map[cur.parent] : undefined;
      }
      return true;
    });
}

export function computeWorldTransforms(
  bones: Bone[],
  rootX: number,
  rootY: number,
  scaleFactor: number,
  poseOverride: Record<string, PoseOverride> | null = null,
): Record<string, WorldTransform> {
  const map = buildBoneMap(bones);
  const world: Record<string, WorldTransform> = {};

  const solve = (id: string, seen = new Set<string>()): WorldTransform | null => {
    if (world[id] || seen.has(id)) return world[id] || null;
    const b = map[id];
    if (!b) return null;
    seen.add(id);
    const ov = poseOverride ? poseOverride[id] : null;
    const lx = ov ? ov.x : b.x;
    const ly = ov ? ov.y : b.y;
    const localRad = ((ov ? ov.rot : b.rot) * Math.PI) / 180;
    const lsx = ov ? ov.scaleX : b.scaleX;
    const lsy = ov ? ov.scaleY : b.scaleY;

    if (!b.parent || !map[b.parent]) {
      world[id] = {
        x: rootX + lx * scaleFactor,
        y: rootY + ly * scaleFactor,
        angle: localRad,
        parentAngle: 0,
        parentSX: scaleFactor,
        parentSY: scaleFactor,
        vpScale: scaleFactor,
        sx: lsx * scaleFactor,
        sy: lsy * scaleFactor,
      };
      return world[id];
    }

    const p = solve(b.parent, seen);
    if (!p) return null;
    const cos = Math.cos(p.angle);
    const sin = Math.sin(p.angle);
    world[id] = {
      x: p.x + (lx * p.sx * cos - ly * p.sy * sin),
      y: p.y + (lx * p.sx * sin + ly * p.sy * cos),
      angle: p.angle + localRad,
      parentAngle: p.angle,
      parentSX: p.sx,
      parentSY: p.sy,
      vpScale: scaleFactor,
      sx: lsx * scaleFactor,
      sy: lsy * scaleFactor,
    };
    return world[id];
  };

  for (const b of bones) solve(b.id);
  return world;
}

export function solveParentIKDeg(
  childBone: Bone,
  targetX: number,
  targetY: number,
  parentX: number,
  parentY: number,
  parentBaseAngle: number,
  parentSX: number,
  parentSY: number,
): number | null {
  if (Math.hypot(targetX - parentX, targetY - parentY) < 1) return null;
  const restOff = Math.atan2(childBone.y * parentSY, childBone.x * parentSX);
  let deg = ((Math.atan2(targetY - parentY, targetX - parentX) - restOff - parentBaseAngle) * 180) / Math.PI;
  while (deg > 180) deg -= 360;
  while (deg < -180) deg += 360;
  return Math.round(deg);
}

export function getBoneTip(b: Bone, t: WorldTransform): { x: number; y: number } {
  const ta = b.tipAngle ?? Math.PI / 2;
  const a = t.angle + ta;
  const len = (b.length || 0) * (Math.abs(Math.cos(ta)) > 0.5 ? t.sx : t.sy);
  return { x: t.x + Math.cos(a) * len, y: t.y + Math.sin(a) * len };
}

export interface GizmoGeom {
  ox: number;
  oy: number;
  ux: { x: number; y: number };
  uy: { x: number; y: number };
  uz: { x: number; y: number };
  txEnd: { x: number; y: number };
  tyEnd: { x: number; y: number };
  sxEnd: { x: number; y: number };
  syEnd: { x: number; y: number };
  szEnd: { x: number; y: number };
  rotRadius: number;
  rotKnob: { x: number; y: number };
}

export function getGizmoGeom(b: Bone | null, t: WorldTransform, isMulti = false): GizmoGeom {
  const ox = t.x;
  const oy = t.y;
  const ang = isMulti ? 0 : t.angle;
  const ta = isMulti ? Math.PI / 2 : (b?.tipAngle ?? Math.PI / 2);
  const ds = Math.sin(ta) < -0.5 ? -1 : 1;
  const ux = { x: Math.cos(ang), y: Math.sin(ang) };
  const uy = { x: -Math.sin(ang) * ds, y: Math.cos(ang) * ds };
  const zl = Math.hypot(ux.x + uy.x, ux.y + uy.y) || 1;
  const uz = { x: (ux.x + uy.x) / zl, y: (ux.y + uy.y) / zl };
  const rotRadius = 58;
  const ka = ang + ta;
  return {
    ox,
    oy,
    ux,
    uy,
    uz,
    txEnd: { x: ox + 64, y: oy },
    tyEnd: { x: ox, y: oy - 64 },
    sxEnd: { x: ox + ux.x * 58, y: oy + ux.y * 58 },
    syEnd: { x: ox + uy.x * 58, y: oy + uy.y * 58 },
    szEnd: { x: ox + uz.x * 62, y: oy + uz.y * 62 },
    rotRadius,
    rotKnob: { x: ox + Math.cos(ka) * rotRadius, y: oy + Math.sin(ka) * rotRadius },
  };
}

export function getSelectionAnchor(
  bones: Bone[],
  selectedIds: string[],
  primaryId: string | null,
  world: Record<string, WorldTransform>,
): SelectionAnchor | null {
  const selSet = new Set(selectedIds);
  const sel = bones.filter((b) => selSet.has(b.id) && world[b.id]);
  if (!sel.length) return null;
  if (sel.length === 1) return { ...world[sel[0].id], isMulti: false, bone: sel[0] };
  let sx = 0;
  let sy = 0;
  for (const b of sel) {
    sx += world[b.id].x;
    sy += world[b.id].y;
  }
  const map = buildBoneMap(bones);
  return {
    x: sx / sel.length,
    y: sy / sel.length,
    angle: 0,
    parentAngle: 0,
    parentSX: 1,
    parentSY: 1,
    vpScale: 1,
    sx: 1,
    sy: 1,
    isMulti: true,
    bone: (primaryId && map[primaryId]) || sel[0],
  };
}
