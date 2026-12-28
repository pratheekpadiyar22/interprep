(function (global) {
  const PERSONAS = {
    hr: { id: "hr", name: "Rohan Kulkarni", role: "HR", tone: "Warm & Natural", rate: 1.04, pitch: 0.96, volume: 0.94, voicePref: ["natural", "online", "rishi", "daniel", "samantha", "karen"] },
    banker: { id: "banker", name: "Daniel Mercer", role: "Banker", tone: "Brisk & Sharp", rate: 1.16, pitch: 1.0, volume: 0.98, voicePref: ["natural", "online", "david", "aaron", "google us", "fred"] },
    audit: { id: "audit", name: "Vikram Deshmukh", role: "Audit Expert", tone: "Assured & Measured", rate: 1.02, pitch: 0.84, volume: 1.0, voicePref: ["natural", "online", "george", "ravi", "mark", "alex", "male"] }
  };

  let speechUnlocked = false, cachedVoices = [], recognition = null, isRecording = false, doneTimer = null, speakSeq = 0;
  let mediaRecorder = null, mediaStream = null, mediaChunks = [], isMediaRecording = false, abortMediaUpload = false;
  let currentAudio = null, currentAudioUrl = null, sharedAudio = null, audioUnlocked = false;
  const ttsBlobCache = new Map();
  const MAX_TTS_BLOB_CACHE = 24;
  let micPermissionPending = false, micPermissionTimer = null;
  let waveCtx = null, waveAnalyser = null, waveRaf = null, waveStream = null;
  const SILENT_WAV_DATA_URI = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function drawIdleWaveform(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const bars = 13;
    const pattern = [0.22, 0.34, 0.56, 0.78, 0.42, 0.68, 0.92, 0.64, 0.44, 0.74, 0.52, 0.30, 0.22];
    const gap = w / (bars + 1);
    const barW = Math.max(4, gap * 0.44);
    ctx.fillStyle = "#B3202A";
    for (let i = 0; i < bars; i++) {
      const bh = Math.max(6, pattern[i] * (h * 0.66));
      const x = gap * (i + 1) - barW / 2;
      const y = (h - bh) / 2;
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(barW), Math.round(bh));
    }
  }

  function stopWaveform() {
    if (waveRaf) { cancelAnimationFrame(waveRaf); waveRaf = null; }
    if (waveCtx) { try { waveCtx.close(); } catch (_) {} waveCtx = null; }
    waveAnalyser = null;
    if (waveStream) {
      waveStream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
      waveStream = null;
    }
    const canvas = document.getElementById("mic-waveform");
    if (canvas) {
      canvas.classList.remove("active");
      drawIdleWaveform(canvas);
    }
  }

  function startWaveform(stream, ownsStream = false) {
    stopWaveform();
    const canvas = document.getElementById("mic-waveform");
    if (!canvas || !stream) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      if (ownsStream) waveStream = stream;
      waveCtx = new AudioCtx();
      const source = waveCtx.createMediaStreamSource(stream);
      waveAnalyser = waveCtx.createAnalyser();
      waveAnalyser.fftSize = 64;
      source.connect(waveAnalyser);
      const data = new Uint8Array(waveAnalyser.frequencyBinCount);
      const ctx = canvas.getContext("2d");
      canvas.classList.add("active");
      const reduced = prefersReducedMotion();

      const draw = () => {
        if (!waveAnalyser || !ctx) return;
        waveAnalyser.getByteFrequencyData(data);
        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        // Crisp symmetric horizontal vertical-bar waveform matching the arena reference
        const bars = 13;
        const gap = w / (bars + 1);
        const barW = Math.max(4, gap * 0.44);
        ctx.fillStyle = "#B3202A";
        const mid = (bars - 1) / 2;

        for (let i = 0; i < bars; i++) {
          const distFromCenter = Math.abs(i - mid);
          const bin = Math.min(data.length - 1, Math.round(distFromCenter * 1.4));
          const v = data[bin] / 255;
          const bh = Math.max(6, Math.min(h * 0.86, 8 + v * (h * 0.78)));
          const x = gap * (i + 1) - barW / 2;
          const y = (h - bh) / 2;
          ctx.fillRect(Math.round(x), Math.round(y), Math.round(barW), Math.round(bh));
        }
        if (!reduced) waveRaf = requestAnimationFrame(draw);
      };
      draw();
      if (reduced) waveRaf = setTimeout(() => { if (waveAnalyser) draw(); }, 250);
    } catch (_) {}
  }

  // Mic check required before starting a session (verifies live permission & audio track).
  async function runMicCheck(onLevel) {
    unlock();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return { ok: false, message: "Microphone API unavailable in this browser." };
    }
    let stream = null;
    let ctx = null;
    try {
      setMicPermissionPending(true);
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        stream.getTracks().forEach(t => t.stop());
        return { ok: true, message: "Microphone ready!" };
      }
      ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);

      let peak = 0;
      await new Promise(resolve => {
        const started = Date.now();
        const tick = () => {
          analyser.getByteFrequencyData(buf);
          let avg = 0;
          for (let i = 0; i < buf.length; i++) avg += buf[i];
          avg = avg / buf.length / 255;
          if (avg > peak) peak = avg;
          if (typeof onLevel === "function") onLevel(Math.min(1, avg * 2.8));
          if (peak > 0.04 || Date.now() - started > 1600) resolve();
          else setTimeout(tick, 60);
        };
        tick();
      });

      stream.getTracks().forEach(t => t.stop());
      try { ctx.close(); } catch (_) {}
      return {
        ok: true,
        heardSound: peak > 0.04,
        message: peak > 0.04
          ? "Mic check passed — voice detected clearly."
          : "Mic permission granted and ready (speak a bit louder if needed)."
      };
    } catch (err) {
      if (stream) stream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
      if (ctx) { try { ctx.close(); } catch (_) {} }
      return {
        ok: false,
        message: err?.name === "NotAllowedError"
          ? "Microphone permission denied. Allow mic access in browser settings and retry."
          : "Could not access a working microphone. Check your device and retry."
      };
    } finally {
      setMicPermissionPending(false);
    }
  }

  function refreshVoices() { if ("speechSynthesis" in window) cachedVoices = window.speechSynthesis.getVoices() || []; }
  if ("speechSynthesis" in window) { refreshVoices(); window.speechSynthesis.onvoiceschanged = refreshVoices; }

  function setMicPermissionPending(pending) {
    if (micPermissionTimer) { clearTimeout(micPermissionTimer); micPermissionTimer = null; }
    if (pending) {
      micPermissionPending = true;
    } else {
      // Short cooldown so focus returning from OS permission dialog doesn't trip blur auto-submit.
      micPermissionTimer = setTimeout(() => {
        micPermissionPending = false;
        micPermissionTimer = null;
      }, 750);
    }
  }

  function isRequestingMicPermission() {
    return micPermissionPending;
  }

  function getSharedAudio() {
    if (!sharedAudio) {
      sharedAudio = new Audio();
      sharedAudio.preload = "auto";
      sharedAudio.setAttribute("playsinline", "");
      sharedAudio.playsInline = true;
    }
    return sharedAudio;
  }

  function unlock() {
    // 1. Unlock Web Speech synthesis
    if (!speechUnlocked && ("speechSynthesis" in window)) {
      try {
        const p = new SpeechSynthesisUtterance("");
        p.volume = 0;
        window.speechSynthesis.speak(p);
        speechUnlocked = true;
      } catch (_) {}
    }
    // 2. Unlock reusable HTML5 <audio> element (critical for async ElevenLabs TTS on Android Chrome)
    if (!audioUnlocked && typeof Audio !== "undefined") {
      try {
        const el = getSharedAudio();
        el.src = SILENT_WAV_DATA_URI;
        el.volume = 0.01;
        const playPromise = el.play();
        if (playPromise && typeof playPromise.then === "function") {
          playPromise
            .then(() => {
              audioUnlocked = true;
              try { el.pause(); el.currentTime = 0; } catch (_) {}
              el.volume = 1;
            })
            .catch(() => { el.volume = 1; });
        } else {
          audioUnlocked = true;
          el.volume = 1;
        }
      } catch (_) {}
    }
  }

  function pickVoice(persona) {
    if (!cachedVoices.length) refreshVoices();
    const eng = cachedVoices.filter(v => /en/i.test(v.lang));
    const pool = eng.length ? eng : cachedVoices;
    if (!pool.length) return null;
    for (const kw of persona.voicePref) {
      const match = pool.find(v => v.name.toLowerCase().includes(kw));
      if (match) return match;
    }
    return pool[0];
  }

  function cleanForSpeech(raw) {
    return String(raw || "")
      // Strip any "Follow-Up #1 (Best: 5/100):" or "Follow-up:" prefix
      .replace(/^\s*follow[\s-]*up\s*#?\d*\s*(\([^)]*\))?\s*[:\-–—]?\s*/i, "")
      // Strip any leading question code / number like "IB1.", "FP3:", "AU6 -", "CR2.", "DA4:", "Q1.", "1)"
      .replace(/^\s*(?:(?:IB|FP|AU|CR|DA|Q)\s*\d+|\d+)\s*[\.\):\-–—]\s*/i, "")
      // Strip score/meta parentheticals like "(Best: 5/100)" or "(5/100)"
      .replace(/\(\s*(?:best\s*:?\s*)?\d+\s*\/\s*100\s*\)/gi, "")
      // Clean currency symbol for natural pronunciation and drop stray UI symbols
      .replace(/₹\s*/g, "rupees ")
      .replace(/[#*•·|→←⚑🔊🔇↻⏹🎤]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function speakWithBrowser(spoken, persona, mySeq, safeFinish) {
    if (!("speechSynthesis" in window)) { safeFinish(); return; }
    const utter = new SpeechSynthesisUtterance(spoken);
    const voice = pickVoice(persona);
    if (voice) utter.voice = voice;
    utter.rate = persona.rate;
    utter.pitch = persona.pitch;
    utter.volume = persona.volume;
    utter.onend = safeFinish;
    utter.onerror = safeFinish;

    const wordCount = spoken.split(/\s+/).filter(Boolean).length;
    const maxWaitMs = Math.max(4000, Math.min(35000, Math.round((wordCount / Math.max(0.7, persona.rate)) * 560 + 2800)));
    doneTimer = setTimeout(safeFinish, maxWaitMs);

    setTimeout(() => {
      if (mySeq !== speakSeq) return;
      try {
        window.speechSynthesis.resume();
        window.speechSynthesis.speak(utter);
      } catch (_) {
        safeFinish();
      }
    }, 65);
  }

  function speak(text, personaKey, isMuted, onDone) {
    const persona = PERSONAS[personaKey];
    const spoken = cleanForSpeech(text);
    const seq = ++speakSeq;
    let finished = false;
    const finishOnce = () => {
      if (finished || seq !== speakSeq) return;
      finished = true;
      if (doneTimer) { clearTimeout(doneTimer); doneTimer = null; }
      if (typeof onDone === "function") onDone();
    };

    if (!persona || !spoken || isMuted) {
      stop();
      finishOnce();
      return;
    }

    stop();
    const mySeq = ++speakSeq;
    const safeFinish = () => {
      if (finished || mySeq !== speakSeq) return;
      finished = true;
      if (doneTimer) { clearTimeout(doneTimer); doneTimer = null; }
      if (typeof onDone === "function") onDone();
    };

    // Use ElevenLabs TTS when configured on the server; fall back cleanly to browser speech.
    if (global.AppConfig?.ttsProvider === "elevenlabs") {
      const clientKey = `${personaKey}|${spoken}`;
      const playBlob = blob => {
        if (mySeq !== speakSeq || finished) return;
        const url = URL.createObjectURL(blob);
        const audio = getSharedAudio();
        audio.onended = null;
        audio.onerror = null;
        audio.src = url;
        audio.volume = 1;
        currentAudio = audio;
        currentAudioUrl = url;

        const wordCount = spoken.split(/\s+/).filter(Boolean).length;
        const maxWaitMs = Math.max(8000, Math.min(45000, wordCount * 620 + 4500));
        doneTimer = setTimeout(() => {
          if (mySeq === speakSeq && !finished) safeFinish();
        }, maxWaitMs);

        const cleanupUrl = () => {
          if (currentAudioUrl === url) {
            try { URL.revokeObjectURL(url); } catch (_) {}
            currentAudioUrl = null;
            currentAudio = null;
          }
        };

        audio.onended = () => {
          audio.onended = null;
          audio.onerror = null;
          cleanupUrl();
          safeFinish();
        };
        audio.onerror = () => {
          audio.onended = null;
          audio.onerror = null;
          cleanupUrl();
          if (doneTimer) { clearTimeout(doneTimer); doneTimer = null; }
          speakWithBrowser(spoken, persona, mySeq, safeFinish);
        };
        const p = audio.play();
        if (p && typeof p.catch === "function") {
          p.catch(() => {
            audio.onended = null;
            audio.onerror = null;
            cleanupUrl();
            if (doneTimer) { clearTimeout(doneTimer); doneTimer = null; }
            speakWithBrowser(spoken, persona, mySeq, safeFinish);
          });
        }
      };

      if (ttsBlobCache.has(clientKey)) {
        playBlob(ttsBlobCache.get(clientKey));
        return;
      }

      fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: spoken, persona: personaKey }),
        credentials: "same-origin"
      })
        .then(res => {
          if (!res.ok) throw new Error("TTS HTTP " + res.status);
          return res.blob();
        })
        .then(blob => {
          if (ttsBlobCache.size >= MAX_TTS_BLOB_CACHE) {
            ttsBlobCache.delete(ttsBlobCache.keys().next().value);
          }
          ttsBlobCache.set(clientKey, blob);
          playBlob(blob);
        })
        .catch(() => {
          if (mySeq !== speakSeq || finished) return;
          speakWithBrowser(spoken, persona, mySeq, safeFinish);
        });
      return;
    }

    speakWithBrowser(spoken, persona, mySeq, safeFinish);
  }

  function cancelMic() {
    setMicPermissionPending(false);
    stopWaveform();
    if (isMediaRecording && mediaRecorder) {
      abortMediaUpload = true;
      try { mediaRecorder.stop(); } catch (_) {}
      isMediaRecording = false;
      mediaChunks = [];
      releaseMediaStream();
    } else if (mediaStream) {
      releaseMediaStream();
    }
    if (isRecording && recognition) {
      try { recognition.abort(); } catch (_) {}
      isRecording = false;
    }
    setMicUi(false);
  }

  function stop(cancelActiveMic = false) {
    speakSeq += 1;
    if (doneTimer) { clearTimeout(doneTimer); doneTimer = null; }
    if (currentAudio) {
      try {
        currentAudio.onended = null;
        currentAudio.onerror = null;
        currentAudio.pause();
        currentAudio.removeAttribute("src");
        currentAudio.load?.();
      } catch (_) {}
      currentAudio = null;
    }
    if (currentAudioUrl) {
      try { URL.revokeObjectURL(currentAudioUrl); } catch (_) {}
      currentAudioUrl = null;
    }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    if (cancelActiveMic) cancelMic();
  }

  function setMicUi(active, label) {
    const btn = document.getElementById("btn-mic");
    const lbl = document.getElementById("mic-btn-label");
    if (!btn) return;
    btn.classList.toggle("recording", Boolean(active));
    if (lbl) {
      const cleaned = label ? label.replace(/^[\s⏹🎤⏳]+/g, "").trim() : "";
      if (/transcribing/i.test(cleaned)) lbl.textContent = "Wait…";
      else if (/stop/i.test(cleaned)) lbl.textContent = "Stop";
      else lbl.textContent = cleaned || (active ? "Stop" : "Speak");
      btn.setAttribute("aria-label", label ? cleaned : (active ? "Stop microphone" : "Speak answer"));
    } else {
      btn.textContent = label || (active ? "⏹ Stop Mic" : "🎤 Speak");
    }
  }

  function releaseMediaStream() {
    if (mediaStream) {
      mediaStream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
      mediaStream = null;
    }
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || "");
        const comma = res.indexOf(",");
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      reader.onerror = () => reject(new Error("Could not read recorded audio."));
      reader.readAsDataURL(blob);
    });
  }

  async function startMediaRecorderFallback(onError) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      if (onError) onError("Voice recording is not supported in this browser.");
      return;
    }
    try {
      setMicPermissionPending(true);
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      if (onError) {
        onError(
          err?.name === "NotAllowedError"
            ? "Microphone permission denied. Allow mic access in your browser settings."
            : "Could not access your microphone."
        );
      }
      return;
    } finally {
      setMicPermissionPending(false);
    }

    const preferredTypes = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4;codecs=mp4a.40.2",
      "audio/mp4",
      "audio/ogg;codecs=opus"
    ];
    const mimeType = preferredTypes.find(t => {
      try { return window.MediaRecorder.isTypeSupported(t); } catch (_) { return false; }
    }) || "";

    mediaChunks = [];
    abortMediaUpload = false;
    try {
      mediaRecorder = mimeType ? new window.MediaRecorder(mediaStream, { mimeType }) : new window.MediaRecorder(mediaStream);
    } catch (_) {
      releaseMediaStream();
      if (onError) onError("Could not start audio recorder.");
      return;
    }

    mediaRecorder.ondataavailable = ev => {
      if (ev.data && ev.data.size > 0) mediaChunks.push(ev.data);
    };

    mediaRecorder.onerror = () => {
      releaseMediaStream();
      isMediaRecording = false;
      mediaChunks = [];
      setMicUi(false);
      if (onError) onError("Audio recording interrupted. Please try again.");
    };

    mediaRecorder.onstop = async () => {
      const wasAborted = abortMediaUpload;
      abortMediaUpload = false;
      const actualMime = mediaRecorder?.mimeType || mimeType || "audio/webm";
      const chunks = mediaChunks;
      mediaChunks = [];
      stopWaveform();
      releaseMediaStream();
      isMediaRecording = false;

      if (wasAborted) {
        setMicUi(false);
        return;
      }

      if (!chunks.length) {
        setMicUi(false);
        if (onError) onError("No audio captured. Please try speaking again.");
        return;
      }

      const blob = new Blob(chunks, { type: actualMime });
      if (blob.size < 500) {
        setMicUi(false);
        if (onError) onError("Recording was too short. Hold and speak your answer before stopping.");
        return;
      }
      setMicUi(false, "⏳ Transcribing...");
      try {
        const base64 = await blobToBase64(blob);
        const data = await global.API.transcribeAudio(base64, actualMime);
        const box = document.getElementById("answer-input");
        const transcript = String(data?.transcript || "").trim();
        if (transcript && box) {
          box.value = box.value ? `${box.value.trim()} ${transcript}` : transcript;
        } else if (onError) {
          onError("No clear speech heard. Please try again.");
        }
      } catch (err) {
        if (onError) onError(err.message || "Audio transcription failed.");
      } finally {
        setMicUi(false);
      }
    };

    isMediaRecording = true;
    setMicUi(true, "⏹ Stop & Transcribe");
    startWaveform(mediaStream, false);
    try {
      mediaRecorder.start(250);
    } catch (_) {
      stopWaveform();
      releaseMediaStream();
      isMediaRecording = false;
      setMicUi(false);
      if (onError) onError("Could not start audio recording.");
    }
  }

  function toggleMic(onError) {
    unlock();
    // Release interviewer TTS before listening so the mic captures cleanly.
    stop(false);

    // Stop active MediaRecorder fallback if currently recording.
    if (isMediaRecording && mediaRecorder) {
      try {
        if (typeof mediaRecorder.requestData === "function" && mediaRecorder.state === "recording") {
          mediaRecorder.requestData();
        }
        mediaRecorder.stop();
      } catch (_) {
        isMediaRecording = false;
        releaseMediaStream();
        setMicUi(false);
      }
      return;
    }

    // Stop active Web Speech session if currently recording.
    if (isRecording && recognition) {
      try { recognition.stop(); } catch (_) {}
      return;
    }

    const preferServerStt = global.AppConfig?.sttProvider === "elevenlabs" || global.AppConfig?.sttProvider === "groq";
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (preferServerStt || !SR) {
      startMediaRecorderFallback(onError);
      return;
    }

    const box = document.getElementById("answer-input");
    const base = box && box.value ? box.value.trim() + " " : "";
    let finalText = "";
    let switchedToFallback = false;

    recognition = new SR();
    recognition.lang = "en-IN";
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => {
      setMicPermissionPending(false);
      isRecording = true;
      setMicUi(true, "⏹ Stop Mic");
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        navigator.mediaDevices.getUserMedia({ audio: true })
          .then(s => { if (isRecording) startWaveform(s, true); else s.getTracks().forEach(t => t.stop()); })
          .catch(() => {});
      }
    };

    recognition.onresult = ev => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const piece = ev.results[i][0]?.transcript || "";
        if (ev.results[i].isFinal) finalText += piece + " ";
        else interim += piece;
      }
      if (box) box.value = (base + finalText + interim).replace(/\s{2,}/g, " ");
    };

    recognition.onerror = ev => {
      setMicPermissionPending(false);
      const code = ev?.error || "";
      if (code === "not-allowed" || code === "audio-capture") {
        if (onError) {
          onError(
            code === "not-allowed"
              ? "Microphone permission denied. Allow mic access in your browser settings."
              : "No microphone detected. Check your audio input device."
          );
        }
        return;
      }
      // Browser Web Speech often fails with "network" or "service-not-allowed" (e.g. Brave / offline SR).
      // Automatically switch to MediaRecorder + server-side AI transcription!
      if ((code === "network" || code === "service-not-allowed") && !switchedToFallback) {
        switchedToFallback = true;
        try { recognition.abort(); } catch (_) {}
        if (onError) onError("Live dictation blocked by browser — switching to AI voice transcription...");
        setTimeout(() => startMediaRecorderFallback(onError), 120);
        return;
      }
      if (code === "no-speech" && onError) {
        onError("No speech detected. Speak closer to your microphone and try again.");
      }
    };

    recognition.onend = () => {
      setMicPermissionPending(false);
      stopWaveform();
      isRecording = false;
      if (!switchedToFallback) setMicUi(false);
    };

    try {
      setMicPermissionPending(true);
      recognition.start();
    } catch (_) {
      setMicPermissionPending(false);
      isRecording = false;
      startMediaRecorderFallback(onError);
    }
  }

  global.SpeechEngine = { PERSONAS, unlock, speak, stop, cancelMic, toggleMic, cleanForSpeech, isRequestingMicPermission, runMicCheck, stopWaveform };
})(window);