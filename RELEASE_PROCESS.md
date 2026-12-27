# RELEASE_PROCESS.md — Packaging, Verification & Update Architecture

## 1. Pre-Release Checklist
1. Ensure clean `main` branch (excluding untracked local artifacts) and confirm `package.json` & `apps/desktop/package.json` versions match (`0.1.0`).
2. Regenerate brand assets if any master SVG changed (`rasterize-brand-assets.cjs` + `pack-win-assets.py`).
3. Run workspace verification:
   ```powershell
   pnpm typecheck
   pnpm build
   pnpm test
   ```
4. Run desktop bundle secret scan on `apps/desktop/dist/assets/index-*.js` (zero matches for `GOCSPX-`, `AIzaSy`, `sk-or-v1-`, `sb_secret_`, `K00`, `refresh_token`, `resumableSessionUri`, `SESSION_ENCRYPTION_KEY`, `approvalTokenHash`, `encryptedPayload`, `tokenHash`).
5. Build the **non-portable** NSIS installer:
   ```powershell
   pnpm --filter @autotube/desktop dist:win
   ```
6. Verify output `release/AutoTube-AI-Setup-<version>-x64.exe` exists, has valid PE signature (`MZ`), contains expected metadata/icon, and passes isolated install -> shortcut -> launch -> upgrade -> uninstall verification.

## 2. Update Architecture (Safe Manual Releases via GitHub Releases)
- **Distribution Channel:** GitHub Releases (`publish: null` in `electron-builder.json` — zero automatic background execution of unverified installers).
- **Integrity Verification:** Publish `SHA256SUMS.txt` alongside each `AutoTube-AI-Setup-<version>-x64.exe` release artifact so users verify hashes prior to installing.
- **Zero-Cost Policy:** No paid auto-update hosting or paid signing certificates.
- **Future Signed Builds:** Set `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` in CI secrets only once a legitimate code-signing certificate is obtained; never bypass Windows Defender or SmartScreen.
