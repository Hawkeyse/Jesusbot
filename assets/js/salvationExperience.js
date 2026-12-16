(() => {
  const prayer = window.SalvationPrayer;
  if (!prayer) throw new Error('The salvation prayer content did not load.');

  const apiBase = window.JESUSBOT_API_URL;
  const authLoading = document.getElementById('salvation-auth-loading');
  const signInGate = document.getElementById('salvation-sign-in-gate');
  const signInMessage = document.getElementById('salvation-sign-in-message');
  const signInButton = document.getElementById('salvation-sign-in-button');
  const salvationExperience = document.getElementById('salvation-experience');
  const reflectionStage = document.getElementById('salvation-reflection-stage');
  const prayerChoiceStage = document.getElementById('prayer-choice-stage');
  const modeChoices = document.getElementById('prayer-modes');
  const prayerPreparation = document.getElementById('prayer-preparation');
  const prayerLoading = document.getElementById('prayer-loading');
  const prayerLoadError = document.getElementById('prayer-load-error');
  const prayerLoadErrorMessage = document.getElementById('prayer-load-error-message');
  const prayerFallbackNotice = document.getElementById('prayer-fallback-notice');
  const flow = document.getElementById('prayer-flow');
  const completion = document.getElementById('prayer-completion');
  const sentenceElement = document.getElementById('prayer-sentence');
  const sectionTitleElement = document.getElementById('prayer-section-title');
  const statusElement = document.getElementById('prayer-status');
  const progressElement = document.getElementById('prayer-progress');
  const stepLabel = document.getElementById('prayer-step-label');
  const progressPercent = document.getElementById('prayer-progress-percent');
  const modeLabel = document.getElementById('prayer-mode-label');
  const pauseButton = document.getElementById('prayer-pause');
  const replayButton = document.getElementById('prayer-replay');
  const fallbackButton = document.getElementById('prayer-text-fallback');
  const retryMicrophoneButton = document.getElementById('prayer-retry-microphone');
  const finishReadingButton = document.getElementById('prayer-finish-reading');
  const beginPrayerButton = document.getElementById('begin-prayer');
  const prayerPrivacyNote = document.getElementById('prayer-privacy-note');
  const prayerForYouElement = document.getElementById('prayer-for-you');
  const hearPrayerForYouButton = document.getElementById('hear-prayer-for-you');
  const canvas = document.getElementById('salvation-card');
  const context = canvas.getContext('2d');
  const photoStatus = document.getElementById('photo-status');
  const photoUpload = document.getElementById('photo-upload');
  const useDiscordPhotoButton = document.getElementById('photo-use-discord');
  const saveButton = document.getElementById('save-card');
  const shareButton = document.getElementById('share-card');

  if (!context) throw new Error('Your browser does not support completion card previews.');

  const recognitionConstructor = window.SpeechRecognition || window.webkitSpeechRecognition;
  let prayerSections = [];
  let prayerForYou = '';
  let prayerSessionId = '';
  let prayerModesUnlocked = false;
  let mode = null;
  let sentenceIndex = 0;
  let isPaused = false;
  let textFallback = false;
  let recognition = null;
  let voiceAdvanceTimer = null;
  let recognitionRestartTimer = null;
  let silenceTimer = null;
  let silenceReminderShown = false;
  let microphoneUnavailable = false;
  let speechRequestId = 0;
  let speechAudio = null;
  let speechObjectUrl = null;
  let signedInUser = null;
  let selectedPhotoUrl = null;
  let uploadedPhotoUrl = null;
  let photoChoiceMade = false;
  let cardBlob = null;

  function setStatus(message) {
    statusElement.textContent = message;
  }

  function stopVoice() {
    speechRequestId += 1;
    if (voiceAdvanceTimer) {
      clearTimeout(voiceAdvanceTimer);
      voiceAdvanceTimer = null;
    }
    if (recognitionRestartTimer) {
      clearTimeout(recognitionRestartTimer);
      recognitionRestartTimer = null;
    }
    if (silenceTimer) {
      clearTimeout(silenceTimer);
      silenceTimer = null;
    }
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try { recognition.abort(); } catch {}
      recognition = null;
    }
    if (speechAudio) {
      speechAudio.onended = null;
      speechAudio.onerror = null;
      speechAudio.pause();
      speechAudio.src = '';
      speechAudio = null;
    }
    if (speechObjectUrl) {
      URL.revokeObjectURL(speechObjectUrl);
      speechObjectUrl = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }

  function animateSentence(text) {
    sentenceElement.replaceChildren();
    const line = document.createElement('span');
    line.className = 'sentence-line';
    let wordIndex = 0;
    for (const token of text.split(/(\s+)/)) {
      if (!token) continue;
      if (/^\s+$/.test(token)) {
        line.append(document.createTextNode(token));
        continue;
      }
      const word = document.createElement('span');
      word.className = 'sentence-word';
      word.style.setProperty('--word-delay', `${Math.min(wordIndex * 38, 380)}ms`);
      word.textContent = token;
      line.append(word);
      wordIndex += 1;
    }
    sentenceElement.append(line);
    sentenceElement.classList.remove('is-animating');
    void sentenceElement.offsetWidth;
    sentenceElement.classList.add('is-animating');
  }

  function resetSilenceTimer() {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceReminderShown = false;
    silenceTimer = setTimeout(() => {
      silenceTimer = null;
      if (!mode || isPaused || textFallback || microphoneUnavailable) return;
      silenceReminderShown = true;
      setStatus('I have not heard your voice for five minutes. When you are ready, please say this line aloud. I will keep listening.');
    }, 5 * 60 * 1000);
  }

  function showListeningStatus() {
    setStatus(silenceReminderShown
      ? 'I have not heard your voice for five minutes. When you are ready, say this line clearly at your own pace. I will keep listening.'
      : mode === 'voice'
        ? 'Listening now. Repeat the spoken line clearly when you are ready.'
        : 'Listening now. Read this line aloud clearly, at your own pace.');
  }

  function renderProgress() {
    const total = prayerSections.length;
    const percent = Math.round(((sentenceIndex + 1) / total) * 100);
    progressElement.max = total;
    progressElement.value = sentenceIndex + 1;
    stepLabel.textContent = `Sentence ${sentenceIndex + 1} of ${total}`;
    progressPercent.textContent = `${percent}%`;
    pauseButton.innerHTML = isPaused
      ? '<svg class="button-icon" viewBox="0 0 24 24"><path d="m8 5 11 7-11 7V5Z"></path></svg> Resume'
      : '<svg class="button-icon" viewBox="0 0 24 24"><path d="M8 5v14m8-14v14"></path></svg> Pause';
  }

  function startListening() {
    if (!mode || isPaused || textFallback) return;
    if (recognitionRestartTimer) {
      clearTimeout(recognitionRestartTimer);
      recognitionRestartTimer = null;
    }
    if (!recognitionConstructor) {
      microphoneUnavailable = true;
      if (silenceTimer) {
        clearTimeout(silenceTimer);
        silenceTimer = null;
      }
      fallbackButton.hidden = false;
      setStatus('This browser does not support microphone speech recognition. Try an up-to-date browser, or choose Read without microphone.');
      return;
    }

    try {
      if (recognition) {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        try { recognition.abort(); } catch {}
        recognition = null;
      }
      microphoneUnavailable = false;
      retryMicrophoneButton.hidden = true;
      fallbackButton.hidden = true;
      if (!silenceTimer && !silenceReminderShown) resetSilenceTimer();
      recognition = new recognitionConstructor();
      recognition.lang = 'en-US';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      let accepted = false;
      recognition.onaudiostart = () => {
        retryMicrophoneButton.hidden = true;
        fallbackButton.hidden = true;
        setStatus('Microphone is active. Read the whole highlighted line aloud, then pause briefly.');
      };
      recognition.onspeechstart = () => {
        setStatus('I can hear you. Keep reading the full line aloud.');
      };
      recognition.onresult = event => {
        const result = event.results?.[event.resultIndex];
        const transcript = result?.[0]?.transcript?.trim() || '';
        if (transcript) {
          const reminderWasShown = silenceReminderShown;
          resetSilenceTimer();
          if (reminderWasShown) showListeningStatus();
          if (!result.isFinal) {
            setStatus('I can hear you. Keep reading the full line, then pause briefly.');
          }
        }
        if (!result?.isFinal || accepted) return;
        if (prayer.isSentenceRecognized(prayerSections[sentenceIndex].sentence, transcript)) {
          accepted = true;
          fallbackButton.hidden = true;
          retryMicrophoneButton.hidden = true;
          setStatus('Well said. Moving gently to the next line…');
          voiceAdvanceTimer = setTimeout(() => {
            voiceAdvanceTimer = null;
            advance();
          }, 650);
        } else {
          setStatus('I heard you, but missed some words. Please read the whole highlighted line and pause at the end.');
        }
      };
      recognition.onspeechend = () => {
        setStatus('I heard you. Checking that line…');
      };
      recognition.onerror = event => {
        const permissionError = ['not-allowed', 'service-not-allowed', 'audio-capture'].includes(event.error);
        if (permissionError) {
          microphoneUnavailable = true;
          if (silenceTimer) {
            clearTimeout(silenceTimer);
            silenceTimer = null;
          }
          fallbackButton.hidden = false;
          retryMicrophoneButton.hidden = false;
          setStatus(event.error === 'audio-capture'
            ? 'I could not find a working microphone. Check your device audio settings, then try the microphone again.'
            : 'Microphone permission is blocked. Allow microphone access for this site, then try again.');
        } else if (event.error === 'network') {
          microphoneUnavailable = true;
          retryMicrophoneButton.hidden = false;
          fallbackButton.hidden = false;
          setStatus('The browser speech service could not connect. Check your connection and try the microphone again.');
        } else if (event.error === 'no-speech') {
          setStatus('I have not heard you yet. Read the full line aloud and pause briefly at the end.');
        } else if (event.error !== 'aborted') {
          setStatus('I am reconnecting to your microphone. Please keep speaking when you are ready.');
        }
      };
      recognition.onend = () => {
        recognition = null;
        if (!isPaused && mode && !textFallback && !microphoneUnavailable && !voiceAdvanceTimer) {
          recognitionRestartTimer = setTimeout(() => {
            recognitionRestartTimer = null;
            startListening();
          }, 600);
        }
      };
      showListeningStatus();
      recognition.start();
    } catch (error) {
      console.error('[salvation] Could not start browser speech recognition:', error);
      microphoneUnavailable = true;
      if (silenceTimer) {
        clearTimeout(silenceTimer);
        silenceTimer = null;
      }
      fallbackButton.hidden = false;
      retryMicrophoneButton.hidden = false;
      setStatus('Voice recognition could not start. Choose Read without microphone to continue one line at a time.');
    }
  }

  function speakWithBrowser(text, onEnd) {
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      setStatus('Spoken audio is not available. Read the line above and repeat it aloud.');
      if (onEnd) startListening();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const englishVoices = voices.filter(voice => /^en(-|_)/i.test(voice.lang));
    const preferredVoice = englishVoices.find(voice => /aria|jenny|samantha|google us english|natural/i.test(voice.name))
      || englishVoices.find(voice => /united states|united kingdom/i.test(voice.name))
      || englishVoices[0];
    if (preferredVoice) utterance.voice = preferredVoice;
    utterance.lang = preferredVoice?.lang || 'en-US';
    utterance.rate = 0.85;
    utterance.pitch = 1;
    utterance.onend = onEnd;
    utterance.onerror = () => {
      setStatus('Spoken audio is unavailable. Read the line above and repeat it aloud.');
      if (onEnd) startListening();
    };
    window.speechSynthesis.speak(utterance);
  }

  async function playGeneratedSpeech(text, onEnd) {
    stopVoice();
    const requestId = speechRequestId;
    try {
      const response = await fetch(`${apiBase}/api/salvation/speech`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: prayerSessionId, text })
      });
      if (!response.ok) throw new Error('Spoken prayer audio could not be prepared.');
      const audioBlob = await response.blob();
      if (requestId !== speechRequestId || (onEnd && (isPaused || !mode))) return;
      speechObjectUrl = URL.createObjectURL(audioBlob);
      speechAudio = new Audio(speechObjectUrl);
      speechAudio.onended = () => {
        if (speechObjectUrl) URL.revokeObjectURL(speechObjectUrl);
        speechObjectUrl = null;
        speechAudio = null;
        if (onEnd) onEnd();
      };
      speechAudio.onerror = () => {
        if (requestId !== speechRequestId) return;
        stopVoice();
        speakWithBrowser(text, onEnd);
      };
      await speechAudio.play();
    } catch (error) {
      console.warn('[salvation] OpenAI speech unavailable; using browser speech:', error);
      speakWithBrowser(text, onEnd);
    }
  }

  function renderSentence() {
    const section = prayerSections[sentenceIndex];
    sectionTitleElement.textContent = section.title;
    animateSentence(section.sentence);
    renderProgress();
    pauseButton.hidden = textFallback;
    replayButton.hidden = textFallback;
    finishReadingButton.hidden = !textFallback;
    fallbackButton.hidden = textFallback || !recognitionConstructor;
    retryMicrophoneButton.hidden = textFallback || !microphoneUnavailable;
    if (textFallback) {
      const isLastLine = sentenceIndex === prayerSections.length - 1;
      const finishIcon = finishReadingButton.querySelector('svg');
      finishReadingButton.replaceChildren(
        finishIcon,
        document.createTextNode(isLastLine ? 'Finish prayer' : 'Next line')
      );
      setStatus(isLastLine
        ? 'Read this final line at your own pace. Finish when you are ready.'
        : 'Read this line at your own pace. Continue when you are ready.');
    } else if (mode === 'voice' && !isPaused) {
      setStatus('Listen to the prayer, then repeat the line aloud.');
      void playGeneratedSpeech(section.sentence, startListening);
    } else if (!isPaused && mode) {
      startListening();
    }
  }

  function showCompletion() {
    stopVoice();
    flow.hidden = true;
    completion.hidden = false;
    prayerForYouElement.textContent = prayerForYou;
    void generateCard();
    completion.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function advance() {
    if (isPaused) return;
    if (sentenceIndex + 1 >= prayerSections.length) {
      showCompletion();
      return;
    }
    sentenceIndex += 1;
    renderSentence();
  }

  function beginPrayer(selectedMode) {
    stopVoice();
    mode = selectedMode;
    sentenceIndex = 0;
    isPaused = false;
    textFallback = false;
    silenceReminderShown = false;
    microphoneUnavailable = false;
    reflectionStage.hidden = true;
    prayerChoiceStage.hidden = true;
    modeChoices.hidden = true;
    completion.hidden = true;
    flow.hidden = false;
    sentenceElement.hidden = false;
    sectionTitleElement.hidden = false;
    progressElement.hidden = false;
    document.querySelector('.progress-row').hidden = false;
    fallbackButton.hidden = !recognitionConstructor;
    retryMicrophoneButton.hidden = true;
    modeLabel.textContent = mode === 'voice' ? 'Listen & repeat' : 'Read & repeat';
    renderSentence();
    flow.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function exitPrayer() {
    stopVoice();
    mode = null;
    sentenceIndex = 0;
    isPaused = false;
    textFallback = false;
    silenceReminderShown = false;
    microphoneUnavailable = false;
    flow.hidden = true;
    completion.hidden = true;
    prayerChoiceStage.hidden = false;
    modeChoices.hidden = !prayerModesUnlocked;
    sentenceElement.hidden = false;
    sectionTitleElement.hidden = false;
    progressElement.hidden = false;
    document.querySelector('.progress-row').hidden = false;
    setStatus('');
    modeChoices.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function useTextFallback() {
    stopVoice();
    textFallback = true;
    isPaused = false;
    retryMicrophoneButton.hidden = true;
    modeLabel.textContent = 'Read at your own pace';
    sentenceElement.hidden = false;
    sectionTitleElement.hidden = false;
    progressElement.hidden = false;
    document.querySelector('.progress-row').hidden = false;
    renderSentence();
  }

  function showPrayerOptions(payload, { isFallback = false, restoreFocus = false } = {}) {
    prayerSections = payload.steps;
    prayerForYou = payload.prayerForYou;
    prayerSessionId = payload.sessionId || '';
    prayerLoading.hidden = true;
    prayerLoadError.hidden = true;
    prayerFallbackNotice.hidden = !isFallback;
    prayerPreparation.hidden = !prayerModesUnlocked || !isFallback;
    prayerPrivacyNote.hidden = !prayerModesUnlocked;
    modeChoices.hidden = !prayerModesUnlocked;
    prayerPreparation.setAttribute('aria-busy', 'false');
    if (prayerModesUnlocked) {
      document.getElementById('prayer-mode-title').focus();
      prayerChoiceStage.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (restoreFocus) {
      document.getElementById('prayer-loading').focus();
    }
  }

  function openPrayerModes() {
    prayerModesUnlocked = true;
    reflectionStage.hidden = true;
    prayerChoiceStage.hidden = false;
    beginPrayerButton.hidden = true;
    prayerPreparation.hidden = false;
    prayerPrivacyNote.hidden = false;
    if (!prayerLoading.hidden) {
      prayerLoading.focus();
      return;
    }
    if (!prayerLoadError.hidden) {
      prayerLoadError.focus();
      return;
    }
    if (prayerSections.length) {
      prayerPreparation.hidden = prayerFallbackNotice.hidden;
      modeChoices.hidden = false;
      document.getElementById('prayer-mode-title').focus();
      prayerChoiceStage.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    void loadPrayer({ restoreFocus: true });
  }

  async function loadPrayer({ restoreFocus = false } = {}) {
    prayerLoading.hidden = false;
    prayerLoadError.hidden = true;
    prayerFallbackNotice.hidden = true;
    modeChoices.hidden = true;
    prayerPreparation.hidden = !prayerModesUnlocked;
    prayerPrivacyNote.hidden = !prayerModesUnlocked;
    prayerPreparation.setAttribute('aria-busy', 'true');
    if (restoreFocus && prayerModesUnlocked) prayerLoading.focus();
    let responseReceived = false;
    try {
      const response = await fetch(`${apiBase}/api/salvation/prayer`, { method: 'POST' });
      responseReceived = true;
      if ([502, 503].includes(response.status)) {
        console.warn(`[salvation] Prayer service returned ${response.status}; using the built-in prayer.`);
        showPrayerOptions(prayer.getFallbackPrayer(), { isFallback: true, restoreFocus });
        return;
      }

      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not prepare your prayer.');
      if (!Array.isArray(payload.steps) || payload.steps.length !== 8
        || payload.steps.some(step => typeof step.title !== 'string' || typeof step.sentence !== 'string')
        || typeof payload.prayerForYou !== 'string'
        || typeof payload.sessionId !== 'string') {
        throw new Error('The prayer service returned an unexpected response.');
      }

      showPrayerOptions(payload, { restoreFocus });
    } catch (error) {
      if (error instanceof TypeError && !responseReceived) {
        console.warn('[salvation] Prayer service unavailable; using the built-in prayer.', error);
        showPrayerOptions(prayer.getFallbackPrayer(), { isFallback: true, restoreFocus });
        return;
      }

      console.error('[salvation] Could not load an original prayer:', error);
      prayerLoading.hidden = true;
      prayerLoadError.hidden = false;
      prayerLoadErrorMessage.textContent = error.message || 'Could not prepare your prayer right now.';
      prayerPreparation.hidden = !prayerModesUnlocked;
      prayerPreparation.setAttribute('aria-busy', 'false');
      if (restoreFocus && prayerModesUnlocked) prayerLoadError.focus();
    }
  }

  function applyDiscordProfile(user) {
    signedInUser = user;
    useDiscordPhotoButton.disabled = false;
    if (!photoChoiceMade && user.avatar) {
      const extension = user.avatar.startsWith('a_') ? 'gif' : 'png';
      selectedPhotoUrl = `https://cdn.discordapp.com/avatars/${encodeURIComponent(user.id)}/${encodeURIComponent(user.avatar)}.${extension}?size=512`;
      photoStatus.textContent = 'Your Discord profile picture is selected by default. Change it anytime below.';
    } else if (!photoChoiceMade) {
      selectedPhotoUrl = null;
      photoStatus.textContent = 'No Discord profile photo is set. You can choose a picture or continue without one.';
    }
  }

  function showSignInGate(message) {
    authLoading.hidden = true;
    signInGate.hidden = false;
    signInMessage.hidden = !message;
    signInMessage.textContent = message;
  }

  async function initializeSalvationExperience() {
    signInButton.href = `${apiBase}/api/auth/login`;
    let token = '';
    try {
      token = window.sessionStorage.getItem('jesusbot-dashboard-token') || '';
    } catch (error) {
      console.error('[salvation] Could not read the Discord sign-in:', error);
      showSignInGate('Your browser blocked sign-in storage. Enable it, then sign in with Discord to continue.');
      return;
    }

    if (!token) {
      showSignInGate('');
      return;
    }

    try {
      const response = await fetch(`${apiBase}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (response.status === 401) {
        try {
          window.sessionStorage.removeItem('jesusbot-dashboard-token');
        } catch (error) {
          console.warn('[salvation] Could not clear an expired Discord sign-in:', error);
        }
        throw new Error('Your Discord sign-in has expired. Please sign in again to continue.');
      }
      if (!response.ok) {
        throw new Error('We could not verify your Discord sign-in. Please try again.');
      }

      const user = await response.json();
      if (!user || typeof user.id !== 'string') {
        throw new Error('Discord returned an unexpected sign-in response.');
      }

      applyDiscordProfile(user);
      authLoading.hidden = true;
      signInGate.hidden = true;
      salvationExperience.hidden = false;
      await loadPrayer();
    } catch (error) {
      console.error('[salvation] Could not verify Discord sign-in:', error);
      showSignInGate(error instanceof TypeError
        ? 'We could not reach Discord sign-in verification. Check your connection and try again.'
        : error.message || 'Please sign in with Discord to continue.');
    }
  }

  function loadImage(source, crossOrigin = false) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      if (crossOrigin) image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not load the selected image.'));
      image.src = source;
    });
  }

  function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight) {
    const words = text.split(/\s+/);
    let line = '';
    const lines = [];
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
    lines.forEach((value, index) => ctx.fillText(value, x, y + index * lineHeight));
    return lines.length;
  }

  function drawRoundedRect(ctx, x, y, rectWidth, rectHeight, radius) {
    const r = Math.min(radius, rectWidth / 2, rectHeight / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + rectWidth - r, y);
    ctx.quadraticCurveTo(x + rectWidth, y, x + rectWidth, y + r);
    ctx.lineTo(x + rectWidth, y + rectHeight - r);
    ctx.quadraticCurveTo(x + rectWidth, y + rectHeight, x + rectWidth - r, y + rectHeight);
    ctx.lineTo(x + r, y + rectHeight);
    ctx.quadraticCurveTo(x, y + rectHeight, x, y + rectHeight - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawImageCover(ctx, image, x, y, drawWidth, drawHeight, focalY = .5) {
    const scale = Math.max(drawWidth / image.width, drawHeight / image.height);
    const sourceWidth = drawWidth / scale;
    const sourceHeight = drawHeight / scale;
    const sourceX = (image.width - sourceWidth) / 2;
    const sourceY = Math.max(0, Math.min(
      image.height - sourceHeight,
      image.height * focalY - sourceHeight / 2
    ));
    ctx.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, x, y, drawWidth, drawHeight);
  }

  async function generateCard() {
    const width = canvas.width;
    const height = canvas.height;
    context.clearRect(0, 0, width, height);
    context.save();
    drawRoundedRect(context, 0, 0, width, height, 42);
    context.clip();

    const paper = context.createLinearGradient(0, 0, width, height);
    paper.addColorStop(0, '#fbf9f2');
    paper.addColorStop(1, '#edf3ed');
    context.fillStyle = paper;
    context.fillRect(0, 0, width, height);

    let landscape;
    try {
      landscape = await loadImage('assets/images/salvation-journey.jpg');
    } catch (error) {
      console.warn('[salvation] Card landscape could not be loaded:', error);
    }

    const headerHeight = 470;
    const header = context.createLinearGradient(0, 0, width, headerHeight);
    header.addColorStop(0, '#12362f');
    header.addColorStop(1, '#24564b');
    context.fillStyle = header;
    context.fillRect(0, 0, width, headerHeight);
    if (landscape) drawImageCover(context, landscape, 0, 0, width, headerHeight, .48);

    const shade = context.createLinearGradient(0, 0, 0, headerHeight);
    shade.addColorStop(0, 'rgba(9,28,25,.54)');
    shade.addColorStop(.58, 'rgba(9,28,25,.31)');
    shade.addColorStop(1, 'rgba(9,28,25,.66)');
    context.fillStyle = shade;
    context.fillRect(0, 0, width, headerHeight);

    context.strokeStyle = 'rgba(240,211,145,.55)';
    context.lineWidth = 2;
    context.beginPath();
    context.arc(width - 42, 34, 214, .25, 1.8);
    context.stroke();

    context.fillStyle = paper;
    context.beginPath();
    context.moveTo(0, 395);
    context.bezierCurveTo(width * .18, 430, width * .34, 451, width * .51, 429);
    context.bezierCurveTo(width * .72, 400, width * .85, 390, width, 425);
    context.lineTo(width, height);
    context.lineTo(0, height);
    context.closePath();
    context.fill();

    context.fillStyle = 'rgba(40,124,115,.045)';
    context.beginPath();
    context.arc(-50, 900, 245, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.arc(width + 46, 930, 210, 0, Math.PI * 2);
    context.fill();

    const badgeWidth = 330;
    drawRoundedRect(context, (width - badgeWidth) / 2, 45, badgeWidth, 42, 21);
    context.fillStyle = 'rgba(255,255,255,.09)';
    context.fill();
    context.strokeStyle = 'rgba(255,255,255,.19)';
    context.lineWidth = 1;
    context.stroke();
    context.fillStyle = '#e5c777';
    context.font = '700 18px "Inter", sans-serif';
    context.textAlign = 'center';
    context.fillText('A NEW BEGINNING', width / 2, 72);

    context.fillStyle = '#fffdf6';
    context.font = '700 48px "Playfair Display", Georgia, serif';
    context.fillText('I HAVE GIVEN MY LIFE', width / 2, 164);
    context.fillText('TO CHRIST', width / 2, 222);
    context.fillStyle = '#e5c777';
    context.fillRect(width / 2 - 38, 253, 76, 2);

    const photoSize = 270;
    const photoY = 335;
    const photoCenterY = photoY + photoSize / 2;

    context.save();
    context.shadowColor = 'rgba(18,54,47,.22)';
    context.shadowBlur = 24;
    context.shadowOffsetY = 9;
    context.fillStyle = '#fffdf8';
    context.beginPath();
    context.arc(width / 2, photoCenterY, photoSize / 2 + 13, 0, Math.PI * 2);
    context.fill();
    context.restore();

    let selectedPhoto = null;
    if (selectedPhotoUrl) {
      try {
        selectedPhoto = await loadImage(
          selectedPhotoUrl,
          selectedPhotoUrl.startsWith('https://cdn.discordapp.com/')
        );
      } catch (error) {
        console.warn('[salvation] Could not use the selected card photo:', error);
        selectedPhotoUrl = null;
        photoStatus.textContent = 'That photo could not be loaded for the card. Choose a different picture or continue without one.';
      }
    }

    if (selectedPhoto) {
      context.save();
      context.beginPath();
      context.arc(width / 2, photoCenterY, photoSize / 2, 0, Math.PI * 2);
      context.clip();
      const scale = Math.max(photoSize / selectedPhoto.width, photoSize / selectedPhoto.height);
      const imageWidth = selectedPhoto.width * scale;
      const imageHeight = selectedPhoto.height * scale;
      context.drawImage(selectedPhoto, (width - imageWidth) / 2, photoY + (photoSize - imageHeight) / 2, imageWidth, imageHeight);
      context.restore();
    } else {
      const halo = context.createRadialGradient(width / 2 - 30, photoY + 72, 12, width / 2, photoCenterY, photoSize / 2);
      halo.addColorStop(0, '#f9fbf5');
      halo.addColorStop(1, '#dceae0');
      context.fillStyle = halo;
      context.beginPath();
      context.arc(width / 2, photoCenterY, photoSize / 2, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = 'rgba(40,124,115,.13)';
      context.lineWidth = 2;
      context.beginPath();
      context.arc(width / 2, photoCenterY, photoSize / 2 - 18, 0, Math.PI * 2);
      context.stroke();
      context.strokeStyle = '#287c73';
      context.lineWidth = 12;
      context.lineCap = 'round';
      context.beginPath();
      context.moveTo(width / 2, photoY + 82);
      context.lineTo(width / 2, photoY + 188);
      context.moveTo(width / 2 - 34, photoY + 117);
      context.lineTo(width / 2 + 34, photoY + 117);
      context.stroke();
    }

    context.strokeStyle = '#d7a64e';
    context.lineWidth = 6;
    context.beginPath();
    context.arc(width / 2, photoCenterY, photoSize / 2 + 8, 0, Math.PI * 2);
    context.stroke();
    context.strokeStyle = 'rgba(255,255,255,.9)';
    context.lineWidth = 2;
    context.beginPath();
    context.arc(width / 2, photoCenterY, photoSize / 2 + 15, 0, Math.PI * 2);
    context.stroke();

    const displayName = signedInUser?.global_name || signedInUser?.username || 'A beloved child of God';
    context.fillStyle = '#19332f';
    context.font = '400 47px "Playfair Display", Georgia, serif';
    context.textAlign = 'center';
    const nameY = photoY + photoSize + 74;
    const nameLines = drawWrappedText(context, displayName, width / 2, nameY, width - 150, 54);
    const dateY = nameY + nameLines * 54 + 10;
    context.fillStyle = '#63756a';
    context.font = '400 20px "Inter", sans-serif';
    context.fillText(new Date().toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    }), width / 2, dateY);

    const affirmationY = dateY + 34;
    const affirmationWidth = 370;
    drawRoundedRect(context, (width - affirmationWidth) / 2, affirmationY - 25, affirmationWidth, 38, 19);
    context.fillStyle = 'rgba(40,124,115,.08)';
    context.fill();
    context.fillStyle = '#3b7564';
    context.font = '700 16px "Inter", sans-serif';
    context.fillText('LOVED  ·  FORGIVEN  ·  MADE NEW', width / 2, affirmationY);

    const quoteX = 88;
    const quoteY = affirmationY + 43;
    const quoteWidth = width - quoteX * 2;
    const quoteHeight = 260;
    drawRoundedRect(context, quoteX, quoteY, quoteWidth, quoteHeight, 24);
    const quotePanel = context.createLinearGradient(quoteX, quoteY, quoteX + quoteWidth, quoteY + quoteHeight);
    quotePanel.addColorStop(0, '#fffdf8');
    quotePanel.addColorStop(1, '#f4f7f0');
    context.fillStyle = quotePanel;
    context.fill();
    context.strokeStyle = 'rgba(183,153,95,.32)';
    context.lineWidth = 1.5;
    context.stroke();
    drawRoundedRect(context, quoteX + 1, quoteY + 20, 5, quoteHeight - 40, 2);
    context.fillStyle = '#d7a64e';
    context.fill();
    context.textAlign = 'center';
    context.fillStyle = '#8a672d';
    context.font = '700 15px "Inter", sans-serif';
    context.fillText('A PROMISE FOR THE JOURNEY', width / 2, quoteY + 43);
    context.fillStyle = '#355449';
    context.font = 'italic 31px "EB Garamond", Georgia, serif';
    const verse = '“Therefore if anyone is in Christ, he is a new creation. The old things have passed away. Behold, all things have become new!”';
    const verseLines = drawWrappedText(context, verse, width / 2, quoteY + 99, quoteWidth - 100, 36);
    context.fillStyle = '#8a672d';
    context.font = '700 14px "Inter", sans-serif';
    context.fillText('2 CORINTHIANS 5:17  ·  WORLD ENGLISH BIBLE', width / 2, quoteY + 99 + verseLines * 36 + 23);

    const footerRuleY = height - 157;
    context.fillStyle = 'rgba(155,132,88,.28)';
    context.fillRect(170, footerRuleY, width - 340, 1.5);

    try {
      const logo = await loadImage('assets/images/Jesusbot.jpg');
      const logoSize = 54;
      const footerY = height - 83;
      const footerStart = width / 2 - 116;
      context.save();
      context.beginPath();
      context.arc(footerStart + logoSize / 2, footerY, logoSize / 2, 0, Math.PI * 2);
      context.clip();
      context.drawImage(logo, footerStart, footerY - logoSize / 2, logoSize, logoSize);
      context.restore();
      context.fillStyle = '#153a35';
      context.font = '700 21px "Inter", sans-serif';
      context.textAlign = 'left';
      context.fillText('JesusBot', footerStart + 68, footerY - 2);
      context.fillStyle = '#7b877e';
      context.font = '400 15px "Inter", sans-serif';
      context.fillText('Faith & community', footerStart + 68, footerY + 21);
    } catch (error) {
      console.warn('[salvation] JesusBot card logo could not be loaded:', error);
      context.fillStyle = '#153a35';
      context.font = '700 21px "Inter", sans-serif';
      context.textAlign = 'center';
      context.fillText('JesusBot · Faith & community', width / 2, height - 75);
    }

    context.restore();
    drawRoundedRect(context, 13, 13, width - 26, height - 26, 32);
    context.strokeStyle = 'rgba(157,122,57,.48)';
    context.lineWidth = 2;
    context.stroke();

    cardBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!cardBlob) {
      photoStatus.textContent = 'The card preview could not be created in this browser.';
      return;
    }
    shareButton.disabled = false;
  }

  beginPrayerButton.addEventListener('click', openPrayerModes);
  document.getElementById('prayer-text-mode').addEventListener('click', () => beginPrayer('text'));
  document.getElementById('prayer-voice-mode').addEventListener('click', () => beginPrayer('voice'));
  document.getElementById('prayer-exit').addEventListener('click', exitPrayer);
  replayButton.addEventListener('click', () => {
    if (isPaused) return;
    if (mode === 'voice') {
      void playGeneratedSpeech(prayerSections[sentenceIndex].sentence, startListening);
    } else {
      startListening();
      setStatus('Read the highlighted line aloud when you are ready.');
    }
  });
  pauseButton.addEventListener('click', () => {
    isPaused = !isPaused;
    if (isPaused) {
      stopVoice();
      setStatus('Paused. Resume whenever you are ready.');
    } else {
      setStatus('');
      silenceReminderShown = false;
      renderSentence();
    }
    renderProgress();
  });
  fallbackButton.addEventListener('click', useTextFallback);
  retryMicrophoneButton.addEventListener('click', startListening);
  finishReadingButton.addEventListener('click', () => {
    if (textFallback) advance();
    else showCompletion();
  });
  document.getElementById('retry-prayer').addEventListener('click', () => {
    void loadPrayer({ restoreFocus: true });
  });
  hearPrayerForYouButton.addEventListener('click', () => {
    hearPrayerForYouButton.disabled = true;
    hearPrayerForYouButton.textContent = 'Preparing spoken prayer…';
    void playGeneratedSpeech(prayerForYou, () => {
      hearPrayerForYouButton.disabled = false;
      hearPrayerForYouButton.innerHTML = '<svg class="button-icon" viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6l-5 4H4Z"></path><path d="M17 9a5 5 0 0 1 0 6m2-9a9 9 0 0 1 0 12"></path></svg>Hear this prayer';
    });
  });
  useDiscordPhotoButton.addEventListener('click', () => {
    photoChoiceMade = true;
    if (!signedInUser?.avatar) {
      selectedPhotoUrl = null;
      photoStatus.textContent = 'No Discord profile photo is available. You can choose a picture or continue without one.';
    } else {
      const extension = signedInUser.avatar.startsWith('a_') ? 'gif' : 'png';
      selectedPhotoUrl = `https://cdn.discordapp.com/avatars/${encodeURIComponent(signedInUser.id)}/${encodeURIComponent(signedInUser.avatar)}.${extension}?size=512`;
      photoStatus.textContent = 'Using your Discord profile picture. It stays in this browser until you save or share the card.';
    }
    generateCard();
  });
  document.getElementById('photo-none').addEventListener('click', () => {
    photoChoiceMade = true;
    selectedPhotoUrl = null;
    photoStatus.textContent = 'Previewing the card without a photograph.';
    generateCard();
  });
  photoUpload.addEventListener('change', () => {
    const file = photoUpload.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      photoStatus.textContent = 'Choose an image file to use on the card.';
      photoUpload.value = '';
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      photoStatus.textContent = 'Please choose an image smaller than 8 MB.';
      photoUpload.value = '';
      return;
    }
    photoChoiceMade = true;
    if (uploadedPhotoUrl) URL.revokeObjectURL(uploadedPhotoUrl);
    uploadedPhotoUrl = URL.createObjectURL(file);
    selectedPhotoUrl = uploadedPhotoUrl;
    photoStatus.textContent = 'Using your selected photo. It is not uploaded to JesusBot.';
    generateCard();
  });
  saveButton.addEventListener('click', () => {
    if (!cardBlob) return;
    const url = URL.createObjectURL(cardBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'my-salvation-card.png';
    link.click();
    URL.revokeObjectURL(url);
  });
  shareButton.addEventListener('click', async () => {
    if (!cardBlob) return;
    const file = new File([cardBlob], 'my-salvation-card.png', { type: 'image/png' });
    if (!navigator.share || !navigator.canShare?.({ files: [file] })) {
      photoStatus.textContent = 'Sharing is not supported here. Save the card to share it yourself.';
      return;
    }
    try {
      await navigator.share({
        title: 'My Salvation Card',
        text: 'A new beginning with Jesus.',
        files: [file]
      });
    } catch (error) {
      if (error.name !== 'AbortError') {
        photoStatus.textContent = 'The card could not be shared. You can still save it and share it yourself.';
      }
    }
  });

  void initializeSalvationExperience();
  window.addEventListener('pagehide', () => {
    stopVoice();
    if (uploadedPhotoUrl) URL.revokeObjectURL(uploadedPhotoUrl);
  });
})();
