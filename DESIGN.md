# BoneSprite 2D — Design System (`Aseprite Classic`)

Official visual and interaction design specification for **BoneSprite 2D**, supporting both **Light Mode** (default) and **Dark Mode** via a single top-left icon toggle.

---

## 1. Visual Direction & Principles

- **Aesthetic:** Classic Aseprite pixel-art editor — crisp square corners (`0px` radius), `2px` pixel outlines, 9-slice inner bevels (`2px` top-left highlight / bottom-right shadow), steel blue-gray outer shell, light cream-gray panels in Light Mode, cozy charcoal-steel panels in Dark Mode, and a plum matte framing a classic transparency checkerboard.
- **Calm Workspace:** Keep editing inspectors monochromatic and quiet. Avoid rainbow labels on axis tags (`X`, `Y`, `Z`, `L`, `B`, `α`, Rotate) or idle buttons. Reserve saturated accents strictly for active states, playback semantics, and hover feedback.
- **Zero Slop / Anti-Clutter:**
  - **Header:** NO brand logo, NO app title text, NO subtitle/badge. Only the Light/Dark icon toggle (top-left), the 4 centered mode tabs (`Sprite Editor`, `Setup / Rig`, `Animate`, `Export`), and `Undo` / `Redo` (top-right).
  - **No star/sparkle icons (`✦`)** anywhere in the UI.
  - **No floating helper overlays or hint banners** in the viewport (no bone IK readout pill, no `Shift = Snap` / `Middle Drag` footer text).
  - **Hierarchy icons:** Keep visibility **eye** icons (`Eye` / `EyeOff`). Do **not** render a diamond icon before root bones.
  - **Icon-only chrome:** Use icon-only buttons for destructive delete in Inspector (`Trash2`), and Timeline controls (`Play`/`Pause`, `Stop`, `Record`, `Add Keyframe`, `Mocap`, `MCP Bridge`, `Loop`).

---

## 2. Color Tokens

All UI surfaces derive strictly from CSS custom properties defined in `src/styles/tokens.css`. Border outline (`--border-px`) is intentionally separated from foreground ink (`--foreground`) so borders remain crisp and dark in both themes.

### Light Mode (`:root`, default)

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--background` | `#7d929e` | Outer workspace shell (classic Aseprite steel blue-gray) |
| `--frame-dark` | `#576770` | Ruler tick marks & deep frame separators |
| `--card` | `#cfd6d8` | Primary window/panel face |
| `--card-elevated` | `#e4e9ea` | Secondary headers, footers, inspector group boxes |
| `--panel-hi` | `#f7f9f9` | Top-left 9-slice inner bevel highlight |
| `--card-border` | `#aeb8bc` | Panel headers, inactive tabs, dividers |
| `--panel-sh` | `#8a969b` | Bottom-right 9-slice inner bevel shadow |
| `--content` | `#ffffff` | Recessed wells, inputs, rig tree, timeline track grid |
| `--well-dim` | `#e9eded` | Hover row tint, Root drop zone |
| `--canvas-matte` | `#655561` | Classic Aseprite warm plum matte around viewport |
| `--border` | `#1e2026` | Primary `2px` crisp pixel border |
| `--foreground` | `#1e2026` | Primary text & bone line color |
| `--muted-foreground` | `#464c56` | Secondary labels, inactive tabs, neutral icons |
| `--ink-mute` | `#67707a` | Tree connectors, disabled icons |
| `--btn-bg` / `--btn-hi` / `--btn-sh` | `#ffffff` / `#ffffff` / `#aeb8bc` | Default neutral raised button |
| `--sel-bg` / `--sel-hi` / `--sel-border` / `--sel-sh` / `--sel-ink` | `#b4dcf5` / `#dcf0fc` / `#3a7ca5` / `#73a9c9` / `#0e2c40` | Selected bone/track highlight |
| `--chk-a` / `--chk-b` | `#c2c6c7` / `#9ea4a6` | Transparency checkerboard squares |
| `--trow-sel` | `#ebf6fc` | Active timeline track background |
| `--trow-grid` | `rgba(87, 103, 112, 0.25)` | Vertical beat lines on timeline |
| `--tc-bg` | `#fff2a6` | Timeline timecode badge background |
| `--primary` | `#3a7ca5` | Active focus border / link accent |
| `--yellow` / `--yellow-hi` / `--yellow-sh` | `#ffdf5e` / `#fff2a6` / `#c99d1c` | Active toggles, active mode tab, keyframes |
| `--success` / `--green-hi` / `--green-sh` | `#6abe30` / `#9ae064` / `#427d19` | Play, Loop ON, Demo Robot, progress fill |
| `--error` / `--red-hi` / `--red-sh` | `#d95763` / `#f08a94` / `#942f3a` | Record, playhead line, hover Delete |
| `--warning` | `#df7126` | Bone count chip, secondary accent |
| `--cyan` | `#48c9b0` | VFX keyframe diamond marker |

### Dark Mode (`[data-theme="dark"]`)

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--background` | `#1e2228` | Outer workspace shell |
| `--frame-dark` | `#111418` | Ruler tick marks & deep separators |
| `--card` | `#2f353d` | Primary window/panel face |
| `--card-elevated` | `#38404a` | Secondary headers, footers, inspector group boxes |
| `--panel-hi` | `#4b5563` | Top-left 9-slice inner bevel highlight |
| `--card-border` | `#252a31` | Panel headers, inactive tabs, dividers |
| `--panel-sh` | `#1b1f25` | Bottom-right 9-slice inner bevel shadow |
| `--content` | `#1d2127` | Recessed wells, inputs, rig tree, timeline grid |
| `--well-dim` | `#262b33` | Hover row tint, Root drop zone |
| `--canvas-matte` | `#191519` | Dark plum matte around viewport |
| `--border` | `#0d0f12` | Primary `2px` crisp pixel border |
| `--foreground` | `#e5ebf0` | Primary text & bone line color |
| `--muted-foreground` | `#a5b0ba` | Secondary labels, inactive tabs |
| `--ink-mute` | `#76828e` | Tree connectors, disabled icons |
| `--btn-bg` / `--btn-hi` / `--btn-sh` | `#3e4652` / `#556070` / `#22272e` | Default neutral raised button |
| `--sel-bg` / `--sel-hi` / `--sel-border` / `--sel-sh` / `--sel-ink` | `#2a4d66` / `#3c698a` / `#6ab0de` / `#1b3446` / `#eaf6ff` | Selected bone/track highlight |
| `--chk-a` / `--chk-b` | `#3a3f47` / `#2c3037` | Dark transparency checkerboard |
| `--trow-sel` | `#223240` | Active timeline track background |
| `--trow-grid` | `rgba(255, 255, 255, 0.08)` | Vertical beat lines |
| `--tc-bg` | `#453a14` | Dark timecode badge background |
| `--yellow` / `--yellow-hi` / `--yellow-sh` | `#f0ca48` / `#ffe680` / `#a68110` | Active toggles, active tab, keyframes |
| `--primary` | `#6ab0de` | Active focus border / link accent |

Theme preference is persisted in `localStorage` under `bs2d_theme` and applied via `data-theme="dark"` on `document.documentElement` (absent in Light Mode).

---

## 3. Typography

Loaded from Google Fonts in `index.html`:

- **Display / Controls (`--font-px`):** `'Silkscreen', 'Unifont', monospace` — mode tabs, panel titles, buttons, viewport toolbar, axis tags, badges (`8.5px–10.5px`, uppercase).
- **UI Body (`--font-ui`):** `'Pixelify Sans', 'Silkscreen', sans-serif` — hierarchy tree rows, timeline track names, dropdown labels, modal labels (`12.5px–13.5px`).
- **Numeric / Code (`--font-mono`):** `'JetBrains Mono', ui-monospace, monospace` — numeric inputs, timestamps, zoom readout, ruler ticks, JSON/CSV export preview (`tabular-nums`).

Global rendering hints: `-webkit-font-smoothing: none; image-rendering: pixelated;` on the shell/panels.

---

## 4. Geometry, Borders & Elevation

- **Border Radius:** Strictly `0px` (`--radius-sm/md/lg: 0px`) across panels, buttons, tabs, inputs, tooltips, modals, and badges.
- **Outer Border:** `2px solid var(--border)` on all panels, buttons, inputs, selects, floating tool dock, and timeline ruler/controls.
- **Raised 9-Slice Bevel (panels & buttons):**
  ```css
  box-shadow: inset 2px 2px 0 var(--panel-hi), inset -2px -2px 0 var(--panel-sh);
  ```
- **Pressed Button State (`:active`):**
  ```css
  box-shadow: inset 2px 2px 0 var(--panel-sh), inset -2px -2px 0 var(--btn-hi);
  transform: translate(1px, 1px);
  ```
- **Recessed Well (inputs, tree container, zoom box, selects):**
  ```css
  box-shadow: inset 2px 2px 0 var(--card-border);
  ```
- **Floating Toolbar / Popover Shadow:** Hard offset pixel drop shadow `3px 3px 0 rgba(0, 0, 0, 0.28)` (no soft modern SaaS blur).

---

## 5. Component Specifications

### Header
- Grid layout: `grid-template-columns: 1fr auto 1fr; align-items: center;`.
- **Left:** Icon-only Light/Dark toggle button (`Moon` in Light Mode, `Sun` in Dark Mode). No logo or title.
- **Center:** 4 attached bottom-flush folder tabs (`Sprite Editor`, `Setup / Rig`, `Animate`, `Export`). Active tab is `--yellow` with `inset 2px 2px 0 var(--yellow-hi)` and extends down slightly over the border.
- **Right:** `Undo` and `Redo` beveled buttons.

### Left Panel (`Rig Hierarchy` / `Sprite Parts`)
- Subtabs sit on a `--background` strip with folder-tab outlines.
- Hierarchy sits inside a recessed `--content` box with crisp `2px` border.
- Root rows display plain name text (`Pelvis (Root)`) with **no diamond icon**. Child rows use `└`.
- No star (`✦`) badges for VFX bones.
- Keep visibility **eye** icon button (`Eye` / `EyeOff`) on every row.
- Footer shows bone count chip (`--warning` orange), `Reset Pose` link, and `Clear Rig` / `Demo Robot` (`--success` green) buttons.

### Viewport (`Viewport2D`)
- **Top Control Bar:** `Bones`, `IK Lock`, `Onion` (with settings split caret), `Gizmo`, `+ VFX` — **no icons**, neutral button fill (`--btn-bg`, white in Light Mode) when OFF, `--yellow` when ON. Right side shows zoom box (`100%`) and `Reset View`.
- **Canvas Matte:** Transparency checkerboard wrapped inside `inset 0 0 0 10px var(--canvas-matte), inset 0 0 0 12px var(--border)`.
- **Floating Dock:** Centered beveled toolbar with `Transform`, `Scale`, `Rotation`, `Bone` (no `+`), `Parent`. Active tool uses `--yellow`.
- **Clean Canvas:** Do not show bone/IK status pills at bottom-left. Keep `REC` indicator at bottom-right only while recording in `animate` mode.
- **Footer:** Right-aligned green timeline progress bar (`prog-bar`) + monospace readout (`0.89s / 2.00s`). No hotkey helper text.

### Inspector (`InspectorPanel` & `BoneVfxSection`)
- Header shows `INSPECTOR` in `--font-px`.
- Bone name input paired with **icon-only delete trash button** (neutral by default, red `--error` on hover).
- Every numeric group (`Transform`, `Rotation`, `Scale`, `Bone Length`, `Sprite Order`, `FX / Blend`, `Sprite Swap`, `VFX`) sits inside a calm `--card-elevated` beveled box.
- Axis scrub tags (`X`, `Y`, `Z`, `L`, `B`, `α`, and the circular **Rotation** icon replacing `°`) are **monochrome** (`--card` background, `--foreground` ink).
- Keyframe mini-buttons (`◆`) are neutral (`--card-elevated`) and highlight `--yellow` on hover.
- VFX toggle buttons (`Trail`, `Particles`, `Ring`) are neutral when OFF and `--yellow` when ON.

### Timeline (`TimelinePanel`)
- Toolbar controls from `Play` through `MCP` and `Loop` are **icon-only** pixel-styled square buttons (`30×28px`):
  - `Play` / `Pause` (`--success` green)
  - `Stop` (neutral)
  - `Record` (`--error` red when armed/live or neutral dot accent)
  - `Add Keyframe` (`--yellow` diamond-plus)
  - `Delete Key` (neutral trash-diamond / icon button)
  - `Mocap` (neutral video camera)
  - `MCP Bridge` (neutral plug icon with status dot)
  - `Loop` (right side, `--success` green when ON, muted neutral when OFF)
- Timecode readout badge sits beside `Loop` (`--tc-bg`).
- Keyframes remain **classic rotated diamonds** (`10–11px`, `rotate(45deg)`, `2px solid var(--border)`): `--yellow` default, `#ffffff` with `--sel-border` when selected across a multi-keyframe `--sel-bg` span, `--cyan` for VFX/extra keys.
- Track grid shows subtle vertical beat lines (`--trow-grid`) and red playhead line (`--error`).
- Track labels contain **no star icons**.

### Secondary Views (`Sprite Editor`, `Export`, Modals, Popovers, Toast)
- Reuse the exact same `--card`, `--card-elevated`, `--content`, `--border`, `--btn-*`, and bevel rules so Light & Dark mode switching applies uniformly everywhere.
- **Export PNG:** Rendered spritesheets MUST remain 100% clean, 1:1 transparent PNGs with zero checkerboard, matte, or UI gizmos baked in.
