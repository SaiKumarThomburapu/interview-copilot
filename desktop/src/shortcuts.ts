export const SCROLL_STEP = 60;

// Shown on the F1 screen. Keep in sync with handleShortcut in App.tsx,
// the global hotkeys in electron-main.cjs and desktop/README.md.
export const SHORTCUTS = [
  { keys: 'Ctrl+Shift+H', action: 'Show or hide the overlay (works from any app)' },
  { keys: 'Ctrl+Shift+Space', action: 'Jump to the overlay, or back to the previous app (works from any app)' },
  { keys: 'Ctrl+Shift+Enter', action: 'Capture the screen and ask the AI about it (works from any app)' },
  { keys: 'Ctrl+L', action: 'Start or stop the listening session' },
  { keys: 'Enter', action: 'Send the typed question' },
  { keys: 'Up / Down', action: 'Scroll the chat' },
  { keys: 'Page Up / Page Down', action: 'Scroll one page' },
  { keys: 'Ctrl+Home / Ctrl+End', action: 'Jump to the oldest / latest message' },
  { keys: 'Ctrl+,', action: 'Open or close settings' },
  { keys: 'Ctrl+Enter', action: 'Save settings' },
  { keys: 'Tab / Shift+Tab', action: 'Move between fields and buttons' },
  { keys: 'Alt+Arrow keys', action: 'Move the window' },
  { keys: 'Alt+Shift+Arrow keys', action: 'Resize the window' },
  { keys: 'Esc', action: 'Close settings or help, and return to the message box' },
  { keys: 'F1', action: 'Show or hide this list' },
];
