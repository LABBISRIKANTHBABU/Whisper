import React, { useState, useEffect, useRef, useCallback } from 'react';
import './OfflineASR.css';

const API_BASE = "http://localhost:8000";
const VOLUME_THRESHOLD = 5;
const SILENCE_DURATION_MS = 1200;

export default function OfflineASR() {
    const [isListeningMode, _setIsListeningMode] = useState(false);
    const [statusText, setStatusText] = useState("Click to enable live listening");
    const [statusClass, setStatusClass] = useState("");
    const [transcript, setTranscript] = useState("Awaiting speech...");
    const [isTranscriptEmpty, setIsTranscriptEmpty] = useState(true);
    const [metaModel, setMetaModel] = useState("—");
    const [metaLatency, setMetaLatency] = useState("—");
    const [metaConf, setMetaConf] = useState("—");
    const [history, setHistory] = useState([]);
    
    // Refs for mutable state not needing re-renders / closures
    const isListeningModeRef = useRef(false);
    const isRecordingChunk = useRef(false);
    const globalStream = useRef(null);
    const audioContext = useRef(null);
    const analyser = useRef(null);
    const mediaRecorder = useRef(null);
    const audioChunks = useRef([]);
    const silenceTimer = useRef(null);
    const visualizerAnimation = useRef(null);
    
    const glowRingRef = useRef(null);
    const transcriptRef = useRef(null);

    const setIsListeningMode = (val) => {
        isListeningModeRef.current = val;
        _setIsListeningMode(val);
    };

    // Initial backend check
    useEffect(() => {
        fetch(`${API_BASE}/health`)
            .then(res => res.json())
            .then(data => {
                if (data.status === "ok") {
                    console.log(`Backend attached: Model '${data.model_size}'`);
                }
            })
            .catch(() => {
                console.warn("Backend not detected on load. Is uvicorn running?");
            });
            
        return () => {
            stopListeningMode(); // Cleanup on unmount
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const setStatus = useCallback((text, className) => {
        setStatusText(text);
        setStatusClass(className);
    }, []);

    const sendToWhisper = async (audioBlob) => {
        if (audioBlob.size < 1000) {
            if (isListeningModeRef.current) setStatus("Listening for voice commands...", "");
            return;
        }

        const startTime = Date.now();
        try {
            const formData = new FormData();
            formData.append("audio", audioBlob, "chunk.webm");

            const response = await fetch(`${API_BASE}/transcribe`, { method: "POST", body: formData });
            if (!response.ok) throw new Error(`Server error: ${response.status}`);

            const data = await response.json();
            const latency = Date.now() - startTime;

            if (data.status === "success" && data.transcript.trim() !== "") {
                displayTranscript(data.transcript, data.confidence, data.model, latency);
                addToHistory(data.transcript, latency);
            } else if (data.status !== "success") {
                console.error(data.message);
            }
        } catch (err) {
            console.error("Transcription error:", err);
        } finally {
            if (isListeningModeRef.current) {
                setStatus("Listening for voice commands...", "");
            }
        }
    };

    const startRecordingChunk = () => {
        isRecordingChunk.current = true;
        audioChunks.current = [];
        
        mediaRecorder.current = new MediaRecorder(globalStream.current, { mimeType: "audio/webm;codecs=opus" });
        mediaRecorder.current.addEventListener("dataavailable", e => {
            if (e.data.size > 0) audioChunks.current.push(e.data);
        });

        mediaRecorder.current.addEventListener("stop", async () => {
            const chunkToSend = new Blob(audioChunks.current, { type: "audio/webm" });
            await sendToWhisper(chunkToSend);
        });

        mediaRecorder.current.start();
        setStatus("🎙️ Speech detected (Recording...)", "recording");
    };

    const stopRecordingChunk = () => {
        isRecordingChunk.current = false;
        silenceTimer.current = null;
        
        if (mediaRecorder.current && mediaRecorder.current.state !== "inactive") {
            mediaRecorder.current.stop(); 
        }
        
        if (isListeningModeRef.current) {
            setStatus("⚙️ Processing command...", "processing");
        }
    };

    const detectAudioLoop = useCallback(() => {
        if (!analyser.current || !isListeningModeRef.current) return;

        const bufferLength = analyser.current.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);
        analyser.current.getByteFrequencyData(dataArray);
        
        let sum = 0;
        for (let i = 0; i < bufferLength; i++) sum += dataArray[i];
        let averageVolume = sum / bufferLength;

        // Visualizer Effect
        const scale = 0.5 + (averageVolume / 50); 
        if (glowRingRef.current) {
            glowRingRef.current.style.transform = `scale(${Math.min(scale, 1.5)})`;
        }

        // VAD Logic
        if (averageVolume > VOLUME_THRESHOLD) {
            if (!isRecordingChunk.current) {
                startRecordingChunk();
            } else {
                if (silenceTimer.current) {
                    clearTimeout(silenceTimer.current);
                    silenceTimer.current = null;
                    setStatus("🎙️ Speech detected (Recording...)", "recording");
                }
            }
        } else {
            if (isRecordingChunk.current && !silenceTimer.current) {
                silenceTimer.current = setTimeout(() => {
                    stopRecordingChunk();
                }, SILENCE_DURATION_MS);
            }
        }

        visualizerAnimation.current = requestAnimationFrame(detectAudioLoop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [setStatus]);

    const startListeningMode = async () => {
        try {
            globalStream.current = await navigator.mediaDevices.getUserMedia({
                audio: { channelCount: 1, sampleRate: 16000, echoCancellation: true, noiseSuppression: true }
            });

            audioContext.current = new (window.AudioContext || window.webkitAudioContext)();
            analyser.current = audioContext.current.createAnalyser();
            const microphone = audioContext.current.createMediaStreamSource(globalStream.current);
            microphone.connect(analyser.current);

            analyser.current.fftSize = 256;

            setIsListeningMode(true);
            setStatus("Listening for voice commands...", "");

            detectAudioLoop();
        } catch (err) {
            console.error("Microphone access error:", err);
            alert("Please allow microphone access to enable live listening.");
        }
    };

    const stopListeningMode = () => {
        setIsListeningMode(false);
        isRecordingChunk.current = false;
        
        if (silenceTimer.current) clearTimeout(silenceTimer.current);
        if (mediaRecorder.current && mediaRecorder.current.state !== "inactive") mediaRecorder.current.stop();
        if (visualizerAnimation.current) cancelAnimationFrame(visualizerAnimation.current);
        
        if (globalStream.current) {
            globalStream.current.getTracks().forEach(t => t.stop());
            globalStream.current = null;
        }
        if (audioContext.current && audioContext.current.state !== "closed") {
            audioContext.current.close().catch(() => {});
            audioContext.current = null;
        }

        if (glowRingRef.current) {
            glowRingRef.current.style.transform = `scale(0.5)`;
        }
        setStatus("Click to enable live listening", "");
    };

    const toggleListening = () => {
        if (isListeningMode) {
            stopListeningMode();
        } else {
            startListeningMode();
        }
    };

    const displayTranscript = (text, confidence, model, latency) => {
        if (transcriptRef.current) {
            transcriptRef.current.style.opacity = "0";
            setTimeout(() => {
                setTranscript(`"${text}"`);
                setIsTranscriptEmpty(false);
                if (transcriptRef.current) transcriptRef.current.style.opacity = "1";
            }, 150);
        } else {
            setTranscript(`"${text}"`);
            setIsTranscriptEmpty(false);
        }
        
        setMetaModel(model || "—");
        setMetaLatency(`${latency}ms`);
        setMetaConf(confidence ? confidence.toFixed(2) : "—");
    };

    const addToHistory = (text, latency) => {
        const time = new Date().toLocaleTimeString();
        setHistory(prev => {
            const newHistory = [{ text, latency, time }, ...prev];
            return newHistory.slice(0, 20); // Keep last 20
        });
    };

    return (
        <div className="offline-asr-container">
            <h1>🎙️ Live Whisper ASR</h1>
            <p className="subtitle">Continuous Recognition Module</p>
            <span className="badge">✅ 100% Offline — Privacy Preserved</span>

            {/* Mic Control */}
            <div className="controls-container">
                <div className={`visualizer-wrapper ${isListeningMode ? 'listening' : ''}`} id="vizWrapper">
                    <div className="glow-ring" ref={glowRingRef}></div>
                    <button id="toggleBtn" className={isListeningMode ? 'listening-btn' : ''} onClick={toggleListening} title="Toggle Live Listening">
                        {isListeningMode ? "⏹️" : "🎤"}
                    </button>
                </div>
                <div id="statusText" className={statusClass}>{statusText}</div>
            </div>

            {/* Transcript Result */}
            <div className="result-panel">
                <div className="panel-header">
                    <h3>📝 Live Transcript</h3>
                    <div className={`live-indicator ${isListeningMode ? 'visible' : ''}`}>
                        <div className="live-dot"></div> LISTENING
                    </div>
                </div>
                <div id="transcript" ref={transcriptRef} className={isTranscriptEmpty ? 'empty' : ''}>
                    {transcript}
                </div>
                
                <div className="meta-grid">
                    <div className="meta-item">
                        <div className="meta-label">Model</div>
                        <div className="meta-value">{metaModel}</div>
                    </div>
                    <div className="meta-item">
                        <div className="meta-label">Latency</div>
                        <div className="meta-value">{metaLatency}</div>
                    </div>
                    <div className="meta-item">
                        <div className="meta-label">Log Prob</div>
                        <div className="meta-value">{metaConf}</div>
                    </div>
                </div>
            </div>

            {/* History */}
            <div className="history-panel">
                <h3>📋 Command History</h3>
                <ul id="historyList">
                    {history.length === 0 ? (
                        <li><span className="hist-empty">No commands yet...</span></li>
                    ) : (
                        history.map((h, i) => (
                            <li key={i}>
                                <span className="hist-text">"{h.text}"</span>
                                <span className="hist-time">{h.time} | {h.latency}ms</span>
                            </li>
                        ))
                    )}
                </ul>
            </div>
        </div>
    );
}
