import os
import whisper
import tempfile
from fastapi import FastAPI, File, UploadFile
from fastapi.responses import JSONResponse, HTMLResponse
from fastapi.middleware.cors import CORSMiddleware

# ─────────────────────────────────────────────
# App Setup
# ─────────────────────────────────────────────
app = FastAPI(title="Whisper Offline ASR Module")

# Allow browser to call this API
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─────────────────────────────────────────────
# Load Whisper Model ONCE at startup
# ─────────────────────────────────────────────
# Model sizes and their trade-offs:
# "tiny"   → fastest,  lowest accuracy  (~39 MB)
# "base"   → fast,     decent accuracy  (~74 MB)
# "small"  → balanced  good accuracy    (~244 MB) <- RECOMMENDED
# "medium" → slower,   high accuracy    (~769 MB)
# "large"  → slowest,  best accuracy    (~1.5 GB)

print("Loading Whisper model... please wait...")
MODEL_SIZE = os.getenv("WHISPER_MODEL", "small")
model = whisper.load_model(MODEL_SIZE)
print(f"Whisper '{MODEL_SIZE}' model loaded ✓")

# ─────────────────────────────────────────────
# Serve Frontend
# ─────────────────────────────────────────────
@app.get("/", response_class=HTMLResponse)
async def serve_frontend():
    with open("index.html", "r", encoding="utf-8") as f:
        return f.read()

# ─────────────────────────────────────────────
# Transcription Endpoint
# ─────────────────────────────────────────────
@app.post("/transcribe")
async def transcribe_audio(audio: UploadFile = File(...)):
    """
    Receives audio file from browser.
    Runs Whisper transcription.
    Returns transcript text.
    """
    tmp_path = None
    try:
        # Step 1: Save uploaded audio to a temp file
        # Whisper needs a file path, not a stream
        with tempfile.NamedTemporaryFile(
            suffix=".webm",    # browser records in webm format
            delete=False
        ) as tmp:
            content = await audio.read()
            tmp.write(content)
            tmp_path = tmp.name

        # Step 2: Run Whisper transcription
        print(f"Transcribing audio file: {tmp_path}")
        result = model.transcribe(
            tmp_path,
            language="en",           # force English
            task="transcribe",       # transcribe (not translate)
            fp16=False,              # use fp32 (works on CPU without GPU)
            verbose=False
        )

        # Step 3: Extract transcript
        transcript = result["text"].strip()
        confidence = result.get("segments", [{}])[0].get("avg_logprob", 0)

        print(f"Transcript: '{transcript}'")
        print(f"Log probability: {confidence:.2f}")

        # Step 4: Return result
        return JSONResponse({
            "status":     "success",
            "transcript": transcript,
            "confidence": float(confidence),
            "model":      MODEL_SIZE
        })

    except Exception as e:
        print(f"Error during transcription: {e}")
        return JSONResponse(
            {"status": "error", "message": str(e)},
            status_code=500
        )
        
    finally:
        # Step 5: Clean up temp file safely!
        if tmp_path and os.path.exists(tmp_path):
            os.unlink(tmp_path)

# ─────────────────────────────────────────────
# Health Check
# ─────────────────────────────────────────────
@app.get("/health")
async def health():
    return {
        "status":       "ok",
        "model_loaded": True,
        "model_size":   MODEL_SIZE,
        "offline":      True
    }
