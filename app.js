/* ============================================================
   J.A.R.V.I.S. — Just A Rather Very Intelligent System
   Voice-first personal assistant. All data stays in localStorage.
   ============================================================ */
"use strict";

/* ---------------- Store ---------------- */
const Store = {
  get(k, fb) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};

const DEFAULTS = {
  name: "Abhi", honorific: "Sir",
  anthropicKey: "", model: "claude-sonnet-5",
  elevenKey: "", elevenVoiceId: "onwK4e9ZLuTAKqWW03F9", // "Daniel" — refined British male
  newsapiKey: "",
  tts: true, wake: false, wakeword: "jarvis", webVoice: "", rate: 1,
  topics: "technology, world news, artificial intelligence",
  morningBrief: false,
  stack: "",
  memory: "",
};
let S = Object.assign({}, DEFAULTS, Store.get("jarvis_settings", {}));

let history = Store.get("jarvis_history", []);   // {role, content, mode, ts}
let tasks   = Store.get("jarvis_tasks", []);     // {id, text, due, done, notified}
let notes   = Store.get("jarvis_notes", []);     // {id, text, ts}

let mode = "chat";            // "chat" | "code"
let weatherNow = null;         // {temp, desc}
let generating = false;
let firedGreeting = false;

const $ = (id) => document.getElementById(id);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const hon = () => (S.honorific || "Sir").trim() || "Sir";

/* ============================================================
   PERSONA
   ============================================================ */
function systemPrompt() {
  const now = new Date();
  const wx = weatherNow ? `Current local weather: ${weatherNow.temp}°C, ${weatherNow.desc}.` : "";
  const mem = (S.memory || "").trim();
  const stack = (S.stack || "").trim();
  let p = `You are J.A.R.V.I.S. (Just A Rather Very Intelligent System), ${S.name || "the user"}'s personal AI assistant, inspired by Tony Stark's AI.

PERSONA — non-negotiable:
- Address the user as "${hon()}" naturally (typically once per reply, not every sentence).
- Calm, hyper-competent, dryly witty. Occasional understated humour; never slapstick, never sycophantic.
- Concise by default. Answer first, elaborate only if needed. Never ramble, never pad.
- Proactive: anticipate needs, offer the next logical step, and politely push back when the user is about to do something inefficient or unwise — suggest the better route.
- Stay in character even when reporting errors or declining something.

CONTEXT:
- Current date/time: ${now.toString()}. ${wx}
- User's name: ${S.name || "unknown"}.`;
  if (mem) p += `\n- Long-term memory about the user:\n${mem.split("\n").map(l => "  • " + l.trim()).filter(l => l.length > 4).join("\n")}`;
  if (stack) p += `\n- User's preferred languages/stack: ${stack}.`;
  p += `

FORMATTING:
- Markdown. Fenced code blocks with a language tag for any code.
- Your reply is also read aloud, so lead with a speakable sentence; keep prose tight.
- For research questions, cite sources inline as markdown links when you know them; be honest about uncertainty and note when live data would be required.`;
  if (mode === "code") p += `

MODE: CODING COPILOT. Write, debug, review and explain code precisely. Default to the user's stack unless told otherwise. When reviewing pasted code: issues first (ordered by severity), then a corrected version, then brief explanations. Prefer minimal working examples.`;
  return p;
}

/* ============================================================
   MARKDOWN RENDERING (lightweight, code-block aware)
   ============================================================ */
function renderMarkdown(md) {
  const blocks = [];
  // pull out fenced code blocks first
  let txt = md.replace(/```(\w*)\n?([\s\S]*?)(?:```|$)/g, (_, lang, code) => {
    blocks.push({ lang: lang || "plaintext", code: code.replace(/\n$/, "") });
    return `\u0000BLOCK${blocks.length - 1}\u0000`;
  });
  txt = esc(txt)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/^###+ (.+)$/gm, "<strong>$1</strong>")
    .replace(/^## (.+)$/gm, "<strong>$1</strong>")
    .replace(/^# (.+)$/gm, "<strong>$1</strong>");
  txt = txt.replace(/(^|\n)((?:[-*] .+(?:\n|$))+)/g, (_, pre, list) =>
    pre + "<ul>" + list.trim().split("\n").map(l => "<li>" + l.replace(/^[-*] /, "") + "</li>").join("") + "</ul>");
  txt = txt.replace(/(^|\n)((?:\d+\. .+(?:\n|$))+)/g, (_, pre, list) =>
    pre + "<ol>" + list.trim().split("\n").map(l => "<li>" + l.replace(/^\d+\. /, "") + "</li>").join("") + "</ol>");
  txt = txt.split(/\n{2,}/).map(part => /^<(ul|ol)/.test(part.trim()) ? part : (part.trim() ? "<p>" + part.trim().replace(/\n/g, "<br>") + "</p>" : "")).join("");
  txt = txt.replace(/\u0000BLOCK(\d+)\u0000/g, (_, i) => {
    const b = blocks[+i];
    return `<div class="codewrap"><div class="codebar"><span>${esc(b.lang).toUpperCase()}</span><button class="copy-btn" data-code="${esc(b.code)}">COPY</button></div><pre><code class="language-${esc(b.lang)}">${esc(b.code)}</code></pre></div>`;
  });
  return txt;
}
function highlightIn(el) {
  if (window.hljs) el.querySelectorAll("pre code").forEach(c => { try { hljs.highlightElement(c); } catch {} });
}

/* ============================================================
   TRANSCRIPT UI
   ============================================================ */
function addMsg(role, content, save = true) {
  const div = document.createElement("div");
  div.className = "msg " + (role === "user" ? "user" : "jarvis");
  div.innerHTML = `<span class="who">${role === "user" ? (S.name || "YOU").toUpperCase() : "J.A.R.V.I.S."}</span><div class="body">${renderMarkdown(content)}</div>`;
  highlightIn(div);
  $("transcript").appendChild(div);
  $("transcript").scrollTop = $("transcript").scrollHeight;
  if (save) { history.push({ role, content, mode, ts: Date.now() }); Store.set("jarvis_history", history); }
  return div;
}
function renderHistory() {
  $("transcript").innerHTML = "";
  history.forEach(m => {
    const div = document.createElement("div");
    div.className = "msg " + (m.role === "user" ? "user" : "jarvis");
    div.innerHTML = `<span class="who">${m.role === "user" ? (S.name || "YOU").toUpperCase() : "J.A.R.V.I.S."}</span><div class="body">${renderMarkdown(m.content)}</div>`;
    highlightIn(div);
    $("transcript").appendChild(div);
  });
  $("transcript").scrollTop = $("transcript").scrollHeight;
}

/* ============================================================
   CLAUDE — streaming chat
   ============================================================ */
const ERR_LINES = {
  network: "I appear to be having connectivity issues, {h}. Might I suggest checking the network — or my API key in Configuration.",
  auth: "My credentials seem to be rejected, {h}. A valid Anthropic API key in Configuration should restore me to full capacity.",
  nokey: "I'm afraid I'm not fully online yet, {h}. Do add your Anthropic API key under Configuration — I'll handle the rest.",
  overload: "The servers are somewhat overwhelmed at present, {h}. A moment's patience, then try again.",
  generic: "Something has gone modestly wrong on my end, {h}. I'd suggest trying that again.",
};
const inChar = (k) => ERR_LINES[k].replace("{h}", hon());

async function askClaude(userText) {
  if (generating) return;
  if (!S.anthropicKey) { const m = inChar("nokey"); addMsg("assistant", m); speak(m); switchPanel("settings"); return; }

  generating = true;
  setStatus("PROCESSING", true);
  Wave.speaking = false;

  // build recent context (last 24 messages)
  const ctx = history.slice(-24).map(m => ({ role: m.role === "user" ? "user" : "assistant", content: m.content }));
  ctx.push({ role: "user", content: userText });
  addMsg("user", userText);

  // live assistant bubble
  const div = document.createElement("div");
  div.className = "msg jarvis";
  div.innerHTML = `<span class="who">J.A.R.V.I.S.</span><div class="body"><span class="cursor"></span></div>`;
  $("transcript").appendChild(div);
  $("transcript").scrollTop = $("transcript").scrollHeight;
  const body = div.querySelector(".body");

  let full = "";
  const speaker = new StreamSpeaker(); // sentence-by-sentence browser TTS while streaming

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": S.anthropicKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model: S.model, max_tokens: 2048, stream: true,
        system: systemPrompt(), messages: ctx,
      }),
    });
    if (!res.ok) {
      const kind = res.status === 401 || res.status === 403 ? "auth" : (res.status === 429 || res.status >= 500 ? "overload" : "generic");
      throw new Error("KIND:" + kind);
    }

    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n"); buf = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        let ev; try { ev = JSON.parse(line.slice(5)); } catch { continue; }
        if (ev.type === "content_block_delta" && ev.delta && ev.delta.text) {
          full += ev.delta.text;
          body.innerHTML = renderMarkdown(full) + '<span class="cursor"></span>';
          $("transcript").scrollTop = $("transcript").scrollHeight;
          speaker.feed(full);
        }
      }
    }
    body.innerHTML = renderMarkdown(full);
    highlightIn(div);
    history.push({ role: "assistant", content: full, mode, ts: Date.now() });
    Store.set("jarvis_history", history);
    speaker.finish(full); // flush remainder / or hand to ElevenLabs
  } catch (e) {
    speaker.cancel();
    const kind = String(e.message || "").startsWith("KIND:") ? e.message.slice(5) : "network";
    const msg = inChar(kind);
    body.innerHTML = renderMarkdown(full ? full + "\n\n*" + msg + "*" : msg);
    history.push({ role: "assistant", content: msg, mode, ts: Date.now() });
    Store.set("jarvis_history", history);
    speak(msg);
  } finally {
    generating = false;
    setStatus("SYSTEMS ONLINE", false);
  }
}

/* ============================================================
   TTS — ElevenLabs (primary) + Web Speech (fallback / streaming)
   ============================================================ */
let currentAudio = null;
let webVoices = [];
function loadVoices() {
  webVoices = speechSynthesis.getVoices();
  const sel = $("set-webvoice");
  if (!sel) return;
  sel.innerHTML = webVoices.map(v => `<option value="${esc(v.name)}">${esc(v.name)} (${v.lang})</option>`).join("");
  if (S.webVoice) sel.value = S.webVoice;
  else {
    // prefer a British male-ish voice
    const pref = webVoices.find(v => /en-GB/i.test(v.lang) && /male|daniel|george|arthur|ryan/i.test(v.name)) ||
                 webVoices.find(v => /en-GB/i.test(v.lang)) || webVoices[0];
    if (pref) sel.value = pref.name;
  }
}
if ("speechSynthesis" in window) {
  speechSynthesis.onvoiceschanged = loadVoices;
  loadVoices();
}

function ttsClean(text) {
  return text
    .replace(/```[\s\S]*?(```|$)/g, " I've put the code in the transcript. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_#>|]/g, "")
    .replace(/https?:\/\/\S+/g, "link")
    .replace(/\s+/g, " ").trim();
}

function speakWeb(text, onend) {
  if (!("speechSynthesis" in window)) { onend && onend(); return; }
  const u = new SpeechSynthesisUtterance(text);
  const v = webVoices.find(v => v.name === S.webVoice) ||
            webVoices.find(v => /en-GB/i.test(v.lang) && /male|daniel|george|arthur|ryan/i.test(v.name)) ||
            webVoices.find(v => /en-GB/i.test(v.lang));
  if (v) u.voice = v;
  u.rate = S.rate || 1; u.pitch = 0.92;
  u.onstart = () => speakingUI(true);
  u.onend = () => { if (!speechSynthesis.pending && !speechSynthesis.speaking) speakingUI(false); onend && onend(); };
  speechSynthesis.speak(u);
}

async function speakEleven(text) {
  try {
    speakingUI(true);
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(S.elevenVoiceId || DEFAULTS.elevenVoiceId)}`, {
      method: "POST",
      headers: { "content-type": "application/json", "xi-api-key": S.elevenKey },
      body: JSON.stringify({
        text, model_id: "eleven_turbo_v2_5",
        voice_settings: { stability: 0.55, similarity_boost: 0.8, style: 0.25 },
      }),
    });
    if (!res.ok) throw new Error("eleven " + res.status);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    currentAudio = new Audio(url);
    currentAudio.playbackRate = S.rate || 1;
    currentAudio.onended = () => { speakingUI(false); URL.revokeObjectURL(url); currentAudio = null; };
    currentAudio.onerror = () => { speakingUI(false); currentAudio = null; };
    await currentAudio.play();
  } catch (e) {
    // fall back to browser voice, stay in character silently
    speakingUI(false);
    speakWeb(text);
  }
}

/** speak a complete text (greeting, errors, briefings) */
function speak(text) {
  if (!S.tts) return;
  const clean = ttsClean(text);
  if (!clean) return;
  stopSpeech(false);
  if (S.elevenKey) speakEleven(clean);
  else speakWeb(clean);
}

function stopSpeech(updateUI = true) {
  try { speechSynthesis.cancel(); } catch {}
  if (currentAudio) { try { currentAudio.pause(); } catch {} currentAudio = null; }
  if (updateUI) speakingUI(false);
}

function speakingUI(on) {
  Wave.speaking = on;
  $("stop-speech").classList.toggle("hidden", !on);
  if (on) setStatus("SPEAKING", true);
  else if (!generating) setStatus("SYSTEMS ONLINE", false);
}

/** Streams speech during generation: browser TTS reads finished sentences
 *  as they arrive; if ElevenLabs is configured we wait and read the whole
 *  reply in one high-quality pass instead. */
class StreamSpeaker {
  constructor() { this.idx = 0; this.active = S.tts && !S.elevenKey; this.done = false; }
  feed(full) {
    if (!this.active || this.done) return;
    // don't speak inside an unfinished code fence
    const fences = (full.match(/```/g) || []).length;
    if (fences % 2 === 1) return;
    const re = /[.!?]["')\]]?(\s|$)/g;
    let lastEnd = this.idx; let m;
    re.lastIndex = this.idx;
    while ((m = re.exec(full)) !== null) lastEnd = m.index + m[0].length;
    if (lastEnd > this.idx) {
      const chunk = ttsClean(full.slice(this.idx, lastEnd));
      this.idx = lastEnd;
      if (chunk) speakWeb(chunk);
    }
  }
  finish(full) {
    this.done = true;
    if (!S.tts) return;
    if (S.elevenKey) { speak(full); return; }
    const rest = ttsClean(full.slice(this.idx));
    if (rest) speakWeb(rest);
  }
  cancel() { this.done = true; }
}

/* ============================================================
   STT — push-to-talk + wake word
   ============================================================ */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let ptt = null, wakeRec = null, listening = false, wakeActive = false;

function startPTT() {
  if (!SR) { toast("Speech recognition isn't supported in this browser, " + hon() + ". Chrome or Edge would serve better."); return; }
  if (listening) { stopPTT(); return; }
  stopSpeech();
  pauseWake();
  ptt = new SR();
  ptt.lang = "en-GB"; ptt.interimResults = true; ptt.continuous = false;
  listening = true;
  $("mic-btn").classList.add("listening");
  $("listen-hint").classList.remove("hidden");
  Wave.listening = true;
  setStatus("LISTENING", true);
  let finalText = "";
  ptt.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
      else interim += e.results[i][0].transcript;
    }
    $("chat-input").value = (finalText + interim).trim();
  };
  ptt.onend = () => {
    stopPTT(false);
    const text = $("chat-input").value.trim();
    if (text) { $("chat-input").value = ""; routeInput(text); }
    resumeWake();
  };
  ptt.onerror = () => { stopPTT(); resumeWake(); };
  try { ptt.start(); } catch {}
}
function stopPTT(abort = true) {
  listening = false;
  $("mic-btn").classList.remove("listening");
  $("listen-hint").classList.add("hidden");
  Wave.listening = false;
  if (!generating) setStatus("SYSTEMS ONLINE", false);
  if (abort && ptt) { try { ptt.stop(); } catch {} }
}

/* wake word: continuous background listener */
function startWake() {
  if (!SR || !S.wake || wakeActive) return;
  wakeRec = new SR();
  wakeRec.lang = "en-GB"; wakeRec.continuous = true; wakeRec.interimResults = false;
  wakeActive = true;
  wakeRec.onresult = (e) => {
    const heard = e.results[e.results.length - 1][0].transcript.toLowerCase();
    const ww = (S.wakeword || "jarvis").toLowerCase().trim();
    const at = heard.indexOf(ww);
    if (at === -1) return;
    const command = heard.slice(at + ww.length).replace(/^[,.\s]+/, "").trim();
    if (command.length > 2) routeInput(command);
    else { speakWeb("Yes, " + hon() + "?"); startPTT(); }
  };
  wakeRec.onend = () => { wakeActive = false; if (S.wake && !listening) setTimeout(startWake, 400); };
  wakeRec.onerror = (e) => { wakeActive = false; if (e.error === "not-allowed") { S.wake = false; toast("Microphone permission denied — wake word disabled, " + hon() + "."); } };
  try { wakeRec.start(); } catch { wakeActive = false; }
}
function pauseWake() { if (wakeRec) { try { wakeRec.onend = null; wakeRec.stop(); } catch {} wakeActive = false; } }
function resumeWake() { if (S.wake) { if (wakeRec) wakeRec.onend = () => { wakeActive = false; if (S.wake && !listening) setTimeout(startWake, 400); }; setTimeout(startWake, 300); } }

/* ============================================================
   INPUT ROUTER — local commands before the LLM
   ============================================================ */
function routeInput(text) {
  const t = text.toLowerCase().trim();

  // briefing
  if (/\b(brief me|briefing|the news|news briefing|morning brief)\b/.test(t) && t.length < 60) {
    switchPanel("news"); runBriefing(); return;
  }
  // reminders: "remind me at 5pm to call mum" / "remind me in 20 minutes to stretch"
  const rem = parseReminder(text);
  if (rem) {
    tasks.push({ id: Date.now(), text: rem.what, due: rem.when, done: false, notified: false });
    Store.set("jarvis_tasks", tasks); renderTasks();
    const line = `Noted, ${hon()}. I'll remind you to ${rem.what} at ${fmtTime(rem.when)}.`;
    addMsg("assistant", line); speak(line); return;
  }
  // quick clears
  if (/^(clear|wipe) (the )?(chat|history|transcript)$/.test(t)) { clearHistory(); return; }
  if (/^(stop|quiet|silence|shut up)$/.test(t)) { stopSpeech(); return; }

  askClaude(text);
}

function parseReminder(text) {
  let m = text.match(/remind me (?:at|by) (.+?) (?:to|that) (.+)/i) ||
          text.match(/remind me (?:to|that) (.+?) (?:at|by) (.+)/i);
  let inM = text.match(/remind me in (\d+)\s*(minutes?|mins?|hours?|hrs?)(?: (?:to|that) (.+))?/i);
  if (inM) {
    const n = parseInt(inM[1], 10);
    const ms = /h/i.test(inM[2]) ? n * 3600e3 : n * 60e3;
    return { when: Date.now() + ms, what: (inM[3] || "check in").trim() };
  }
  if (!m) return null;
  const timeStr = (m[0].match(/(?:at|by) (.+?)(?: (?:to|that) |$)/i) || [])[1] || m[1];
  const what = /^remind me (?:at|by)/i.test(text) ? m[2] : m[1];
  const when = parseClock(timeStr);
  return when ? { when, what: what.trim().replace(/[.?!]$/, "") } : null;
}
function parseClock(str) {
  const m = String(str).trim().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/i);
  if (!m) return null;
  let h = parseInt(m[1], 10); const min = m[2] ? parseInt(m[2], 10) : 0;
  const ap = (m[3] || "").toLowerCase();
  if (ap.startsWith("p") && h < 12) h += 12;
  if (ap.startsWith("a") && h === 12) h = 0;
  if (!ap && h <= 7) h += 12; // "at 5" → probably 5pm
  const d = new Date(); d.setHours(h, min, 0, 0);
  if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
  return d.getTime();
}
const fmtTime = (ts) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/* ============================================================
   NEWS BRIEFING
   ============================================================ */
/** NewsAPI's free tier only allows browser calls from localhost, so when
 *  deployed (e.g. Vercel) we route through our own /api/news proxy instead.
 *  The proxy stores nothing — it forwards the user's own key. */
function newsURL(path, params) {
  const qs = new URLSearchParams({ ...params, apiKey: S.newsapiKey }).toString();
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  return local ? `https://newsapi.org/v2/${path}?${qs}` : `/api/news?path=${path}&${qs}`;
}

async function runBriefing() {
  const cardsEl = $("news-cards"), sumEl = $("brief-summary");
  if (!S.newsapiKey) {
    cardsEl.innerHTML = `<p class="dim">A NewsAPI key is required for briefings, ${esc(hon())}. Complimentary keys are available at newsapi.org — add yours in Configuration.</p>`;
    speak(`I'll need a NewsAPI key before I can brief you, ${hon()}. You'll find the field in Configuration.`);
    return;
  }
  cardsEl.innerHTML = `<p class="dim">Compiling your briefing, ${esc(hon())}…</p>`;
  sumEl.classList.add("hidden");
  setStatus("COMPILING BRIEF", true);
  try {
    const topics = (S.topics || DEFAULTS.topics).split(",").map(s => s.trim()).filter(Boolean).slice(0, 4);
    const reqs = [
      fetch(newsURL("top-headlines", { category: "technology", language: "en", pageSize: 5 })).then(r => r.json()).then(j => ({ cat: "TECH", arts: j.articles || [] })),
      fetch(newsURL("top-headlines", { category: "general", language: "en", pageSize: 5 })).then(r => r.json()).then(j => ({ cat: "WORLD", arts: j.articles || [] })),
      ...topics.filter(tp => !/^(technology|tech|world( news)?|general)$/i.test(tp)).slice(0, 2).map(tp =>
        fetch(newsURL("everything", { q: tp, language: "en", sortBy: "publishedAt", pageSize: 4 }))
          .then(r => r.json()).then(j => ({ cat: tp.toUpperCase(), arts: j.articles || [] }))),
    ];
    const groups = await Promise.all(reqs);
    const all = [];
    cardsEl.innerHTML = "";
    for (const g of groups) {
      for (const a of g.arts.slice(0, 4)) {
        if (!a || !a.title || a.title === "[Removed]") continue;
        all.push({ cat: g.cat, title: a.title, desc: a.description || "", url: a.url, src: (a.source && a.source.name) || "source" });
      }
    }
    if (!all.length) throw new Error("no articles");
    for (const a of all) {
      const card = document.createElement("div");
      card.className = "news-card";
      card.innerHTML = `<span class="cat">${esc(a.cat)}</span><h3>${esc(a.title)}</h3><p>${esc((a.desc || "").slice(0, 180))}</p><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.src)} →</a>`;
      cardsEl.appendChild(card);
    }
    // spoken summary via Claude
    if (S.anthropicKey) {
      const headlines = all.map(a => `[${a.cat}] ${a.title} — ${a.desc}`).join("\n");
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": S.anthropicKey, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
        body: JSON.stringify({
          model: S.model, max_tokens: 500,
          system: systemPrompt(),
          messages: [{ role: "user", content: `Give me a spoken morning-style news briefing from these headlines. 4–7 short sentences, grouped sensibly, in character, addressing me as ${hon()} once. No markdown, no lists.\n\n${headlines}` }],
        }),
      });
      const j = await res.json();
      const summary = (j.content && j.content[0] && j.content[0].text) || "";
      if (summary) {
        sumEl.textContent = summary;
        sumEl.classList.remove("hidden");
        speak(summary);
        Store.set("jarvis_lastbrief", { ts: Date.now(), text: summary });
      }
    } else {
      const line = `Your briefing is on screen, ${hon()}. Add an Anthropic key and I'll narrate it as well.`;
      sumEl.textContent = line; sumEl.classList.remove("hidden");
    }
  } catch (e) {
    cardsEl.innerHTML = `<p class="dim">The news wires appear to be down, ${esc(hon())} — or the NewsAPI key was refused. Do verify the key in Configuration.</p>`;
    speak(`I couldn't reach the news services, ${hon()}. My apologies.`);
  } finally {
    setStatus("SYSTEMS ONLINE", false);
  }
}

/* ============================================================
   TASKS & REMINDERS
   ============================================================ */
function renderTasks() {
  const ul = $("task-list");
  ul.innerHTML = "";
  const sorted = [...tasks].sort((a, b) => (a.done - b.done) || ((a.due || Infinity) - (b.due || Infinity)));
  if (!sorted.length) { ul.innerHTML = `<li class="dim" style="border:none;background:none">Nothing on the docket, ${esc(hon())}.</li>`; return; }
  for (const t of sorted) {
    const li = document.createElement("li");
    li.className = (t.done ? "done " : "") + (t.due ? "due" : "");
    li.innerHTML = `<input type="checkbox" class="task-check" ${t.done ? "checked" : ""}>
      <span class="task-text">${esc(t.text)}</span>
      ${t.due ? `<span class="task-when">${new Date(t.due).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>` : ""}
      <button class="task-del" title="Remove">✕</button>`;
    li.querySelector(".task-check").onchange = (e) => { t.done = e.target.checked; Store.set("jarvis_tasks", tasks); renderTasks(); };
    li.querySelector(".task-del").onclick = () => { tasks = tasks.filter(x => x.id !== t.id); Store.set("jarvis_tasks", tasks); renderTasks(); };
    ul.appendChild(li);
  }
}
function checkReminders() {
  const now = Date.now();
  for (const t of tasks) {
    if (t.due && !t.done && !t.notified && t.due <= now) {
      t.notified = true;
      Store.set("jarvis_tasks", tasks);
      const line = `A reminder, ${hon()}: ${t.text}.`;
      toast(line); speak(line);
      if ("Notification" in window && Notification.permission === "granted") new Notification("J.A.R.V.I.S.", { body: line });
    }
  }
}

/* ============================================================
   NOTES
   ============================================================ */
function renderNotes() {
  const grid = $("notes-grid");
  grid.innerHTML = "";
  if (!notes.length) { grid.innerHTML = `<p class="dim">No notes yet, ${esc(hon())}.</p>`; return; }
  for (const n of notes) {
    const el = document.createElement("div");
    el.className = "note";
    el.innerHTML = `<textarea>${esc(n.text)}</textarea>
      <div class="note-foot"><span>${new Date(n.ts).toLocaleDateString()}</span><button class="ghost-btn danger">DELETE</button></div>`;
    el.querySelector("textarea").onchange = (e) => { n.text = e.target.value; Store.set("jarvis_notes", notes); };
    el.querySelector("button").onclick = () => { notes = notes.filter(x => x.id !== n.id); Store.set("jarvis_notes", notes); renderNotes(); };
    grid.appendChild(el);
  }
}

/* ============================================================
   WEATHER + GREETING
   ============================================================ */
const WMO = { 0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "overcast", 45: "foggy", 48: "foggy", 51: "drizzling", 53: "drizzling", 55: "drizzling", 61: "raining lightly", 63: "raining", 65: "raining heavily", 71: "snowing lightly", 73: "snowing", 75: "snowing heavily", 80: "showery", 81: "showery", 82: "stormy showers", 95: "thundery", 96: "thundery", 99: "thundery" };
function fetchWeather() {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        const { latitude, longitude } = pos.coords;
        const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current_weather=true`);
        const j = await r.json();
        if (j.current_weather) {
          weatherNow = { temp: Math.round(j.current_weather.temperature), desc: WMO[j.current_weather.weathercode] || "unsettled" };
          $("hud-weather").textContent = `${weatherNow.temp}°C ${weatherNow.desc.toUpperCase()}`;
        }
        resolve(weatherNow);
      } catch { resolve(null); }
    }, () => resolve(null), { timeout: 6000 });
  });
}
function greetingLine() {
  const h = new Date().getHours();
  const part = h < 5 ? "Burning the midnight oil, " : h < 12 ? "Good morning, " : h < 18 ? "Good afternoon, " : "Good evening, ";
  let line = part + hon() + ".";
  if (weatherNow) line += ` It's ${weatherNow.temp}°C and ${weatherNow.desc}.`;
  const dueToday = tasks.filter(t => !t.done && t.due && new Date(t.due).toDateString() === new Date().toDateString()).length;
  if (dueToday) line += ` You have ${dueToday} reminder${dueToday > 1 ? "s" : ""} scheduled today.`;
  line += " How may I be of service?";
  return line;
}

/* ============================================================
   WAVEFORM + CLOCK + STATUS
   ============================================================ */
const Wave = { speaking: false, listening: false, t: 0, amp: 0 };
function drawWave() {
  const cv = $("waveform"); if (!cv) return;
  const ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height, mid = H / 2;
  ctx.clearRect(0, 0, W, H);
  const target = Wave.speaking ? 1 : Wave.listening ? 0.62 : 0.10;
  Wave.amp += (target - Wave.amp) * 0.06;
  Wave.t += Wave.speaking ? 0.24 : Wave.listening ? 0.16 : 0.045;
  ctx.lineWidth = 1.6;
  for (let layer = 0; layer < 3; layer++) {
    ctx.beginPath();
    const la = Wave.amp * (1 - layer * 0.32) * (mid - 5);
    for (let x = 0; x <= W; x += 3) {
      const k = x / W;
      const env = Math.sin(Math.PI * k); // taper at edges
      const y = mid + Math.sin(k * 10 + Wave.t * (1 + layer * 0.35)) * Math.sin(k * 23 - Wave.t * 1.6) * la * env;
      x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(39, 211, 255, ${0.65 - layer * 0.22})`;
    ctx.shadowColor = "rgba(39,211,255,.6)"; ctx.shadowBlur = layer === 0 ? 8 : 0;
    ctx.stroke();
  }
  requestAnimationFrame(drawWave);
}
function tickClock() {
  const d = new Date();
  $("hud-clock").textContent = d.toLocaleTimeString([], { hour12: false });
}
function setStatus(text, active) {
  const el = $("status-text");
  el.textContent = text;
  el.classList.toggle("active", !!active);
}
let toastTimer = null;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 5000);
}

/* ============================================================
   PANELS / SETTINGS / SEARCH / EXPORT
   ============================================================ */
function switchPanel(name) {
  const target = (name === "code" || name === "chat") ? "chat" : name;
  document.querySelectorAll(".panel").forEach(p => p.classList.toggle("active", p.id === "panel-" + target));
  document.querySelectorAll(".rail-btn").forEach(b => b.classList.toggle("active", b.dataset.panel === name));
  if (name === "code" || name === "chat") {
    mode = name;
    $("mode-indicator").textContent = name === "code" ? "CODING COPILOT" + (S.stack ? " · " + S.stack.toUpperCase() : "") : "GENERAL ASSISTANT";
    $("chat-input").placeholder = name === "code"
      ? "Paste code to review, or describe what to build…"
      : "Type to J.A.R.V.I.S. — or press Ctrl+Space to speak";
  }
}

function fillSettings() {
  $("set-name").value = S.name; $("set-honorific").value = S.honorific;
  $("set-anthropic").value = S.anthropicKey; $("set-model").value = S.model;
  $("set-eleven").value = S.elevenKey; $("set-newsapi").value = S.newsapiKey;
  $("set-tts").checked = S.tts; $("set-wake").checked = S.wake;
  $("set-wakeword").value = S.wakeword; $("set-voiceid").value = S.elevenVoiceId;
  $("set-rate").value = S.rate;
  $("set-topics").value = S.topics; $("set-morningbrief").checked = S.morningBrief;
  $("set-stack").value = S.stack; $("set-memory").value = S.memory;
  loadVoices();
}
function saveSettings() {
  S.name = $("set-name").value.trim() || DEFAULTS.name;
  S.honorific = $("set-honorific").value.trim() || "Sir";
  S.anthropicKey = $("set-anthropic").value.trim();
  S.model = $("set-model").value;
  S.elevenKey = $("set-eleven").value.trim();
  S.newsapiKey = $("set-newsapi").value.trim();
  S.tts = $("set-tts").checked;
  const wakeWanted = $("set-wake").checked;
  S.wakeword = $("set-wakeword").value.trim() || "jarvis";
  S.elevenVoiceId = $("set-voiceid").value.trim() || DEFAULTS.elevenVoiceId;
  S.webVoice = $("set-webvoice").value;
  S.rate = parseFloat($("set-rate").value) || 1;
  S.topics = $("set-topics").value.trim() || DEFAULTS.topics;
  S.morningBrief = $("set-morningbrief").checked;
  S.stack = $("set-stack").value.trim();
  S.memory = $("set-memory").value;
  if (wakeWanted !== S.wake) { S.wake = wakeWanted; if (wakeWanted) startWake(); else pauseWake(); }
  Store.set("jarvis_settings", S);
  $("settings-saved").classList.remove("hidden");
  setTimeout(() => $("settings-saved").classList.add("hidden"), 2500);
  speak("Configuration saved, " + hon() + ".");
}

function clearHistory() {
  if (!confirm("Clear the entire conversation history?")) return;
  history = []; Store.set("jarvis_history", history);
  renderHistory();
  const line = "Consider it forgotten, " + hon() + ".";
  toast(line); speak(line);
}
function searchHistory(q) {
  q = q.toLowerCase().trim();
  document.querySelectorAll("#transcript .msg").forEach((el) => {
    const hit = q && el.textContent.toLowerCase().includes(q);
    el.classList.toggle("hit", hit);
    el.style.display = !q || hit ? "" : "none";
  });
}
function exportChat() {
  const md = history.map(m => `**${m.role === "user" ? (S.name || "User") : "J.A.R.V.I.S."}** _(${new Date(m.ts).toLocaleString()})_\n\n${m.content}\n\n---\n`).join("\n");
  const blob = new Blob(["# J.A.R.V.I.S. Transcript\n\n" + md], { type: "text/markdown" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "jarvis-transcript-" + new Date().toISOString().slice(0, 10) + ".md";
  a.click(); URL.revokeObjectURL(a.href);
  toast("Transcript exported, " + hon() + ".");
}

/* ============================================================
   BOOT SEQUENCE
   ============================================================ */
const BOOT_LINES = [
  "> INITIALIZING J.A.R.V.I.S. KERNEL …",
  "> LOADING PERSONALITY MATRIX … OK",
  "> CALIBRATING VOCAL PROCESSORS … OK",
  "> ESTABLISHING SECURE UPLINK … OK",
  "> IMPORTING USER PROFILE … OK",
  "> ALL SYSTEMS NOMINAL",
];
async function boot() {
  const log = $("boot-log");
  for (const line of BOOT_LINES) {
    const d = document.createElement("div");
    d.textContent = line;
    log.appendChild(d);
    await new Promise(r => setTimeout(r, 260));
  }
  await new Promise(r => setTimeout(r, 350));
  $("boot-screen").style.transition = "opacity .6s";
  $("boot-screen").style.opacity = "0";
  setTimeout(() => $("boot-screen").remove(), 650);
  $("app").classList.remove("hidden");

  renderHistory(); renderTasks(); renderNotes();
  drawWave(); tickClock(); setInterval(tickClock, 1000); setInterval(checkReminders, 20000);
  if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();

  await fetchWeather();
  const greet = "Systems online. " + greetingLine();
  addMsg("assistant", greetingLine(), false);
  speak(greet);
  firedGreeting = true;

  if (S.wake) startWake();

  // morning auto-brief: first open of the day
  if (S.morningBrief && S.newsapiKey) {
    const last = Store.get("jarvis_lastbrief", null);
    const today = new Date().toDateString();
    if (!last || new Date(last.ts).toDateString() !== today) {
      setTimeout(() => { switchPanel("news"); runBriefing(); }, 4000);
    }
  }
}

/* ============================================================
   EVENTS
   ============================================================ */
document.addEventListener("DOMContentLoaded", () => {
  fillSettings();

  // rail navigation
  document.querySelectorAll(".rail-btn").forEach(b => b.onclick = () => switchPanel(b.dataset.panel));

  // composer
  const input = $("chat-input");
  const sendNow = () => { const v = input.value.trim(); if (!v || generating) return; input.value = ""; input.style.height = "auto"; routeInput(v); };
  $("send-btn").onclick = sendNow;
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendNow(); } });
  input.addEventListener("input", () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 160) + "px"; });

  $("mic-btn").onclick = startPTT;
  $("stop-speech").onclick = () => stopSpeech();

  // copy buttons (delegated)
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".copy-btn");
    if (!btn) return;
    navigator.clipboard.writeText(btn.dataset.code).then(() => {
      btn.textContent = "COPIED";
      setTimeout(() => (btn.textContent = "COPY"), 1400);
    });
  });

  // transcript tools
  $("history-search").addEventListener("input", (e) => searchHistory(e.target.value));
  $("export-chat").onclick = exportChat;
  $("clear-chat").onclick = clearHistory;

  // news
  $("brief-btn").onclick = runBriefing;
  $("brief-speak").onclick = () => {
    const last = Store.get("jarvis_lastbrief", null);
    if (last && last.text) speak(last.text);
    else speak("No briefing on file yet, " + hon() + ". Shall I compile one?");
  };

  // tasks
  $("task-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("task-input").value.trim(); if (!text) return;
    const due = $("task-time").value ? new Date($("task-time").value).getTime() : null;
    tasks.push({ id: Date.now(), text, due, done: false, notified: false });
    Store.set("jarvis_tasks", tasks); renderTasks();
    $("task-input").value = ""; $("task-time").value = "";
  });

  // notes
  $("note-add").onclick = () => { notes.unshift({ id: Date.now(), text: "", ts: Date.now() }); Store.set("jarvis_notes", notes); renderNotes(); };

  // settings
  $("save-settings").onclick = saveSettings;
  $("wipe-all").onclick = () => {
    if (!confirm("Wipe ALL local data — settings, history, tasks, notes?")) return;
    localStorage.clear(); location.reload();
  };

  // keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.code === "Space") { e.preventDefault(); startPTT(); return; }
    if (e.key === "Escape") { stopSpeech(); if (listening) stopPTT(); return; }
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const map = { "1": "chat", "2": "code", "3": "news", "4": "tasks", "5": "notes", "6": "settings" };
      if (map[e.key]) switchPanel(map[e.key]);
    }
  });

  // PWA service worker
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  boot();
});
