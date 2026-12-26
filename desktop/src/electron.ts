interface ElectronModule {
  ipcRenderer: { send: (channel: string, ...args: unknown[]) => void };
}

declare global {
  interface Window {
    require?: (module: 'electron') => ElectronModule;
  }
}

// Does nothing when the UI is opened in a normal browser instead of Electron.
export const adjustWindow = (mode: 'move' | 'resize', key: string) => {
  window.require?.('electron').ipcRenderer.send('window:adjust', mode, key);
};
