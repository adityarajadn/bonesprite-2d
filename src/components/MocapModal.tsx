import { useEffect, useRef, useState } from 'react';
import { Upload, Video, X } from 'lucide-react';
import { drawPoseOverlay, getDemoRigCoverage, runVideoMocap } from '../engine/mocap';
import { clamp } from '../engine/math';
import { useEditorStore } from '../store/useEditorStore';

export function MocapModal() {
  const open = useEditorStore((s) => s.mocapModalOpen);
  const setOpen = useEditorStore((s) => s.setMocapModalOpen);
  const bones = useEditorStore((s) => s.bones);
  const importMocapAnimation = useEditorStore((s) => s.importMocapAnimation);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const objectUrlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [videoName, setVideoName] = useState('');
  const [videoDur, setVideoDur] = useState(0);
  const [videoMeta, setVideoMeta] = useState<{ w: number; h: number } | null>(null);

  const [animName, setAnimName] = useState('Mocap 1');
  const [startSec, setStartSec] = useState('0.0');
  const [endSec, setEndSec] = useState('4.0');
  const [fps, setFps] = useState('10');
  const [smoothing, setSmoothing] = useState(0.45);
  const [thinningDeg, setThinningDeg] = useState(4);
  const [mirror, setMirror] = useState(false);
  const [includeRootMotion, setIncludeRootMotion] = useState(true);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const coverage = getDemoRigCoverage(bones);

  const cleanupVideo = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.removeAttribute('src');
      videoRef.current.load();
      videoRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) {
      cleanupVideo();
      setRunning(false);
      setProgress(0);
      setStatus('');
      setError('');
      setVideoName('');
      setVideoDur(0);
      setVideoMeta(null);
      return;
    }
    const existingCount = Object.keys(useEditorStore.getState().animations).filter((id) =>
      id.startsWith('mocap'),
    ).length;
    setAnimName(`Mocap ${existingCount + 1}`);
    setError('');
    setStatus('');
    return () => {
      cleanupVideo();
    };
  }, [open]);

  // Redraw first/current video frame when Mirror toggle changes while idle
  useEffect(() => {
    if (!open || running || !videoRef.current || !canvasRef.current || !videoMeta) return;
    const ctx = canvasRef.current.getContext('2d');
    if (ctx) drawPoseOverlay(ctx, videoRef.current, null, mirror);
  }, [mirror, open, running, videoMeta]);

  if (!open) return null;

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    cleanupVideo();
    setError('');
    setStatus('');
    setProgress(0);

    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;

    const vid = document.createElement('video');
    vid.src = url;
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    vid.crossOrigin = 'anonymous';
    videoRef.current = vid;

    const onLoaded = () => {
      const dur = Number.isFinite(vid.duration) ? vid.duration : 0;
      setVideoName(file.name);
      setVideoDur(dur);
      setVideoMeta({ w: vid.videoWidth, h: vid.videoHeight });
      setStartSec('0.0');
      setEndSec(Math.min(dur, 6.0).toFixed(1));

      const showFirstFrame = () => {
        const ctx = canvasRef.current?.getContext('2d');
        if (ctx) drawPoseOverlay(ctx, vid, null, mirror);
      };
      if (vid.readyState >= 2) {
        showFirstFrame();
      } else {
        vid.addEventListener('seeked', showFirstFrame, { once: true });
        vid.currentTime = Math.min(0.01, dur);
      }
    };

    const onErr = () => {
      setError('Failed to decode video file. Try MP4 (H.264) or WebM.');
      cleanupVideo();
    };

    vid.addEventListener('loadedmetadata', onLoaded, { once: true });
    vid.addEventListener('error', onErr, { once: true });
  };

  const handleGenerate = async () => {
    const vid = videoRef.current;
    if (!vid || !videoMeta || running) return;
    if (coverage.mapped.length === 0) {
      setError('No Demo Robot bones found in the rig.');
      return;
    }

    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true);
    setError('');
    setProgress(0.02);
    setStatus('Initializing...');

    try {
      const sVal = clamp(parseFloat(startSec) || 0, 0, Math.max(0, videoDur - 0.1));
      const eVal = clamp(parseFloat(endSec) || videoDur, sVal + 0.1, videoDur);
      const fpsVal = clamp(parseInt(fps, 10) || 10, 5, 24);

      const res = await runVideoMocap(
        vid,
        bones,
        {
          name: animName.trim() || 'Mocap',
          startSec: sVal,
          endSec: eVal,
          fps: fpsVal,
          smoothing,
          thinningDeg,
          mirror,
          includeRootMotion,
        },
        (p) => {
          setProgress(p.progress);
          setStatus(p.message);
          const ctx = canvasRef.current?.getContext('2d');
          if (ctx && p.stage === 'extracting') {
            drawPoseOverlay(ctx, vid, p.landmarks, mirror);
          }
        },
        ac.signal,
      );

      importMocapAnimation(res.clip, `${res.keyframeCount}◆ · ${res.framesDetected}/${res.framesTotal}f`);
      setOpen(false);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setStatus('Canceled');
        setProgress(0);
      } else {
        const msg = err instanceof Error ? err.message : 'Failed to extract pose from video.';
        setError(msg);
        setStatus('');
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  };

  const handleClose = () => {
    if (running) abortRef.current?.abort();
    setOpen(false);
  };

  return (
    <div
      id="mocapModal"
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !running) handleClose();
      }}
    >
      <div className="modal-card modal-card-wide" role="dialog" aria-modal="true" aria-label="Video Mocap">
        <div className="insp-label-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Video size={16} style={{ color: 'var(--primary)' }} />
            <span style={{ fontSize: 14, fontWeight: 700 }}>Video Mocap</span>
            <span className="mocap-badge">
              Demo Robot · {coverage.mapped.length}/{coverage.total}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={handleClose}
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>

        <div className="mocap-grid">
          <div className="mocap-preview-col">
            <div className="mocap-canvas-wrap">
              <canvas
                ref={canvasRef}
                width={512}
                height={320}
                style={{ width: '100%', height: '100%', display: videoMeta ? 'block' : 'none' }}
              />
              {!videoMeta && (
                <button
                  type="button"
                  className="mocap-drop-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={22} />
                  <span>Upload Video (MP4 / WebM)</span>
                </button>
              )}
            </div>

            <div className="mocap-preview-bar">
              <span className="truncate mono" style={{ color: 'var(--muted-foreground)' }}>
                {videoMeta
                  ? `${videoName} · ${videoMeta.w}×${videoMeta.h} · ${videoDur.toFixed(1)}s`
                  : 'No video selected'}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                disabled={running}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={13} /> {videoMeta ? 'Change' : 'Browse'}
              </button>
            </div>

            <input
              ref={fileInputRef}
              id="mocapFileInput"
              type="file"
              accept="video/*"
              hidden
              onChange={(e) => {
                handleFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>

          <div className="mocap-controls-col">
            <label className="mocap-field">
              <span className="insp-label">Name</span>
              <input
                id="mocapNameInput"
                type="text"
                className="text-input"
                maxLength={28}
                disabled={running}
                value={animName}
                onChange={(e) => setAnimName(e.target.value)}
              />
            </label>

            <div className="grid-3">
              <label className="mocap-field">
                <span className="insp-label">Start (s)</span>
                <input
                  type="number"
                  className="text-input mono"
                  step={0.1}
                  min={0}
                  max={Math.max(0, videoDur - 0.1)}
                  disabled={!videoMeta || running}
                  value={startSec}
                  onChange={(e) => setStartSec(e.target.value)}
                />
              </label>
              <label className="mocap-field">
                <span className="insp-label">End (s)</span>
                <input
                  type="number"
                  className="text-input mono"
                  step={0.1}
                  min={0.1}
                  max={Math.max(0.1, videoDur)}
                  disabled={!videoMeta || running}
                  value={endSec}
                  onChange={(e) => setEndSec(e.target.value)}
                />
              </label>
              <label className="mocap-field">
                <span className="insp-label">FPS</span>
                <input
                  type="number"
                  className="text-input mono"
                  step={1}
                  min={5}
                  max={24}
                  disabled={running}
                  value={fps}
                  onChange={(e) => setFps(e.target.value)}
                />
              </label>
            </div>

            <label className="mocap-field">
              <div className="insp-label-row">
                <span className="insp-label">Smooth</span>
                <span className="mono">{smoothing.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={0.85}
                step={0.05}
                disabled={running}
                value={smoothing}
                onChange={(e) => setSmoothing(parseFloat(e.target.value))}
                style={{ accentColor: 'var(--primary)' }}
              />
            </label>

            <label className="mocap-field">
              <div className="insp-label-row">
                <span className="insp-label">Simplify (°)</span>
                <span className="mono">{thinningDeg}°</span>
              </div>
              <input
                type="range"
                min={0}
                max={15}
                step={1}
                disabled={running}
                value={thinningDeg}
                onChange={(e) => setThinningDeg(parseInt(e.target.value, 10))}
                style={{ accentColor: 'var(--primary)' }}
              />
            </label>

            <div style={{ display: 'flex', gap: 14, paddingTop: 2 }}>
              <label className="mocap-check">
                <input
                  type="checkbox"
                  disabled={running}
                  checked={mirror}
                  onChange={(e) => setMirror(e.target.checked)}
                />
                <span>Mirror</span>
              </label>
              <label className="mocap-check">
                <input
                  type="checkbox"
                  disabled={running}
                  checked={includeRootMotion}
                  onChange={(e) => setIncludeRootMotion(e.target.checked)}
                />
                <span>Root Motion</span>
              </label>
            </div>

            {(running || status || error) && (
              <div className="mocap-status">
                {running && (
                  <div className="mocap-progress-track">
                    <div
                      className="mocap-progress-fill"
                      style={{ width: `${Math.round(progress * 100)}%` }}
                    />
                  </div>
                )}
                {error ? (
                  <span style={{ color: 'var(--error)' }}>{error}</span>
                ) : (
                  <span className="mono" style={{ color: 'var(--muted-foreground)' }}>
                    {status}
                  </span>
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 'auto', paddingTop: 6 }}>
              {running ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => abortRef.current?.abort()}
                >
                  Stop
                </button>
              ) : (
                <>
                  <button type="button" className="btn" onClick={handleClose}>
                    Cancel
                  </button>
                  <button
                    id="mocapGenerateBtn"
                    type="button"
                    className="btn btn-primary"
                    disabled={!videoMeta || coverage.mapped.length === 0}
                    onClick={handleGenerate}
                  >
                    Generate Animation
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
