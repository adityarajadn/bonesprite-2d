import type { BuiltinPartKey, SpriteSlice } from '../types/editor';

export function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawBuiltinPart(
  ctx: CanvasRenderingContext2D,
  partKey: BuiltinPartKey,
  isGhost = false,
  ghostColor = '#3b82f6',
): void {
  ctx.save();
  if (isGhost) ctx.globalAlpha = 0.24;
  const body = isGhost ? ghostColor : '#4f7cac';
  const dark = isGhost ? ghostColor : '#2e4a69';
  const light = isGhost ? ghostColor : '#d7e3f4';
  const visor = '#38bdf8';
  const joint = '#f59e0b';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.5;

  if (partKey === 'pelvis') {
    drawRoundRect(ctx, -20, -10, 40, 22, 8); ctx.fillStyle = dark; ctx.fill(); ctx.stroke();
    drawRoundRect(ctx, -8, -4, 16, 10, 3); ctx.fillStyle = joint; ctx.fill();
  } else if (partKey === 'torso') {
    drawRoundRect(ctx, -24, -54, 48, 56, 12); ctx.fillStyle = body; ctx.fill(); ctx.stroke();
    drawRoundRect(ctx, -16, -42, 32, 22, 6); ctx.fillStyle = light; ctx.fill();
    ctx.beginPath(); ctx.arc(0, -31, 6, 0, Math.PI * 2); ctx.fillStyle = visor; ctx.fill();
  } else if (partKey === 'head') {
    drawRoundRect(ctx, -6, -6, 12, 12, 3); ctx.fillStyle = dark; ctx.fill();
    drawRoundRect(ctx, -21, -44, 42, 40, 14); ctx.fillStyle = light; ctx.fill(); ctx.stroke();
    drawRoundRect(ctx, -14, -30, 28, 12, 5); ctx.fillStyle = '#0f172a'; ctx.fill();
    ctx.fillStyle = visor;
    drawRoundRect(ctx, -10, -27, 8, 6, 2); ctx.fill();
    drawRoundRect(ctx, 2, -27, 8, 6, 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -44); ctx.lineTo(0, -56); ctx.lineWidth = 2.5; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -58, 4, 0, Math.PI * 2); ctx.fillStyle = joint; ctx.fill();
  } else if (partKey === 'upper_arm_l' || partKey === 'upper_arm_r') {
    drawRoundRect(ctx, -9, -6, 18, 44, 8); ctx.fillStyle = partKey.endsWith('_l') ? dark : body; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fillStyle = light; ctx.fill();
  } else if (partKey === 'forearm_l' || partKey === 'forearm_r') {
    drawRoundRect(ctx, -8, -5, 16, 36, 7); ctx.fillStyle = light; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 34, 8, 0, Math.PI * 2); ctx.fillStyle = joint; ctx.fill(); ctx.stroke();
  } else if (partKey === 'thigh_l' || partKey === 'thigh_r') {
    drawRoundRect(ctx, -10, -6, 20, 50, 8); ctx.fillStyle = partKey.endsWith('_l') ? dark : body; ctx.fill(); ctx.stroke();
  } else if (partKey === 'shin_l' || partKey === 'shin_r') {
    drawRoundRect(ctx, -8, -5, 16, 44, 6); ctx.fillStyle = light; ctx.fill(); ctx.stroke();
    drawRoundRect(ctx, -9, 36, 26, 13, 5); ctx.fillStyle = dark; ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

export function createDemoSpriteSheetCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 520;
  c.height = 300;
  const ctx = c.getContext('2d')!;
  const items: Array<[BuiltinPartKey, number, number]> = [
    ['head', 70, 112],
    ['torso', 190, 110],
    ['pelvis', 310, 85],
    ['upper_arm_r', 430, 62],
    ['forearm_r', 70, 205],
    ['thigh_r', 190, 205],
    ['shin_r', 310, 205],
  ];
  for (const [k, x, y] of items) {
    ctx.save();
    ctx.translate(x, y);
    drawBuiltinPart(ctx, k, false);
    ctx.restore();
  }
  return c;
}

export function autoSliceCanvas(src: HTMLCanvasElement, startCounter: number): { slices: SpriteSlice[]; nextCounter: number } {
  const scale = Math.min(1, 560 / Math.max(src.width, src.height));
  const dw = Math.max(1, Math.round(src.width * scale));
  const dh = Math.max(1, Math.round(src.height * scale));
  const tmp = document.createElement('canvas');
  tmp.width = dw;
  tmp.height = dh;
  const tctx = tmp.getContext('2d')!;
  tctx.drawImage(src, 0, 0, dw, dh);
  const data = tctx.getImageData(0, 0, dw, dh).data;
  const visited = new Uint8Array(dw * dh);
  const boxes: Array<{ x: number; y: number; w: number; h: number }> = [];
  const r = 2;

  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const i0 = y * dw + x;
      if (visited[i0] || data[i0 * 4 + 3] <= 24) continue;
      let minX = x, maxX = x, minY = y, maxY = y;
      const stack = [i0];
      visited[i0] = 1;
      while (stack.length) {
        const idx = stack.pop()!;
        const cx = idx % dw;
        const cy = (idx / dw) | 0;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        for (let ny = Math.max(0, cy - r); ny <= Math.min(dh - 1, cy + r); ny++) {
          for (let nx = Math.max(0, cx - r); nx <= Math.min(dw - 1, cx + r); nx++) {
            const ni = ny * dw + nx;
            if (!visited[ni] && data[ni * 4 + 3] > 24) {
              visited[ni] = 1;
              stack.push(ni);
            }
          }
        }
      }
      const bw = (maxX - minX + 1) / scale;
      const bh = (maxY - minY + 1) / scale;
      if (bw >= 10 && bh >= 10) {
        const rx = Math.max(0, Math.floor(minX / scale - 2));
        const ry = Math.max(0, Math.floor(minY / scale - 2));
        boxes.push({
          x: rx,
          y: ry,
          w: Math.min(src.width - rx, Math.ceil(bw + 4)),
          h: Math.min(src.height - ry, Math.ceil(bh + 4)),
        });
      }
    }
  }

  boxes.sort((a, b) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x));
  let counter = startCounter;
  const slices: SpriteSlice[] = boxes.map((bx, i) => ({
    id: `slice_${counter++}`,
    name: `part_${i + 1}`,
    ...bx,
    pivotX: 0.5,
    pivotY: 0.5,
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
  }));

  if (src.width === 520 && src.height === 300 && slices.length === 7) {
    const names = ['head', 'torso', 'pelvis', 'upper_arm', 'forearm', 'thigh', 'shin'];
    const pv: Array<[number, number]> = [[0.5, 1], [0.5, 1], [0.5, 0.5], [0.5, 0], [0.5, 0], [0.5, 0], [0.5, 0]];
    slices.forEach((s, i) => {
      s.name = names[i];
      s.pivotX = pv[i][0];
      s.pivotY = pv[i][1];
    });
  }

  return { slices, nextCounter: counter };
}

export function gridSliceCanvas(
  src: HTMLCanvasElement,
  cols: number,
  rows: number,
  startCounter: number,
): { slices: SpriteSlice[]; nextCounter: number } {
  const cw = src.width / cols;
  const ch = src.height / rows;
  const slices: SpriteSlice[] = [];
  let counter = startCounter;
  let idx = 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      slices.push({
        id: `slice_${counter++}`,
        name: `cell_${idx++}`,
        x: Math.round(c * cw),
        y: Math.round(r * ch),
        w: Math.round(cw),
        h: Math.round(ch),
        pivotX: 0.5,
        pivotY: 0.5,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
      });
    }
  }
  return { slices, nextCounter: counter };
}
