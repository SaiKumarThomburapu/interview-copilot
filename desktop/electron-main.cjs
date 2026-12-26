const { app, BrowserWindow, desktopCapturer, globalShortcut, ipcMain } = require('electron');
const path = require('path');

let mainWindow;
let isVisible = true;

const MOVE_STEP = 40;
const MIN_WIDTH = 480;
const MIN_HEIGHT = 360;

const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

// Keyboard replacement for dragging the title bar or the window edges.
// The window is kept inside the work area of the monitor it is on.
function adjustWindow(mode, key) {
  const { screen } = require('electron');
  const bounds = mainWindow.getBounds();
  const dx = key === 'ArrowLeft' ? -MOVE_STEP : key === 'ArrowRight' ? MOVE_STEP : 0;
  const dy = key === 'ArrowUp' ? -MOVE_STEP : key === 'ArrowDown' ? MOVE_STEP : 0;

  if (mode === 'resize') {
    const area = screen.getDisplayMatching(bounds).workArea;
    bounds.width = clamp(bounds.width + dx, MIN_WIDTH, area.x + area.width - bounds.x);
    bounds.height = clamp(bounds.height + dy, MIN_HEIGHT, area.y + area.height - bounds.y);
  } else {
    // Look up the display at the target centre so the window can cross monitors.
    const area = screen.getDisplayNearestPoint({
      x: Math.round(bounds.x + bounds.width / 2 + dx),
      y: Math.round(bounds.y + bounds.height / 2 + dy)
    }).workArea;
    bounds.x = clamp(bounds.x + dx, area.x, area.x + area.width - bounds.width);
    bounds.y = clamp(bounds.y + dy, area.y, area.y + area.height - bounds.height);
  }
  mainWindow.setBounds(bounds);
}

// Captures the whole monitor the overlay is on and sends it to the UI as a JPEG.
// The overlay is never hidden or refocused, so nothing flickers; content protection
// already keeps it out of the picture.
async function captureScreen() {
  const { screen } = require('electron');
  try {
    const display = screen.getDisplayMatching(mainWindow.getBounds());
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.round(display.size.width * display.scaleFactor),
        height: Math.round(display.size.height * display.scaleFactor)
      }
    });
    const source = sources.find((s) => s.display_id === String(display.id)) || sources[0];
    if (!source || source.thumbnail.isEmpty()) throw new Error('No screen image available');
    mainWindow.webContents.send('screen:captured', source.thumbnail.toJPEG(85).toString('base64'));
  } catch (error) {
    console.error('Screen capture failed:', error);
    mainWindow.webContents.send('screen:captured', null);
  }
}

function registerHotkey(accelerator, handler) {
  if (!globalShortcut.register(accelerator, handler)) {
    console.warn(`Could not register ${accelerator}: another app is already using it.`);
  }
}

function createWindow() {
  const { screen } = require('electron');
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width } = primaryDisplay.workAreaSize;
  const winWidth = 900;
  const winHeight = 450;

  mainWindow = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    transparent: true,
    frame: false,
    show: false,            // Show only after ready-to-show
    skipTaskbar: true,      // ← HIDE from Windows taskbar entirely
    resizable: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  // ─── CRITICAL: Use 'screen-saver' level to float ABOVE fullscreen apps ───────
  // This is the highest window level on Windows. It stays above Teams, Zoom,
  // Meet, Chrome – everything. Without this level, fullscreen apps push us behind.
  mainWindow.setAlwaysOnTop(true, 'screen-saver');

  // ─── HIDE window content from screen capture / recording ────────────────────
  // setContentProtection(true) maps to WDA_EXCLUDEFROMCAPTURE on Windows.
  // The interviewer sharing their screen will see a BLACK / transparent hole
  // where our window is – they can NOT see our suggestions.
  // But YOU still see the window normally on your local display.
  mainWindow.setContentProtection(true);

  // Position anchored to right edge of primary monitor
  mainWindow.setPosition(Math.max(0, width - winWidth - 20), 80);

  // Load Vite Dev Server in dev, or built index.html in production
  const isDev = !app.isPackaged;
  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, 'dist', 'index.html'));
  }

  // Show once fully rendered – avoids white flash on transparent window
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    // Re-assert the top level after show, some Windows builds reset it
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
  });

  // ─── Keep window level locked even if Windows tries to push it down ─────────
  // Some apps (Teams, Zoom) momentarily grab the foreground and can knock us
  // out of 'screen-saver' level. We re-assert every 1 second.
  setInterval(() => {
    if (mainWindow && !mainWindow.isDestroyed() && isVisible) {
      mainWindow.setAlwaysOnTop(true, 'screen-saver');
    }
  }, 1000);

  // ─── Global hotkeys ──────────────────────────────────────────────────────────
  // Ctrl+Shift+H  → Toggle overlay visibility
  registerHotkey('CommandOrControl+Shift+H', () => {
    if (isVisible) {
      mainWindow.hide();
      isVisible = false;
    } else {
      mainWindow.show();
      mainWindow.setAlwaysOnTop(true, 'screen-saver');
      isVisible = true;
    }
  });

  // Ctrl+Shift+Space → Move keyboard focus to the overlay, or back to the previous app
  registerHotkey('CommandOrControl+Shift+Space', () => {
    if (isVisible && mainWindow.isFocused()) {
      // Minimizing makes Windows activate the previously used app (blur() and hide()
      // do not do so reliably). Then show the overlay again without taking focus.
      mainWindow.minimize();
      setTimeout(() => {
        if (mainWindow.isDestroyed() || !isVisible || !mainWindow.isMinimized()) return;
        mainWindow.showInactive();
        mainWindow.setAlwaysOnTop(true, 'screen-saver');
      }, 80);
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    mainWindow.focus();
    isVisible = true;
  });

  // Ctrl+Shift+Enter → Capture the screen and ask Gemini about it
  registerHotkey('CommandOrControl+Shift+Enter', captureScreen);
}

app.whenReady().then(() => {
  // ─── Hide from macOS dock as well ────────────────────────────────────────────
  if (process.platform === 'darwin' && app.dock) {
    app.dock.hide();
  }

  createWindow();
  ipcMain.on('window:adjust', (_event, mode, key) => adjustWindow(mode, key));
  ipcMain.on('screen:capture', captureScreen);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  globalShortcut.unregisterAll();
  if (process.platform !== 'darwin') app.quit();
});

