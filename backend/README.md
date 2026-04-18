# Backend - AI Logic & Audio Capture

This is the Python-based heart of the Interview Copilot. It handles the "heavy lifting" of audio loopback capture, speech-to-text, and interacting with the Gemini LLM.

## Tech Stack
- **FastAPI**: Main web server.
- **Faster-Whisper**: High-performance Whisper implementation for local transcription.
- **Silero VAD**: Voice Activity Detection to intelligently chunk audio.
- **Soundcard / PyAudioWPatch**: WASAPI loopback capture on Windows.
- **Pydantic Settings**: Environment-based configuration.

## Setup
1. Create a virtual environment: `python -m venv venv`
2. Activate it: `.\venv\Scripts\activate` (Windows)
3. Install dependencies: `pip install -r requirements.txt`
4. Create `.env` from `.env.example` (or just create it manually) and add your `GEMINI_API_KEY`.

## Running
```bash
python -m uvicorn main:app --reload
```
The server will start at `http://127.0.0.1:8000`.

## Heuristics Logic
The `transcriber.py` uses a combination of silence detection (>1.5s) and text-base heuristics (checking for '?' or question starter words like "How", "Why", "Describe") to decide when to trigger the LLM for a suggested answer.
