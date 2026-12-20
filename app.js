import { FilesetResolver, HandLandmarker, FaceLandmarker } from "./vision_bundle.mjs";
import {
  LetterRecognizer, AirWriter, penIsDown, mouthFeatures, findWords, recognizeWord,
} from "./recog.js";

{
  const $ = (id) => document.getElementById(id);
  const view = $("view"), ctx = view.getContext("2d"), vid = $("vid");
  // Phones and tablets get "Record a clip" (opens the camera app). On a
  // computer (Mac, PC) that button would only open a file picker, so it is
  // hidden and Teach/Read use the webcam directly.
  const isPhone = matchMedia("(pointer: coarse)").matches;
  const FPS = 15; // frames per second analysed (clips and live lip capture)
  const STORE = "lipwrite.v1";

  // ---------- saved data (this phone only) ----------
  let saved = { letters: [], words: {} };
  try { saved = Object.assign(saved, JSON.parse(localStorage.getItem(STORE) || "{}")); } catch {}
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch {} };

  const letters = new LetterRecognizer();
  saved.letters.forEach((l) => letters.add(l.label, l.strokes));

  // ---------- state ----------
  let mode = "air";          // "air" or "lip"
  let lipAction = "read";    // what the next lip clip is for
  let busy = false;
  let stream = null, liveLoop = 0, liveCapture = null;
  let lastTs = 0;
  const nextTs = (ms) => (lastTs = Math.max(lastTs + 1, Math.round(ms)));
  let writer = new AirWriter();
  let lastLetter = null;     // {strokes, at}
  let airText = "", lipText = "";
  let trail = [];            // finished strokes to keep drawing for a while
  let lipFrames = [];

  // ---------- models (loaded when first needed) ----------
  let fileset = null, hand = null, face = null;
  const status = (t) => ($("status").textContent = t);
  const progress = (f) => ($("bar").style.width = `${Math.round(f * 100)}%`);

  // The app's own copy of a model if it has one, else Google's public copy.
  const MODELS = {
    hand: ["models/hand_landmarker.task", "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"],
    face: ["models/face_landmarker.task", "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"],
  };

  async function loadModel(which, label) {
    let last;
    for (const url of MODELS[which]) {
      try { return await fetchWithProgress(url, label); } catch (e) { last = e; }
    }
    throw new Error(`the ${label} model couldn't be downloaded here (${last.message})`);
  }

  async function fetchWithProgress(url, label) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${label}: ${res.status}`);
    const total = +res.headers.get("Content-Length") || 0;
    const reader = res.body.getReader();
    const parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      status(`Loading ${label}… ${(got / 1e6).toFixed(1)}${total ? ` of ${(total / 1e6).toFixed(1)}` : ""} MB`);
      if (total) progress(got / total);
    }
    progress(0);
    const out = new Uint8Array(got);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  async function engine() {
    if (!fileset) {
      status("Loading the tracking engine…");
      fileset = await FilesetResolver.forVisionTasks(new URL("./wasm", location.href).href.replace(/\/$/, ""));
    }
    return fileset;
  }

  async function create(Kind, buffer, extra) {
    const fs = await engine();
    for (const delegate of ["GPU", "CPU"]) {
      try {
        return await Kind.createFromOptions(fs, { baseOptions: { modelAssetBuffer: buffer, delegate }, runningMode: "VIDEO", ...extra });
      } catch (e) {
        if (delegate === "CPU") throw e;
      }
    }
  }

  async function getHand() {
    if (!hand) {
      const buf = await loadModel("hand", "hand tracker");
      hand = await create(HandLandmarker, buf, { numHands: 1, minHandDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    }
    return hand;
  }

  async function getFace() {
    if (!face) {
      const buf = await loadModel("face", "face tracker");
      face = await create(FaceLandmarker, buf, { numFaces: 1, outputFaceBlendshapes: true });
    }
    return face;
  }

  async function ready() {
    try {
      await (mode === "air" ? getHand() : getFace());
      status(mode === "air" ? "Ready. Record a clip of yourself writing in the air." : readyLipText());
      return true;
    } catch (e) {
      status(`Could not load the tracker: ${e.message}`);
      return false;
    }
  }

  const readyLipText = () => {
    const n = Object.keys(saved.words).length;
    return n ? `Ready. ${n} word${n > 1 ? "s" : ""} taught.` : "Ready. Start by teaching a word (step 1).";
  };

  // ---------- drawing ----------
  const mirror = () => $("mirror").checked;

  function drawFrame() {
    const w = vid.videoWidth, h = vid.videoHeight;
    if (!w) return;
    const scale = Math.min(1, 640 / w);
    if (view.width !== Math.round(w * scale)) { view.width = Math.round(w * scale); view.height = Math.round(h * scale); }
    ctx.save();
    if (mirror()) { ctx.translate(view.width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(vid, 0, 0, view.width, view.height);
    ctx.restore();
    $("empty").hidden = true;
  }

  const px = (p) => [(mirror() ? 1 - p.x : p.x) * view.width, p.y * view.height];

  function drawHand(lm, down) {
    ctx.fillStyle = "rgba(255,255,255,.8)";
    for (const p of lm) { const [x, y] = px(p); ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); }
    const [x, y] = px(lm[8]);
    ctx.beginPath(); ctx.arc(x, y, 9, 0, 7);
    ctx.fillStyle = down ? "#ef5a3c" : "rgba(255,255,255,.35)"; ctx.fill();
  }

  function drawInk() {
    const strokes = [...trail.map((s) => ({ s, a: 0.35 })), ...writer.strokes.map((s) => ({ s, a: 1 })),
      ...(writer.current ? [{ s: writer.current, a: 1 }] : [])];
    ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const { s, a } of strokes) {
      if (s.length < 2) continue;
      ctx.strokeStyle = `rgba(239,90,60,${a})`;
      ctx.beginPath();
      s.forEach(([x, y], i) => (i ? ctx.lineTo(x * view.width, y * view.height) : ctx.moveTo(x * view.width, y * view.height)));
      ctx.stroke();
    }
  }

  function drawLips(lm) {
    ctx.strokeStyle = "#ef5a3c"; ctx.lineWidth = 2;
    for (const c of FaceLandmarker.FACE_LANDMARKS_LIPS) {
      const [x1, y1] = px(lm[c.start]), [x2, y2] = px(lm[c.end]);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
  }

  // ---------- one frame ----------
  function processFrame(t, ts) {
    drawFrame();
    if (mode === "air") {
      const r = hand.detectForVideo(vid, ts);
      const lm = r.landmarks?.[0];
      let tip = null, down = false;
      if (lm) {
        down = penIsDown(lm, $("penMode").value);
        tip = { x: mirror() ? 1 - lm[8].x : lm[8].x, y: lm[8].y };
      }
      const ev = writer.feed({ t, tip, down });
      if (ev) onAirEvent(ev);
      drawInk();
      if (lm) drawHand(lm, down);
      return;
    }
    const r = face.detectForVideo(vid, ts);
    const lm = r.faceLandmarks?.[0];
    if (lm) {
      const shapes = {};
      for (const c of r.faceBlendshapes?.[0]?.categories || []) shapes[c.categoryName] = c.score;
      lipFrames.push(mouthFeatures(shapes, lm));
      drawLips(lm);
    }
  }

  function onAirEvent(ev) {
    if (ev.type === "space") {
      if (airText && !airText.endsWith(" ")) airText += " ";
    } else {
      const cands = letters.recognize(ev.strokes, 5);
      if (!cands.length) return;
      airText += cands[0].label;
      lastLetter = { strokes: ev.strokes, at: airText.length - cands[0].label.length };
      trail = ev.strokes;
      showCandidates(cands);
      $("saveLetter").disabled = false;
    }
    $("airOut").textContent = airText;
  }

  function showCandidates(cands) {
    $("candLabel").hidden = false;
    $("cands").innerHTML = cands.map((c, i) =>
      `<button data-l="${encodeURIComponent(c.label)}" aria-label="Use ${i}">${escapeHtml(c.label)}<small>${Math.round(c.score * 100)}%</small></button>`).join("");
  }

  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  // ---------- video clips ----------
  async function runClip(file) {
    if (busy || !file) return;
    stopLive();
    if (!(await ready())) return;
    busy = true;
    setButtons();
    const url = URL.createObjectURL(file);
    try {
      vid.srcObject = null;
      vid.src = url;
      await new Promise((ok, bad) => { vid.onloadeddata = ok; vid.onerror = () => bad(new Error("this video can't be opened")); });
      let duration = vid.duration;
      if (!isFinite(duration)) { // some phone recordings report no length until played
        vid.currentTime = 1e6;
        await once(vid, "seeked");
        duration = vid.currentTime;
      }
      startCollecting();
      const steps = Math.max(1, Math.floor(duration * FPS));
      for (let i = 0; i <= steps; i++) {
        const t = Math.min(duration, i / FPS);
        vid.currentTime = t;
        await once(vid, "seeked", 1500);
        processFrame(t, nextTs(lastTs + 1000 / FPS));
        progress(i / steps);
        status(`Reading clip… ${Math.round((100 * i) / steps)}%`);
      }
      progress(0);
      finishCollecting(duration);
    } catch (e) {
      status(`Problem: ${e.message}`);
    } finally {
      URL.revokeObjectURL(url);
      busy = false;
      setButtons();
    }
  }

  function once(el, ev, timeout = 3000) {
    return new Promise((ok) => {
      const done = () => { clearTimeout(timer); el.removeEventListener(ev, done); ok(); };
      const timer = setTimeout(done, timeout);
      el.addEventListener(ev, done);
    });
  }

  function startCollecting() {
    if (mode === "air") { writer = new AirWriter(); trail = []; }
    else lipFrames = [];
  }

  function finishCollecting() {
    if (mode === "air") {
      const ev = writer.flush();
      if (ev) onAirEvent(ev);
      drawFrame(); drawInk();
      status(lastLetter ? "Done. Record another clip to keep writing." : "No writing found. Point one finger and keep your hand in view.");
      return;
    }
    if (lipFrames.length < 4) { status("No face found. Face the camera in good light."); return; }
    if (lipAction === "teach") teachFromFrames(); else readFromFrames();
  }

  // ---------- lip words ----------
  function teachFromFrames() {
    const word = $("teachWord").value.trim().toLowerCase();
    const parts = findWords(lipFrames, FPS);
    if (!parts.length) { status("Didn't see your mouth move. Try again, a bit slower and clearer."); return; }
    // teaching clip = one word: from the first to the last movement
    const seq = lipFrames.slice(parts[0][0], parts[parts.length - 1][1]);
    (saved.words[word] ||= []).push(seq);
    save();
    renderWords();
    const n = saved.words[word].length;
    status(n < 3 ? `Saved "${word}" (${n} of 3). Do it once more.` : `Saved "${word}" ${n} times. Teach another word, or go to Read.`);
  }

  function readFromFrames() {
    if (!Object.keys(saved.words).length) { status("Teach at least one word first."); return; }
    const parts = findWords(lipFrames, FPS);
    if (!parts.length) { status("Didn't see your mouth move."); return; }
    const results = parts.map(([s, e]) => recognizeWord(lipFrames.slice(s, e), saved.words));
    const words = results.map((r) => (r.ranked.length ? (r.sure ? r.ranked[0].word : `${r.ranked[0].word}?`) : "?"));
    lipText = (lipText ? lipText + " " : "") + words.join(" ");
    $("lipOut").textContent = lipText;
    $("lipDetail").textContent = results.map((r, i) =>
      r.ranked.length ? `Word ${i + 1}: ${r.ranked.slice(0, 3).map((x) => x.word).join(" / ")}${r.sure ? "" : " (not sure)"}` : "").join(" · ");
    status(`Read ${parts.length} word${parts.length > 1 ? "s" : ""}. A "?" means it was not sure.`);
  }

  function renderWords() {
    const list = Object.entries(saved.words);
    $("wordList").innerHTML = list.map(([w, ex]) =>
      `<li>${escapeHtml(w)} <span>×${ex.length}</span><button data-del="${encodeURIComponent(w)}" aria-label="Remove ${escapeHtml(w)}">×</button></li>`).join("");
  }

  // ---------- live camera ----------
  async function startLive() {
    if (busy) return;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 } }, audio: false });
    } catch (e) {
      status("Live camera isn't allowed here. Use “Record a clip” instead: it opens your phone's camera.");
      return;
    }
    if (!(await ready())) { stopLive(); return; }
    vid.src = ""; vid.srcObject = stream;
    await vid.play();
    $("live").hidden = true; $("stop").hidden = false;
    startCollecting();
    const t0 = performance.now();
    let lastLip = -1;
    const loop = () => {
      if (!stream) return;
      const now = performance.now(), t = (now - t0) / 1000;
      if (vid.readyState >= 2) {
        if (mode === "air") processFrame(t, nextTs(now));
        else if (liveCapture && t - lastLip >= 1 / FPS) {
          lastLip = t;
          processFrame(t, nextTs(now));
          if (liveCapture.until && t >= liveCapture.until) endLiveCapture();
        } else drawFrame();
      }
      liveLoop = requestAnimationFrame(loop);
    };
    loop();
    status(mode === "air" ? "Live: write in the air." : "Live: press Teach or Read to capture.");
    liveStart = t0;
  }
  let liveStart = 0;

  function stopLive() {
    if (liveCapture) endLiveCapture();
    if (!stream) return;
    cancelAnimationFrame(liveLoop);
    if (mode === "air") { const ev = writer.flush(); if (ev) onAirEvent(ev); }
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
    vid.srcObject = null;
    $("live").hidden = false; $("stop").hidden = true;
  }

  function beginLiveCapture(action) {
    lipAction = action;
    lipFrames = [];
    const t = (performance.now() - liveStart) / 1000;
    liveCapture = { until: action === "teach" ? t + 2.5 : 0 };
    status(action === "teach" ? "Mouth the word now…" : "Mouth your words now, then press Stop reading.");
    $("readBtn").textContent = action === "read" ? "Stop reading" : "Read words";
  }

  function endLiveCapture() {
    liveCapture = null;
    $("readBtn").textContent = "Read words";
    finishCollecting();
  }

  // ---------- buttons ----------
  function setButtons() {
    for (const id of ["live", "teachBtn", "readBtn", "pick"]) $(id).disabled = busy;
    $("rec").disabled = busy;
  }

  function setMode(m) {
    if (m === mode) return;
    if (liveCapture) endLiveCapture();
    if (mode === "air" && stream) { const ev = writer.flush(); if (ev) onAirEvent(ev); }
    mode = m;
    $("tab-air").setAttribute("aria-selected", m === "air");
    $("tab-lip").setAttribute("aria-selected", m === "lip");
    $("airPanel").hidden = m !== "air";
    $("lipPanel").hidden = m !== "lip";
    $("emptyTitle").textContent = m === "air" ? "Write letters in the air" : "Mouth words you taught it";
    $("emptyText").textContent = m === "air"
      ? "Point with one finger to draw. Open your hand or pause to end a letter."
      : "Face the camera. Teach each word 3 times, then record yourself saying them.";
    startCollecting();
    ready();
  }

  $("tab-air").onclick = () => setMode("air");
  $("tab-lip").onclick = () => setMode("lip");
  for (const id of ["rec", "pick"]) $(id).onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; runClip(f); };
  $("live").onclick = startLive;
  $("stop").onclick = stopLive;

  $("space").onclick = () => { if (!airText.endsWith(" ")) airText += " "; $("airOut").textContent = airText; };
  $("back").onclick = () => { airText = airText.slice(0, -1); $("airOut").textContent = airText; };
  $("clearAir").onclick = () => { airText = ""; lastLetter = null; $("airOut").textContent = ""; $("cands").innerHTML = ""; $("candLabel").hidden = true; $("saveLetter").disabled = true; };
  $("cands").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b || !lastLetter) return;
    const label = decodeURIComponent(b.dataset.l);
    airText = airText.slice(0, lastLetter.at) + label + airText.slice(lastLetter.at).replace(/^\S+/, "");
    $("airOut").textContent = airText;
    $("teachLetter").value = label;
  };
  $("saveLetter").onclick = () => {
    const label = $("teachLetter").value.trim().toUpperCase();
    if (!label || !lastLetter) { status("Type which letter it should be first."); return; }
    letters.add(label, lastLetter.strokes);
    saved.letters.push({ label, strokes: lastLetter.strokes });
    save();
    status(`Saved your “${label}”. It will be recognised better now.`);
  };

  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); status("Copied."); } catch { status("Couldn't copy here. Select the text and copy it yourself."); }
  };
  $("copyAir").onclick = () => copy(airText);
  $("copyLip").onclick = () => copy(lipText);
  $("clearLip").onclick = () => { lipText = ""; $("lipOut").textContent = ""; $("lipDetail").textContent = ""; };

  $("teachBtn").onclick = async () => {
    const word = $("teachWord").value.trim();
    if (!word) { status("Type the word to teach first."); $("teachWord").focus(); return; }
    lipAction = "teach";
    if (!stream && !isPhone) await startLive();
    if (stream) beginLiveCapture("teach"); else if (isPhone) $("rec").click();
  };
  $("readBtn").onclick = async () => {
    if (stream && liveCapture) { endLiveCapture(); return; }
    lipAction = "read";
    if (!stream && !isPhone) await startLive();
    if (stream) beginLiveCapture("read"); else if (isPhone) $("rec").click();
  };

  // keyboard (computers): Space and Delete/Backspace while on Air writing
  addEventListener("keydown", (e) => {
    if (mode !== "air" || e.target.closest("input, select, textarea") || e.metaKey || e.ctrlKey) return;
    if (e.key === " ") { e.preventDefault(); $("space").click(); }
    else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); $("back").click(); }
  });
  $("wordList").onclick = (e) => {
    const b = e.target.closest("button[data-del]");
    if (!b) return;
    delete saved.words[decodeURIComponent(b.dataset.del)];
    save(); renderWords(); status(readyLipText());
  };

  if (!isPhone) {
    $("recLabel").hidden = true;
    for (const id of ["lipPanel"]) $(id).querySelectorAll("p").forEach((p) => {
      p.textContent = p.textContent.replace("then record yourself mouthing just that word", "then mouth just that word to the webcam (about 2 seconds)")
        .replace("then record yourself mouthing one or more taught words, with a short pause between them.", "mouth one or more taught words with a short pause between them, then press Stop reading.");
    });
  }
  renderWords();
  ready();

  // for automated checks
  window.__lipwrite = { runClip, setMode, get airText() { return airText; }, get lipText() { return lipText; }, get lipFrames() { return lipFrames; }, saved };
}
