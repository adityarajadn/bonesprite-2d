# BoneSprite 2D

Lightweight 2D skeletal sprite animator inspired by Godot's `Skeleton2D` / `AnimationPlayer` and Unity's Sprite Editor.

> Status: **PRD & Interactive Prototype Mockup** (`index.html`).

## Included

- [`index.html`](./index.html) — Self-contained interactive UI prototype (open directly in any browser).
- [`docs/PRD.md`](./docs/PRD.md) — Product Requirements Document.

## Key Features (Prototype)

- **Sprite Editor:** Upload PNG, Auto Slice (alpha connected-components), Grid Slice (`Cols × Rows`), Manual Rect Select, and visual 3×3 crosshair anchor picker + draggable pivot (`⊕`).
- **Custom Rigging:** Flexible `+ Bone` builder, drag-and-drop hierarchy reparenting (`↑` top row = frontmost layer), auto-rename bone to attached sprite name, **`Parent` mode** (click/drag child → parent with cycle check), draggable bone length tip handle (`◆`), and right-click context menu.
- **2D Viewport:** `Transform` (X/Y with 1-bone IK constraint), `Scale` (X/Y/Z diagonal uniform), `Rotation` ring, multi-select (`Box` / `Shift+Click` / `Ctrl+A`), middle-click pan, and wheel zoom.
- **Compact Inspector:** Scrubby numeric columns without sliders, inline reset buttons (`↺`), and `Bone Length (px)`.
- **AnimationPlayer Timeline:** Custom animation dropdown with **Create New Animation** (saved in `localStorage`), editable duration (`Dur`), draggable playback end boundary (`End`), `REC` auto-key, multi-keyframe range highlight block, proportional time-stretch (leftmost anchor), `Ctrl+C/X/V/D`, context menu, and global Undo/Redo (`Ctrl+Z` / `Ctrl+Y`).
- **Export:** Live transparent PNG Sprite Sheet preview with JSON atlas metadata & optional CSV keyframe table preview.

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
