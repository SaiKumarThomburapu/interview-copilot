from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Request
from fastapi.middleware.cors import CORSMiddleware
from transcriber import TranscriberPipeline
from config import Settings
import llm
import asyncio
import base64
from typing import Optional
from pydantic import BaseModel
import json
import os

if Settings.HF_TOKEN:
    os.environ["HUGGING_FACE_HUB_TOKEN"] = Settings.HF_TOKEN

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class ContextUpdate(BaseModel):
    resume_text: str = None
    job_description: str = None
    api_key: str = None

pipeline = TranscriberPipeline()

# Track all connected websocket clients for broadcast
active_ws_clients = []

@app.post("/config")
async def update_config(req: ContextUpdate):
    if req.resume_text is not None:
        Settings.RESUME_TEXT = req.resume_text
    if req.job_description is not None:
        Settings.JOB_DESCRIPTION = req.job_description
    if req.api_key:
        Settings.GEMINI_API_KEY = req.api_key
        llm.update_client(req.api_key)
        
    return {"status": "success", "message": "Context updated"}

@app.get("/health")
async def health():
    return {"status": "ok"}

async def transcript_callback(text: str, label: str, is_final: bool = True):
    # Send transcript segments to UI
    msg_type = "transcript" if is_final else "interim_transcript"
    for ws in active_ws_clients:
        try:
            await ws.send_text(json.dumps({"type": msg_type, "data": text, "speaker": label}))
        except:
            pass

async def question_callback(text: str, label: str, image: Optional[bytes] = None):
    # When a trigger event is detected (Interviewer question or Candidate repetition)
    for ws in active_ws_clients:
        try:
            await ws.send_text(json.dumps({"type": "question", "data": text, "speaker": label}))
        except:
            pass
            
    # Trigger memory-aware LLM to stream back dialogue-based suggestions
    async for chunk in llm.generate_answer_stream(text, source=label, image=image):
        for ws in active_ws_clients:
            try:
                await ws.send_text(json.dumps({"type": "llm_chunk", "data": chunk}))
            except:
                pass
                
    for ws in active_ws_clients:
        try:
            await ws.send_text(json.dumps({"type": "stream_end"}))
        except:
            pass


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    active_ws_clients.append(websocket)
    try:
        while True:
            data = await websocket.receive_text()
            cmd = json.loads(data)
            if cmd.get("action") == "start":
                if not pipeline.is_running:
                    # Use new single transcription method
                    asyncio.create_task(pipeline.start_single_transcription(transcript_callback, question_callback))
            elif cmd.get("action") == "stop":
                pipeline.stop() 
            elif cmd.get("action") == "manual_question":
                text = cmd.get("text", "")
                if text:
                    asyncio.create_task(question_callback(text, "Candidate (Manual)"))
            elif cmd.get("action") == "screen_question":
                image = base64.b64decode(cmd.get("image", ""))
                if image:
                    asyncio.create_task(question_callback("Screen captured", "Candidate (Screen)", image))
    except WebSocketDisconnect:
        active_ws_clients.remove(websocket)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
