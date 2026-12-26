interface ElectronModule {
  ipcRenderer: {
    send: (channel: string, ...args: unknown[]) => void;
    on: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => void;
    removeListener: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => void;
  };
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

export const requestScreenCapture = () => {
  window.require?.('electron').ipcRenderer.send('screen:capture');
};

// Calls back with a base64 JPEG, or null if the capture failed. Returns an unsubscribe function.
export const onScreenCaptured = (callback: (image: string | null) => void) => {
  const ipc = window.require?.('electron').ipcRenderer;
  const listener = (_event: unknown, image: unknown) => callback(image as string | null);
  ipc?.on('screen:captured', listener);
  return () => ipc?.removeListener('screen:captured', listener);
};
