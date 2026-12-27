import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, net, safeStorage, screen, shell } from 'electron';

interface PersistedDesktopState {
  apiBaseUrl: string;
  encryptedToken?: string;
  plainTokenFallback?: string;
  onboardingCompleted?: boolean;
}

interface PersistedWindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized?: boolean;
}

const DEFAULT_API_BASE_URL = process.env.AUTOTUBE_API_URL ?? 'http://127.0.0.1:4000';
const APP_ID = 'com.autotubeai.desktop';

app.setAppUserModelId(APP_ID);

function getStateFilePath(): string {
  return path.join(app.getPath('userData'), 'desktop-state.json');
}

function getWindowStatePath(): string {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function readDesktopState(): PersistedDesktopState {
  try {
    const raw = fs.readFileSync(getStateFilePath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedDesktopState>;
    return {
      apiBaseUrl: typeof parsed.apiBaseUrl === 'string' && parsed.apiBaseUrl ? parsed.apiBaseUrl : DEFAULT_API_BASE_URL,
      encryptedToken: parsed.encryptedToken,
      plainTokenFallback: parsed.plainTokenFallback,
      onboardingCompleted: Boolean(parsed.onboardingCompleted)
    };
  } catch {
    return { apiBaseUrl: DEFAULT_API_BASE_URL, onboardingCompleted: false };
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
        {
          width: bounds.width,
          height: bounds.height,
          x: bounds.x,
          y: bounds.y,
          isMaximized
        },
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

  if (token) {
    if (safeStorage.isEncryptionAvailable()) {
      state.encryptedToken = safeStorage.encryptString(token).toString('base64');
    } else {
      state.plainTokenFallback = token;
    }
  }
  writeDesktopState(state);
}

function validateApiUrl(urlStr: string): string {
  const parsed = new URL(urlStr.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('API URL must use http or https protocol');
  }
  return parsed.toString().replace(/\/$/, '');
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
    title: 'AutoTube AI — Control Centre',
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
        hasToken: Boolean(readStoredToken()),
        keyringAvailable: safeStorage.isEncryptionAvailable(),
        onboardingCompleted: Boolean(state.onboardingCompleted)
      };
    });

    ipcMain.handle('desktop:complete-onboarding', () => {
      const state = readDesktopState();
      state.onboardingCompleted = true;
      writeDesktopState(state);
      return { ok: true };
    });

    ipcMain.handle('desktop:save-api-url', (_event, rawUrl: string) => {
      const validated = validateApiUrl(rawUrl);
      const state = readDesktopState();
      state.apiBaseUrl = validated;
      writeDesktopState(state);
      return { apiBaseUrl: validated };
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
      exePath: app.getPath('exe')
    }));

    ipcMain.handle('desktop:open-external-oauth', async (_event, rawUrl: string) => {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' || parsed.hostname !== 'accounts.google.com') {
        throw new Error('Only official https://accounts.google.com OAuth URLs may be opened externally');
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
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
      const parsed = new URL(rawUrl);
      if (
        parsed.protocol !== 'https:' ||
        parsed.username ||
        parsed.password ||
        !allowedHosts.has(parsed.hostname.toLowerCase())
      ) {
        throw new Error('Only allowlisted official HTTPS provider documentation or policy URLs may be opened');
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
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
        const base = validateApiUrl(state.apiBaseUrl);
        const targetUrl = `${base}${args.path.startsWith('/') ? args.path : `/${args.path}`}`;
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

        const response = await net.fetch(targetUrl, {
          method: args.method,
          headers,
          body: args.body !== undefined ? JSON.stringify(args.body) : undefined
        });

        const text = await response.text();
        let data: unknown = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = { raw: text };
        }

        return {
          ok: response.ok,
          status: response.status,
          data
        };
      }
    );

    ipcMain.handle(
      'desktop:api-request-binary',
      async (_event, args: { path: string }) => {
        if (!args.path.startsWith('/api/v1/media/assets/') || !args.path.endsWith('/content')) {
          throw new Error('Binary fetch restricted strictly to authenticated media asset content endpoints');
        }
        const state = readDesktopState();
        const base = validateApiUrl(state.apiBaseUrl);
        const targetUrl = `${base}${args.path}`;
        const headers: Record<string, string> = {};
        const token = readStoredToken();
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
        const response = await net.fetch(targetUrl, { method: 'GET', headers });
        const arrayBuf = await response.arrayBuffer();
        if (arrayBuf.byteLength > 25 * 1024 * 1024) {
          throw new Error('Preview asset exceeds 25 MB desktop safety limit');
        }
        return {
          ok: response.ok,
          status: response.status,
          contentType: response.headers.get('content-type') ?? 'application/octet-stream',
          base64: Buffer.from(arrayBuf).toString('base64')
        };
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
              const rootText = document.getElementById('root')?.innerText?.slice(0, 200) ?? '';
              const hasBridge = Boolean(window.autotubeDesktop);
              const health = hasBridge ? await window.autotubeDesktop.apiRequest({ method: 'GET', path: '/api/health', includeAuth: false }) : null;
              const runtime = hasBridge ? await window.autotubeDesktop.getRuntimeInfo() : null;
              return { title, hasBridge, rootLength: rootText.length, health, runtime };
            })()`
          );
          process.stdout.write(`ELECTRON_SMOKE_RESULT:${JSON.stringify(result)}\n`);
          app.exit(result.hasBridge && result.rootLength > 0 ? 0 : 1);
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
