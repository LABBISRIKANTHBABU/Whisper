# Whisper Offline Module: Process & Integration Guide

This document captures every detail of how the standalone Voice Control module was built. You can use this guide as a reference for understanding the architecture, verifying the setup, and porting this logic into your main drone control project.

## 1. System Architecture

The module utilizes a **Client-Server Architecture**:
- **Frontend (Browser):** Uses Voice Activity Detection (VAD) via the Web Audio API to detect when you are speaking. It automatically slices the audio and sends an HTTP POST request containing a raw `.webm` audio chunk.
- **Backend (Python):** Uses FastAPI to receive the `.webm` audio, temporarily saves it to the disk, processes it using OpenAI's Whisper model (which runs offline entirely on your CPU), extracts the transcript, and sends the text back.

The Data Flow Direction is:
`Browser mic → VAD detects speech → MediaRecorder captures chunk → HTTP POST /transcribe → Whisper inference → transcript text → JSON response → browser displays it`

## 2. Dependencies & Environment Setup

These are the exact setup steps applied to make the system functional:

### 2.1 Python Virtual Environment
We isolated the dependencies using Python's `venv` to avoid breaking your global Python configuration.
- Creation: `python -m venv whisper-env`
- Activation: `whisper-env\Scripts\activate`

### 2.2 Python Packages
We used relaxed version numbers originally due to Python 3.14 restrictions, but to prevent upstream breakage all dependencies are now fully locked in `requirements-locked.txt`.

### 2.3 System Dependencies (FFmpeg)
Whisper native libraries rely entirely on the `ffmpeg` binary to convert WebM browser audio to 16kHz WAV format natively.
- Installed globally on your Windows machine via: `winget install ffmpeg`
- *Note for Phase 2:* Since Phase 2 uses Docker, FFmpeg must be added to your Dockerfile via `RUN apt-get update && apt-get install -y ffmpeg`.

## 3. Backend Logic Details (`app.py`)

### 3.1 Model Initialization
> [!IMPORTANT]
> The command `model = whisper.load_model("small")` is intentionally placed *outside* of the API endpoints so that it executes exactly **once** at server startup. Loading it inside the endpoint would cause a 40-second delay for every spoken word!

### 3.2 Transcribe Endpoint (`/transcribe`)
When an audio chunk arrives:
1. **Temp File:** The browser audio (`.webm`) is saved to a `tempfile.NamedTemporaryFile`.
2. **Inference:** `model.transcribe(tmp_path, fp16=False)` is executed. `fp16=False` forces it to run flawlessly on standard CPUs without throwing PyTorch precision errors.
3. **Robust Cleanup:** We implement a `try/finally` block that guarantees `os.unlink(tmp_path)` executes regardless of inference exceptions, preventing orphan files on disk.

## 4. Frontend Logic Details (`index.html`)

The frontend was completely refactored to implement **Voice Activity Detection (VAD)**. 

### 4.1 AudioContext & AnalyserNode
- `analyser.fftSize = 256` gives us an array of frequency energies.
- In a `requestAnimationFrame` loop, we calculate the average volume across all frequencies 60 times a second.

### 4.2 Auto-Chunking Math
- **`VOLUME_THRESHOLD = 5`**: Spikes above this trigger `MediaRecorder`. (You may need to raise this if your environment is noisy!)
- **`SILENCE_DURATION_MS = 1200`**: 1.2-second timer of silence before it stops the recorder and submits.

## 5. Integrating into Your Main Drone Project (RECOMMENDED CHAINED FLOW)

The cleanest Phase 2 architecture is to keep `/transcribe` separated from your main `/command` routing endpoints rather than merging them.

**RECOMMENDED PHASE 2 FLOW:**
`Browser → POST /transcribe → Whisper → returns transcript text`
`↳ Browser → POST /command → {text: transcript} → NLP → DroneKit`

**Why this is better:**
- `/transcribe` stays reusable — works for any future feature
- `/command` stays unchanged — your NLP + DroneKit untouched
- Each endpoint has single responsibility
- Easy to debug — can test each step independently
- Browser logs show both the transcript AND the drone command result
