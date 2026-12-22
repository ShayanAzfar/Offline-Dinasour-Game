const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const W = 1280;
const H = 720;
const GROUND_Y = 580;

// Shared leaderboard API endpoint (Vercel /api/leaderboard + MongoDB)
const LEADERBOARD_API_URL = "/api/leaderboard";
const LOCAL_LB_KEY = "asteroid_runner_top5_v1";
const PLAYER_NAME_KEY = "asteroid_runner_player_name";

// Game state
let state = "START"; // START | PLAYING | PAUSED | GAMEOVER
let score = 0;
let baseProgress = 0; // Tracks raw progress without 3x UFO bonus for cycle timing
let highScore = 0;
let speed = 400;
let lastTime = 0;
let rockTimer = 1.2;
let asteroidTimer = 2.0;
let ufoBombTimer = 0.85;
let playerName = localStorage.getItem(PLAYER_NAME_KEY) || "";
let leaderboardData = [];

// Power-up spawn scheduling (random score threshold between 400 and 700 each cycle)
let nextPowerupScore = 400 + Math.floor(Math.random() * 301);
let activePowerups = []; // collectible orbs on screen

// Active power-up effects on player
const powerState = {
  shield: false,
  slowMoTimer: 0 // remaining seconds of Slow-Mo Chrono
};
const SLOWMO_DURATION = 5.0;

// DOM elements
const nameModal = document.getElementById("name-modal");
const nameForm = document.getElementById("name-form");
const playerNameInput = document.getElementById("player-name-input");
const btnLeaderboard = document.getElementById("btn-leaderboard");
const btnPause = document.getElementById("btn-pause");
const leaderboardModal = document.getElementById("leaderboard-modal");
const leaderboardList = document.getElementById("leaderboard-list");
const btnChangeName = document.getElementById("btn-change-name");
const btnCloseLb = document.getElementById("btn-close-lb");

const btnSkins = document.getElementById("btn-skins");
const skinsModal = document.getElementById("skins-modal");
const skinsGrid = document.getElementById("skins-grid");
const skinsBestLabel = document.getElementById("skins-best-label");
const btnCloseSkins = document.getElementById("btn-close-skins");

const btnSfx = document.getElementById("btn-sfx");
let sfxEnabled = localStorage.getItem("asteroid_runner_sfx") !== "off";
let toastMessage = "";
let toastTimer = 0;
let unlockedMilestones = new Set();

function updateSfxButton() {
  if (btnSfx) btnSfx.textContent = sfxEnabled ? "SFX: ON" : "SFX: OFF";
}
updateSfxButton();

if (btnSfx) {
  btnSfx.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    sfxEnabled = !sfxEnabled;
    localStorage.setItem("asteroid_runner_sfx", sfxEnabled ? "on" : "off");
    updateSfxButton();
    if (sfxEnabled) playBeep(520, 0.08, "triangle", 600);
  });
}

function showToast(text) {
  toastMessage = text;
  toastTimer = 2.6;
}

const SKINS = [
  { id: "teal", name: "CYBER TEAL", reqScore: 0, body: "#5eead4", tail: "#2dd4bf", eye: "#0b0e17" },
  { id: "crimson", name: "CRIMSON REX", reqScore: 250, body: "#fb7185", tail: "#e11d48", eye: "#fef08a" },
  { id: "gold", name: "SOLAR GOLD", reqScore: 500, body: "#fde047", tail: "#eab308", eye: "#0f172a" },
  { id: "violet", name: "NEBULA VOID", reqScore: 750, body: "#c084fc", tail: "#9333ea", eye: "#38bdf8" },
  { id: "omega", name: "OMEGA WHITE", reqScore: 1000, body: "#f8fafc", tail: "#38bdf8", eye: "#ef4444" }
];

let selectedSkinId = "teal";

const btnOutfits = document.getElementById("btn-outfits");
const outfitsModal = document.getElementById("outfits-modal");
const outfitsGrid = document.getElementById("outfits-grid");
const outfitsBestLabel = document.getElementById("outfits-best-label");
const btnCloseOutfits = document.getElementById("btn-close-outfits");

const OUTFITS = [
  { id: "none", name: "NO OUTFIT", reqScore: 0, badge: "#475569", accent: "#94a3b8" },
  { id: "shades", name: "COOL SUNGLASSES", reqScore: 150, badge: "#0f172a", accent: "#38bdf8" },
  { id: "ninja", name: "CRIMSON HEADBAND", reqScore: 300, badge: "#ef4444", accent: "#fef08a" },
  { id: "witch", name: "HALLOWEEN WITCH HAT", reqScore: 450, badge: "#6b21a8", accent: "#f97316" },
  { id: "santa", name: "SANTA HAT & COAT", reqScore: 650, badge: "#dc2626", accent: "#f8fafc" },
  { id: "astro", name: "SPACE HELMET", reqScore: 900, badge: "#e2e8f0", accent: "#38bdf8" },
];

let selectedOutfitId = "none";

// Player (procedural pixel runner)
const player = {
  x: 160,
  y: GROUND_Y - 64,
  w: 48,
  h: 64,
  vy: 0,
  gravity: 2200,
  jumpForce: -830,
  grounded: true,
  ducking: false,
  runFrame: 0,
  animTimer: 0
};

// UFO state (active during 700-1000, 1700-2000, etc.)
const ufo = {
  active: false,
  x: W + 120,
  y: 110,
  w: 96,
  h: 40,
  dir: -1
};

// Entities
let rocks = [];
let asteroids = [];
let bombs = [];
let particles = [];
let stars = Array.from({ length: 45 }, () => ({
  x: Math.random() * W,
  y: Math.random() * (GROUND_Y - 180),
  size: Math.random() < 0.5 ? 2 : 4
}));
let clouds = Array.from({ length: 5 }, (_, i) => ({
  x: i * 280 + 80,
  y: 80 + (i % 3) * 45,
  w: 96,
  speed: 28 + (i % 2) * 14
}));

// Parallax mountain layers (far -> near)
const mountainLayers = [
  { speedFactor: 0.12, nightColor: "#182238", dayColor: "#64748b", peakH: 250, step: 180, offset: 0, seed: 1.3 },
  { speedFactor: 0.28, nightColor: "#21304d", dayColor: "#475569", peakH: 185, step: 140, offset: 0, seed: 2.7 },
  { speedFactor: 0.52, nightColor: "#2b3e63", dayColor: "#334155", peakH: 120, step: 100, offset: 0, seed: 4.1 }
];

// Web Audio synthesizer
let audioCtx = null;
function playBeep(freq, duration, type = "square", slide = 0) {
  if (!sfxEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, audioCtx.currentTime + duration);
    gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch (_) { }
}

// Leaderboard storage & API helpers
function loadLocalLeaderboard() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_LB_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch (_) {
    return [];
  }
}

function saveLocalLeaderboard(entries) {
  localStorage.setItem(LOCAL_LB_KEY, JSON.stringify(entries.slice(0, 5)));
}

function syncPersonalBest() {
  if (!playerName) {
    highScore = 0;
    loadSelectedSkin();
    loadSelectedOutfit();
    return;
  }
  const savedPersonal = Number(localStorage.getItem(`asteroid_hi_${playerName.toUpperCase()}`) || 0);
  const boardMatch = leaderboardData.find(
    (entry) => entry.name.toUpperCase() === playerName.toUpperCase()
  );
  highScore = Math.max(savedPersonal, boardMatch ? Number(boardMatch.score) : 0);
  loadSelectedSkin();
}

async function fetchLeaderboard() {
  leaderboardData = loadLocalLeaderboard();
  syncPersonalBest();
  if (!LEADERBOARD_API_URL) return;
  try {
    const res = await fetch(LEADERBOARD_API_URL);
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data.top5)) {
      leaderboardData = data.top5.slice(0, 5);
      saveLocalLeaderboard(leaderboardData);
      syncPersonalBest();
      renderLeaderboardList();
    }
  } catch (_) { }
}

function getActiveSkin() {
  const found = SKINS.find((s) => s.id === selectedSkinId);
  if (found && highScore >= found.reqScore) return found;
  return SKINS[0];
}

function loadSelectedSkin() {
  const key = `asteroid_skin_${(playerName || "GUEST").toUpperCase()}`;
  const saved = localStorage.getItem(key) || "teal";
  const match = SKINS.find((s) => s.id === saved);
  selectedSkinId = match && highScore >= match.reqScore ? match.id : "teal";
}

function selectSkin(skinId) {
  const skin = SKINS.find((s) => s.id === skinId);
  if (!skin || highScore < skin.reqScore) return;
  selectedSkinId = skin.id;
  const key = `asteroid_skin_${(playerName || "GUEST").toUpperCase()}`;
  localStorage.setItem(key, selectedSkinId);
  playBeep(540, 0.08, "triangle", 720);
  renderSkinsGrid();
}

function renderSkinsGrid() {
  if (!skinsGrid) return;
  if (skinsBestLabel) {
    skinsBestLabel.textContent = `YOUR BEST SCORE: ${String(highScore).padStart(5, "0")}`;
  }
  skinsGrid.innerHTML = "";

  SKINS.forEach((skin) => {
    const unlocked = highScore >= skin.reqScore;
    const equipped = selectedSkinId === skin.id;

    const row = document.createElement("div");
    row.className = `skin-row${equipped ? " equipped" : ""}${!unlocked ? " locked" : ""}`;

    const swatch = document.createElement("div");
    swatch.className = "skin-swatch";
    swatch.style.background = skin.body;
    swatch.style.borderColor = skin.tail;

    const info = document.createElement("div");
    info.className = "skin-info";
    const title = document.createElement("strong");
    title.textContent = skin.name;
    const req = document.createElement("span");
    req.textContent = skin.reqScore === 0 ? "DEFAULT RUNNER" : `UNLOCK AT ${skin.reqScore} PTS`;
    info.appendChild(title);
    info.appendChild(req);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "skin-action-btn";
    if (!unlocked) {
      btn.textContent = "LOCKED";
      btn.disabled = true;
    } else if (equipped) {
      btn.textContent = "EQUIPPED";
      btn.disabled = true;
    } else {
      btn.textContent = "EQUIP";
      btn.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        selectSkin(skin.id);
      });
    }

    row.appendChild(swatch);
    row.appendChild(info);
    row.appendChild(btn);
    skinsGrid.appendChild(row);
  });
}

function getActiveOutfit() {
  const found = OUTFITS.find((o) => o.id === selectedOutfitId);
  if (found && highScore >= found.reqScore) return found;
  return OUTFITS[0];
}

function loadSelectedOutfit() {
  const key = `asteroid_outfit_${(playerName || "GUEST").toUpperCase()}`;
  const saved = localStorage.getItem(key) || "none";
  const match = OUTFITS.find((o) => o.id === saved);
  selectedOutfitId = match && highScore >= match.reqScore ? match.id : "none";
}

function selectOutfit(outfitId) {
  const outfit = OUTFITS.find((o) => o.id === outfitId);
  if (!outfit || highScore < outfit.reqScore) return;
  selectedOutfitId = outfit.id;
  const key = `asteroid_outfit_${(playerName || "GUEST").toUpperCase()}`;
  localStorage.setItem(key, selectedOutfitId);
  playBeep(620, 0.08, "triangle", 820);
  renderOutfitsGrid();
}

function renderOutfitsGrid() {
  if (!outfitsGrid) return;
  if (outfitsBestLabel) {
    outfitsBestLabel.textContent = `YOUR BEST SCORE: ${String(highScore).padStart(5, "0")}`;
  }
  outfitsGrid.innerHTML = "";

  OUTFITS.forEach((outfit) => {
    const unlocked = highScore >= outfit.reqScore;
    const equipped = selectedOutfitId === outfit.id;

    const row = document.createElement("div");
    row.className = `skin-row${equipped ? " equipped" : ""}${!unlocked ? " locked" : ""}`;

    const swatch = document.createElement("div");
    swatch.className = "skin-swatch";
    swatch.style.background = outfit.badge;
    swatch.style.borderColor = outfit.accent;

    const info = document.createElement("div");
    info.className = "skin-info";
    const title = document.createElement("strong");
    title.textContent = outfit.name;
    const req = document.createElement("span");
    req.textContent = outfit.reqScore === 0 ? "DEFAULT GEAR" : `UNLOCK AT ${outfit.reqScore} PTS`;
    info.appendChild(title);
    info.appendChild(req);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "skin-action-btn";
    if (!unlocked) {
      btn.textContent = "LOCKED";
      btn.disabled = true;
    } else if (equipped) {
      btn.textContent = "EQUIPPED";
      btn.disabled = true;
    } else {
      btn.textContent = "EQUIP";
      btn.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        selectOutfit(outfit.id);
      });
    }

    row.appendChild(swatch);
    row.appendChild(info);
    row.appendChild(btn);
    outfitsGrid.appendChild(row);
  });
}


async function submitScoreToLeaderboard(name, finalScore) {
  const cleanName = name.trim().toUpperCase().slice(0, 16);
  if (!cleanName || finalScore <= 0) return;

  localStorage.setItem(`asteroid_hi_${cleanName}`, String(Math.max(highScore, finalScore)));

  const merged = [...leaderboardData];
  const existingIdx = merged.findIndex((e) => e.name.toUpperCase() === cleanName);
  if (existingIdx >= 0) {
    if (finalScore > merged[existingIdx].score) merged[existingIdx].score = finalScore;
  } else {
    merged.push({ name: cleanName, score: finalScore });
  }
  merged.sort((a, b) => b.score - a.score);
  leaderboardData = merged.slice(0, 5);
  saveLocalLeaderboard(leaderboardData);

  if (!LEADERBOARD_API_URL) return;
  try {
    const res = await fetch(LEADERBOARD_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: cleanName, score: finalScore })
    });
    if (!res.ok) return;
    const data = await res.json();
    if (Array.isArray(data.top5)) {
      leaderboardData = data.top5.slice(0, 5);
      saveLocalLeaderboard(leaderboardData);
      renderLeaderboardList();
    }
  } catch (_) { }
}

function renderLeaderboardList() {
  if (!leaderboardList) return;
  leaderboardList.innerHTML = "";
  if (!leaderboardData.length) {
    const li = document.createElement("li");
    li.textContent = "NO SCORES YET - BE #1!";
    leaderboardList.appendChild(li);
    return;
  }
  leaderboardData.slice(0, 5).forEach((entry, idx) => {
    const li = document.createElement("li");
    const rankSpan = document.createElement("span");
    rankSpan.textContent = `#${idx + 1} ${entry.name}`;
    const scoreSpan = document.createElement("span");
    scoreSpan.textContent = String(entry.score).padStart(5, "0");
    li.appendChild(rankSpan);
    li.appendChild(scoreSpan);
    leaderboardList.appendChild(li);
  });
}

// Modal controls
function openNamePrompt() {
  if (state === "PLAYING") {
    state = "PAUSED";
    if (btnPause) btnPause.textContent = "RESUME";
  }
  if (playerNameInput) playerNameInput.value = playerName;
  if (nameModal) nameModal.classList.remove("hidden");
  if (leaderboardModal) leaderboardModal.classList.add("hidden");
  if (skinsModal) skinsModal.classList.add("hidden");
  if (outfitsModal) outfitsModal.classList.add("hidden");
  setTimeout(() => playerNameInput && playerNameInput.focus(), 50);
}

if (nameForm) {
  nameForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const entered = (playerNameInput.value || "").trim().toUpperCase().slice(0, 16);
    if (!entered) return;
    playerName = entered;
    localStorage.setItem(PLAYER_NAME_KEY, playerName);
    syncPersonalBest();
    nameModal.classList.add("hidden");
    if (state === "PAUSED") {
      state = "PLAYING";
      lastTime = performance.now();
      if (btnPause) btnPause.textContent = "PAUSE";
    }
  });
}

if (btnLeaderboard) {
  btnLeaderboard.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    if (state === "PLAYING") {
      state = "PAUSED";
      if (btnPause) btnPause.textContent = "RESUME";
    }
    renderLeaderboardList();
    fetchLeaderboard();
    leaderboardModal.classList.remove("hidden");
  });
}

if (btnCloseLb) {
  btnCloseLb.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    leaderboardModal.classList.add("hidden");
    if (state === "PAUSED") {
      state = "PLAYING";
      lastTime = performance.now();
      if (btnPause) btnPause.textContent = "PAUSE";
    }
  });
}

if (btnChangeName) {
  btnChangeName.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    openNamePrompt();
  });
}

if (btnSkins) {
  btnSkins.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    if (state === "PLAYING") {
      state = "PAUSED";
      if (btnPause) btnPause.textContent = "RESUME";
    }
    renderSkinsGrid();
    skinsModal.classList.remove("hidden");
  });
}

if (btnCloseSkins) {
  btnCloseSkins.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    skinsModal.classList.add("hidden");
    if (state === "PAUSED") {
      state = "PLAYING";
      lastTime = performance.now();
      if (btnPause) btnPause.textContent = "PAUSE";
    }
  });
}

if (btnOutfits) {
  btnOutfits.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    if (state === "PLAYING") {
      state = "PAUSED";
      if (btnPause) btnPause.textContent = "RESUME";
    }
    renderOutfitsGrid();
    outfitsModal.classList.remove("hidden");
  });
}

if (btnCloseOutfits) {
  btnCloseOutfits.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    outfitsModal.classList.add("hidden");
    if (state === "PAUSED") {
      state = "PLAYING";
      lastTime = performance.now();
      if (btnPause) btnPause.textContent = "PAUSE";
    }
  });
}


// Responsive 16:9 canvas scaling for PC, tablet & phone
function resizeCanvas() {
  const aspect = W / H;
  let cw = window.innerWidth * 0.96;
  let ch = window.innerHeight * 0.96;
  if (cw / ch > aspect) cw = ch * aspect;
  else ch = cw / aspect;

  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = `${Math.floor(cw)}px`;
  canvas.style.height = `${Math.floor(ch)}px`;
  canvas.width = Math.floor(W * dpr);
  canvas.height = Math.floor(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

// Modal state helper
function isModalOpen() {
  return (
    (nameModal && !nameModal.classList.contains("hidden")) ||
    (leaderboardModal && !leaderboardModal.classList.contains("hidden")) ||
    (skinsModal && !skinsModal.classList.contains("hidden")) ||
    (outfitsModal && !outfitsModal.classList.contains("hidden"))
  );
}


// Pause / Resume toggle
function togglePause() {
  if (isModalOpen()) {
    return;
  }
  if (state === "PLAYING") {
    state = "PAUSED";
    player.ducking = false;
    if (btnPause) btnPause.textContent = "RESUME";
    playBeep(260, 0.08, "triangle", 180);
  } else if (state === "PAUSED") {
    state = "PLAYING";
    lastTime = performance.now();
    if (btnPause) btnPause.textContent = "PAUSE";
    playBeep(360, 0.08, "triangle", 520);
  }
}

if (btnPause) {
  btnPause.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    togglePause();
  });
}

function triggerJump() {
  if (isModalOpen()) return;
  if (state === "PAUSED") {
    togglePause();
    return;
  }
  if (state === "START" || state === "GAMEOVER") {
    resetGame();
    return;
  }
  if (player.grounded) {
    player.vy = player.jumpForce;
    player.grounded = false;
    player.ducking = false;
    playBeep(320, 0.14, "square", 620);
  }
}

function setDucking(active) {
  if (state !== "PLAYING" || isModalOpen()) return;
  player.ducking = active;
  if (active && !player.grounded) {
    player.vy = Math.max(player.vy, 650);
  }
}

window.addEventListener("keydown", (e) => {
  if (isModalOpen()) return;

  if (e.code === "KeyP" || e.code === "Escape") {
    e.preventDefault();
    togglePause();
    return;
  }
  if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
    e.preventDefault();
    triggerJump();
  }
  if (e.code === "ArrowDown" || e.code === "KeyS") {
    e.preventDefault();
    setDucking(true);
  }
});

window.addEventListener("keyup", (e) => {
  if (e.code === "ArrowDown" || e.code === "KeyS") {
    setDucking(false);
  }
});

canvas.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  triggerJump();
});

const btnJump = document.getElementById("btn-jump");
const btnDuck = document.getElementById("btn-duck");
if (btnJump && btnDuck) {
  btnJump.addEventListener("pointerdown", (e) => { e.stopPropagation(); triggerJump(); });
  btnDuck.addEventListener("pointerdown", (e) => { e.stopPropagation(); setDucking(true); });
  btnDuck.addEventListener("pointerup", (e) => { e.stopPropagation(); setDucking(false); });
  btnDuck.addEventListener("pointerleave", (e) => { e.stopPropagation(); setDucking(false); });
}

// Auto-pause when switching browser tabs
document.addEventListener("visibilitychange", () => {
  if (document.hidden && state === "PLAYING") {
    state = "PAUSED";
    if (btnPause) btnPause.textContent = "RESUME";
  }
});

function scheduleNextPowerup(currentScore) {
  // Random interval between 400 and 700 score points from current score
  const randomDelta = 400 + Math.floor(Math.random() * 301);
  nextPowerupScore = currentScore + randomDelta;
}

function spawnRandomPowerup() {
  const type = Math.random() < 0.5 ? "SHIELD" : "SLOWMO";
  const heights = [GROUND_Y - 56, GROUND_Y - 135, GROUND_Y - 195];
  const yPos = heights[Math.floor(Math.random() * heights.length)];
  activePowerups.push({
    type,
    x: W + 50,
    y: yPos,
    baseY: yPos,
    w: 36,
    h: 36,
    bobPhase: Math.random() * Math.PI * 2
  });
}

function activatePowerup(type) {
  if (type === "SHIELD") {
    powerState.shield = true;
    showToast("ENERGY SHIELD ACTIVATED!");
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#38bdf8", 18);
    playBeep(520, 0.12, "triangle", 880);
  } else if (type === "SLOWMO") {
    powerState.slowMoTimer = SLOWMO_DURATION;
    showToast("CHRONO SLOW-MO (5.0S)!");
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#c084fc", 18);
    playBeep(660, 0.18, "sine", 330);
  }
}

function consumeShield(obstacleX, obstacleY) {
  powerState.shield = false;
  spawnParticles(obstacleX, obstacleY, "#38bdf8", 26);
  playBeep(240, 0.22, "sawtooth", 90);
}

function resetGame() {
  state = "PLAYING";
  score = 0;
  baseProgress = 0;
  speed = 400;
  rocks = [];
  asteroids = [];
  bombs = [];
  particles = [];
  activePowerups = [];
  powerState.shield = false;
  powerState.slowMoTimer = 0;
  toastTimer = 0;
  unlockedMilestones = new Set();
  // First power-up spawns randomly between score 400 and 700
  nextPowerupScore = 400 + Math.floor(Math.random() * 301);
  ufo.active = false;
  ufo.x = W + 120;
  player.h = 64;
  player.y = GROUND_Y - player.h;
  player.vy = 0;
  player.grounded = true;
  player.ducking = false;
  rockTimer = 1.1;
  asteroidTimer = 1.7;
  ufoBombTimer = 0.85;
  if (btnPause) btnPause.textContent = "PAUSE";
  playBeep(440, 0.1, "triangle", 660);
}

function spawnParticles(x, y, color, count = 12) {
  for (let i = 0; i < count; i++) {
    particles.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 340,
      vy: -Math.random() * 280 - 40,
      size: Math.random() < 0.5 ? 4 : 8,
      color,
      life: 0.45 + Math.random() * 0.25
    });
  }
}

function aabb(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// Cycle helpers:
// 0-500: Night | 500-1000: Day | 700-1000: UFO 3x Frenzy (100 base -> 300 score = 1000 total), then repeats
function getCyclePosition() {
  return score % 1000;
}

function isDaytime() {
  return getCyclePosition() >= 500;
}

function isUfoFrenzy() {
  return getCyclePosition() >= 700;
}

function getSpeedTier() {
  return Math.floor(score / 200);
}

function update(dt) {
  if (state !== "PLAYING") return;

  // Update Slow-Mo Chrono timer
  if (powerState.slowMoTimer > 0) {
    powerState.slowMoTimer = Math.max(0, powerState.slowMoTimer - dt);
  }
  const timeScale = powerState.slowMoTimer > 0 ? 0.58 : 1.0;
  const worldDt = dt * timeScale;

  const ufoMode = isUfoFrenzy();
  const multiplier = ufoMode ? 3 : 1;
  const baseDelta = worldDt * 12;

  baseProgress += baseDelta;
  score += baseDelta * multiplier;

  if (toastTimer > 0) toastTimer = Math.max(0, toastTimer - dt);

  const currentInt = Math.floor(score);
  if (currentInt >= 250 && !unlockedMilestones.has(250)) {
    unlockedMilestones.add(250);
    showToast("MILESTONE: 250 PTS • CRIMSON REX SKIN!");
  } else if (currentInt >= 500 && !unlockedMilestones.has(500)) {
    unlockedMilestones.add(500);
    showToast("DAYBREAK 500 PTS • SOLAR GOLD SKIN!");
  } else if (currentInt >= 700 && !unlockedMilestones.has(700)) {
    unlockedMilestones.add(700);
    showToast("WARNING: UFO 3X FRENZY INCOMING!");
  } else if (currentInt >= 1000 && !unlockedMilestones.has(1000)) {
    unlockedMilestones.add(1000);
    showToast("1000 PTS SURVIVED • OMEGA WHITE SKIN!");
  }


  // Check if score reached random 400-700 power-up spawn threshold
  if (score >= nextPowerupScore) {
    spawnRandomPowerup();
    scheduleNextPowerup(score);
  }

  // Gradual speed ramp + distinct jump every 200 score
  const tier = getSpeedTier();
  speed = Math.min(960, 400 + score * 0.22 + tier * 26);

  // Parallax mountains & daytime clouds
  for (const layer of mountainLayers) {
    layer.offset = (layer.offset + speed * layer.speedFactor * worldDt) % (layer.step * 8);
  }
  for (const c of clouds) {
    c.x -= c.speed * worldDt;
    if (c.x + c.w < 0) c.x = W + 60;
  }

  // Player height & gravity (player stays snappy even during Slow-Mo)
  const targetH = player.ducking && player.grounded ? 36 : 64;
  if (player.h !== targetH) {
    player.y += player.h - targetH;
    player.h = targetH;
  }

  player.vy += player.gravity * dt;
  player.y += player.vy * dt;

  if (player.y >= GROUND_Y - player.h) {
    player.y = GROUND_Y - player.h;
    player.vy = 0;
    player.grounded = true;
  }

  player.animTimer += dt;
  if (player.animTimer > 0.1) {
    player.animTimer = 0;
    player.runFrame = 1 - player.runFrame;
  }

  // Move & bob collectible power-up orbs
  const playerBox = {
    x: player.x,
    y: player.y,
    w: player.w,
    h: player.h
  };

  for (let i = activePowerups.length - 1; i >= 0; i--) {
    const p = activePowerups[i];
    p.x -= speed * 0.88 * worldDt;
    p.bobPhase += dt * 5.5;
    p.y = p.baseY + Math.sin(p.bobPhase) * 8;

    if (aabb(playerBox, p)) {
      activatePowerup(p.type);
      activePowerups.splice(i, 1);
      continue;
    }
    if (p.x + p.w < 0) {
      activePowerups.splice(i, 1);
    }
  }

  // Ground rocks
  rockTimer -= worldDt;
  if (rockTimer <= 0) {
    const clusterCount = tier >= 2 && Math.random() < 0.35 ? 2 : 1;
    for (let c = 0; c < clusterCount; c++) {
      const tall = Math.random() < 0.35;
      const rw = tall ? 36 : 46;
      const rh = tall ? 64 : 40;
      rocks.push({ x: W + 40 + c * 42, y: GROUND_Y - rh, w: rw, h: rh });
    }
    const baseGap = Math.max(0.85, 1.95 - tier * 0.14);
    rockTimer = baseGap + Math.random() * 0.65;
  }

  for (let i = rocks.length - 1; i >= 0; i--) {
    rocks[i].x -= speed * worldDt;
    if (rocks[i].x + rocks[i].w < 0) rocks.splice(i, 1);
  }

  // Random board-wide falling asteroids
  asteroidTimer -= worldDt;
  if (asteroidTimer <= 0) {
    const salvo = Math.min(3, 1 + Math.floor(tier / 2));
    for (let s = 0; s < salvo; s++) {
      const size = Math.random() < 0.4 ? 42 : 32;
      const targetX = 60 + Math.random() * (W - 120);
      const vy = 480 + Math.min(240, tier * 28);
      const vx = -140 - Math.random() * 110;
      const fallTime = (GROUND_Y + 60) / vy;
      const startX = targetX - vx * fallTime;

      asteroids.push({
        x: startX,
        y: -60 - s * 45,
        w: size,
        h: size,
        vx,
        vy,
        warn: 0.72 + s * 0.12,
        targetX
      });
    }
    const astGap = Math.max(1.05, 2.35 - tier * 0.16);
    asteroidTimer = astGap + Math.random() * 0.75;
  }

  for (let i = asteroids.length - 1; i >= 0; i--) {
    const ast = asteroids[i];
    if (ast.warn > 0) {
      ast.warn -= worldDt;
      continue;
    }
    ast.x += ast.vx * worldDt;
    ast.y += ast.vy * worldDt;

    if (ast.y + ast.h >= GROUND_Y) {
      spawnParticles(ast.x + ast.w / 2, GROUND_Y, "#ff7b39", 14);
      playBeep(110, 0.14, "sawtooth", 45);
      asteroids.splice(i, 1);
    }
  }

  // UFO 3x frenzy phase (700-1000, 1700-2000, etc.)
  if (ufoMode) {
    if (!ufo.active) {
      ufo.active = true;
      ufo.x = W + 100;
      playBeep(520, 0.25, "sine", 880);
    }
    ufo.x += ufo.dir * 340 * worldDt;
    if (ufo.x < 140) {
      ufo.x = 140;
      ufo.dir = 1;
    } else if (ufo.x > W - 220) {
      ufo.x = W - 220;
      ufo.dir = -1;
    }

    ufoBombTimer -= worldDt;
    if (ufoBombTimer <= 0) {
      bombs.push({
        x: ufo.x + ufo.w / 2 - 14,
        y: ufo.y + ufo.h,
        w: 28,
        h: 28,
        vy: 460
      });
      ufoBombTimer = 0.78 + Math.random() * 0.35;
    }
  } else if (ufo.active) {
    ufo.x += 560 * worldDt;
    if (ufo.x > W + 160) {
      ufo.active = false;
    }
  }

  // Update UFO explosive bombs
  for (let i = bombs.length - 1; i >= 0; i--) {
    const b = bombs[i];
    b.y += b.vy * worldDt;
    if (b.y + b.h >= GROUND_Y) {
      spawnParticles(b.x + b.w / 2, GROUND_Y, "#facc15", 20);
      playBeep(95, 0.22, "sawtooth", 38);
      bombs.splice(i, 1);
    }
  }

  // Particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 900 * dt;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }

  // Forgiving hitbox with Energy Shield absorption
  const hitbox = {
    x: player.x + 7,
    y: player.y + 7,
    w: player.w - 14,
    h: player.h - 12
  };

  for (let i = rocks.length - 1; i >= 0; i--) {
    const r = rocks[i];
    if (aabb(hitbox, r)) {
      if (powerState.shield) {
        consumeShield(r.x + r.w / 2, r.y + r.h / 2);
        rocks.splice(i, 1);
      } else {
        return triggerGameOver();
      }
    }
  }

  for (let i = asteroids.length - 1; i >= 0; i--) {
    const ast = asteroids[i];
    if (ast.warn <= 0 && aabb(hitbox, ast)) {
      if (powerState.shield) {
        consumeShield(ast.x + ast.w / 2, ast.y + ast.h / 2);
        asteroids.splice(i, 1);
      } else {
        return triggerGameOver();
      }
    }
  }

  for (let i = bombs.length - 1; i >= 0; i--) {
    const b = bombs[i];
    if (aabb(hitbox, b)) {
      if (powerState.shield) {
        consumeShield(b.x + b.w / 2, b.y + b.h / 2);
        bombs.splice(i, 1);
      } else {
        return triggerGameOver();
      }
    }
  }
}

function triggerGameOver() {
  state = "GAMEOVER";
  const finalScore = Math.floor(score);
  if (finalScore > highScore) {
    highScore = finalScore;
  }
  submitScoreToLeaderboard(playerName, finalScore);
  spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#ff4d6d", 24);
  playBeep(180, 0.35, "sawtooth", 50);
}

// Rendering helpers
function drawMountains(layer, day) {
  ctx.fillStyle = day ? layer.dayColor : layer.nightColor;
  const span = layer.step * 8;
  for (let base = -span; base < W + span; base += layer.step) {
    const idx = Math.floor((base + span) / layer.step);
    const h = layer.peakH * (0.65 + 0.35 * Math.abs(Math.sin(idx * layer.seed)));
    const x0 = base - layer.offset;
    const peakX = x0 + layer.step * 0.5;
    const peakY = GROUND_Y - h;

    ctx.beginPath();
    ctx.moveTo(x0, GROUND_Y);
    ctx.lineTo(peakX, peakY);
    ctx.lineTo(x0 + layer.step, GROUND_Y);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = day ? "rgba(255, 255, 255, 0.35)" : "rgba(220, 235, 255, 0.14)";
    ctx.beginPath();
    ctx.moveTo(peakX, peakY);
    ctx.lineTo(peakX - layer.step * 0.14, peakY + h * 0.24);
    ctx.lineTo(peakX + layer.step * 0.14, peakY + h * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = day ? layer.dayColor : layer.nightColor;
  }
}

function drawPlayer() {
  const px = Math.floor(player.x);
  const py = Math.floor(player.y);
  const skin = getActiveSkin();

  ctx.fillStyle = skin.body;
  ctx.fillRect(px + 8, py + 8, player.w - 16, player.h - 20);
  ctx.fillRect(px + 14, py, player.w - 14, 22);
  ctx.fillStyle = skin.eye;
  ctx.fillRect(px + player.w - 12, py + 6, 6, 6);
  ctx.fillStyle = skin.tail;
  ctx.fillRect(px, py + 16, 10, 14);
  ctx.fillStyle = skin.body;

  if (!player.grounded) {
    ctx.fillRect(px + 12, py + player.h - 12, 8, 12);
    ctx.fillRect(px + 26, py + player.h - 14, 8, 10);
  } else if (player.runFrame === 0) {
    ctx.fillRect(px + 12, py + player.h - 12, 8, 12);
    ctx.fillRect(px + 26, py + player.h - 12, 8, 6);
  } else {
    ctx.fillRect(px + 12, py + player.h - 12, 8, 6);
    ctx.fillRect(px + 26, py + player.h - 12, 8, 12);
  }

    const outfit = getActiveOutfit();

  if (outfit.id === "shades") {
    ctx.fillStyle = "#090d16";
    ctx.fillRect(px + 22, py + 5, 26, 8);
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(px + 26, py + 7, 6, 3);
    ctx.fillRect(px + 38, py + 7, 6, 3);
  } else if (outfit.id === "ninja") {
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(px + 13, py + 3, player.w - 13, 5);
    ctx.fillRect(px + 4, py + 4, 10, 4);
    ctx.fillRect(px, py + 8, 8, 4);
  } else if (outfit.id === "witch") {
    ctx.fillStyle = "#581c87";
    ctx.fillRect(px + 8, py - 4, player.w - 2, 5);
    ctx.fillRect(px + 16, py - 14, 24, 10);
    ctx.fillRect(px + 21, py - 24, 14, 10);
    ctx.fillRect(px + 26, py - 30, 6, 6);
    ctx.fillStyle = "#f97316";
    ctx.fillRect(px + 16, py - 8, 24, 4);
    ctx.fillStyle = "#fde047";
    ctx.fillRect(px + 25, py - 9, 6, 6);
  } else if (outfit.id === "santa") {
    ctx.fillStyle = "#dc2626";
    ctx.fillRect(px + 8, py + 22, player.w - 16, player.h - 34);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(px + 22, py + 22, 6, player.h - 34);
    ctx.fillRect(px + 12, py - 4, player.w - 10, 5);
    ctx.fillStyle = "#dc2626";
    ctx.fillRect(px + 15, py - 13, 24, 9);
    ctx.fillRect(px + 11, py - 17, 14, 6);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(px + 6, py - 16, 6, 6);
  } else if (outfit.id === "astro") {
    ctx.fillStyle = "rgba(226, 232, 240, 0.35)";
    ctx.fillRect(px + 10, py - 6, player.w - 6, 30);
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 3;
    ctx.strokeRect(px + 10, py - 6, player.w - 6, 30);
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(px + 28, py + 4, 18, 10);
  }


  if (powerState.shield) {
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 4;
    ctx.strokeRect(px - 8, py - 8, player.w + 16, player.h + 14);
    ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
    ctx.fillRect(px - 8, py - 8, player.w + 16, player.h + 14);
  }
}

function drawPowerups() {
  for (const p of activePowerups) {
    const px = Math.floor(p.x);
    const py = Math.floor(p.y);

    if (p.type === "SHIELD") {
      // Cyan Energy Shield orb
      ctx.fillStyle = "rgba(56, 189, 248, 0.28)";
      ctx.fillRect(px - 4, py - 4, p.w + 8, p.h + 8);
      ctx.fillStyle = "#0284c7";
      ctx.fillRect(px + 4, py, p.w - 8, p.h);
      ctx.fillRect(px, py + 4, p.w, p.h - 8);
      ctx.fillStyle = "#7dd3fc";
      ctx.fillRect(px + 8, py + 8, p.w - 16, p.h - 16);
      // Pixel 'S' emblem
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(px + 13, py + 11, 10, 4);
      ctx.fillRect(px + 13, py + 16, 10, 4);
      ctx.fillRect(px + 13, py + 21, 10, 4);
    } else {
      // Purple Slow-Mo Chrono orb
      ctx.fillStyle = "rgba(192, 132, 252, 0.28)";
      ctx.fillRect(px - 4, py - 4, p.w + 8, p.h + 8);
      ctx.fillStyle = "#7e22ce";
      ctx.fillRect(px + 4, py, p.w - 8, p.h);
      ctx.fillRect(px, py + 4, p.w, p.h - 8);
      ctx.fillStyle = "#e9d5ff";
      ctx.fillRect(px + 8, py + 8, p.w - 16, p.h - 16);
      // Pixel clock hands
      ctx.fillStyle = "#3b0764";
      ctx.fillRect(px + 16, py + 10, 4, 10);
      ctx.fillRect(px + 16, py + 16, 8, 4);
    }
  }
}

function drawRock(r) {
  ctx.fillStyle = "#64748b";
  ctx.fillRect(r.x + 6, r.y, r.w - 12, r.h);
  ctx.fillRect(r.x, r.y + 10, r.w, r.h - 10);

  ctx.fillStyle = "#94a3b8";
  ctx.fillRect(r.x + 6, r.y + 4, 10, 10);
  ctx.fillStyle = "#334155";
  ctx.fillRect(r.x + r.w - 12, r.y + 14, 8, r.h - 14);
}

function drawAsteroid(ast) {
  if (ast.warn > 0) {
    const pulse = Math.sin(ast.warn * 28) > 0 ? 0.85 : 0.35;
    ctx.fillStyle = `rgba(255, 77, 109, ${pulse})`;
    ctx.fillRect(ast.targetX - 18, GROUND_Y - 6, 36, 6);
    ctx.fillRect(ast.targetX - 4, 24, 8, 22);
    return;
  }

  ctx.fillStyle = "#ff7b39";
  ctx.fillRect(ast.x + 12, ast.y - 18, ast.w - 16, 20);
  ctx.fillStyle = "#ffd166";
  ctx.fillRect(ast.x + 16, ast.y - 10, ast.w - 22, 12);

  ctx.fillStyle = "#9a3412";
  ctx.fillRect(ast.x + 4, ast.y, ast.w - 8, ast.h);
  ctx.fillRect(ast.x, ast.y + 4, ast.w, ast.h - 8);
  ctx.fillStyle = "#fb923c";
  ctx.fillRect(ast.x + 8, ast.y + 8, 10, 10);
}

function drawUfoAndBombs() {
  if (ufo.active) {
    const ux = Math.floor(ufo.x);
    const uy = Math.floor(ufo.y);
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(ux + 26, uy, 44, 16);
    ctx.fillStyle = "#a855f7";
    ctx.fillRect(ux + 8, uy + 14, 80, 16);
    ctx.fillStyle = "#e879f9";
    ctx.fillRect(ux, uy + 20, 96, 8);
    ctx.fillStyle = "#fde047";
    ctx.fillRect(ux + 18, uy + 22, 8, 4);
    ctx.fillRect(ux + 44, uy + 22, 8, 4);
    ctx.fillRect(ux + 70, uy + 22, 8, 4);
  }

  for (const b of bombs) {
    ctx.fillStyle = "rgba(250, 204, 21, 0.55)";
    ctx.fillRect(b.x - 10, GROUND_Y - 5, b.w + 20, 5);

    ctx.fillStyle = "#1e293b";
    ctx.fillRect(b.x + 4, b.y + 4, b.w - 8, b.h - 4);
    ctx.fillRect(b.x, b.y + 8, b.w, b.h - 12);
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(b.x + 8, b.y + 10, 12, 8);
    ctx.fillStyle = "#fde047";
    ctx.fillRect(b.x + 11, b.y, 6, 6);
  }
}

function render() {
  const day = isDaytime();
  const ufoMode = isUfoFrenzy();

  // Sky background
  ctx.fillStyle = day ? "#7dd3fc" : "#0f172a";
  ctx.fillRect(0, 0, W, H);

  // Subtle purple tint when Slow-Mo Chrono is active
  if (powerState.slowMoTimer > 0) {
    ctx.fillStyle = "rgba(168, 85, 247, 0.14)";
    ctx.fillRect(0, 0, W, H);
  }

  if (day) {
    ctx.fillStyle = "#fde047";
    ctx.fillRect(W - 210, 72, 60, 60);
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    for (const c of clouds) {
      ctx.fillRect(c.x, c.y, c.w, 20);
      ctx.fillRect(c.x + 16, c.y - 12, c.w - 32, 14);
    }
  } else {
    ctx.fillStyle = "#e2e8f0";
    for (const s of stars) ctx.fillRect(s.x, s.y, s.size, s.size);
    ctx.fillStyle = "#fef08a";
    ctx.fillRect(W - 210, 75, 56, 56);
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(W - 190, 75, 42, 42);
  }

  for (const layer of mountainLayers) drawMountains(layer, day);

  // Ground
  ctx.fillStyle = day ? "#92400e" : "#1e293b";
  ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
  ctx.fillStyle = day ? "#16a34a" : "#475569";
  ctx.fillRect(0, GROUND_Y, W, 8);

  // Obstacles, Power-ups, UFO & Player
  for (const r of rocks) drawRock(r);
  for (const ast of asteroids) drawAsteroid(ast);
  drawPowerups();
  drawUfoAndBombs();
  drawPlayer();

  // Particles
  for (const p of particles) {
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
  }

  // Top-right HUD (Player callsign, Hi & current score)
  ctx.fillStyle = day ? "#0f172a" : "#f8fafc";
  ctx.font = "bold 24px 'Courier New', monospace";
  ctx.textAlign = "right";
  const tag = playerName ? `[${playerName}]  ` : "";
  ctx.fillText(
    `${tag}HI ${String(highScore).padStart(5, "0")}   ${String(Math.floor(score)).padStart(5, "0")}`,
    W - 36,
    46
  );

  let statusLineY = 78;
  if (ufoMode && state === "PLAYING") {
    ctx.fillStyle = "#dc2626";
    ctx.font = "bold 22px 'Courier New', monospace";
    ctx.fillText("UFO FRENZY • 3X SCORE!", W - 36, statusLineY);
    statusLineY += 28;
  }

  // Active power-up HUD indicators
  if (powerState.shield && state === "PLAYING") {
    ctx.fillStyle = "#38bdf8";
    ctx.font = "bold 20px 'Courier New', monospace";
    ctx.fillText("ENERGY SHIELD: ACTIVE", W - 36, statusLineY);
    statusLineY += 26;
  }

  if (powerState.slowMoTimer > 0 && state === "PLAYING") {
    ctx.fillStyle = "#c084fc";
    ctx.font = "bold 20px 'Courier New', monospace";
    ctx.fillText(`CHRONO SLOW-MO: ${powerState.slowMoTimer.toFixed(1)}S`, W - 36, statusLineY);
    // Progress bar under Slow-Mo text
    const barW = 190;
    const pct = powerState.slowMoTimer / SLOWMO_DURATION;
    ctx.fillStyle = "rgba(15, 23, 42, 0.65)";
    ctx.fillRect(W - 36 - barW, statusLineY + 6, barW, 8);
    ctx.fillStyle = "#c084fc";
    ctx.fillRect(W - 36 - barW, statusLineY + 6, Math.floor(barW * pct), 8);
  }

    if (toastTimer > 0 && state === "PLAYING") {
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.fillRect(W / 2 - 290, 96, 580, 40);
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 2;
    ctx.strokeRect(W / 2 - 290, 96, 580, 40);
    ctx.fillStyle = "#fde047";
    ctx.font = "bold 18px 'Courier New', monospace";
    ctx.textAlign = "center";
    ctx.fillText(toastMessage, W / 2, 122);
  }


  // Overlays
  if (state === "START") {
    ctx.fillStyle = "rgba(11, 14, 23, 0.72)";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = "#5eead4";
    ctx.font = "bold 54px 'Courier New', monospace";
    ctx.fillText("ASTEROID RUNNER", W / 2, H / 2 - 48);
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "bold 24px 'Courier New', monospace";
    ctx.fillText("SPACE / W / UP TO JUMP  •  DOWN / S TO DUCK  •  P / ESC TO PAUSE", W / 2, H / 2 + 14);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "18px 'Courier New', monospace";
    ctx.fillText("COLLECT SHIELD & CHRONO ORBS (400-700 PTS) • 700-1000: UFO 3X", W / 2, H / 2 + 56);
  } else if (state === "PAUSED") {
    ctx.fillStyle = "rgba(11, 14, 23, 0.72)";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = "#fde047";
    ctx.font = "bold 54px 'Courier New', monospace";
    ctx.fillText("PAUSED", W / 2, H / 2 - 24);
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "bold 22px 'Courier New', monospace";
    ctx.fillText("PRESS P, ESC, OR TAP TO RESUME", W / 2, H / 2 + 26);
  } else if (state === "GAMEOVER") {
    ctx.fillStyle = "rgba(11, 14, 23, 0.82)";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ff4d6d";
    ctx.font = "bold 48px 'Courier New', monospace";
    ctx.fillText("IMPACT! GAME OVER", W / 2, H / 2 - 110);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 24px 'Courier New', monospace";
    ctx.fillText(
      `${playerName || "PLAYER"}  •  SCORE: ${Math.floor(score)}  •  BEST: ${highScore}`,
      W / 2,
      H / 2 - 62
    );

    ctx.fillStyle = "#5eead4";
    ctx.font = "bold 20px 'Courier New', monospace";
    ctx.fillText("— TOP 5 LEADERBOARD —", W / 2, H / 2 - 16);

    const top5 = leaderboardData.slice(0, 5);
    if (top5.length === 0) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "18px 'Courier New', monospace";
      ctx.fillText("SYNCING SCORES...", W / 2, H / 2 + 18);
    } else {
      top5.forEach((entry, i) => {
        ctx.fillStyle = entry.name === playerName ? "#fde047" : "#e2e8f0";
        ctx.font = "bold 18px 'Courier New', monospace";
        ctx.fillText(
          `#${i + 1}  ${entry.name.padEnd(16, " ")}  ${String(entry.score).padStart(5, "0")}`,
          W / 2,
          H / 2 + 16 + i * 26
        );
      });
    }

    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 20px 'Courier New', monospace";
    ctx.fillText("PRESS SPACE OR TAP TO PLAY AGAIN", W / 2, H / 2 + 175);
  }
}

function loop(timestamp) {
  const dt = Math.min(0.05, (timestamp - lastTime) / 1000);
  lastTime = timestamp;
  update(dt);
  render();
  requestAnimationFrame(loop);
}

// Initialize callsign prompt & leaderboard on load
fetchLeaderboard();
if (!playerName) {
  openNamePrompt();
} else {
  syncPersonalBest();
  loadSelectedSkin();
  loadSelectedOutfit();
}
requestAnimationFrame(loop);