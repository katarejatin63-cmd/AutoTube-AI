import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, net, safeStorage, screen, shell } from 'electron';
import {
  classifyNetworkError,
  evaluateHealthPayload,
  validateCloudApiUrl,
  type CloudHealthDiagnostics,
  type StructuredApiErrorCode
} from './cloudConfig';

interface PersistedDesktopState {
  apiBaseUrl: string;
  encryptedToken?: string;
  plainTokenFallback?: string;
  onboardingCompleted?: boolean;
  lastVerifiedAt?: string | null;
  lastApiVersion?: string | null;
}

interface PersistedWindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized?: boolean;
}

const APP_ID = 'com.autotubeai.desktop';
const API_REQUEST_TIMEOUT_MS = 15_000;
const HEALTH_CHECK_TIMEOUT_MS = 10_000;

app.setAppUserModelId(APP_ID);

/**
 * Packaged production builds NEVER allow localhost or insecure HTTP.
 * Localhost HTTP is permitted only when running an explicit unpackaged dev build.
 */
function allowInsecureLocalhost(): boolean {
  return !app.isPackaged && (process.env.NODE_ENV === 'development' || process.env.AUTOTUBE_DEV_LOCALHOST === '1');
}

function getStateFilePath(): string {
  return path.join(app.getPath('userData'), 'desktop-state.json');
}

function getWindowStatePath(): string {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function resolveInitialEndpoint(savedUrl: string | undefined): string {
  const allowLocal = allowInsecureLocalhost();
  // 1. Explicitly saved user configuration (re-validated against current production policy!)
  if (typeof savedUrl === 'string' && savedUrl.trim().length > 0) {
    const check = validateCloudApiUrl(savedUrl, { allowInsecureLocalhost: allowLocal });
    if (check.valid && check.normalizedUrl) {
      return check.normalizedUrl;
    }
    // Never silently use an invalid or stale localhost endpoint in packaged production
    return '';
  }
  // 2. Authorized deployment-provided runtime env var
  const envUrl = process.env.AUTOTUBE_API_URL;
  if (typeof envUrl === 'string' && envUrl.trim().length > 0) {
    const check = validateCloudApiUrl(envUrl, { allowInsecureLocalhost: allowLocal });
    if (check.valid && check.normalizedUrl) {
      return check.normalizedUrl;
    }
  }
  // 3. Blank / unconfigured state — NEVER fall back to 127.0.0.1:4000 in production
  return '';
}

function readDesktopState(): PersistedDesktopState {
  try {
    const raw = fs.readFileSync(getStateFilePath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedDesktopState>;
    const resolvedUrl = resolveInitialEndpoint(parsed.apiBaseUrl);
    return {
      apiBaseUrl: resolvedUrl,
      encryptedToken: resolvedUrl ? parsed.encryptedToken : undefined,
      plainTokenFallback: resolvedUrl ? parsed.plainTokenFallback : undefined,
      onboardingCompleted: Boolean(parsed.onboardingCompleted),
      lastVerifiedAt: typeof parsed.lastVerifiedAt === 'string' ? parsed.lastVerifiedAt : null,
      lastApiVersion: typeof parsed.lastApiVersion === 'string' ? parsed.lastApiVersion : null
    };
  } catch {
    return {
      apiBaseUrl: resolveInitialEndpoint(undefined),
      onboardingCompleted: false,
      lastVerifiedAt: null,
      lastApiVersion: null
    };
  }
}

function writeDesktopState(state: PersistedDesktopState): void {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(getStateFilePath(), JSON.stringify(state, null, 2), 'utf8');
}

function readWindowState(): PersistedWindowState {
  try {
    const parsed = JSON.parse(fs.readFileSync(getWindowStatePath(), 'utf8')) as Partial<PersistedWindowState>;
    const width = typeof parsed.width === 'number' && parsed.width >= 1024 ? Math.round(parsed.width) : 1320;
    const height = typeof parsed.height === 'number' && parsed.height >= 680 ? Math.round(parsed.height) : 860;
    const state: PersistedWindowState = { width, height, isMaximized: Boolean(parsed.isMaximized) };
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      const visible = screen.getAllDisplays().some((d) => {
        const b = d.workArea;
        return parsed.x! >= b.x - 100 && parsed.x! < b.x + b.width - 100 && parsed.y! >= b.y - 40 && parsed.y! < b.y + b.height - 60;
      });
      if (visible) {
        state.x = Math.round(parsed.x);
        state.y = Math.round(parsed.y);
      }
    }
    return state;
  } catch {
    return { width: 1320, height: 860 };
  }
}

function saveWindowState(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(
      getWindowStatePath(),
      JSON.stringify(
        { width: bounds.width, height: bounds.height, x: bounds.x, y: bounds.y, isMaximized },
        null,
        2
      ),
      'utf8'
    );
  } catch {
    // Non-fatal on shutdown
  }
}

function readStoredToken(): string | null {
  const state = readDesktopState();
  if (!state.apiBaseUrl) return null;
  if (state.encryptedToken && safeStorage.isEncryptionAvailable()) {
    try {
      return safeStorage.decryptString(Buffer.from(state.encryptedToken, 'base64'));
    } catch {
      return null;
    }
  }
  return state.plainTokenFallback ?? null;
}

function saveStoredToken(token: string | null): void {
  const state = readDesktopState();
  delete state.encryptedToken;
  delete state.plainTokenFallback;
  if (token && state.apiBaseUrl) {
    if (safeStorage.isEncryptionAvailable()) {
      state.encryptedToken = safeStorage.encryptString(token).toString('base64');
    } else {
      state.plainTokenFallback = token;
    }
  }
  writeDesktopState(state);
}

function resolveBrandAssetPath(filename: string): string {
  const candidate = path.join(__dirname, '../assets/branding', filename);
  return fs.existsSync(candidate) ? candidate : path.join(__dirname, '../../assets/branding', filename);
}

function createSplashWindow(): BrowserWindow | null {
  if (process.env.AUTOTUBE_ELECTRON_SMOKE === '1') return null;
  const splashPng = resolveBrandAssetPath('splash.png');
  const win = new BrowserWindow({
    width: 640,
    height: 360,
    frame: false,
    resizable: false,
    transparent: false,
    alwaysOnTop: true,
    backgroundColor: '#060912',
    title: 'AutoTube AI',
    icon: resolveBrandAssetPath(process.platform === 'win32' ? 'icon.ico' : 'logo.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  const imgTag = fs.existsSync(splashPng)
    ? `<img src="file:///${splashPng.replace(/\\/g, '/')}" style="width:640px;height:360px;display:block;" alt="AutoTube AI" />`
    : `<div style="color:#eef2ff;font-family:Segoe UI,sans-serif;text-align:center;padding-top:150px;font-size:24px;font-weight:700;">AUTOTUBE AI</div>`;
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><body style="margin:0;overflow:hidden;background:#060912;">${imgTag}</body></html>`)}`);
  return win;
}

function mapHttpErrorCode(status: number): StructuredApiErrorCode {
  if (status === 401) return 'API_UNAUTHORIZED';
  if (status === 403) return 'API_FORBIDDEN';
  if (status >= 500) return 'API_SERVER_ERROR';
  return 'API_UNAVAILABLE';
}

async function performHealthCheck(rawUrl: string): Promise<CloudHealthDiagnostics> {
  const checkedAt = new Date().toISOString();
  const validation = validateCloudApiUrl(rawUrl, { allowInsecureLocalhost: allowInsecureLocalhost() });
  if (!validation.valid || !validation.normalizedUrl) {
    return {
      reachable: false,
      healthy: false,
      cloudApiState: validation.code === 'API_NOT_CONFIGURED' ? 'NOT_CONFIGURED' : 'UNAVAILABLE',
      databaseState: 'UNKNOWN',
      databaseDriver: null,
      workerState: 'UNKNOWN',
      schedulerState: 'UNKNOWN',
      apiVersion: null,
      service: null,
      checkedAt,
      correlationId: null,
      errorCode: validation.code ?? 'INVALID_CLOUD_URL',
      errorMessage: validation.reason ?? 'Invalid Cloud API URL.'
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);
  try {
    const response = await net.fetch(`${validation.normalizedUrl}/api/health`, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    const correlationId = response.headers.get('x-correlation-id');
    if (response.status >= 300 && response.status < 400) {
      return {
        reachable: true,
        healthy: false,
        cloudApiState: 'UNAVAILABLE',
        databaseState: 'UNKNOWN',
        databaseDriver: null,
        workerState: 'UNKNOWN',
        schedulerState: 'UNKNOWN',
        apiVersion: null,
        service: null,
        checkedAt,
        correlationId,
        errorCode: 'INVALID_CLOUD_URL',
        errorMessage: 'Cloud API redirected the health check unexpectedly. Enter the final direct HTTPS API URL.'
      };
    }
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return evaluateHealthPayload(parsed, response.status, correlationId, checkedAt);
  } catch (err) {
    const classified = classifyNetworkError(err);
    return {
      reachable: false,
      healthy: false,
      cloudApiState: 'UNAVAILABLE',
      databaseState: 'UNKNOWN',
      databaseDriver: null,
      workerState: 'UNKNOWN',
      schedulerState: 'UNKNOWN',
      apiVersion: null,
      service: null,
      checkedAt,
      correlationId: null,
      errorCode: classified.code,
      errorMessage: classified.message
    };
  } finally {
    clearTimeout(timer);
  }
}

let mainWindow: BrowserWindow | null = null;

function createMainWindow(): BrowserWindow {
  const isSmoke = process.env.AUTOTUBE_ELECTRON_SMOKE === '1';
  const winState = readWindowState();
  const iconPath = resolveBrandAssetPath(process.platform === 'win32' ? 'icon.ico' : 'logo.png');

  const win = new BrowserWindow({
    width: winState.width,
    height: winState.height,
    x: winState.x,
    y: winState.y,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#090b10',
    title: 'AutoTube AI — Autonomous YouTube Intelligence & Video Production',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (winState.isMaximized && !isSmoke) {
    win.maximize();
  }

  win.on('close', () => saveWindowState(win));

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env.AUTOTUBE_DEV_SERVER_URL;
    const isAllowedDev = devUrl && targetUrl.startsWith(devUrl);
    const isLocalFile = targetUrl.startsWith('file://');
    if (!isAllowedDev && !isLocalFile) {
      event.preventDefault();
    }
  });

  if (process.env.AUTOTUBE_DEV_SERVER_URL) {
    void win.loadURL(process.env.AUTOTUBE_DEV_SERVER_URL);
  } else {
    void win.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  return win;
}

const isSmokeMode = process.env.AUTOTUBE_ELECTRON_SMOKE === '1';
const gotLock = isSmokeMode ? true : app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    ipcMain.handle('desktop:get-config', () => {
      const state = readDesktopState();
      return {
        apiBaseUrl: state.apiBaseUrl,
        configured: Boolean(state.apiBaseUrl),
        allowInsecureLocalhost: allowInsecureLocalhost(),
        hasToken: Boolean(readStoredToken()),
        keyringAvailable: safeStorage.isEncryptionAvailable(),
        onboardingCompleted: Boolean(state.onboardingCompleted),
        lastVerifiedAt: state.lastVerifiedAt ?? null,
        lastApiVersion: state.lastApiVersion ?? null
      };
    });

    ipcMain.handle('desktop:complete-onboarding', () => {
      const state = readDesktopState();
      state.onboardingCompleted = true;
      writeDesktopState(state);
      return { ok: true };
    });

    ipcMain.handle('desktop:save-api-url', (_event, rawUrl: string) => {
      const validation = validateCloudApiUrl(rawUrl, { allowInsecureLocalhost: allowInsecureLocalhost() });
      if (!validation.valid || !validation.normalizedUrl) {
        return {
          ok: false,
          apiBaseUrl: '',
          hostnameChanged: false,
          tokenCleared: false,
          errorCode: validation.code ?? 'INVALID_CLOUD_URL',
          errorMessage: validation.reason ?? 'Invalid Cloud API URL.'
        };
      }
      const prev = readDesktopState();
      const prevHost = prev.apiBaseUrl ? new URL(prev.apiBaseUrl).hostname.toLowerCase() : null;
      const hostnameChanged = Boolean(prevHost && prevHost !== validation.hostname);
      const next: PersistedDesktopState = {
        ...prev,
        apiBaseUrl: validation.normalizedUrl,
        lastVerifiedAt: hostnameChanged ? null : prev.lastVerifiedAt ?? null,
        lastApiVersion: hostnameChanged ? null : prev.lastApiVersion ?? null
      };
      let tokenCleared = false;
      if (hostnameChanged) {
        delete next.encryptedToken;
        delete next.plainTokenFallback;
        tokenCleared = true;
      }
      writeDesktopState(next);
      return {
        ok: true,
        apiBaseUrl: validation.normalizedUrl,
        hostnameChanged,
        tokenCleared
      };
    });

    ipcMain.handle('desktop:verify-health', async (_event, candidateUrl?: string) => {
      const state = readDesktopState();
      const target = typeof candidateUrl === 'string' && candidateUrl.trim().length > 0 ? candidateUrl : state.apiBaseUrl;
      const diagnostics = await performHealthCheck(target);
      if (diagnostics.healthy && state.apiBaseUrl) {
        const targetVal = validateCloudApiUrl(target, { allowInsecureLocalhost: allowInsecureLocalhost() });
        if (targetVal.valid && targetVal.normalizedUrl === state.apiBaseUrl) {
          state.lastVerifiedAt = diagnostics.checkedAt;
          state.lastApiVersion = diagnostics.apiVersion;
          writeDesktopState(state);
        }
      }
      return diagnostics;
    });

    ipcMain.handle('desktop:get-token', () => readStoredToken());

    ipcMain.handle('desktop:set-token', (_event, token: string | null) => {
      saveStoredToken(token);
      return { ok: true };
    });

    ipcMain.handle('desktop:get-runtime-info', () => ({
      platform: process.platform,
      arch: process.arch,
      electronVersion: process.versions.electron,
      chromeVersion: process.versions.chrome,
      appVersion: app.getVersion(),
      appId: APP_ID,
      packaged: String(app.isPackaged),
      signingStatus: 'unsigned',
      userDataPath: app.getPath('userData'),
      exePath: app.getPath('exe'),
      allowInsecureLocalhost: String(allowInsecureLocalhost())
    }));

    ipcMain.handle('desktop:open-external-oauth', async (_event, rawUrl: string) => {
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'https:' || parsed.hostname !== 'accounts.google.com') {
          return { ok: false, errorMessage: 'Only official https://accounts.google.com OAuth URLs may be opened externally.' };
        }
        await shell.openExternal(parsed.toString());
        return { ok: true };
      } catch {
        return { ok: false, errorMessage: 'Invalid OAuth URL.' };
      }
    });

    ipcMain.handle('desktop:open-policy-url', async (_event, rawUrl: string) => {
      const allowedHosts = new Set([
        'console.cloud.google.com',
        'developers.google.com',
        'www.youtube.com',
        'policies.google.com',
        'aistudio.google.com',
        'ai.google.dev',
        'openrouter.ai',
        'ffmpeg.org',
        'www.w3.org',
        'www.rssboard.org',
        'github.com',
        'docs.github.com',
        'supabase.com',
        'www.backblaze.com',
        'secure.backblaze.com',
        'neon.com',
        'render.com',
        'developers.cloudflare.com'
      ]);
      try {
        const parsed = new URL(rawUrl);
        if (
          parsed.protocol !== 'https:' ||
          parsed.username ||
          parsed.password ||
          !allowedHosts.has(parsed.hostname.toLowerCase())
        ) {
          return { ok: false, errorMessage: 'Only allowlisted official HTTPS provider URLs may be opened.' };
        }
        await shell.openExternal(parsed.toString());
        return { ok: true };
      } catch {
        return { ok: false, errorMessage: 'Invalid documentation URL.' };
      }
    });

    ipcMain.handle(
      'desktop:api-request',
      async (
        _event,
        args: {
          method: string;
          path: string;
          body?: unknown;
          includeAuth?: boolean;
          headers?: Record<string, string>;
        }
      ) => {
        const state = readDesktopState();
        const validation = validateCloudApiUrl(state.apiBaseUrl, {
          allowInsecureLocalhost: allowInsecureLocalhost()
        });
        if (!validation.valid || !validation.normalizedUrl) {
          return {
            ok: false,
            status: 0,
            errorCode: validation.code ?? 'API_NOT_CONFIGURED',
            errorMessage: validation.reason ?? 'CLOUD API NOT CONFIGURED.',
            correlationId: null,
            data: { error: validation.code ?? 'API_NOT_CONFIGURED', message: validation.reason ?? 'CLOUD API NOT CONFIGURED.' }
          };
        }

        const safePath = typeof args.path === 'string' && args.path.startsWith('/') ? args.path : `/${String(args.path ?? '')}`;
        const targetUrl = `${validation.normalizedUrl}${safePath}`;
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          ...(args.headers ?? {})
        };
        if (args.includeAuth !== false) {
          const token = readStoredToken();
          if (token) {
            headers.Authorization = `Bearer ${token}`;
          }
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS);
        try {
          const response = await net.fetch(targetUrl, {
            method: args.method,
            headers,
            redirect: 'manual',
            signal: controller.signal,
            body: args.body !== undefined ? JSON.stringify(args.body) : undefined
          });
          const correlationId = response.headers.get('x-correlation-id');
          if (response.status >= 300 && response.status < 400) {
            return {
              ok: false,
              status: response.status,
              errorCode: 'INVALID_CLOUD_URL',
              errorMessage: 'API returned an unexpected redirect; credentials will not be forwarded.',
              correlationId,
              data: { error: 'INVALID_CLOUD_URL', message: 'API returned an unexpected redirect.' }
            };
          }

          const text = await response.text();
          let data: unknown = null;
          try {
            data = text ? JSON.parse(text) : null;
          } catch {
            if (!response.ok) {
              return {
                ok: false,
                status: response.status,
                errorCode: mapHttpErrorCode(response.status),
                errorMessage: `Cloud API returned HTTP ${response.status}.`,
                correlationId,
                data: { error: mapHttpErrorCode(response.status), message: `HTTP ${response.status}` }
              };
            }
            return {
              ok: false,
              status: response.status,
              errorCode: 'API_INVALID_RESPONSE',
              errorMessage: 'Cloud API returned an invalid non-JSON response.',
              correlationId,
              data: { error: 'API_INVALID_RESPONSE', message: 'Non-JSON response' }
            };
          }

          return {
            ok: response.ok,
            status: response.status,
            errorCode: response.ok ? null : mapHttpErrorCode(response.status),
            correlationId,
            data
          };
        } catch (err) {
          const classified = classifyNetworkError(err);
          return {
            ok: false,
            status: 0,
            errorCode: classified.code,
            errorMessage: classified.message,
            correlationId: null,
            data: { error: classified.code, message: classified.message }
          };
        } finally {
          clearTimeout(timer);
        }
      }
    );

    ipcMain.handle(
      'desktop:api-request-binary',
      async (_event, args: { path: string }) => {
        if (!args.path.startsWith('/api/v1/media/assets/') || !args.path.endsWith('/content')) {
          return { ok: false, status: 403, errorCode: 'API_FORBIDDEN', errorMessage: 'Binary fetch restricted strictly to media asset content endpoints.', contentType: '', base64: '' };
        }
        const state = readDesktopState();
        const validation = validateCloudApiUrl(state.apiBaseUrl, { allowInsecureLocalhost: allowInsecureLocalhost() });
        if (!validation.valid || !validation.normalizedUrl) {
          return { ok: false, status: 0, errorCode: validation.code ?? 'API_NOT_CONFIGURED', errorMessage: validation.reason ?? 'CLOUD API NOT CONFIGURED.', contentType: '', base64: '' };
        }
        const headers: Record<string, string> = {};
        const token = readStoredToken();
        if (token) headers.Authorization = `Bearer ${token}`;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS);
        try {
          const response = await net.fetch(`${validation.normalizedUrl}${args.path}`, {
            method: 'GET',
            headers,
            redirect: 'manual',
            signal: controller.signal
          });
          const arrayBuf = await response.arrayBuffer();
          if (arrayBuf.byteLength > 25 * 1024 * 1024) {
            return { ok: false, status: 413, errorCode: 'API_INVALID_RESPONSE', errorMessage: 'Preview asset exceeds 25 MB desktop safety limit.', contentType: '', base64: '' };
          }
          return {
            ok: response.ok,
            status: response.status,
            contentType: response.headers.get('content-type') ?? 'application/octet-stream',
            base64: Buffer.from(arrayBuf).toString('base64')
          };
        } catch (err) {
          const classified = classifyNetworkError(err);
          return { ok: false, status: 0, errorCode: classified.code, errorMessage: classified.message, contentType: '', base64: '' };
        } finally {
          clearTimeout(timer);
        }
      }
    );

    const splash = createSplashWindow();
    mainWindow = createMainWindow();

    mainWindow.once('ready-to-show', () => {
      if (isSmokeMode) return;
      setTimeout(() => {
        if (splash && !splash.isDestroyed()) splash.close();
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
      }, 450);
    });

    if (isSmokeMode) {
      mainWindow.webContents.once('did-finish-load', async () => {
        try {
          const result = await mainWindow!.webContents.executeJavaScript(
            `(async () => {
              const title = document.title;
              const rootText = document.getElementById('root')?.innerText?.slice(0, 400) ?? '';
              const hasBridge = Boolean(window.autotubeDesktop);
              const cfg = hasBridge ? await window.autotubeDesktop.getConfig() : null;
              const healthDiag = hasBridge ? await window.autotubeDesktop.verifyHealth() : null;
              const rejectLocal = hasBridge ? await window.autotubeDesktop.saveApiUrl('http://127.0.0.1:4000') : null;
              const rejectMeta = hasBridge ? await window.autotubeDesktop.saveApiUrl('https://169.254.169.254') : null;
              const rejectHttp = hasBridge ? await window.autotubeDesktop.saveApiUrl('http://api.example.com') : null;
              const runtime = hasBridge ? await window.autotubeDesktop.getRuntimeInfo() : null;
              return { title, hasBridge, rootText, cfg, healthDiag, rejectLocal, rejectMeta, rejectHttp, runtime };
            })()`
          );
          process.stdout.write(`ELECTRON_SMOKE_RESULT:${JSON.stringify(result)}\n`);
          app.exit(result.hasBridge && result.rootText.length > 0 ? 0 : 1);
        } catch (err) {
          process.stderr.write(`ELECTRON_SMOKE_ERROR:${err instanceof Error ? err.message : String(err)}\n`);
          app.exit(1);
        }
      });
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
