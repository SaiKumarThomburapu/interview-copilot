const { app, BrowserWindow, globalShortcut, ipcMain } = require('electron');
const path = require('path');

let mainWindow;
let isVisible = true;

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
  globalShortcut.register('CommandOrControl+Shift+H', () => {
    if (isVisible) {
      mainWindow.hide();
      isVisible = false;
    } else {
      mainWindow.show();
      mainWindow.setAlwaysOnTop(true, 'screen-saver');
      isVisible = true;
    }
  });
}

app.whenReady().then(() => {
  // ─── Hide from macOS dock as well ────────────────────────────────────────────
  if (process.platform === 'darwin' && app.dock) {
    app.dock.hide();
  }

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  globalShortcut.unregisterAll();
  if (process.platform !== 'darwin') app.quit();
});

