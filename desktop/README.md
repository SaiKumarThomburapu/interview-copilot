# Desktop - Overlay Client

The desktop client is an Electron application that provides a transparent, non-intrusive UI overlay for viewing interview suggestions.

## Tech Stack
- **Electron**: Main windowing framework.
- **Vite + React**: UI library.
- **Lucide-React**: Icons.
- **Native APIs**: Uses `setContentProtection` and high window levels to ensure it stays on top of meetings but stays invisible to screen sharing.

## Setup
1. Install dependencies: `npm install`
2. Start the application in development: `npm run desktop`

## Key Shortcuts
Everything can be done without a mouse. Press **F1** in the overlay to see this list.

| Keys | Action |
|---|---|
| Ctrl+Shift+H | Show or hide the overlay (works from any app) |
| Ctrl+Shift+Space | Jump to the overlay, or back to the previous app (works from any app) |
| Ctrl+Shift+Enter | Capture the screen and ask the AI about it (works from any app) |
| Ctrl+L | Start or stop the listening session |
| Enter | Send the typed question |
| Up / Down | Scroll the chat |
| Page Up / Page Down | Scroll one page |
| Ctrl+Home / Ctrl+End | Jump to the oldest / latest message |
| Ctrl+, | Open or close settings |
| Ctrl+Enter | Save settings |
| Tab / Shift+Tab | Move between fields and buttons |
| Alt+Arrow keys | Move the window |
| Alt+Shift+Arrow keys | Resize the window |
| Esc | Close settings or help, and return to the message box |
| F1 | Show or hide this list |

Except for those marked "works from any app", shortcuts need the overlay to have keyboard focus.

## Invisible Mode
The window uses native Windows APIs to exclude itself from capture. When you share your screen in Teams, Zoom, or Slack, the overlay will be visible to **you** but will appear as a black box or be completely missing (transparent) to the **interviewer**.
