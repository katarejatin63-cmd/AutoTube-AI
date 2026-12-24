"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const electron_1 = require("electron");
const DEFAULT_API_BASE_URL = process.env.AUTOTUBE_API_URL ?? 'http://127.0.0.1:4000';
function getStateFilePath() {
    return node_path_1.default.join(electron_1.app.getPath('userData'), 'desktop-state.json');
}
function readDesktopState() {
    try {
        const raw = node_fs_1.default.readFileSync(getStateFilePath(), 'utf8');
        const parsed = JSON.parse(raw);
        return {
            apiBaseUrl: typeof parsed.apiBaseUrl === 'string' && parsed.apiBaseUrl ? parsed.apiBaseUrl : DEFAULT_API_BASE_URL,
            encryptedToken: parsed.encryptedToken,
            plainTokenFallback: parsed.plainTokenFallback
        };
    }
    catch {
        return { apiBaseUrl: DEFAULT_API_BASE_URL };
    }
}
function writeDesktopState(state) {
    node_fs_1.default.mkdirSync(electron_1.app.getPath('userData'), { recursive: true });
    node_fs_1.default.writeFileSync(getStateFilePath(), JSON.stringify(state, null, 2), 'utf8');
}
function readStoredToken() {
    const state = readDesktopState();
    if (state.encryptedToken && electron_1.safeStorage.isEncryptionAvailable()) {
        try {
            return electron_1.safeStorage.decryptString(Buffer.from(state.encryptedToken, 'base64'));
        }
        catch {
            return null;
        }
    }
    return state.plainTokenFallback ?? null;
}
function saveStoredToken(token) {
    const state = readDesktopState();
    delete state.encryptedToken;
    delete state.plainTokenFallback;
    if (token) {
        if (electron_1.safeStorage.isEncryptionAvailable()) {
            state.encryptedToken = electron_1.safeStorage.encryptString(token).toString('base64');
        }
        else {
            state.plainTokenFallback = token;
        }
    }
    writeDesktopState(state);
}
function validateApiUrl(urlStr) {
    const parsed = new URL(urlStr.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('API URL must use http or https protocol');
    }
    return parsed.toString().replace(/\/$/, '');
}
function createMainWindow() {
    const isSmoke = process.env.AUTOTUBE_ELECTRON_SMOKE === '1';
    const win = new electron_1.BrowserWindow({
        width: 1320,
        height: 860,
        minWidth: 1024,
        minHeight: 680,
        show: !isSmoke,
        backgroundColor: '#090b10',
        title: 'AutoTube AI — Control Centre',
        webPreferences: {
            preload: node_path_1.default.join(__dirname, 'preload.js'),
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
    }
    else {
        void win.loadFile(node_path_1.default.join(__dirname, '../dist/index.html'));
    }
    return win;
}
electron_1.app.whenReady().then(() => {
    electron_1.ipcMain.handle('desktop:get-config', () => {
        const state = readDesktopState();
        return {
            apiBaseUrl: state.apiBaseUrl,
            hasToken: Boolean(readStoredToken()),
            keyringAvailable: electron_1.safeStorage.isEncryptionAvailable()
        };
    });
    electron_1.ipcMain.handle('desktop:save-api-url', (_event, rawUrl) => {
        const validated = validateApiUrl(rawUrl);
        const state = readDesktopState();
        state.apiBaseUrl = validated;
        writeDesktopState(state);
        return { apiBaseUrl: validated };
    });
    electron_1.ipcMain.handle('desktop:get-token', () => readStoredToken());
    electron_1.ipcMain.handle('desktop:set-token', (_event, token) => {
        saveStoredToken(token);
        return { ok: true };
    });
    electron_1.ipcMain.handle('desktop:get-runtime-info', () => ({
        platform: process.platform,
        arch: process.arch,
        electronVersion: process.versions.electron,
        chromeVersion: process.versions.chrome,
        appVersion: electron_1.app.getVersion()
    }));
    electron_1.ipcMain.handle('desktop:api-request', async (_event, args) => {
        const state = readDesktopState();
        const base = validateApiUrl(state.apiBaseUrl);
        const targetUrl = `${base}${args.path.startsWith('/') ? args.path : `/${args.path}`}`;
        const headers = {
            'Content-Type': 'application/json'
        };
        if (args.includeAuth !== false) {
            const token = readStoredToken();
            if (token) {
                headers.Authorization = `Bearer ${token}`;
            }
        }
        const response = await electron_1.net.fetch(targetUrl, {
            method: args.method,
            headers,
            body: args.body !== undefined ? JSON.stringify(args.body) : undefined
        });
        const text = await response.text();
        let data = null;
        try {
            data = text ? JSON.parse(text) : null;
        }
        catch {
            data = { raw: text };
        }
        return {
            ok: response.ok,
            status: response.status,
            data
        };
    });
    const win = createMainWindow();
    if (process.env.AUTOTUBE_ELECTRON_SMOKE === '1') {
        win.webContents.once('did-finish-load', async () => {
            try {
                const result = await win.webContents.executeJavaScript(`(async () => {
            const title = document.title;
            const rootText = document.getElementById('root')?.innerText?.slice(0, 200) ?? '';
            const hasBridge = Boolean(window.autotubeDesktop);
            const health = hasBridge ? await window.autotubeDesktop.apiRequest({ method: 'GET', path: '/api/health', includeAuth: false }) : null;
            return { title, hasBridge, rootLength: rootText.length, health };
          })()`);
                process.stdout.write(`ELECTRON_SMOKE_RESULT:${JSON.stringify(result)}\n`);
                electron_1.app.exit(result.hasBridge && result.rootLength > 0 ? 0 : 1);
            }
            catch (err) {
                process.stderr.write(`ELECTRON_SMOKE_ERROR:${err instanceof Error ? err.message : String(err)}\n`);
                electron_1.app.exit(1);
            }
        });
    }
});
electron_1.app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        electron_1.app.quit();
    }
});
