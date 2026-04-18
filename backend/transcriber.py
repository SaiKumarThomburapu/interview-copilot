import asyncio
import numpy as np
import soundcard as sc
from faster_whisper import WhisperModel
import json
import torch
import collections
import threading
import time
from config import Settings

# Deepgram imports
try:
    from deepgram import (
        DeepgramClient,
        DeepgramClientOptions,
        LiveTranscriptionEvents,
        LiveOptions,
    )
    HAS_DEEPGRAM = True
except ImportError:
    HAS_DEEPGRAM = False

class SourceTranscriber(threading.Thread):
    def __init__(self, device, label, model, vad_model, transcript_callback, event_callback, loop):
        super().__init__(daemon=True)
        self.device = device
        self.label = label
        self.model = model
        self.vad_model = vad_model
        self.transcript_callback = transcript_callback
        self.event_callback = event_callback
        self.loop = loop
        self.is_running = False
        
        self.SAMPLE_RATE = 16000
        self.CHUNK_DURATION_MS = 250
        self.CHUNK_SIZE = int(self.SAMPLE_RATE * self.CHUNK_DURATION_MS / 1000)
        self.audio_buffer = collections.deque(maxlen=int(self.SAMPLE_RATE * 10))

        # Deepgram specific
        self.dg_client = None
        if HAS_DEEPGRAM and Settings.DEEPGRAM_API_KEY:
            self.dg_client = DeepgramClient(Settings.DEEPGRAM_API_KEY)

    def run(self):
        self.is_running = True
        if self.dg_client:
            self._run_deepgram()
        else:
            self._run_local()

    def _run_deepgram(self):
        """Ultra-low latency transcription using Deepgram cloud"""
        print(f"Starting Deepgram session for {self.label}...")
        
        dg_connection = self.dg_client.listen.live.v("1")

        def on_message(self_dg, result, **kwargs):
            sentence = result.channel.alternatives[0].transcript
            if not sentence:
                return

            if not result.is_final:
                # Send interim (as you speak) results to UI for a "live" feel
                asyncio.run_coroutine_threadsafe(self.transcript_callback(sentence, self.label, is_final=False), self.loop)
                return
            
            # Send FINAL results incrementally to UI
            asyncio.run_coroutine_threadsafe(self.transcript_callback(sentence, self.label, is_final=True), self.loop)
            
            if hasattr(self, 'utterance_timer') and self.utterance_timer:
                self.utterance_timer.cancel()
            
            if not hasattr(self, 'utterance_buffer'):
                self.utterance_buffer = ""
                
            self.utterance_buffer += (" " + sentence.strip() if self.utterance_buffer else sentence.strip())
            
            def finalize():
                final_text = getattr(self, 'utterance_buffer', '').strip()
                self.utterance_buffer = ""
                if not final_text: return
                
                is_trigger = False
                q_starters = ["what", "how", "why", "can", "could", "would", "tell", "where", "when", "describe", "explain"]
                if final_text.endswith('?') or any(final_text.lower().startswith(word) for word in q_starters) or len(final_text.split()) > 4:
                    is_trigger = True
                
                if is_trigger:
                    asyncio.run_coroutine_threadsafe(self.event_callback(final_text, self.label), self.loop)

            # Wait 3.0 solid seconds after the latest word to consider the thought absolutely complete
            self.utterance_timer = threading.Timer(3.0, finalize)
            self.utterance_timer.start()

        dg_connection.on(LiveTranscriptionEvents.Transcript, on_message)
        
        options = LiveOptions(
            model="nova-2",
            language="en-US",
            smart_format=True,
            encoding="linear16",
            channels=1,
            sample_rate=16000,
            endpointing=2000, # Wait 2.0s of silence before marking final (MUCH MORE GENEROUS)
            interim_results=True,
        )

        if dg_connection.start(options) is False:
            print(f"Failed to start Deepgram for {self.label}")
            self._run_local()
            return

        try:
            with self.device.recorder(samplerate=self.SAMPLE_RATE) as recorder:
                while self.is_running:
                    data = recorder.record(numframes=self.CHUNK_SIZE)
                    if data is None: continue
                    
                    # Convert float32 numpy to 16-bit PCM (Deepgram expects bytes)
                    mono_data = np.mean(data, axis=1)
                    # Use clip/scale to avoid overflow
                    int_data = (mono_data * 32767).astype(np.int16)
                    dg_connection.send(int_data.tobytes())
                    time.sleep(0.01)
        except Exception as e:
            print(f"Deepgram stream error ({self.label}): {e}")
        finally:
            dg_connection.finish()

    def _run_local(self):
        """Fallback local transcription using Faster-Whisper"""
        print(f"Starting Local Whisper session for {self.label}...")
        silence_frames = 0
        try:
            with self.device.recorder(samplerate=self.SAMPLE_RATE) as recorder:
                while self.is_running:
                    data = recorder.record(numframes=self.CHUNK_SIZE)
                    if data is None: continue
                    
                    mono_data = np.mean(data, axis=1).astype(np.float32)
                    self.audio_buffer.extend(mono_data)
                    
                    if len(self.audio_buffer) < self.SAMPLE_RATE:
                        continue
                        
                    buffer_array = np.array(list(self.audio_buffer))
                    tensor_audio = torch.from_numpy(buffer_array[-self.SAMPLE_RATE:])
                    
                    try:
                        speech_prob = self.vad_model(tensor_audio, self.SAMPLE_RATE).item()
                    except:
                        speech_prob = 0.0
                        
                    if speech_prob < 0.3:
                        silence_frames += 1
                    else:
                        silence_frames = 0
                        
                    if silence_frames > 6 and len(self.audio_buffer) > self.SAMPLE_RATE * 1.5:
                        audio_to_transcribe = np.array(list(self.audio_buffer))
                        self.audio_buffer.clear()
                        silence_frames = 0
                        
                        segments_generator, _ = self.model.transcribe(audio_to_transcribe, beam_size=1, vad_filter=True)
                        full_text = " ".join([s.text for s in segments_generator]).strip()
                        
                        if full_text:
                            is_trigger = False
                            q_starters = ["what", "how", "why", "can", "could", "would", "tell", "where", "when", "describe", "explain"]
                            lower_text = full_text.lower()
                            if full_text.endswith('?') or any(lower_text.startswith(word) for word in q_starters) or len(full_text.split()) > 5:
                                is_trigger = True
                            
                            asyncio.run_coroutine_threadsafe(self.transcript_callback(full_text, self.label), self.loop)
                            if is_trigger:
                                asyncio.run_coroutine_threadsafe(self.event_callback(full_text, self.label), self.loop)
                                
                    time.sleep(0.01)
        except Exception as e:
            print(f"Local Whisper thread error ({self.label}): {e}")

    def stop(self):
        self.is_running = False

class TranscriberPipeline:
    def __init__(self):
        # We still load these as fallback, but ideally they're not used if DG is present
        self.model = WhisperModel("tiny.en", device="cpu", compute_type="int8")
        self.vad_model, utils = torch.hub.load(repo_or_dir='snakers4/silero-vad', model='silero_vad', force_reload=False)
        self.is_running = False
        self.threads = []

    async def start_single_transcription(self, transcript_callback, event_callback):
        self.is_running = True
        loop = asyncio.get_running_loop()
        
        # 1. Interviewer (Loopback)
        try:
            default_speaker = sc.default_speaker()
            speaker_mic = sc.get_microphone(id=str(default_speaker.name), include_loopback=True)
            t1 = SourceTranscriber(speaker_mic, "Interviewer", self.model, self.vad_model, transcript_callback, event_callback, loop)
            t1.start()
            self.threads.append(t1)
        except Exception as e:
            print(f"Failed to start Interviewer stream: {e}")

        while self.is_running:
            await asyncio.sleep(1)

    def stop(self):
        self.is_running = False
        for t in self.threads:
            t.stop()
        self.threads = []

