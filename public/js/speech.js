(function (global) {
  const PERSONAS = {
    hr: { id: "hr", name: "Rohan Kulkarni", role: "HR", tone: "Soothing", rate: 0.82, pitch: 0.94, volume: 0.88, voicePref: ["daniel", "rishi", "samantha", "karen", "natural"] },
    banker: { id: "banker", name: "Daniel Mercer", role: "Banker", tone: "In a Hurry", rate: 1.48, pitch: 1.06, volume: 0.95, voicePref: ["david", "fred", "aaron", "google us"] },
    audit: { id: "audit", name: "Vikram Deshmukh", role: "Audit Expert", tone: "Deep", rate: 0.88, pitch: 0.55, volume: 1.0, voicePref: ["george", "mark", "alex", "ravi", "male"] }
  };

  let speechUnlocked = false, cachedVoices = [], recognition = null, isRecording = false, doneTimer = null, speakSeq = 0;
  let mediaRecorder = null, mediaStream = null, mediaChunks = [], isMediaRecording = false;
  let currentAudio = null, currentAudioUrl = null;
  function refreshVoices() { if ("speechSynthesis" in window) cachedVoices = window.speechSynthesis.getVoices() || []; }
  if ("speechSynthesis" in window) { refreshVoices(); window.speechSynthesis.onvoiceschanged = refreshVoices; }

  function unlock() {
    if (speechUnlocked || !("speechSynthesis" in window)) return;
    try { const p = new SpeechSynthesisUtterance(""); p.volume = 0; window.speechSynthesis.speak(p); speechUnlocked = true; } catch (_) {}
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
      // Strip any leading question code / number like "IB1.", "FP3:", "AU6 -", "Q1.", "1)"
      .replace(/^\s*(?:(?:IB|FP|AU|Q)\s*\d+|\d+)\s*[\.\):\-–—]\s*/i, "")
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
          if (mySeq !== speakSeq || finished) return;
          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          currentAudio = audio;
          currentAudioUrl = url;
          audio.onended = () => {
            if (currentAudio === audio) {
              try { URL.revokeObjectURL(url); } catch (_) {}
              currentAudio = null;
              currentAudioUrl = null;
            }
            safeFinish();
          };
          audio.onerror = () => {
            if (currentAudio === audio) {
              try { URL.revokeObjectURL(url); } catch (_) {}
              currentAudio = null;
              currentAudioUrl = null;
            }
            speakWithBrowser(spoken, persona, mySeq, safeFinish);
          };
          audio.play().catch(() => {
            try { URL.revokeObjectURL(url); } catch (_) {}
            currentAudio = null;
            currentAudioUrl = null;
            speakWithBrowser(spoken, persona, mySeq, safeFinish);
          });
        })
        .catch(() => {
          if (mySeq !== speakSeq || finished) return;
          speakWithBrowser(spoken, persona, mySeq, safeFinish);
        });
      return;
    }

    speakWithBrowser(spoken, persona, mySeq, safeFinish);
  }

  function stop() {
    speakSeq += 1;
    if (doneTimer) { clearTimeout(doneTimer); doneTimer = null; }
    if (currentAudio) {
      try { currentAudio.pause(); currentAudio.src = ""; } catch (_) {}
      currentAudio = null;
    }
    if (currentAudioUrl) {
      try { URL.revokeObjectURL(currentAudioUrl); } catch (_) {}
      currentAudioUrl = null;
    }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }

  function setMicUi(active, label) {
    const btn = document.getElementById("btn-mic");
    if (!btn) return;
    btn.classList.toggle("recording", Boolean(active));
    btn.textContent = label || (active ? "⏹ Stop Mic" : "🎤 Speak");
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
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      if (onError) {
        onError(
          err?.name === "NotAllowedError"
            ? "Microphone permission denied. Allow mic access in your browser address bar."
            : "Could not access your microphone."
        );
      }
      return;
    }

    const preferredTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    const mimeType = preferredTypes.find(t => {
      try { return window.MediaRecorder.isTypeSupported(t); } catch (_) { return false; }
    }) || "";

    mediaChunks = [];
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

    mediaRecorder.onstop = async () => {
      const actualMime = mediaRecorder?.mimeType || mimeType || "audio/webm";
      releaseMediaStream();
      isMediaRecording = false;

      if (!mediaChunks.length) {
        setMicUi(false);
        if (onError) onError("No audio captured. Please try speaking again.");
        return;
      }

      const blob = new Blob(mediaChunks, { type: actualMime });
      mediaChunks = [];
      if (blob.size < 2000) {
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
    mediaRecorder.start(250);
  }

  function toggleMic(onError) {
    unlock();
    // Release interviewer TTS before listening so the mic captures cleanly.
    stop();

    // Stop active MediaRecorder fallback if currently recording.
    if (isMediaRecording && mediaRecorder) {
      try { mediaRecorder.stop(); } catch (_) { isMediaRecording = false; releaseMediaStream(); setMicUi(false); }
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
      isRecording = true;
      setMicUi(true, "⏹ Stop Mic");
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
      const code = ev?.error || "";
      if (code === "not-allowed" || code === "audio-capture") {
        if (onError) {
          onError(
            code === "not-allowed"
              ? "Microphone permission denied. Allow mic access in your browser address bar."
              : "No microphone detected. Check your audio input device."
          );
        }
        return;
      }
      // Browser Web Speech often fails with "network" or "service-not-allowed" (e.g. Brave / offline SR).
      // Automatically switch to MediaRecorder + Gemini server-side transcription!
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
      isRecording = false;
      if (!switchedToFallback) setMicUi(false);
    };

    try {
      recognition.start();
    } catch (_) {
      isRecording = false;
      startMediaRecorderFallback(onError);
    }
  }

  global.SpeechEngine = { PERSONAS, unlock, speak, stop, toggleMic, cleanForSpeech };
})(window);