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
- **Ctrl+Shift+H**: Toggle the UI overlay visibility.

## Invisible Mode
The window uses native Windows APIs to exclude itself from capture. When you share your screen in Teams, Zoom, or Slack, the overlay will be visible to **you** but will appear as a black box or be completely missing (transparent) to the **interviewer**.
