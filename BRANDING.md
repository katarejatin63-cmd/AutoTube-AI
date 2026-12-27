# BRANDING.md — AutoTube AI Original Brand Identity

## 1. Identity
- **Product Name:** `AUTOTUBE AI`
- **Tagline:** `Autonomous YouTube Intelligence & Video Production`
- **Originality Statement:** 100% original geometric vector artwork inspired by autonomous intelligence loops, neural nodes, and cinematic diamond aperture framing. Does **not** copy YouTube's logo, third-party marks, anime, or copyrighted media.

## 2. Color Palette
| Token | Hex | Usage |
|---|---|---|
| Deep Navy | `#0f172a` | Primary squircle container / backgrounds |
| Graphite / Root | `#090b10` / `#111827` | Desktop window base, sidebar, contrast surfaces |
| Electric Blue | `#3b82f6` / `#60a5fa` | Primary accents, active states, neural circuit arcs |
| Restrained Violet | `#8b5cf6` / `#7c3aed` | Secondary gradient depth, intelligence accents |
| Light Core | `#e0f2fe` / `#f1f5f9` | Aperture highlight & dark-surface typography |

## 3. Master & Generated Assets (`apps/desktop/assets/branding/`)
| Asset | Format / Size | Purpose |
|---|---|---|
| `logo.svg` | Editable SVG (`512×512`) | Primary vector master & React UI icon |
| `logo-dark.svg` | Editable SVG (`640×160`) | Horizontal dark-surface lockup |
| `logo-light.svg` | Editable SVG (`640×160`) | Horizontal light-surface lockup |
| `splash.svg` / `splash.png` | `640×360` | Application startup splash artwork |
| `logo.png` | RGBA PNG (`512×512`) | High-res raster icon |
| `icon.ico` | Multi-res Windows ICO (7 frames: `16, 24, 32, 48, 64, 128, 256` RGBA) | `AutoTubeAI.exe`, taskbar, Start Menu, Desktop shortcut, installer & uninstaller |
| `installer-header.svg` / `installerHeader.bmp` | 24-bit BMP (`150×57`) | NSIS setup wizard header banner |
| `installer-sidebar.svg` / `installerSidebar.bmp` | 24-bit BMP (`164×314`) | NSIS welcome & completion sidebar |

## 4. Regeneration Pipeline
```powershell
pnpm --filter @autotube/desktop exec electron scripts/rasterize-brand-assets.cjs
python apps\desktop\scripts\pack-win-assets.py
```
