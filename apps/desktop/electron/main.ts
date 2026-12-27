import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, net, safeStorage, shell } from 'electron';

interface PersistedDesktopState {
  apiBaseUrl: string;
  encryptedToken?: string;
  plainTokenFallback?: string;
}

const DEFAULT_API_BASE_URL = process.env.AUTOTUBE_API_URL ?? 'http://127.0.0.1:4000';

function getStateFilePath(): string {
  return path.join(app.getPath('userData'), 'desktop-state.json');
}

function readDesktopState(): PersistedDesktopState {
  try {
    const raw = fs.readFileSync(getStateFilePath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedDesktopState>;
    return {
      apiBaseUrl: typeof parsed.apiBaseUrl === 'string' && parsed.apiBaseUrl ? parsed.apiBaseUrl : DEFAULT_API_BASE_URL,
      encryptedToken: parsed.encryptedToken,
      plainTokenFallback: parsed.plainTokenFallback
    };
  } catch {
    return { apiBaseUrl: DEFAULT_API_BASE_URL };
  }
}

function writeDesktopState(state: PersistedDesktopState): void {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(getStateFilePath(), JSON.stringify(state, null, 2), 'utf8');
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

function createMainWindow(): BrowserWindow {
  const isSmoke = process.env.AUTOTUBE_ELECTRON_SMOKE === '1';
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: !isSmoke,
    backgroundColor: '#090b10',
    title: 'AutoTube AI — Control Centre',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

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

app.whenReady().then(() => {
  ipcMain.handle('desktop:get-config', () => {
    const state = readDesktopState();
    return {
      apiBaseUrl: state.apiBaseUrl,
      hasToken: Boolean(readStoredToken()),
      keyringAvailable: safeStorage.isEncryptionAvailable()
    };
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
    appVersion: app.getVersion()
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

  const win = createMainWindow();

  if (process.env.AUTOTUBE_ELECTRON_SMOKE === '1') {
    win.webContents.once('did-finish-load', async () => {
      try {
        const result = await win.webContents.executeJavaScript(
          `(async () => {
            const title = document.title;
            const rootText = document.getElementById('root')?.innerText?.slice(0, 200) ?? '';
            const hasBridge = Boolean(window.autotubeDesktop);
            const health = hasBridge ? await window.autotubeDesktop.apiRequest({ method: 'GET', path: '/api/health', includeAuth: false }) : null;
            return { title, hasBridge, rootLength: rootText.length, health };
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
