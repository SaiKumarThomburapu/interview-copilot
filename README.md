# Interview Copilot

Interview Copilot is a production-ready, AI-powered assistant designed to help candidates perform better in live online interviews. It listens to your meeting audio, detects when an interviewer is asking a question, and generates personalized, human-sounding answer suggestions based on your resume and the job description.

## Key Features

- **Live Loopback Audio Capture**: Natively captures system audio (Teams, Zoom, Google Meet) without needing 3rd-party virtual cables.
- **Invisible Desktop Overlay**: A glassmorphic, always-on-top overlay that is completely invisible to screen sharing and recording tools.
- **Context-Aware Suggestions**: Combines the live interview transcript with your Resume and Job Description to provide relevant answers.
- **Humanized Tone**: Specifically designed to provide answers in a conversational, "student-level" English tone to sound authentic.
- **Local Transcription**: Uses `faster-whisper` for low-latency, local speech-to-text.

## Repository Structure

- `backend/`: FastAPI server handling audio capture, transcription (Whisper), and LLM orchestration (Gemini).
- `desktop/`: Electron + React application for the desktop overlay.

## Quick Start

1. **Setup Credentials**: Create a `.env` file in the `backend/` directory with your Gemini API key:
   ```env
   GEMINI_API_KEY=your_gemini_key_here
   HF_TOKEN=optional_hf_read_token
   ```

2. **Start Backend**:
   ```bash
   cd backend
   python -m venv venv
   .\venv\Scripts\activate
   pip install -r requirements.txt
   uvicorn main:app --reload
   ```

3. **Start Desktop App**:
   ```bash
   cd desktop
   npm install
   npm run desktop
   ```

## Usage

1. Launch both the backend and the desktop app.
2. The overlay will appear on the right side of your screen.
3. Click the **Settings (Gear icon)** to paste your Resume and Job Description.
4. Click **Start Listening** when the interview begins.
5. Suggestions will stream in whenever a question is detected.
6. Use **Ctrl+Shift+H** to toggle the visibility of the overlay at any time.
7. Everything can be controlled from the keyboard: press **Ctrl+Shift+Space** to jump to the overlay and **F1** to see all shortcuts.
8. Press **Ctrl+Shift+Enter** (or the camera button) to capture the whole screen and get an answer about what is on it. The screenshot is sent to Gemini.

## License

Open Source (MIT)
