# BoneSprite 2D

Lightweight 2D skeletal sprite animator inspired by Godot's `Skeleton2D` / `AnimationPlayer` and Unity's Sprite Editor.

Built with **React 19 + TypeScript + Vite + Zustand + `lucide-react` + PWA (`vite-plugin-pwa`)** — runs 100% client-side with offline support and can be installed as a standalone desktop app on Windows without browser chrome.

## Stack & Structure

- `src/components/` — `Header`, `SpriteEditorView`, `HierarchyPanel`, `Viewport2D`, `InspectorPanel`, `TimelinePanel`, `ExportView`, `ContextMenu`, `NewAnimModal`, `Toast`
- `src/engine/` — 2D math, FK/1-bone IK hierarchy solver, demo sprite sheet + alpha connected-component slicer, Canvas 2D renderer, sprite sheet baker
- `src/store/useEditorStore.ts` — Zustand editor store (undo/redo history, clipboard, `localStorage` persistence for custom animations)
- `src/styles/` — Vanilla CSS design tokens (`tokens.css`) and studio layout (`app.css`) with automatic dark/light theme support
- `docs/PRD.md` — Product Requirements Document
- `vite.config.ts` — Vite + `vite-plugin-pwa` manifest & Workbox service worker config

## Development

```bash
npm install
npm run dev       # Start local dev server
npm run lint      # Run oxlint
npm run build     # Type-check & build production bundle + PWA assets to dist/
npm run preview   # Serve dist/ locally to verify production & service worker
```

## Install as Windows Desktop App (PWA)

BoneSprite 2D ships with a Web App Manifest (`display: "standalone"`) and Workbox Service Worker so it installs like a native desktop app:

1. Deploy `dist/` over HTTPS (e.g. GitHub Pages, Netlify, Cloudflare Pages) or serve `dist/` locally via `npm run preview`.
2. Open the app URL in **Microsoft Edge** or **Google Chrome** on Windows.
3. Click the **Install BoneSprite 2D** icon in the address bar (or browser menu → **Apps** → **Install this site as an app**).
4. Launch **BoneSprite 2D** from the Start Menu or Desktop shortcut in its own standalone window — cached assets continue working offline.

## Key Features

- **Sprite Editor:** Upload PNG, Auto Slice (alpha connected-components), Grid Slice (`Cols × Rows`), Manual Rect Select, and visual 3×3 crosshair anchor picker + draggable pivot (`⊕`).
- **Custom Rigging:** Flexible `+ Bone` builder, drag-and-drop hierarchy reparenting (top row = frontmost layer), auto-rename bone to attached sprite name, **`Parent` mode** (click or drag child → parent with cycle check), draggable bone length tip handle (`◆`), and right-click context menu.
- **2D Viewport:** `Transform` (X/Y with 1-bone IK constraint), `Scale` (X/Y/Z diagonal uniform), `Rotation` ring, multi-select (`Box` / `Shift+Click` / `Ctrl+A`), middle-click pan, and wheel zoom.
- **Compact Inspector:** Scrubby numeric columns without sliders, smooth decimal typing, inline reset buttons (`↺`), and `Bone Length (px)`.
- **AnimationPlayer Timeline:** Custom animation dropdown with **Create New Animation** (saved in `localStorage`), editable duration (`Dur`), draggable playback end boundary (`End`), `REC` auto-key, multi-keyframe range highlight block (shown only across distinct timestamps), proportional time-stretch (leftmost anchor), `Ctrl+C/X/V/D`, context menu, and global Undo/Redo (`Ctrl+Z` / `Ctrl+Y`).
- **Export:** Live transparent PNG Sprite Sheet preview over the active range (`0..playEnd`) with JSON atlas metadata & optional CSV keyframe table preview.

## Quick Shortcuts

| Shortcut | Action |
| --- | --- |
| `1` / `2` / `3` / `4` / `5` | Transform / Scale / Rotation / + Bone / Parent |
| `Middle-Click Drag` | Pan viewport |
| `Scroll` | Zoom viewport |
| `Ctrl+A` | Select all bones (viewport) or keyframes (timeline) |
| `Ctrl+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`) | Undo / Redo |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` / `Ctrl+D` | Copy / Cut / Paste / Duplicate (context-aware) |
| `Del` / `Space` / `R` / `K` | Delete / Play-Pause / Toggle REC / Add Pose Key |
