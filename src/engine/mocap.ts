import type { NormalizedLandmark, PoseLandmarker } from '@mediapipe/tasks-vision';
import { clamp, normalizeDeg } from './math';
import type { AnimationClip, Bone, PosKeyframe, RotKeyframe } from '../types/editor';

export interface MocapOptions {
  name: string;
  startSec: number;
  endSec: number;
  fps: number;
  smoothing: number;
  thinningDeg: number;
  mirror: boolean;
  includeRootMotion: boolean;
}

export interface MocapResult {
  clip: AnimationClip;
  mappedBones: string[];
  framesTotal: number;
  framesDetected: number;
  keyframeCount: number;
}

export interface MocapProgress {
  stage: 'loading_model' | 'extracting' | 'retargeting';
  message: string;
  progress: number;
  frameIndex: number;
  framesTotal: number;
  landmarks: NormalizedLandmark[] | null;
}

const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

// Minimal MediaPipe BlazePose bone connections for lightweight canvas skeleton overlay
export const POSE_OVERLAY_CONNECTIONS: Array<[number, number]> = [
  [7, 0], [8, 0],
  [11, 12], [11, 23], [12, 24], [23, 24],
  [11, 13], [13, 15],
  [12, 14], [14, 16],
  [23, 25], [25, 27],
  [24, 26], [26, 28],
];

const DEMO_RIG_IDS = [
  'pelvis',
  'torso',
  'head',
  'upper_arm_l',
  'forearm_l',
  'upper_arm_r',
  'forearm_r',
  'thigh_l',
  'shin_l',
  'thigh_r',
  'shin_r',
] as const;

type DemoBoneKey = (typeof DEMO_RIG_IDS)[number];

interface Pt2D {
  x: number;
  y: number;
  vis: number;
}

interface FrameSample {
  t: number;
  hipX: number | null;
  hipY: number | null;
  torsoPx: number | null;
  worldAngles: Partial<Record<DemoBoneKey, number>>;
}

let cachedLandmarker: PoseLandmarker | null = null;
let lastVideoTsMs = 0;

function getNextTimestampMs(): number {
  lastVideoTsMs += 100;
  return lastVideoTsMs;
}

export async function getPoseLandmarker(onStatus?: (msg: string) => void): Promise<PoseLandmarker> {
  if (cachedLandmarker) return cachedLandmarker;
  onStatus?.('Loading MediaPipe Pose model...');
  const { FilesetResolver, PoseLandmarker: PoseLandmarkerCtor } = await import('@mediapipe/tasks-vision');
  const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

  try {
    cachedLandmarker = await PoseLandmarkerCtor.createFromOptions(vision, {
      baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  } catch {
    onStatus?.('GPU unavailable, falling back to CPU...');
    cachedLandmarker = await PoseLandmarkerCtor.createFromOptions(vision, {
      baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: 'CPU' },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }
  return cachedLandmarker;
}

export function resolveDemoBoneMap(bones: Bone[]): Partial<Record<DemoBoneKey, Bone>> {
  const map: Partial<Record<DemoBoneKey, Bone>> = {};
  for (const key of DEMO_RIG_IDS) {
    const found = bones.find((b) => b.builtinPart === key || b.id === key);
    if (found) map[key] = found;
  }
  return map;
}

export function getDemoRigCoverage(bones: Bone[]): { mapped: DemoBoneKey[]; total: number } {
  const map = resolveDemoBoneMap(bones);
  const mapped = DEMO_RIG_IDS.filter((k) => k !== 'pelvis' && !!map[k]);
  return { mapped, total: DEMO_RIG_IDS.length - 1 };
}

function toPt(landmarks: NormalizedLandmark[], idx: number, w: number, h: number, mirror: boolean): Pt2D {
  const lm = landmarks[idx];
  return {
    x: (mirror ? 1 - lm.x : lm.x) * w,
    y: lm.y * h,
    vis: lm.visibility ?? 1,
  };
}

function avgPt(a: Pt2D, b: Pt2D): Pt2D {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    vis: Math.min(a.vis, b.vis),
  };
}

function segWorldDeg(start: Pt2D, end: Pt2D, tipAngle: number, minVis = 0.35): number | null {
  if (start.vis < minVis || end.vis < minVis) return null;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.hypot(dx, dy) < 2) return null;
  return ((Math.atan2(dy, dx) - tipAngle) * 180) / Math.PI;
}

function median(values: number[]): number {
  if (!values.length) return 1;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function zeroPhaseSmooth(values: number[], alpha: number): number[] {
  if (alpha <= 0.01 || values.length < 3) return values;
  const gain = clamp(1 - alpha, 0.08, 1);
  const fwd = Array.from<number>({ length: values.length }).fill(0);
  fwd[0] = values[0];
  for (let i = 1; i < values.length; i++) {
    fwd[i] = fwd[i - 1] + gain * (values[i] - fwd[i - 1]);
  }
  const out = Array.from<number>({ length: values.length }).fill(0);
  out[values.length - 1] = fwd[values.length - 1];
  for (let i = values.length - 2; i >= 0; i--) {
    out[i] = out[i + 1] + gain * (fwd[i] - out[i + 1]);
  }
  return out;
}

function unwrapDegSeries(raw: number[]): number[] {
  if (!raw.length) return raw;
  const out = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    out.push(out[i - 1] + normalizeDeg(raw[i] - out[i - 1]));
  }
  return out;
}

// Recursive Douglas-Peucker simplification for 1D rotation tracks over time
function simplifyRotKeys(keys: RotKeyframe[], toleranceDeg: number): RotKeyframe[] {
  if (toleranceDeg <= 0 || keys.length <= 2) return keys;
  const keep = Array.from({ length: keys.length }, () => false);
  keep[0] = true;
  keep[keys.length - 1] = true;

  const recurse = (lo: number, hi: number) => {
    if (hi - lo <= 1) return;
    const a = keys[lo];
    const b = keys[hi];
    const span = Math.max(0.0001, b.t - a.t);
    let maxErr = -1;
    let maxIdx = -1;
    for (let i = lo + 1; i < hi; i++) {
      const f = (keys[i].t - a.t) / span;
      const expected = a.v + (b.v - a.v) * f;
      const err = Math.abs(keys[i].v - expected);
      if (err > maxErr) {
        maxErr = err;
        maxIdx = i;
      }
    }
    if (maxErr > toleranceDeg && maxIdx >= 0) {
      keep[maxIdx] = true;
      recurse(lo, maxIdx);
      recurse(maxIdx, hi);
    }
  };

  recurse(0, keys.length - 1);
  return keys.filter((_, i) => keep[i]);
}

function simplifyPosKeys(keys: PosKeyframe[], tolerancePx: number): PosKeyframe[] {
  if (tolerancePx <= 0 || keys.length <= 2) return keys;
  const keep = Array.from({ length: keys.length }, () => false);
  keep[0] = true;
  keep[keys.length - 1] = true;

  const recurse = (lo: number, hi: number) => {
    if (hi - lo <= 1) return;
    const a = keys[lo];
    const b = keys[hi];
    const span = Math.max(0.0001, b.t - a.t);
    let maxErr = -1;
    let maxIdx = -1;
    for (let i = lo + 1; i < hi; i++) {
      const f = (keys[i].t - a.t) / span;
      const ex = a.x + (b.x - a.x) * f;
      const ey = a.y + (b.y - a.y) * f;
      const err = Math.hypot(keys[i].x - ex, keys[i].y - ey);
      if (err > maxErr) {
        maxErr = err;
        maxIdx = i;
      }
    }
    if (maxErr > tolerancePx && maxIdx >= 0) {
      keep[maxIdx] = true;
      recurse(lo, maxIdx);
      recurse(maxIdx, hi);
    }
  };

  recurse(0, keys.length - 1);
  return keys.filter((_, i) => keep[i]);
}

function waitForSeek(video: HTMLVideoElement, targetSec: number, signal?: AbortSignal): Promise<void> {
  if (Math.abs(video.currentTime - targetSec) < 0.002 && video.readyState >= 2) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      signal?.removeEventListener('abort', onAbort);
      if (err) reject(err);
      else resolve();
    };
    const onSeeked = () => finish();
    const onAbort = () => finish(new DOMException('Mocap canceled', 'AbortError'));
    const timer = window.setTimeout(() => finish(), 1500);
    video.addEventListener('seeked', onSeeked, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    video.currentTime = targetSec;
  });
}

export function drawPoseOverlay(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  landmarks: NormalizedLandmark[] | null,
  mirror: boolean,
): void {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  ctx.clearRect(0, 0, cw, ch);

  const vw = video.videoWidth || cw;
  const vh = video.videoHeight || ch;
  const scale = Math.min(cw / vw, ch / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  const ox = (cw - dw) / 2;
  const oy = (ch - dh) / 2;

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, cw, ch);

  ctx.save();
  if (mirror) {
    ctx.translate(ox + dw, oy);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, dw, dh);
  } else {
    ctx.drawImage(video, ox, oy, dw, dh);
  }
  ctx.restore();

  if (!landmarks) return;

  const project = (lm: NormalizedLandmark) => ({
    x: ox + (mirror ? 1 - lm.x : lm.x) * dw,
    y: oy + lm.y * dh,
    vis: lm.visibility ?? 1,
  });

  ctx.save();
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
  for (const [ai, bi] of POSE_OVERLAY_CONNECTIONS) {
    const a = project(landmarks[ai]);
    const b = project(landmarks[bi]);
    if (a.vis < 0.35 || b.vis < 0.35) continue;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  const keyIndices = [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  for (const idx of keyIndices) {
    const p = project(landmarks[idx]);
    if (p.vis < 0.35) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = idx === 0 ? '#f59e0b' : '#22c55e';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#0f172a';
    ctx.stroke();
  }
  ctx.restore();
}

export async function runVideoMocap(
  video: HTMLVideoElement,
  bones: Bone[],
  opts: MocapOptions,
  onProgress?: (p: MocapProgress) => void,
  signal?: AbortSignal,
): Promise<MocapResult> {
  const boneMap = resolveDemoBoneMap(bones);
  const mappedKeys = DEMO_RIG_IDS.filter((k) => k !== 'pelvis' && !!boneMap[k]);
  if (!mappedKeys.length) {
    throw new Error('No Demo Robot bones found in rig. Click "Demo Robot" in Setup / Rig first.');
  }

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) throw new Error('Video dimensions unavailable.');

  const startSec = clamp(opts.startSec, 0, Math.max(0, video.duration - 0.1));
  const endSec = clamp(opts.endSec, startSec + 0.1, video.duration);
  const fps = clamp(Math.round(opts.fps), 5, 24);
  const stepSec = 1 / fps;
  const duration = Math.max(0.2, Math.round((endSec - startSec) * 20) / 20);

  const sampleTimes: number[] = [];
  for (let t = 0; t < duration - 0.001; t += stepSec) sampleTimes.push(t);
  sampleTimes.push(duration);

  onProgress?.({
    stage: 'loading_model',
    message: 'Loading pose model...',
    progress: 0.04,
    frameIndex: 0,
    framesTotal: sampleTimes.length,
    landmarks: null,
  });

  const landmarker = await getPoseLandmarker((message) => {
    onProgress?.({
      stage: 'loading_model',
      message,
      progress: 0.06,
      frameIndex: 0,
      framesTotal: sampleTimes.length,
      landmarks: null,
    });
  });

  if (signal?.aborted) throw new DOMException('Mocap canceled', 'AbortError');

  const samples: FrameSample[] = [];
  let framesDetected = 0;
  const tipOf = (k: DemoBoneKey, fallback: number) => boneMap[k]?.tipAngle ?? fallback;

  for (let i = 0; i < sampleTimes.length; i++) {
    if (signal?.aborted) throw new DOMException('Mocap canceled', 'AbortError');
    const relT = sampleTimes[i];
    const vidT = clamp(startSec + relT, 0, Math.max(0, video.duration - 0.01));
    await waitForSeek(video, vidT, signal);

    const result = landmarker.detectForVideo(video, getNextTimestampMs());
    const lm = result.landmarks?.[0] ?? null;

    const sample: FrameSample = {
      t: relT,
      hipX: null,
      hipY: null,
      torsoPx: null,
      worldAngles: {},
    };

    if (lm) {
      framesDetected++;
      const lShoulder = toPt(lm, 11, vw, vh, opts.mirror);
      const rShoulder = toPt(lm, 12, vw, vh, opts.mirror);
      const lElbow = toPt(lm, 13, vw, vh, opts.mirror);
      const rElbow = toPt(lm, 14, vw, vh, opts.mirror);
      const lWrist = toPt(lm, 15, vw, vh, opts.mirror);
      const rWrist = toPt(lm, 16, vw, vh, opts.mirror);
      const lHip = toPt(lm, 23, vw, vh, opts.mirror);
      const rHip = toPt(lm, 24, vw, vh, opts.mirror);
      const lKnee = toPt(lm, 25, vw, vh, opts.mirror);
      const rKnee = toPt(lm, 26, vw, vh, opts.mirror);
      const lAnkle = toPt(lm, 27, vw, vh, opts.mirror);
      const rAnkle = toPt(lm, 28, vw, vh, opts.mirror);
      const nose = toPt(lm, 0, vw, vh, opts.mirror);
      const lEar = toPt(lm, 7, vw, vh, opts.mirror);
      const rEar = toPt(lm, 8, vw, vh, opts.mirror);

      const hipMid = avgPt(lHip, rHip);
      const shoulderMid = avgPt(lShoulder, rShoulder);
      const earMid = avgPt(lEar, rEar);
      const headEnd = earMid.vis >= 0.35 ? earMid : nose;

      if (hipMid.vis >= 0.35) {
        sample.hipX = hipMid.x;
        sample.hipY = hipMid.y;
      }
      if (hipMid.vis >= 0.35 && shoulderMid.vis >= 0.35) {
        const len = Math.hypot(shoulderMid.x - hipMid.x, shoulderMid.y - hipMid.y);
        if (len > 4) sample.torsoPx = len;
      }

      const torsoDeg = segWorldDeg(hipMid, shoulderMid, tipOf('torso', -Math.PI / 2));
      const headDeg = segWorldDeg(shoulderMid, headEnd, tipOf('head', -Math.PI / 2));
      if (torsoDeg !== null) sample.worldAngles.torso = torsoDeg;
      if (headDeg !== null) sample.worldAngles.head = headDeg;

      // Viewer-left robot bones (*_l) follow whichever side appears on viewer's left in screen space.
      const leftSide = opts.mirror
        ? { shoulder: lShoulder, elbow: lElbow, wrist: lWrist, hip: lHip, knee: lKnee, ankle: lAnkle }
        : { shoulder: rShoulder, elbow: rElbow, wrist: rWrist, hip: rHip, knee: rKnee, ankle: rAnkle };
      const rightSide = opts.mirror
        ? { shoulder: rShoulder, elbow: rElbow, wrist: rWrist, hip: rHip, knee: rKnee, ankle: rAnkle }
        : { shoulder: lShoulder, elbow: lElbow, wrist: lWrist, hip: lHip, knee: lKnee, ankle: lAnkle };

      const uaL = segWorldDeg(leftSide.shoulder, leftSide.elbow, tipOf('upper_arm_l', Math.PI / 2));
      const faL = segWorldDeg(leftSide.elbow, leftSide.wrist, tipOf('forearm_l', Math.PI / 2));
      const uaR = segWorldDeg(rightSide.shoulder, rightSide.elbow, tipOf('upper_arm_r', Math.PI / 2));
      const faR = segWorldDeg(rightSide.elbow, rightSide.wrist, tipOf('forearm_r', Math.PI / 2));
      const thL = segWorldDeg(leftSide.hip, leftSide.knee, tipOf('thigh_l', Math.PI / 2));
      const shL = segWorldDeg(leftSide.knee, leftSide.ankle, tipOf('shin_l', Math.PI / 2));
      const thR = segWorldDeg(rightSide.hip, rightSide.knee, tipOf('thigh_r', Math.PI / 2));
      const shR = segWorldDeg(rightSide.knee, rightSide.ankle, tipOf('shin_r', Math.PI / 2));

      if (uaL !== null) sample.worldAngles.upper_arm_l = uaL;
      if (faL !== null) sample.worldAngles.forearm_l = faL;
      if (uaR !== null) sample.worldAngles.upper_arm_r = uaR;
      if (faR !== null) sample.worldAngles.forearm_r = faR;
      if (thL !== null) sample.worldAngles.thigh_l = thL;
      if (shL !== null) sample.worldAngles.shin_l = shL;
      if (thR !== null) sample.worldAngles.thigh_r = thR;
      if (shR !== null) sample.worldAngles.shin_r = shR;
    }

    samples.push(sample);
    onProgress?.({
      stage: 'extracting',
      message: `Tracking frame ${i + 1} / ${sampleTimes.length}`,
      progress: 0.1 + 0.8 * ((i + 1) / sampleTimes.length),
      frameIndex: i + 1,
      framesTotal: sampleTimes.length,
      landmarks: lm,
    });
    // Yield briefly so browser repaints preview and handles Cancel clicks promptly
    await new Promise<void>((r) => window.setTimeout(r, 0));
  }

  if (framesDetected === 0) {
    throw new Error('No person pose detected in this video range.');
  }

  onProgress?.({
    stage: 'retargeting',
    message: 'Generating keyframes...',
    progress: 0.94,
    frameIndex: sampleTimes.length,
    framesTotal: sampleTimes.length,
    landmarks: null,
  });

  // Fill gaps per bone world angle, unwrap across frames, and apply zero-phase smoothing
  const smoothWorld: Partial<Record<DemoBoneKey, number[]>> = {};
  for (const key of mappedKeys) {
    const b = boneMap[key]!;
    const filled: number[] = [];
    let lastValid = b.restRot;
    for (const s of samples) {
      const val = s.worldAngles[key];
      if (val !== undefined) lastValid = val;
      filled.push(lastValid);
    }
    smoothWorld[key] = zeroPhaseSmooth(unwrapDegSeries(filled), opts.smoothing);
  }

  const getWorldSeries = (key: DemoBoneKey): number[] => smoothWorld[key] ?? samples.map(() => 0);
  const torsoWorld = getWorldSeries('torso');
  const uaLWorld = getWorldSeries('upper_arm_l');
  const uaRWorld = getWorldSeries('upper_arm_r');
  const thLWorld = getWorldSeries('thigh_l');
  const thRWorld = getWorldSeries('thigh_r');

  const parentWorldSeries: Record<DemoBoneKey, number[] | null> = {
    pelvis: null,
    torso: null,
    head: torsoWorld,
    upper_arm_l: torsoWorld,
    forearm_l: uaLWorld,
    upper_arm_r: torsoWorld,
    forearm_r: uaRWorld,
    thigh_l: null,
    shin_l: thLWorld,
    thigh_r: null,
    shin_r: thRWorld,
  };

  const tracks: Record<string, RotKeyframe[]> = {};
  let keyframeCount = 0;

  for (const key of mappedKeys) {
    const bone = boneMap[key]!;
    const ws = smoothWorld[key]!;
    const pws = parentWorldSeries[key];
    const localRaw = ws.map((wDeg, i) => {
      let loc = pws ? wDeg - pws[i] : wDeg;
      loc = normalizeDeg(loc);
      if (key === 'head') loc = clamp(loc, -65, 65);
      if (key === 'torso') loc = clamp(loc, -75, 75);
      return loc;
    });
    const unwrappedLocal = unwrapDegSeries(localRaw);
    const keys: RotKeyframe[] = samples.map((s, i) => ({
      t: Math.round(s.t * 20) / 20,
      v: Math.round(unwrappedLocal[i]),
    }));
    const deduped: RotKeyframe[] = [];
    for (const k of keys) {
      if (deduped.length && Math.abs(deduped[deduped.length - 1].t - k.t) < 0.005) {
        deduped[deduped.length - 1] = k;
      } else {
        deduped.push(k);
      }
    }
    const simplified = simplifyRotKeys(deduped, opts.thinningDeg);
    tracks[bone.id] = simplified;
    keyframeCount += simplified.length;
  }

  const posTracks: Record<string, PosKeyframe[]> = {};
  const pelvis = boneMap.pelvis;
  if (opts.includeRootMotion && pelvis) {
    const validTorso = samples.map((s) => s.torsoPx).filter((v): v is number => v !== null && v > 4);
    const validHips = samples.filter((s) => s.hipX !== null && s.hipY !== null);
    if (validHips.length > 0) {
      const baseX = validHips[0].hipX!;
      const baseY = validHips[0].hipY!;
      const torsoPx = median(validTorso);
      const robotTorsoLen = boneMap.torso?.restLength || 58;
      const ratio = torsoPx > 4 ? robotTorsoLen / torsoPx : 0;

      let lastX = pelvis.restX;
      let lastY = pelvis.restY;
      const rawX: number[] = [];
      const rawY: number[] = [];
      for (const s of samples) {
        if (s.hipX !== null && s.hipY !== null) {
          lastX = pelvis.restX + clamp((s.hipX - baseX) * ratio, -180, 180);
          lastY = pelvis.restY + clamp((s.hipY - baseY) * ratio, -140, 140);
        }
        rawX.push(lastX);
        rawY.push(lastY);
      }
      const smX = zeroPhaseSmooth(rawX, opts.smoothing);
      const smY = zeroPhaseSmooth(rawY, opts.smoothing);
      const posKeys: PosKeyframe[] = [];
      for (let i = 0; i < samples.length; i++) {
        const k: PosKeyframe = {
          t: Math.round(samples[i].t * 20) / 20,
          x: Math.round(smX[i]),
          y: Math.round(smY[i]),
        };
        if (posKeys.length && Math.abs(posKeys[posKeys.length - 1].t - k.t) < 0.005) {
          posKeys[posKeys.length - 1] = k;
        } else {
          posKeys.push(k);
        }
      }
      const simplifiedPos = simplifyPosKeys(posKeys, Math.max(0, opts.thinningDeg * 0.8));
      posTracks[pelvis.id] = simplifiedPos;
      keyframeCount += simplifiedPos.length;
    }
  }

  return {
    clip: {
      name: opts.name.trim() || 'Mocap',
      duration,
      playEnd: duration,
      tracks,
      posTracks,
      scaleTracks: {},
      lenTracks: {},
      zTracks: {},
    },
    mappedBones: mappedKeys.map((k) => boneMap[k]!.name),
    framesTotal: sampleTimes.length,
    framesDetected,
    keyframeCount,
  };
}
