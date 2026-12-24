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

/** Returns bones ordered from root ancestor down to targetId (inclusive). */
export function getAncestorChain(bones: Bone[], targetId: string): Bone[] {
  const map = buildBoneMap(bones);
  const chain: Bone[] = [];
  const seen = new Set<string>();
  let cur: Bone | undefined = map[targetId];
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.push(cur);
    cur = cur.parent ? map[cur.parent] : undefined;
  }
  chain.reverse();
  return chain;
}

export interface ChainIKResult {
  chainIds: string[];
  rootId: string;
  rootX: number;
  rootY: number;
  rotations: Record<string, number>;
}

/**
 * Full-chain coupled FABRIK solver with soft root follow-through.
 * Pulling a leaf bone (e.g. Shin_L) rotates all ancestors up to Root (Pelvis)
 * and shifts Root subtly inside reach (or tautly beyond reach), so every
 * connected limb across the skeleton reacts together while keeping bone lengths rigid.
 */
export function solveChainIK(
  startBones: Bone[],
  startWorld: Record<string, WorldTransform>,
  draggedBoneId: string,
  targetX: number,
  targetY: number,
  vpScale: number,
  rootFollow = 0.25,
): ChainIKResult | null {
  const chain = getAncestorChain(startBones, draggedBoneId);
  if (chain.length < 2) return null;
  for (const b of chain) {
    if (!startWorld[b.id]) return null;
  }

  const m = chain.length - 1;
  const P = chain.map((b) => ({ x: startWorld[b.id].x, y: startWorld[b.id].y }));
  const startRoot = { x: P[0].x, y: P[0].y };
  const lengths: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < m; i++) {
    const len = Math.hypot(P[i + 1].x - P[i].x, P[i + 1].y - P[i].y);
    lengths.push(len);
    totalLen += len;
  }
  if (totalLen < 1) return null;

  const constrainDist = (
    anchor: { x: number; y: number },
    mover: { x: number; y: number },
    len: number,
  ) => {
    const dx = mover.x - anchor.x;
    const dy = mover.y - anchor.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.0001) return { x: anchor.x + len, y: anchor.y };
    const s = len / d;
    return { x: anchor.x + dx * s, y: anchor.y + dy * s };
  };

  const backwardPass = () => {
    P[m] = { x: targetX, y: targetY };
    for (let i = m - 1; i >= 0; i--) {
      P[i] = constrainDist(P[i + 1], P[i], lengths[i]);
    }
  };

  const forwardPass = (rootAnchor: { x: number; y: number }) => {
    P[0] = { x: rootAnchor.x, y: rootAnchor.y };
    for (let i = 0; i < m; i++) {
      P[i + 1] = constrainDist(P[i], P[i + 1], lengths[i]);
    }
  };

  const targetDist = Math.hypot(targetX - startRoot.x, targetY - startRoot.y);
  if (targetDist >= totalLen - 0.01) {
    // Beyond max reach: pull the whole chain including Root tautly to target.
    backwardPass();
  } else {
    // Within reach: solve natural joint bend first, then pull Root softly so the whole body reacts.
    for (let iter = 0; iter < 3; iter++) {
      backwardPass();
      forwardPass(startRoot);
    }
    if (rootFollow > 0.001) {
      backwardPass();
      const freeRoot = { x: P[0].x, y: P[0].y };
      const blendedRoot = {
        x: startRoot.x + (freeRoot.x - startRoot.x) * rootFollow,
        y: startRoot.y + (freeRoot.y - startRoot.y) * rootFollow,
      };
      if (Math.hypot(targetX - blendedRoot.x, targetY - blendedRoot.y) >= totalLen - 0.01) {
        backwardPass();
      } else {
        for (let iter = 0; iter < 4; iter++) {
          backwardPass();
          forwardPass(blendedRoot);
        }
        // Keep cursor contact crisp while respecting rigid lengths from root.
        P[0] = blendedRoot;
      }
    }
  }

  const rootBone = chain[0];
  const rootParentWorld = rootBone.parent ? startWorld[rootBone.parent] : undefined;
  const rootBaseAngle = startWorld[rootBone.id].parentAngle || 0;
  const rootDX = P[0].x - startRoot.x;
  const rootDY = P[0].y - startRoot.y;
  let rootX = rootBone.x;
  let rootY = rootBone.y;
  if (rootParentWorld) {
    const cos = Math.cos(-rootBaseAngle);
    const sin = Math.sin(-rootBaseAngle);
    rootX = Math.round(rootBone.x + (rootDX * cos - rootDY * sin) / rootParentWorld.sx);
    rootY = Math.round(rootBone.y + (rootDX * sin + rootDY * cos) / rootParentWorld.sy);
  } else {
    rootX = Math.round(rootBone.x + rootDX / Math.max(0.05, vpScale));
    rootY = Math.round(rootBone.y + rootDY / Math.max(0.05, vpScale));
  }

  const rotations: Record<string, number> = {};
  let curBaseAngle = rootBaseAngle;
  for (let i = 0; i < m; i++) {
    const b = chain[i];
    const child = chain[i + 1];
    const deg = solveParentIKDeg(
      child,
      P[i + 1].x,
      P[i + 1].y,
      P[i].x,
      P[i].y,
      curBaseAngle,
      b.scaleX * vpScale,
      b.scaleY * vpScale,
    );
    const finalDeg = deg ?? b.rot;
    rotations[b.id] = finalDeg;
    curBaseAngle += (finalDeg * Math.PI) / 180;
  }

  return {
    chainIds: chain.map((b) => b.id),
    rootId: rootBone.id,
    rootX,
    rootY,
    rotations,
  };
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
