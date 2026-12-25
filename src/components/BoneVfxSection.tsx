import { useEffect, useRef } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { preloadVfxTexture } from '../engine/vfx';
import { useEditorStore } from '../store/useEditorStore';
import type {
  Bone,
  BoneBlendMode,
  BoneParticleConfig,
  BoneRingConfig,
  BoneTrailConfig,
  ParticleShape,
  SpriteSlice,
  VfxTextureAsset,
} from '../types/editor';

const DEFAULT_TRAIL: BoneTrailConfig = {
  enabled: true,
  color: '#e0f7ff',
  colorEnd: '#38bdf8',
  width: 22,
  duration: 0.24,
  samples: 14,
  useTip: true,
  blendMode: 'additive',
};

const DEFAULT_PARTICLES: BoneParticleConfig = {
  enabled: true,
  count: 16,
  lifetime: 0.55,
  speed: 140,
  spreadDeg: 180,
  angleDeg: -90,
  gravity: 160,
  sizeStart: 10,
  sizeEnd: 2,
  colorStart: '#fef08a',
  colorEnd: '#f97316',
  blendMode: 'additive',
  shape: 'spark',
  loop: true,
  startTime: 0,
  seed: 1337,
};

const DEFAULT_RING: BoneRingConfig = {
  enabled: true,
  startTime: 0,
  duration: 0.45,
  radiusStart: 8,
  radiusEnd: 72,
  thickness: 6,
  color: '#38bdf8',
  blendMode: 'additive',
};

function VfxTextureThumb({
  textureId,
  vfxTextures,
  slices,
  sheetCanvas,
  sheetVersion,
}: {
  textureId?: string | null;
  vfxTextures: Record<string, VfxTextureAsset>;
  slices: SpriteSlice[];
  sheetCanvas: HTMLCanvasElement;
  sheetVersion: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!textureId) return;
    if (textureId.startsWith('slice:')) {
      const sl = slices.find((s) => s.id === textureId.slice(6));
      if (!sl) return;
      const fit = Math.min((c.width - 2) / Math.max(1, sl.w), (c.height - 2) / Math.max(1, sl.h));
      const dw = sl.w * fit;
      const dh = sl.h * fit;
      ctx.drawImage(sheetCanvas, sl.x, sl.y, sl.w, sl.h, (c.width - dw) * 0.5, (c.height - dh) * 0.5, dw, dh);
      return;
    }
    const asset = vfxTextures[textureId];
    if (!asset?.dataUrl) return;
    const img = preloadVfxTexture(asset.dataUrl);
    const draw = () => {
      if (!img.naturalWidth) return;
      ctx.clearRect(0, 0, c.width, c.height);
      const fit = Math.min((c.width - 2) / img.naturalWidth, (c.height - 2) / img.naturalHeight);
      const dw = img.naturalWidth * fit;
      const dh = img.naturalHeight * fit;
      ctx.drawImage(img, (c.width - dw) * 0.5, (c.height - dh) * 0.5, dw, dh);
    };
    if (img.complete) draw();
    else img.addEventListener('load', draw, { once: true });
  }, [textureId, vfxTextures, slices, sheetCanvas, sheetVersion]);

  return <canvas ref={ref} width={22} height={22} className="vfx-tex-thumb checker-bg" />;
}

function loadVfxTextureFile(
  file: File,
  onReady: (asset: Omit<VfxTextureAsset, 'id'>) => void,
): void {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const maxDim = 256;
    const sc = Math.min(1, maxDim / Math.max(1, img.width, img.height));
    const w = Math.max(1, Math.round(img.width * sc));
    const h = Math.max(1, Math.round(img.height * sc));
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    off.getContext('2d')!.drawImage(img, 0, 0, w, h);
    const dataUrl = off.toDataURL('image/png');
    URL.revokeObjectURL(url);
    const pre = new Image();
    pre.onload = () => {
      preloadVfxTexture(dataUrl, pre);
      useEditorStore.getState().bumpVfxTexVersion();
    };
    pre.src = dataUrl;
    preloadVfxTexture(dataUrl, pre);
    const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 24) || 'texture';
    onReady({ name: cleanName, dataUrl, width: w, height: h });
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    useEditorStore.getState().showToast('Invalid image');
  };
  img.src = url;
}

function VfxTexturePicker({
  label,
  value,
  vfxTextures,
  slices,
  sheetCanvas,
  sheetVersion,
  onChange,
  onUpload,
  onDeleteCustom,
}: {
  label: string;
  value?: string | null;
  vfxTextures: Record<string, VfxTextureAsset>;
  slices: SpriteSlice[];
  sheetCanvas: HTMLCanvasElement;
  sheetVersion: number;
  onChange: (nextId: string | null) => void;
  onUpload: (file: File) => void;
  onDeleteCustom: (id: string) => void;
}) {
  const customList = Object.values(vfxTextures);
  const isCustom = !!value && !value.startsWith('slice:') && !!vfxTextures[value];

  return (
    <div
      className="vfx-tex-row"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onDrop={(e) => {
        const f = e.dataTransfer.files?.[0];
        if (f && f.type.startsWith('image/')) {
          e.preventDefault();
          e.stopPropagation();
          onUpload(f);
        }
      }}
    >
      <VfxTextureThumb
        textureId={value}
        vfxTextures={vfxTextures}
        slices={slices}
        sheetCanvas={sheetCanvas}
        sheetVersion={sheetVersion}
      />
      <select
        aria-label={`${label} texture`}
        className="select-input"
        style={{ flex: 1, minWidth: 0, padding: '2px 4px', fontSize: 11 }}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">Tex: Default</option>
        {customList.length > 0 && (
          <optgroup label="Custom">
            {customList.map((tex) => (
              <option key={tex.id} value={tex.id}>{tex.name}</option>
            ))}
          </optgroup>
        )}
        {slices.length > 0 && (
          <optgroup label="Sprite Parts">
            {slices.map((sl) => (
              <option key={sl.id} value={`slice:${sl.id}`}>{sl.name}</option>
            ))}
          </optgroup>
        )}
      </select>
      <label className="btn btn-icon vfx-tex-btn" title={`Upload ${label} texture`}>
        <Upload size={12} />
        <input
          type="file"
          accept="image/png,image/webp,image/jpeg,image/gif,image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onUpload(f);
          }}
        />
      </label>
      {isCustom && value && (
        <button
          type="button"
          className="btn btn-icon btn-del-hover vfx-tex-btn"
          title="Delete custom texture"
          onClick={() => onDeleteCustom(value)}
        >
          <Trash2 size={12} />
        </button>
      )}
    </div>
  );
}

export function BoneVfxSection({ bone }: { bone: Bone }) {
  const time = useEditorStore((s) => s.time);
  const slices = useEditorStore((s) => s.slices);
  const sheetCanvas = useEditorStore((s) => s.sheetCanvas);
  const sheetVersion = useEditorStore((s) => s.sheetVersion);
  const vfxTextures = useEditorStore((s) => s.vfxTextures);
  const addVfxTexture = useEditorStore((s) => s.addVfxTexture);
  const removeVfxTexture = useEditorStore((s) => s.removeVfxTexture);
  const showToast = useEditorStore((s) => s.showToast);
  const updateBoneFx = useEditorStore((s) => s.updateBoneFx);
  const recordBoneTrack = useEditorStore((s) => s.recordBoneTrack);
  const pushHistory = useEditorStore((s) => s.pushHistory);
  const setBonesLive = useEditorStore((s) => s.setBonesLive);
  const bones = useEditorStore((s) => s.bones);
  const mode = useEditorStore((s) => s.mode);

  const opacity = bone.opacity ?? 1;
  const blendMode = bone.blendMode ?? 'normal';
  const tint = bone.tint || '#ffffff';
  const tintStrength = bone.tintStrength ?? 0;

  const trail = bone.vfx?.trail;
  const particles = bone.vfx?.particles;
  const ring = bone.vfx?.ring;

  const setSprite = (spriteId: string | null) => {
    pushHistory();
    setBonesLive(
      bones.map((bn) =>
        bn.id === bone.id
          ? {
              ...bn,
              spriteId,
              restSpriteId: mode === 'rig' ? spriteId : (bn.restSpriteId ?? bn.spriteId),
              builtinPart: spriteId ? null : bn.builtinPart,
            }
          : bn,
      ),
    );
  };

  return (
    <>
      <div className="insp-section">
        <span className="insp-label">FX / Blend</span>

        <div className="insp-label-row" style={{ gap: 6 }}>
          <span style={{ color: 'var(--muted-foreground)', fontSize: 11 }}>Blend</span>
          <select
            id="inspBlendSelect"
            className="select-input"
            style={{ width: 110, padding: '3px 6px' }}
            value={blendMode}
            onChange={(e) => {
              pushHistory();
              updateBoneFx(bone.id, { blendMode: e.target.value as BoneBlendMode });
            }}
          >
            <option value="normal">Normal</option>
            <option value="additive">Additive</option>
            <option value="screen">Screen</option>
          </select>
        </div>

        <div className="num-field-row">
          <div className="num-field" style={{ flex: 1 }}>
            <span className="scrub-lbl">α</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={opacity}
              onChange={(e) => updateBoneFx(bone.id, { opacity: parseFloat(e.target.value) })}
              style={{ flex: 1, minWidth: 0, margin: '0 4px', accentColor: 'var(--sel-border)' }}
            />
            <span className="mono" style={{ width: 32, textAlign: 'right', paddingRight: 4, fontSize: 11 }}>{opacity.toFixed(2)}</span>
          </div>
          <button
            type="button"
            className="key-mini-btn key-field-btn"
            title="Keyframe Opacity"
            onClick={() => {
              pushHistory();
              recordBoneTrack('alphaTracks', bone.id, time, { v: Number(opacity.toFixed(2)) });
            }}
          >
            ◆
          </button>
        </div>

        <div className="num-field-row">
          <div className="num-field" style={{ flex: 1 }}>
            <input
              type="color"
              aria-label="Tint color"
              value={tint}
              onChange={(e) => updateBoneFx(bone.id, { tint: e.target.value })}
              style={{ width: 22, height: 22, border: 0, borderRight: '2px solid var(--border)', background: 'none', padding: 0, cursor: 'pointer', flexShrink: 0 }}
            />
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={tintStrength}
              onChange={(e) => updateBoneFx(bone.id, { tint, tintStrength: parseFloat(e.target.value) })}
              style={{ flex: 1, minWidth: 0, margin: '0 4px', accentColor: 'var(--sel-border)' }}
            />
            <span className="mono" style={{ width: 32, textAlign: 'right', paddingRight: 4, fontSize: 11 }}>{tintStrength.toFixed(2)}</span>
          </div>
          <button
            type="button"
            className="key-mini-btn key-field-btn"
            title="Keyframe Tint Flash"
            onClick={() => {
              pushHistory();
              updateBoneFx(bone.id, { tint });
              recordBoneTrack('tintTracks', bone.id, time, { v: Number(tintStrength.toFixed(2)) });
            }}
          >
            ◆
          </button>
        </div>
      </div>

      <div className="insp-section">
        <span className="insp-label">Sprite Swap</span>
        <div className="num-field-row">
          <select
            id="inspSpriteSwapSelect"
            className="select-input"
            style={{ flex: 1, minWidth: 0, padding: '4px 6px' }}
            value={bone.spriteId ?? ''}
            onChange={(e) => setSprite(e.target.value || null)}
          >
            <option value="">(None / Empty)</option>
            {slices.map((sl) => (
              <option key={sl.id} value={sl.id}>{sl.name}</option>
            ))}
          </select>
          <button
            type="button"
            className="key-mini-btn key-field-btn"
            title="Keyframe Sprite Swap"
            onClick={() => {
              pushHistory();
              recordBoneTrack('spriteTracks', bone.id, time, { spriteId: bone.spriteId ?? null });
            }}
          >
            ◆
          </button>
        </div>
      </div>

      <div className="insp-section">
        <span className="insp-label">VFX</span>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className={`vfx-pill ${trail?.enabled ? 'on' : ''}`}
            onClick={() => {
              pushHistory();
              updateBoneFx(bone.id, {
                vfx: {
                  trail: trail?.enabled
                    ? { ...trail, enabled: false }
                    : { ...(trail ?? DEFAULT_TRAIL), enabled: true },
                },
              });
            }}
          >
            Trail
          </button>
          <button
            type="button"
            className={`vfx-pill ${particles?.enabled ? 'on' : ''}`}
            onClick={() => {
              pushHistory();
              updateBoneFx(bone.id, {
                vfx: {
                  particles: particles?.enabled
                    ? { ...particles, enabled: false }
                    : { ...(particles ?? { ...DEFAULT_PARTICLES, startTime: time }), enabled: true },
                },
              });
            }}
          >
            Particles
          </button>
          <button
            type="button"
            className={`vfx-pill ${ring?.enabled ? 'on' : ''}`}
            onClick={() => {
              pushHistory();
              updateBoneFx(bone.id, {
                vfx: {
                  ring: ring?.enabled
                    ? { ...ring, enabled: false }
                    : { ...(ring ?? { ...DEFAULT_RING, startTime: time }), enabled: true },
                },
              });
            }}
          >
            Ring
          </button>
        </div>

        {trail?.enabled && (
          <div className="vfx-subcard">
            <div className="insp-label-row">
              <span style={{ fontWeight: 600, fontSize: 11 }}>Trail</span>
              <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <input type="color" value={trail.color} onChange={(e) => updateBoneFx(bone.id, { vfx: { trail: { ...trail, color: e.target.value } } })} className="vfx-color" />
                <input type="color" value={trail.colorEnd} onChange={(e) => updateBoneFx(bone.id, { vfx: { trail: { ...trail, colorEnd: e.target.value } } })} className="vfx-color" />
              </div>
            </div>
            <VfxTexturePicker
              label="Trail"
              value={trail.textureId}
              vfxTextures={vfxTextures}
              slices={slices}
              sheetCanvas={sheetCanvas}
              sheetVersion={sheetVersion}
              onChange={(textureId) => updateBoneFx(bone.id, { vfx: { trail: { ...trail, textureId } } })}
              onUpload={(file) =>
                loadVfxTextureFile(file, (asset) => {
                  const id = addVfxTexture(asset);
                  updateBoneFx(bone.id, { vfx: { trail: { ...trail, textureId: id } } });
                  showToast(`Trail tex: ${asset.name}`);
                })
              }
              onDeleteCustom={removeVfxTexture}
            />
            <div className="grid-2">
              <label className="vfx-mini-lbl">W <input type="number" min={1} max={80} value={trail.width} onChange={(e) => updateBoneFx(bone.id, { vfx: { trail: { ...trail, width: Number(e.target.value) || 1 } } })} /></label>
              <label className="vfx-mini-lbl">Dur <input type="number" min={0.05} max={1} step={0.05} value={trail.duration} onChange={(e) => updateBoneFx(bone.id, { vfx: { trail: { ...trail, duration: Number(e.target.value) || 0.1 } } })} /></label>
            </div>
            <div className="insp-label-row">
              <label className="mocap-check" style={{ fontSize: 11 }}>
                <input type="checkbox" checked={trail.useTip} onChange={(e) => updateBoneFx(bone.id, { vfx: { trail: { ...trail, useTip: e.target.checked } } })} />
                <span>Tip</span>
              </label>
              <select className="select-input" style={{ width: 92, padding: '2px 4px', fontSize: 11 }} value={trail.blendMode} onChange={(e) => updateBoneFx(bone.id, { vfx: { trail: { ...trail, blendMode: e.target.value as BoneBlendMode } } })}>
                <option value="normal">Normal</option>
                <option value="additive">Additive</option>
                <option value="screen">Screen</option>
              </select>
            </div>
          </div>
        )}

        {particles?.enabled && (
          <div className="vfx-subcard">
            <div className="insp-label-row">
              <span style={{ fontWeight: 600, fontSize: 11 }}>Particles</span>
              <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <input type="color" value={particles.colorStart} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, colorStart: e.target.value } } })} className="vfx-color" />
                <input type="color" value={particles.colorEnd} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, colorEnd: e.target.value } } })} className="vfx-color" />
              </div>
            </div>
            <VfxTexturePicker
              label="Particles"
              value={particles.textureId}
              vfxTextures={vfxTextures}
              slices={slices}
              sheetCanvas={sheetCanvas}
              sheetVersion={sheetVersion}
              onChange={(textureId) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, textureId } } })}
              onUpload={(file) =>
                loadVfxTextureFile(file, (asset) => {
                  const id = addVfxTexture(asset);
                  updateBoneFx(bone.id, { vfx: { particles: { ...particles, textureId: id } } });
                  showToast(`Particle tex: ${asset.name}`);
                })
              }
              onDeleteCustom={removeVfxTexture}
            />
            <div className="grid-2">
              <label className="vfx-mini-lbl">N <input type="number" min={1} max={64} value={particles.count} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, count: Number(e.target.value) || 1 } } })} /></label>
              <label className="vfx-mini-lbl">Life <input type="number" min={0.1} max={3} step={0.05} value={particles.lifetime} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, lifetime: Number(e.target.value) || 0.2 } } })} /></label>
              <label className="vfx-mini-lbl">Spd <input type="number" min={0} max={400} step={5} value={particles.speed} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, speed: Number(e.target.value) || 0 } } })} /></label>
              <label className="vfx-mini-lbl">Grav <input type="number" min={-300} max={500} step={10} value={particles.gravity} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, gravity: Number(e.target.value) || 0 } } })} /></label>
              <label className="vfx-mini-lbl">Sz0 <input type="number" min={1} max={160} value={particles.sizeStart} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, sizeStart: Number(e.target.value) || 1 } } })} /></label>
              <label className="vfx-mini-lbl">Sz1 <input type="number" min={0} max={160} value={particles.sizeEnd} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, sizeEnd: Number(e.target.value) || 0 } } })} /></label>
              <label className="vfx-mini-lbl">Ang <input type="number" min={-180} max={180} value={particles.angleDeg} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, angleDeg: Number(e.target.value) || 0 } } })} /></label>
              <label className="vfx-mini-lbl">Sprd <input type="number" min={0} max={360} value={particles.spreadDeg} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, spreadDeg: Number(e.target.value) || 0 } } })} /></label>
              <label className="vfx-mini-lbl">Start <input type="number" min={0} max={30} step={0.05} value={particles.startTime} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, startTime: Number(e.target.value) || 0 } } })} /></label>
              <select className="select-input" style={{ padding: '2px 4px', fontSize: 11 }} value={particles.shape} disabled={!!particles.textureId} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, shape: e.target.value as ParticleShape } } })}>
                <option value="spark">Spark</option>
                <option value="circle">Circle</option>
                <option value="ring">Ring</option>
                <option value="square">Square</option>
              </select>
            </div>
            <div className="insp-label-row">
              <label className="mocap-check" style={{ fontSize: 11 }}>
                <input type="checkbox" checked={particles.loop} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, loop: e.target.checked } } })} />
                <span>Loop</span>
              </label>
              <select className="select-input" style={{ width: 92, padding: '2px 4px', fontSize: 11 }} value={particles.blendMode} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, blendMode: e.target.value as BoneBlendMode } } })}>
                <option value="normal">Normal</option>
                <option value="additive">Additive</option>
                <option value="screen">Screen</option>
              </select>
            </div>
          </div>
        )}

        {ring?.enabled && (
          <div className="vfx-subcard">
            <div className="insp-label-row">
              <span style={{ fontWeight: 600, fontSize: 11 }}>Ring</span>
              <input type="color" value={ring.color} onChange={(e) => updateBoneFx(bone.id, { vfx: { ring: { ...ring, color: e.target.value } } })} className="vfx-color" />
            </div>
            <VfxTexturePicker
              label="Ring"
              value={ring.textureId}
              vfxTextures={vfxTextures}
              slices={slices}
              sheetCanvas={sheetCanvas}
              sheetVersion={sheetVersion}
              onChange={(textureId) => updateBoneFx(bone.id, { vfx: { ring: { ...ring, textureId } } })}
              onUpload={(file) =>
                loadVfxTextureFile(file, (asset) => {
                  const id = addVfxTexture(asset);
                  updateBoneFx(bone.id, { vfx: { ring: { ...ring, textureId: id } } });
                  showToast(`Ring tex: ${asset.name}`);
                })
              }
              onDeleteCustom={removeVfxTexture}
            />
            <div className="grid-2">
              <label className="vfx-mini-lbl">Start <input type="number" min={0} max={30} step={0.05} value={ring.startTime} onChange={(e) => updateBoneFx(bone.id, { vfx: { ring: { ...ring, startTime: Number(e.target.value) || 0 } } })} /></label>
              <label className="vfx-mini-lbl">Dur <input type="number" min={0.05} max={3} step={0.05} value={ring.duration} onChange={(e) => updateBoneFx(bone.id, { vfx: { ring: { ...ring, duration: Number(e.target.value) || 0.2 } } })} /></label>
              <label className="vfx-mini-lbl">R0 <input type="number" min={0} max={200} value={ring.radiusStart} onChange={(e) => updateBoneFx(bone.id, { vfx: { ring: { ...ring, radiusStart: Number(e.target.value) || 0 } } })} /></label>
              <label className="vfx-mini-lbl">R1 <input type="number" min={1} max={300} value={ring.radiusEnd} onChange={(e) => updateBoneFx(bone.id, { vfx: { ring: { ...ring, radiusEnd: Number(e.target.value) || 10 } } })} /></label>
            </div>
            <div className="insp-label-row">
              <label className="vfx-mini-lbl" style={{ width: 72 }}>Lw <input type="number" min={1} max={40} value={ring.thickness} onChange={(e) => updateBoneFx(bone.id, { vfx: { ring: { ...ring, thickness: Number(e.target.value) || 1 } } })} /></label>
              <select className="select-input" style={{ width: 92, padding: '2px 4px', fontSize: 11 }} value={ring.blendMode} onChange={(e) => updateBoneFx(bone.id, { vfx: { ring: { ...ring, blendMode: e.target.value as BoneBlendMode } } })}>
                <option value="normal">Normal</option>
                <option value="additive">Additive</option>
                <option value="screen">Screen</option>
              </select>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
