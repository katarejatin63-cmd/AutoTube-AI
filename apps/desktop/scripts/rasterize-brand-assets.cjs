const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const BRAND_DIR = path.resolve(__dirname, '../assets/branding');
const TMP_DIR = path.resolve(__dirname, '../assets/branding/.tmp-raster');

const JOBS = [
  { svg: 'logo.svg', out: 'icon-16.png', width: 16, height: 16 },
  { svg: 'logo.svg', out: 'icon-24.png', width: 24, height: 24 },
  { svg: 'logo.svg', out: 'icon-32.png', width: 32, height: 32 },
  { svg: 'logo.svg', out: 'icon-48.png', width: 48, height: 48 },
  { svg: 'logo.svg', out: 'icon-64.png', width: 64, height: 64 },
  { svg: 'logo.svg', out: 'icon-128.png', width: 128, height: 128 },
  { svg: 'logo.svg', out: 'icon-256.png', width: 256, height: 256 },
  { svg: 'logo.svg', out: 'logo.png', width: 512, height: 512, finalDir: true },
  { svg: 'splash.svg', out: 'splash.png', width: 640, height: 360, finalDir: true },
  { svg: 'installer-header.svg', out: 'installerHeader.png', width: 150, height: 57 },
  { svg: 'installer-sidebar.svg', out: 'installerSidebar.png', width: 164, height: 314 }
];

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const win = new BrowserWindow({
    width: 640,
    height: 512,
    show: false,
    transparent: true,
    frame: false,
    useContentSize: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true
    }
  });
  const htmlPath = path.join(TMP_DIR, 'render-stage.html');
  fs.writeFileSync(
    htmlPath,
    '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;overflow:hidden;background:transparent;}</style></head><body></body></html>',
    'utf8'
  );
  await win.loadFile(htmlPath);

  for (const job of JOBS) {
    const svgContent = fs.readFileSync(path.join(BRAND_DIR, job.svg), 'utf8');
    win.setContentSize(job.width, job.height);
    await win.webContents.executeJavaScript(
      `new Promise((resolve) => {
         document.body.innerHTML = ${JSON.stringify(svgContent)};
         const svg = document.body.querySelector('svg');
         if (svg) { svg.style.display = 'block'; svg.style.width = '${job.width}px'; svg.style.height = '${job.height}px'; }
         requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => resolve(true), 180)));
       })`
    );
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: job.width, height: job.height });
    const resized = img.resize({ width: job.width, height: job.height, quality: 'best' });
    const dest = path.join(job.finalDir ? BRAND_DIR : TMP_DIR, job.out);
    fs.writeFileSync(dest, resized.toPNG());
    process.stdout.write(`RENDERED:${job.out}\n`);
  }
  fs.unlinkSync(htmlPath);
  win.destroy();
  process.stdout.write('BRAND_RASTER_OK\n');
  app.exit(0);
}).catch((err) => {
  process.stderr.write(`BRAND_RASTER_ERR:${err instanceof Error ? err.message : String(err)}\n`);
  app.exit(1);
});
