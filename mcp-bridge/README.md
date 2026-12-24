# BoneSprite 2D — MCP Bridge (Lokal + Cloudflare Tunnel)

Jembatan ringan berbasis **Node.js + WebSocket** agar AI agent (Antigravity, Claude Desktop, Cursor, dll.) bisa mengontrol **BoneSprite 2D** secara live — mirip pengalaman **Godot MCP** (baca rig, pasang keyframe, jalankan full-chain IK, dan lihat preview frame PNG langsung).

## 1. Install Sekali Saja

Dari folder project:

```bash
cd mcp-bridge
npm install
```

*(Kalau pakai Windows dan ingin pakai mode Cloudflare Tunnel, install `cloudflared` sekali saja:)*

```powershell
winget install --id Cloudflare.cloudflared
```

## 2. Daftarkan ke AI Client (Sekali Saja)

Salin config dari [`mcp-config.example.json`](./mcp-config.example.json) ke pengaturan MCP AI client kamu, lalu ganti path-nya sesuai lokasi folder di laptopmu:

```json
{
  "mcpServers": {
    "bonesprite-2d": {
      "command": "node",
      "args": [
        "C:/PATH/TO/bonesprite-2d/mcp-bridge/index.mjs"
      ],
      "env": {
        "BONESPRITE_PORT": "8787"
      }
    }
  }
}
```

## 3A. Pemakaian Normal (Web Lokal — Tanpa Cloudflare)

1. Jalankan web BoneSprite 2D (`npm run dev` atau versi lokal) lalu buka di browser.
2. Buka AI client kamu (MCP bridge `ws://127.0.0.1:8787/ws` otomatis menyala oleh `index.mjs`).
3. Di toolbar bawah `AnimationPlayer`, klik tombol **MCP** → klik **Connect** (opsional centang **Auto-connect** supaya langsung nyambung otomatis lain kali).
4. Indikator berubah hijau (**CONNECTED**). Sekarang tinggal suruh AI misalnya:
   - *"Lihat rig sekarang lalu bikin animasi lompat 1.0 detik dan cek strip preview-nya."*

## 3B. Pemakaian via Cloudflare Tunnel (Kalau Web BoneSprite Dibuka via HTTPS / Online)

Browser memblokir `ws://` dari halaman `https://` (Mixed Content). Gunakan Cloudflare Quick Tunnel gratis (tanpa perlu akun Cloudflare):

1. **Double-click** [`start-cloudflare.bat`](./start-cloudflare.bat) di Windows *(atau jalankan `npm run mcp:cf` / `./mcp-bridge/start-cloudflare.sh`)*.
2. Tunggu beberapa detik sampai muncul URL seperti:
   ```text
   wss://contoh-acak.trycloudflare.com/ws?token=xxxxxxxxxxxxxxxxxxxxxxxx
   ```
3. Salin URL tersebut, lalu buka web BoneSprite 2D → tombol **MCP** → tempel ke kolom **WebSocket URL** → klik **Connect**.
4. Biarkan jendela terminal Cloudflare tetap terbuka selama kamu menganimasikan bersama AI.

## Keamanan

- Endpoint internal `/rpc` (untuk komunikasi AI ↔ bridge) **selalu terkunci ke `127.0.0.1`** dan otomatis menolak (`403`) request yang mengandung header `Cf-Connecting-Ip`, `Cf-Ray`, `X-Forwarded-For`, atau `Origin`.
- Mode Cloudflare Tunnel (`start-cloudflare.mjs`) otomatis membuat **token acak sekali pakai** (`?token=...`) sehingga tab luar yang tidak tahu token akan ditolak (`401`).

## Daftar Tool MCP (38 Tool)

### Navigasi & Slicing (Sprite Editor)
| Tool | Fungsi |
| --- | --- |
| `set_editor_mode` | Pindah tab (`slicer`, `rig`, `animate`, `export`) |
| `get_sprite_sheet` | Baca ukuran sprite sheet & semua slice (id, name, bounds, pivot, transform, attachedBones) |
| `capture_sprite_editor` | Render sprite sheet + grid koordinat piksel + kotak slice + crosshair pivot sebagai gambar PNG untuk inspeksi visual AI |
| `auto_slice` | Jalankan Auto Slice (deteksi komponen alpha transparan) |
| `grid_slice` | Slice grid seragam (`cols × rows`) |
| `add_slice` | Tambah 1 slice manual beserta nama & anchor pivot (`0..1`) |
| `set_slices` | Batch buat/ganti banyak slice sekaligus |
| `update_slice` | Rename, ubah bounds, atur anchor pivot, ubah/reset transform slice |
| `delete_slice` | Hapus slice berdasarkan ID/nama |
| `clear_slices` | Kosongkan semua slice |

### Rigging Langsung dari Sprite
| Tool | Fungsi |
| --- | --- |
| `build_rig_from_slices` | Bangun/ganti seluruh hierarki bone langsung dari slice Sprite Editor dalam 1 panggilan atomik (Undo-able) |
| `attach_sprite_to_bone` | Pasang slice ke bone (opsional auto-rename bone mengikuti nama slice) |
| `create_bone` | Buat 1 bone baru (bisa langsung pasang slice + infer `length`/`tipAngle`) |
| `update_bone` | Ubah nama, posisi, rotasi, scale, panjang, `tipAngle`, z-order, atau visibilitas bone |
| `reparent_bone` | Pindah parent bone (atau ke Root) sambil mempertahankan posisi world |
| `delete_bone` | Hapus bone beserta subtree-nya |
| `clear_rig` / `load_demo_rig` | Kosongkan rig / pulihkan Demo Robot |

### VFX (Trail, Particles, Ring, Blend & Sprite Swap)
| Tool | Fungsi |
| --- | --- |
| `list_vfx_presets` | Daftar preset VFX (`slash_arc`, `impact_burst`, `dust_puff`, `shockwave`, `energy_aura`, `sparks`) |
| `add_vfx_preset` | Pasang preset VFX langsung ke bone (atau spawn child emitter bone) |
| `update_bone_vfx` | Atur `opacity`, `tint`, `tintStrength`, `blendMode` (`normal`/`additive`/`screen`), serta config `trail`/`particles`/`ring` |

### Animasi, IK, & Preview
| Tool | Fungsi |
| --- | --- |
| `get_status` | Cek status koneksi, mode, animasi aktif, playhead, jumlah bone |
| `get_rig` | Baca hierarki lengkap bone, sprite terpasang, rest pose, rotasi, panjang, koordinat world & tip |
| `list_animations` | Daftar semua klip animasi & jumlah keyframe |
| `get_animation` | Baca semua track keyframe (`tracks`, `posTracks`, `scaleTracks`, `lenTracks`, `zTracks`, `alphaTracks`, `tintTracks`, `spriteTracks`) |
| `create_animation` | Buat klip animasi baru & aktifkan |
| `delete_animation` | Hapus klip animasi kustom |
| `set_animation_timing` | Atur `duration` & batas playback `playEnd` |
| `set_keyframes` | Batch tambah/update keyframe termasuk `alpha`, `tint`, dan `sprite` swap (Undo & `localStorage`) |
| `delete_keyframes` | Hapus keyframe berdasarkan bone / track / timestamp |
| `set_pose_at_time` | Geser playhead ke detik `t` & kembalikan koordinat world |
| `apply_ik_target` | Gerakkan bone memakai coupled full-chain FABRIK + opsional rekam keyframe |
| `capture_frame` | Render 1 frame atau **contact strip** beberapa frame sebagai gambar PNG untuk inspeksi visual AI |
| `play_preview` | `play` / `pause` / `stop` langsung di browser |
| `undo` / `redo` | Undo / Redo di editor |
| `export_animation_json` | Export klip animasi ke JSON |
| `import_animation_json` | Import klip animasi dari JSON |
