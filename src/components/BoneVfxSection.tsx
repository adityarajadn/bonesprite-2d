import { useEditorStore } from '../store/useEditorStore';
import type {
  Bone,
  BoneBlendMode,
  BoneParticleConfig,
  BoneRingConfig,
  BoneTrailConfig,
  ParticleShape,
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

export function BoneVfxSection({ bone }: { bone: Bone }) {
  const time = useEditorStore((s) => s.time);
  const slices = useEditorStore((s) => s.slices);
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
            <span className="scrub-lbl" style={{ color: 'var(--muted-foreground)', width: 22 }}>α</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={opacity}
              onChange={(e) => updateBoneFx(bone.id, { opacity: parseFloat(e.target.value) })}
              style={{ flex: 1, minWidth: 0, accentColor: 'var(--primary)' }}
            />
            <span className="mono" style={{ width: 32, textAlign: 'right', fontSize: 11 }}>{opacity.toFixed(2)}</span>
          </div>
          <button
            type="button"
            className="key-mini-btn"
            title="Keyframe Opacity"
            onClick={() => {
              pushHistory();
              recordBoneTrack('alphaTracks', bone.id, time, { v: Number(opacity.toFixed(2)) });
            }}
          >
            ◆+
          </button>
        </div>

        <div className="num-field-row">
          <div className="num-field" style={{ flex: 1 }}>
            <input
              type="color"
              aria-label="Tint color"
              value={tint}
              onChange={(e) => updateBoneFx(bone.id, { tint: e.target.value })}
              style={{ width: 22, height: 20, border: 0, background: 'none', padding: 0, cursor: 'pointer', flexShrink: 0 }}
            />
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={tintStrength}
              onChange={(e) => updateBoneFx(bone.id, { tint, tintStrength: parseFloat(e.target.value) })}
              style={{ flex: 1, minWidth: 0, accentColor: 'var(--warning)' }}
            />
            <span className="mono" style={{ width: 32, textAlign: 'right', fontSize: 11 }}>{tintStrength.toFixed(2)}</span>
          </div>
          <button
            type="button"
            className="key-mini-btn"
            title="Keyframe Tint Flash"
            onClick={() => {
              pushHistory();
              updateBoneFx(bone.id, { tint });
              recordBoneTrack('tintTracks', bone.id, time, { v: Number(tintStrength.toFixed(2)) });
            }}
          >
            ◆+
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
            className="key-mini-btn"
            title="Keyframe Sprite Swap"
            onClick={() => {
              pushHistory();
              recordBoneTrack('spriteTracks', bone.id, time, { spriteId: bone.spriteId ?? null });
            }}
          >
            ◆+
          </button>
        </div>
      </div>

      <div className="insp-section">
        <span className="insp-label">VFX</span>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className={`btn btn-sm ${trail?.enabled ? 'btn-primary' : ''}`}
            style={{ flex: 1, padding: '3px 4px', fontSize: 11 }}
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
            className={`btn btn-sm ${particles?.enabled ? 'btn-primary' : ''}`}
            style={{ flex: 1, padding: '3px 4px', fontSize: 11 }}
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
            className={`btn btn-sm ${ring?.enabled ? 'btn-primary' : ''}`}
            style={{ flex: 1, padding: '3px 4px', fontSize: 11 }}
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
            <div className="grid-2">
              <label className="vfx-mini-lbl">N <input type="number" min={1} max={64} value={particles.count} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, count: Number(e.target.value) || 1 } } })} /></label>
              <label className="vfx-mini-lbl">Life <input type="number" min={0.1} max={3} step={0.05} value={particles.lifetime} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, lifetime: Number(e.target.value) || 0.2 } } })} /></label>
              <label className="vfx-mini-lbl">Spd <input type="number" min={0} max={400} step={5} value={particles.speed} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, speed: Number(e.target.value) || 0 } } })} /></label>
              <label className="vfx-mini-lbl">Grav <input type="number" min={-300} max={500} step={10} value={particles.gravity} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, gravity: Number(e.target.value) || 0 } } })} /></label>
              <label className="vfx-mini-lbl">Ang <input type="number" min={-180} max={180} value={particles.angleDeg} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, angleDeg: Number(e.target.value) || 0 } } })} /></label>
              <label className="vfx-mini-lbl">Sprd <input type="number" min={0} max={360} value={particles.spreadDeg} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, spreadDeg: Number(e.target.value) || 0 } } })} /></label>
              <label className="vfx-mini-lbl">Start <input type="number" min={0} max={30} step={0.05} value={particles.startTime} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, startTime: Number(e.target.value) || 0 } } })} /></label>
              <select className="select-input" style={{ padding: '2px 4px', fontSize: 11 }} value={particles.shape} onChange={(e) => updateBoneFx(bone.id, { vfx: { particles: { ...particles, shape: e.target.value as ParticleShape } } })}>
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
