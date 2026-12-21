# PRD: 2D Skeletal Sprite Animator (Prototipe Bergaya Godot)

**Nama Kode Proyek:** `BoneSprite 2D`  
**Status:** Draft v0.1 — Untuk Review & Penyelarasan Konsep  
**Target Platform (MVP):** Aplikasi Web Lokal (berjalan 100% di browser, tanpa butuh backend/server)  
**Visualisasi UI Interaktif:** Lihat artifact [index.html](../index.html)

---

## 1. Latar Belakang & Tujuan

Membuat animasi 2D frame-by-frame secara manual memakan waktu lama. Di game engine seperti **Godot**, alur kerjanya jauh lebih efisien berkat kombinasi `Sprite2D` terpisah, `Skeleton2D`/`Bone2D` (rigging hierarkis), dan `AnimationPlayer` (timeline dengan tombol **Record** / Auto-Keyframe).

**Tujuan produk:** Membangun tool ringan khusus untuk **memecah/memasukkan komponen sprite 2D, memasang rig bone, menganimasikan dengan timeline keyframe (manual maupun record otomatis), lalu mengekspor hasilnya** agar siap langsung dipakai di game engine atau proyek lain.

> [!NOTE]
> **Klarifikasi Istilah "Spreadsheet" vs "Sprite Sheet"**  
> Di permintaan awal disebutkan export *"spreadsheet"*. Untuk kebutuhan game/sprite animation, istilah yang umumnya dimaksud adalah **Sprite Sheet** (satu file gambar PNG berisi deretan frame animasi + file metadata JSON). Namun pada PRD ini, opsi export **CSV / Spreadsheet** (tabel data numerik keyframe: `waktu, bone, x, y, rotasi, scale`) tetap dicantumkan sebagai opsi tambahan opsional apabila memang dibutuhkan.

---

## 2. Alur Kerja Utama (User Flow)

```mermaid
flowchart LR
    A["1. Sprite Editor\n(Upload PNG, Auto / Grid /\nManual Slice + Anchor Point)"] --> B["2. Setup & Custom Rig\n(Klik-untuk-chain bone bebas,\nattach part, pivot, Z-order)"]
    B --> C["3. Animate (Timeline)\n(Mode Record / Auto-Key,\nIK Lock, atau Manual Keyframe)"]
    C --> D["4. Bake & Export\n(Sprite Sheet PNG + JSON,\nGIF/WebM, opsional CSV)"]
```

Pemisahan **Mode Sprite Editor**, **Mode Setup/Rig**, dan **Mode Animate** mengikuti alur gabungan Unity Sprite Editor + Godot `Skeleton2D`/`AnimationPlayer`:
- **Sprite Editor:** Memotong 1 gambar PNG transparan berisi banyak komponen menjadi *sprite parts* terpisah sekaligus menentukan titik *Anchor Point / Pivot* masing-masing.
- **Mode Setup / Rig:** Membuat struktur bone **100% bebas & fleksibel** (tidak paten harus humanoid), mengatur pose dasar (*Rest Pose*), mengaitkan *sprite part* ke bone, dan mengatur Z-order **tanpa** membuat keyframe animasi.
- **Mode Animate:** Menggerakkan bone pada waktu tertentu di timeline untuk menciptakan animasi.

---

## 3. Ruang Lingkup Fitur

### 3.1 Fase 1 — MVP (Untuk Uji Coba Pertama)

| Modul | Fitur Utama | Deskripsi Singkat |
| :--- | :--- | :--- |
| **Sprite Editor (Slicer)** | Upload PNG Satuan / Lembar | Upload banyak PNG terpisah **atau** 1 gambar PNG transparan berisi seluruh komponen karakter sekaligus. |
| **Sprite Editor (Slicer)** | **Auto Slice** | Deteksi otomatis pulau piksel tidak transparan (*alpha connected-components*) untuk langsung memotong semua komponen terpisah menjadi *bounding box*. |
| **Sprite Editor (Slicer)** | **Grid Slice** | Memotong gambar secara cepat berdasarkan jumlah kolom × baris (`Cols × Rows`). |
| **Sprite Editor (Slicer)** | **Manual Select (Rect)** | Klik & drag kotak langsung di atas gambar untuk memilih/membuat potongan komponen baru, lalu rename/hapus. |
| **Sprite Editor (Slicer)** | **Custom Anchor Point (Visual 3×3)** | Setiap potongan memiliki titik *anchor* (`⊕`) yang bisa digeser manual di atas gambar **atau** diklik lewat **widget visual kotak ber-crosshair 3×3** (9 titik: *Top-Left*, *Top-Center*, *Middle-Center*, *Bottom-Center*, dst.). Semua rotasi & scale di rig otomatis berpusat di titik ini. |
| **Custom Rigging** | **Flexible Bone Builder (`+ Bone`)** | Tidak ada template bone paten (tidak wajib `UpperArm/Head/Thigh`, bebas untuk robot, naga, laba-laba, pedang, dll.). Di mode Rig, user cukup **klik titik demi titik** di viewport untuk membuat *Root*, menyambung *chain* parent-child, atau bercabang dari sendi yang sudah ada (`Esc` untuk mengakhiri chain). |
| **Hierarchy & Rigging** | **Drag-and-Drop Reparenting & Layer Order** | Panel hierarki ala Godot Scene Tree: **seret (drag) bone ke mana saja** untuk mengurutkan ulang (*atas/bawah baris*), menjadikan *child* (*lepas tepat di tengah baris bone lain*), atau menjadikan *Root* (posisi visual tetap dipertahankan agar tidak melompat). **Urutan baris menentukan urutan layer sprite (`↑ Atas = Depan`)**, dan kolom `Z` di Inspector berfungsi sebagai *fine Z-Offset* opsional (`0` = ikut urutan Hierarchy). |
| **Hierarchy & Rigging** | **Context Menu Klik Kanan** | Klik kanan pada baris `Rig Hierarchy` maupun bone/sprite di viewport menampilkan menu aksi cepat: `Rename`, `Add Child Bone`, `Unparent (Root)`, `Cut`, `Copy`, `Paste as Child`, `Duplicate`, `Hide/Show`, `Reset Transform`, dan `Delete`. |
| **Hierarchy & Rigging** | **Bind Sprite & Auto-Rename Bone** | Tempelkan hasil potongan *sprite part* mana saja ke bone mana saja (via klik *Asset* atau dropdown Inspector); **nama bone di Rig Hierarchy otomatis disamakan dengan nama sprite yang terpasang** (dan tetap ikut berubah saat sprite di-rename di Sprite Editor). |
| **Viewport 2D** | Navigasi **Middle-Click Pan & Zoom** | Tahan **middle click (klik tengah mouse)** lalu drag untuk menggeser (*pan*) viewport secara bebas; scroll mouse untuk zoom; tombol `Reset View`. |
| **Viewport 2D** | **Multi-Select Bone (`Box` & `Ctrl+A`)** | Drag di area kosong viewport untuk *marquee box select* banyak bone sekaligus, `Shift+Klik` untuk tambah/lepas seleksi, atau **`Ctrl+A`** untuk memilih semua bone. Mendukung **Transform**, **Scale (X/Y/Z)**, dan **Rotation** secara bersamaan pada seluruh bone terpilih. |
| **Viewport 2D** | Transform Gizmo & **Parent Mode** | 5 tombol alat langsung di dalam viewport (**Transform**, **Scale**, **Rotation**, **`+ Bone`**, dan **`Parent`**). Klik langsung titik sendi maupun badan bone untuk memilih. |
| **Viewport 2D** | Mode **Parent / Combine** (Shortcut `5`) | Pilih titik bone (mis. pundak), aktifkan mode **`Parent`**, lalu **klik atau drag** ke bone tujuan (mis. pelvis) untuk langsung menjadikannya *child* sambil mempertahankan posisi visual dunia (dilengkapi pratinjau garis putus-putus & validasi anti-siklus). Tersedia pula tombol cepat **`Root`** untuk melepas parent. |
| **Viewport 2D** | **Bone Length Resize** (Handle `◆` Cyan) | Saat satu bone dipilih, ujung tulang menampilkan handle **`◆` cyan** yang bisa di-drag untuk **memanjangkan/memendekkan tulang** langsung di viewport (tahan `Shift` untuk bebas arah; anak bone yang menempel di ujung ikut bergeser), plus field scrubby **`Bone Length (px)`** + reset `↺` di Inspector. |
| **Viewport 2D** | Mode **Transform** (Move) | Menampilkan **2 axis** (X horizontal merah & Y vertikal hijau + handle tengah untuk geser bebas). Bila **`IK Lock: ON`** (1 bone anak), geser dibatasi panjang tulang induk dan otomatis memutar induknya agar tidak pernah terlepas. |
| **Viewport 2D** | Mode **Scale** (3 Axis) | Menampilkan **3 axis**: **X** (lebar, merah), **Y** (tinggi, hijau), dan **Z (diagonal, biru)** untuk memperbesar/memperkecil `X` dan `Y` secara bersamaan (*uniform scale*). |
| **Viewport 2D** | Mode **Rotation** (Ring) | Menampilkan **lingkaran rotasi** berpusat di titik pivot bone/centroid seleksi lengkap dengan indikator derajat saat diputar langsung di viewport. |
| **Viewport 2D** | **IK / Bone-Length Constraint** | Toggle **`IK Lock`** (default `ON`): menjaga panjang tulang induk tetap terkunci saat sendi digeser pada rig apa pun (termasuk bone custom!), lengkap dengan lingkaran batas jangkauan (*reach radius*) dan auto-keyframe pada rotasi bone induk. |
| **Viewport 2D** | Onion Skinning Dasar | Menampilkan bayangan transparan pose frame sebelum/sesudah agar transisi gerakan mudah dicek. |
| **Animation Player** | Multi-Clip, **Custom Dropdown + Create New**, Durasi Kustom & **Batas Waktu Draggable** | Dropdown bergaya aplikasi untuk berpindah antar animasi (`Wave`, `Walk`, `Idle`, dst.) dilengkapi aksi **`Create New Animation`** di bagian bawah (tersimpan di `localStorage` & otomatis muncul di Export). Total durasi (`Dur`) dapat diedit bebas, dan marker batas akhir (**`End`**) bisa di-drag langsung di ruler detik. |
| **Animation Player** | Tombol **Record (`● REC`)** | Saat `REC` menyala dan playhead berada di detik `t`, setiap kali user menggerakkan/memutar/mengubah scale bone di viewport maupun Inspector, keyframe otomatis dibuat/diperbarui di waktu `t`. |
| **Animation Player** | Manual Keyframe | Tombol tambah keyframe (`◆+`) di Inspector/track atau shortcut `K` untuk menyimpan pose properti terpilih secara manual. |
| **Inspector Compact** | **Scrubby Numbers + Inline Reset (`↺`)** | Input angka kolom ringkas tanpa slider (`Transform [X \| Y]`, `[Rot ° \| Z]`, `Scale [X \| Y \| Z]`, `Bone Length [L]`). Saat nilai berbeda dari default, **ikon reset (`↺`) otomatis muncul** di sebelah field untuk mengembalikan nilainya dengan sekali klik. (*Dropdown Sprite Part & Interpolasi dihilangkan agar Inspector tetap ringkas — attach sprite dilakukan lewat tab **Sprite Parts**.*) |
| **Timeline Editor** | **Multi-Select, Range Highlight, Proportional Stretch, Copy/Paste/Duplicate & Klik Kanan** | Drag di area kosong lane untuk *box select*, `Shift+Klik` tambah/lepas, **`Ctrl+A`** pilih semua. Bila keyframe terpilih berada di **detik berbeda**, muncul **blok highlight berwarna** di ruler & track dari keyframe paling kiri (anchor) hingga paling kanan (jika satu detik yang sama, hanya diamond-nya yang di-highlight). Drag anchor menggeser semua; drag keyframe lain melakukan *proportional time stretch*. Mendukung `Del`, `Ctrl+C/X/V/D`, dan menu klik kanan. |
| **Undo / Redo** | **Riwayat Global Viewport & Timeline** | Shortcut **`Ctrl+Z`** (Undo), **`Ctrl+Y`** / **`Ctrl+Shift+Z`** (Redo), plus tombol Undo/Redo di top bar — mencakup semua aksi di viewport, hierarchy, Inspector, dan timeline. |
| **Export** | **Sprite Sheet Bake** | Render/bake animasi ke **1 file PNG** transparan. Pilihan jumlah frame/FPS, layout (`Horizontal Strip` atau `Grid N×M`), padding antar sel, ukuran frame tetap vs auto-fit, dan live preview hasil bake. |
| **Export** | Metadata JSON Atlas | File `.json` pendamping PNG berisi koordinat tiap frame (`x, y, w, h`), durasi, FPS, dan status loop agar mudah dibaca di Godot/Unity/Phaser/web. |
| **Export (Opsional)** | CSV Keyframe Table | Export tabel keyframe (`.csv` kompatibel Excel/Google Sheets) bila diperlukan analisis data pose. |
| **Penyimpanan** | Save / Load Project | Export/import file proyek lokal (`.json` berisi slices, anchor points, custom bones, animasi, dan gambar PNG) + autosave browser (`IndexedDB`). |

### 3.2 Fase 2 — Pengembangan Lanjutan (Post-MVP)

- **Polygon Lasso Slicer:** Potong bentuk miring/organik yang *bounding box*-nya saling bertumpuk (tidak hanya persegi panjang).
- **2-Bone Inverse Kinematics (IK) Solver:** Geser posisi ujung tangan/kaki langsung, sudut siku & bahu (atau lutut & pinggul) terhitung otomatis bersamaan.
- **Sprite Swap Track:** Mengganti potongan sprite di tengah animasi (mis. ekspresi mata berkedip, mulut bicara, tangan terbuka → mengepal).
- **Mesh Deformation (Polygon Skinning):** Melengkungkan satu gambar fleksibel memakai bobot vertex (*weight painting*) seperti `Polygon2D` + `Skeleton2D` Godot.
- **Preset Export Engine-Specific:** Export langsung ke format `.tres`/`.tscn` Godot atau GIF/WebM untuk preview cepat.

> [!NOTE]
> **Fitur yang Dikeluarkan dari Scope:** `Auto Rig` otomatis dari potongan *sprite parts* dihapus berdasarkan evaluasi uji coba mockup — rigging manual berbasis **`+ Bone` (klik-untuk-chain)** + **drag-and-drop reparenting** + **context menu klik kanan** jauh lebih akurat, fleksibel, dan bisa diandalkan untuk semua bentuk karakter/objek.

---

## 4. Rancangan Tampilan (Layout UI)

Tata letak dibuat familier bagi pengguna **Unity Sprite Editor + Godot** dalam **4 tab mode utama**:

1. **Tab `1. Sprite Editor`:**
   - Canvas gambar transparan penuh dengan tombol **`Auto Slice`**, **`Grid Slice` (`Cols × Rows`)**, **`Manual Select`**, dan **`Upload PNG`**.
   - Panel kanan/samping untuk daftar potongan (*slices*), rename/hapus, serta **widget visual 3×3 crosshair** untuk memilih *Anchor Point* (plus drag langsung `⊕` di gambar).
2. **Tab `2. Setup / Rig`:**
   - Panel Kiri: `Rig Hierarchy` (drag-and-drop reparenting/reorder, dropzone `Jadikan Root`, **menu klik kanan** Copy/Cut/Paste/Duplicate/Delete, `Clear Rig`, `Demo Robot`) dan `Sprite Parts`.
   - Viewport Tengah: **4 tombol gizmo** (`Transform`, `Scale`, `Rotation`, **`+ Bone`**), **middle-click panning**, wheel zoom, klik kanan menu bone, dan toggle `Bones`, `IK Lock`, `Gizmo`.
   - Panel Kanan (Inspector Compact): **Tanpa slider** — menggunakan **kolom angka scrubby** (drag label kiri/kanan atau ketik langsung) dalam susunan kolom hemat ruang: `Transform [X | Y]`, `Scale [X | Y | Z]`, dan `[Rotation ° | Z-Index]`.
3. **Tab `3. Animate`:**
   - Tata letak sama seperti Setup / Rig dengan panel bawah **Animation Player & Timeline** aktif penuh (baris track otomatis menampilkan semua bone custom yang sedang ada).
4. **Tab `4. Export Sprite Sheet`:**
   - Live baking frame animasi ke PNG transparan (`Grid`/`Strip`), pengaturan jumlah frame/padding, serta preview perbandingan **`.json` Atlas** vs **`.csv` Keyframe Table**.

---

## 5. Arsitektur Teknis yang Direkomendasikan (MVP)

Untuk prototipe cepat tanpa setup server/database:

- **Frontend:** React + TypeScript + Vite + Tailwind CSS.
- **State Management:** Zustand (terintegrasi dengan riwayat Undo/Redo berbasis snapshot state).
- **Mesin Render & Baking:** HTML5 **Canvas 2D** — sangat cepat untuk transformasi hierarki 2D (`save() / translate() / rotate() / scale() / restore()`) sekaligus ideal untuk merender frame satu per satu ke *offscreen canvas* saat export PNG sprite sheet.
- **Penyimpanan Lokal:** IndexedDB (autosave) + download/upload file proyek `.bonesprite.json`.

### Skema Data Inti (Ringkas)

```json
{
  "version": "0.1",
  "assets": [
    { "id": "arm_l", "name": "arm_left.png", "width": 64, "height": 120, "dataUrl": "data:image/png;base64,..." }
  ],
  "bones": [
    {
      "id": "torso", "name": "Torso", "parentId": "pelvis",
      "rest": { "x": 0, "y": -50, "rotation": 0, "scaleX": 1, "scaleY": 1 },
      "sprite": { "assetId": "torso_img", "pivotX": 0.5, "pivotY": 0.85, "zIndex": 2 }
    }
  ],
  "animations": [
    {
      "id": "wave", "name": "Wave", "duration": 2.0, "fps": 12, "loop": true,
      "tracks": [
        {
          "boneId": "upper_arm_r", "property": "rotation",
          "keyframes": [
            { "time": 0.0, "value": -20, "easing": "easeInOut" },
            { "time": 0.5, "value": -125, "easing": "easeInOut" }
          ]
        }
      ]
    }
  ]
}
```

---

## 6. Detail Edge Case Penting

> [!IMPORTANT]
> Beberapa hal teknis yang sering terlewat pada tool animasi 2D:
> 1. **Rotasi Terpendek (*Shortest-Arc Interpolation*):** Transisi sudut dari `350°` ke `10°` harus berputar `+20°` melewati `0°`, bukan mutar balik `-340°`.
> 2. **Batas Potong Frame saat Export (*Clip Bounds*):** Ukuran sel sprite sheet sebaiknya dihitung dari *union bounding box* semua frame animasi (atau ukuran tetap yang ditentukan user) agar ujung pedang/tangan tidak terpotong di tengah ayunan.
> 3. **Auto-Key Hanya di Animate Mode:** Memindahkan sendi di `Setup / Rig Mode` mengubah *Rest Pose*, bukan mengotori timeline animasi.
> 4. **Hit-Testing Akurat saat Rotasi:** Pemilihan sprite/bone di viewport harus mengecek koordinat dalam *local space* terbalik (*inverse matrix*) dan menghormati urutan Z-index dari atas ke bawah.

---

## 7. Milestone Pengerjaan (Rencana Bertahap)

1. **M1 — Fondasi & Rigging:** Upload multi-PNG, panel Hierarchy, gizmo Move/Rotate/Pivot di Viewport Canvas 2D, Rest Pose + Z-index.
2. **M2 — Timeline & Keyframe:** Animation Player, `Play/Pause/Scrub`, manual keyframe, tombol **`● REC` (Auto-Keyframe)**, interpolasi `Linear/Step/Ease`.
3. **M3 — Baking & Export:** Preview sprite sheet live, export PNG strip/grid + JSON atlas + opsional CSV keyframe, save/load file proyek.
4. **M4 — Polish Uji Coba:** Undo/Redo, Onion Skinning, keyboard shortcut (`Space` play/pause, `K` insert key, `R` toggle record).

---

## 8. Poin yang Perlu Dikonfirmasi Sebelum Mulai Coding

1. **Target Export:** Yang dimaksud *"spreadsheet"* benar **Sprite Sheet (PNG + JSON)** saja, atau perlu juga **CSV/tabel keyframe**?
2. **Cara Memasukkan Sprite:** Apakah file komponennya sudah dipisah dari software gambar lain (mis. Figma/Photoshop/Aseprite/Krita), atau langsung butuh fitur **potong gambar (slicer)** sejak versi pertama?
3. **Target Engine/Penggunaan:** Apakah hasil export utamanya untuk dipakai lagi di **Godot**, atau game engine lain (Unity/Phaser/web)?
4. **Platform:** Setuju dibangun sebagai **web app lokal** dulu (cepat diuji coba di browser), atau lebih suka aplikasi desktop?
