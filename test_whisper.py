import whisper
import time
import sys
import os

print("Loading Whisper small model...")
start = time.time()
model = whisper.load_model("small")
load_time = time.time() - start
print(f"Model loaded in {load_time:.1f}s ✓")

# Test with a sample audio file
# Record a quick test file:
# arecord -d 3 -r 16000 -f S16_LE test.wav   (Linux)
# Then run: python test_whisper.py

audio_file = sys.argv[1] if len(sys.argv) > 1 else "test.wav"

if not os.path.exists(audio_file):
    print(f"\nWarning: '{audio_file}' not found. Please provide a valid audio file.")
    sys.exit(1)

print(f"\nTranscribing: {audio_file}")
start = time.time()

result = model.transcribe(
    audio_file,
    language="en",
    fp16=False
)

latency = time.time() - start
print(f"\nTranscript: '{result['text'].strip()}'")
print(f"Latency:    {latency:.2f}s")
print(f"Language:   {result['language']}")
print(f"\nSegments:")
for seg in result["segments"]:
    print(f"  [{seg['start']:.1f}s → {seg['end']:.1f}s] "
          f"'{seg['text'].strip()}' "
          f"(prob: {seg['avg_logprob']:.2f})")
