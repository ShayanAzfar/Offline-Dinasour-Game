const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const W = 1280;
const H = 720;
const GROUND_Y = 580;

const STORAGE_LB_KEY = "asteroid_runner_leaderboard_v1";
const STORAGE_PLAYER_KEY = "asteroid_runner_current_player_v1";

// Optional global API endpoint (leave empty "" to use persistent local storage,
// or set to "/api/leaderboard" if you connect a backend database like Vercel + MongoDB)
const LEADERBOARD_API_URL = "/api/leaderboard";

let playerName = (localStorage.getItem(STORAGE_PLAYER_KEY) || "").trim();
let leaderboard = loadLeaderboard();
let highScore = getPlayerBestScore(playerName);

let state = "START"; // START | PLAYING | GAMEOVER
let score = 0;
let speed = 420;
let lastTime = 0;
let rockTimer = 1.2;
let asteroidTimer = 2.0;
let lastMilestone = 0;
let milestoneFlash = 0;
let skyBlend = 0; // 0 = Night, 1 = Day
let newRecordBanner = false;

// DOM elements for Name Prompt & Leaderboard
const nameModal = document.getElementById("name-modal");
const nameForm = document.getElementById("name-form");
const playerNameInput = document.getElementById("player-name-input");
const btnLeaderboard = document.getElementById("btn-leaderboard");
const leaderboardModal = document.getElementById("leaderboard-modal");
const leaderboardList = document.getElementById("leaderboard-list");
const btnCloseLb = document.getElementById("btn-close-lb");
const btnChangeName = document.getElementById("btn-change-name");

function loadLeaderboard() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_LB_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((entry) => entry && typeof entry.name === "string" && typeof entry.score === "number")
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  } catch (_) {
    return [];
  }
}

function saveLeaderboard(list) {
  leaderboard = list
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  localStorage.setItem(STORAGE_LB_KEY, JSON.stringify(leaderboard));
}

function getPlayerBestScore(name) {
  if (!name) return 0;
  const key = `asteroid_runner_best_${name.toUpperCase()}`;
  const personal = Number(localStorage.getItem(key) || 0);
  const inBoard = leaderboard.find((e) => e.name.toUpperCase() === name.toUpperCase());
  return Math.max(personal, inBoard ? inBoard.score : 0);
}

async function recordPlayerScore(name, finalScore) {
  if (!name) return false;
  const cleanName = name.trim().toUpperCase().slice(0, 16);
  const key = `asteroid_runner_best_${cleanName}`;
  const prevBest = getPlayerBestScore(cleanName);
  const bestForPlayer = Math.max(prevBest, finalScore);
  localStorage.setItem(key, String(bestForPlayer));

  const updated = [...leaderboard];
  const existingIdx = updated.findIndex((e) => e.name.toUpperCase() === cleanName);
  if (existingIdx >= 0) {
    if (bestForPlayer > updated[existingIdx].score) {
      updated[existingIdx].score = bestForPlayer;
    }
  } else {
    updated.push({ name: cleanName, score: bestForPlayer });
  }
  saveLeaderboard(updated);

  if (LEADERBOARD_API_URL) {
    try {
      const res = await fetch(LEADERBOARD_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: cleanName, score: bestForPlayer })
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.top5)) saveLeaderboard(data.top5);
      }
    } catch (_) {}
  }

  return finalScore > prevBest && finalScore > 0;
}

async function syncGlobalLeaderboard() {
  if (!LEADERBOARD_API_URL) return;
  try {
    const res = await fetch(LEADERBOARD_API_URL);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.top5)) {
        saveLeaderboard(data.top5);
        highScore = getPlayerBestScore(playerName);
      }
    }
  } catch (_) {}
}

function renderLeaderboardModal() {
  leaderboardList.innerHTML = "";
  if (leaderboard.length === 0) {
    const li = document.createElement("li");
    li.className = "empty-row";
    li.textContent = "NO RUNS RECORDED YET — SET THE FIRST RECORD!";
    leaderboardList.appendChild(li);
    return;
  }

  leaderboard.slice(0, 5).forEach((entry, index) => {
    const li = document.createElement("li");
    if (index === 0) li.classList.add("top-1");
    if (playerName && entry.name.toUpperCase() === playerName.toUpperCase()) {
      li.classList.add("is-me");
    }

    const left = document.createElement("span");
    left.textContent = `#${index + 1}  ${entry.name}`;

    const right = document.createElement("span");
    right.textContent = `${String(entry.score).padStart(5, "0")} PTS`;

    li.appendChild(left);
    li.appendChild(right);
    leaderboardList.appendChild(li);
  });
}

function isModalOpen() {
  return !nameModal.classList.contains("hidden") || !leaderboardModal.classList.contains("hidden");
}

function openNamePrompt(prefill = true) {
  if (prefill && playerName) playerNameInput.value = playerName;
  nameModal.classList.remove("hidden");
  setTimeout(() => playerNameInput.focus(), 30);
}

// Always prompt for player name on entry so every player sets their callsign first
openNamePrompt(true);
syncGlobalLeaderboard();

nameForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const entered = playerNameInput.value.trim().toUpperCase().slice(0, 16);
  if (!entered) return;
  playerName = entered;
  localStorage.setItem(STORAGE_PLAYER_KEY, playerName);
  highScore = getPlayerBestScore(playerName);
  nameModal.classList.add("hidden");
  resetGame();
});

btnLeaderboard.addEventListener("click", (e) => {
  e.stopPropagation();
  renderLeaderboardModal();
  leaderboardModal.classList.remove("hidden");
});

btnCloseLb.addEventListener("click", () => {
  leaderboardModal.classList.add("hidden");
});

btnChangeName.addEventListener("click", () => {
  leaderboardModal.classList.add("hidden");
  openNamePrompt(true);
});

const player = {
  x: 160,
  y: GROUND_Y - 64,
  w: 48,
  h: 64,
  vy: 0,
  gravity: 2200,
  jumpForce: -820,
  grounded: true,
  ducking: false,
  runFrame: 0,
  animTimer: 0
};

const ufo = {
  active: false,
  x: W + 140,
  y: 115,
  targetX: W * 0.58,
  bobTimer: 0,
  dropTimer: 0.9
};

let rocks = [];
let asteroids = [];
let bombs = [];
let particles = [];
let clouds = Array.from({ length: 5 }, (_, i) => ({
  x: 200 + i * 260,
  y: 80 + (i % 3) * 45,
  w: 76 + (i % 2) * 28
}));
let stars = Array.from({ length: 45 }, () => ({
  x: Math.random() * W,
  y: Math.random() * (GROUND_Y - 180),
  size: Math.random() < 0.5 ? 2 : 4
}));

const mountainLayers = [
  { speedFactor: 0.12, nightColor: "#182238", dayColor: "#6488b5", peakH: 250, step: 180, offset: 0, seed: 1.3 },
  { speedFactor: 0.28, nightColor: "#21304d", dayColor: "#4f729e", peakH: 185, step: 140, offset: 0, seed: 2.7 },
  { speedFactor: 0.52, nightColor: "#2b3e63", dayColor: "#3b5b84", peakH: 120, step: 100, offset: 0, seed: 4.1 }
];

let audioCtx = null;
function playBeep(freq, duration, type = "square", slide = 0) {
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
  } catch (_) {}
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpHex(hexA, hexB, t) {
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t));
  const bl = Math.round(lerp(a & 255, b & 255, t));
  return `rgb(${r}, ${g}, ${bl})`;
}

function resizeCanvas() {
  const aspect = W / H;
  const isTouch = window.matchMedia("(pointer: coarse)").matches;
  const scale = isTouch ? 1.0 : 0.96;
  let cw = window.innerWidth * scale;
  let ch = window.innerHeight * scale;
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

function triggerJump() {
  if (isModalOpen()) return;
  if (!playerName) {
    openNamePrompt(true);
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
  if (isModalOpen() || state !== "PLAYING") return;
  player.ducking = active;
  if (active && !player.grounded) {
    player.vy = Math.max(player.vy, 650);
  }
}

window.addEventListener("keydown", (e) => {
  if (isModalOpen()) return;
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
  if (isModalOpen()) return;
  e.preventDefault();
  triggerJump();
});

const btnJump = document.getElementById("btn-jump");
const btnDuck = document.getElementById("btn-duck");
if (btnJump && btnDuck) {
  btnJump.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    triggerJump();
  });
  btnDuck.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    setDucking(true);
  });
  btnDuck.addEventListener("pointerup", (e) => {
    e.stopPropagation();
    setDucking(false);
  });
  btnDuck.addEventListener("pointerleave", (e) => {
    e.stopPropagation();
    setDucking(false);
  });
  btnDuck.addEventListener("pointercancel", (e) => {
    e.stopPropagation();
    setDucking(false);
  });
}

function resetGame() {
  state = "PLAYING";
  score = 0;
  speed = 420;
  lastMilestone = 0;
  milestoneFlash = 0;
  skyBlend = 0;
  newRecordBanner = false;
  rocks = [];
  asteroids = [];
  bombs = [];
  particles = [];
  ufo.active = false;
  ufo.x = W + 140;
  ufo.dropTimer = 0.9;
  player.h = 64;
  player.y = GROUND_Y - player.h;
  player.vy = 0;
  player.grounded = true;
  player.ducking = false;
  rockTimer = 1.0;
  asteroidTimer = 1.6;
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

function update(dt) {
  if (state !== "PLAYING" || isModalOpen()) return;

  const cyclePos = score % 1000;
  const isSpaceshipPhase = cyclePos >= 700;

  const multiplier = isSpaceshipPhase ? 3 : 1;
  score += dt * 12 * multiplier;

  if (Math.floor(score) > highScore) {
    highScore = Math.floor(score);
  }

  const newCyclePos = score % 1000;
  const targetSky = newCyclePos >= 500 ? 1 : 0;
  skyBlend += (targetSky - skyBlend) * Math.min(1, dt * 2.5);

  const tier = Math.floor(score / 200);
  const currentMilestone = tier * 200;
  if (currentMilestone > lastMilestone) {
    lastMilestone = currentMilestone;
    milestoneFlash = 0.7;
    playBeep(520, 0.08, "square", 780);
  }
  if (milestoneFlash > 0) milestoneFlash -= dt;

  // Slightly smoother speed curve so 500+ is challenging yet achievable
  speed = Math.min(1040, 400 + score * 0.18 + tier * 42);

  for (const layer of mountainLayers) {
    layer.offset = (layer.offset + speed * layer.speedFactor * dt) % (layer.step * 8);
  }
  for (const c of clouds) {
    c.x -= speed * 0.16 * dt;
    if (c.x + c.w < 0) {
      c.x = W + 60 + Math.random() * 140;
      c.y = 70 + Math.random() * 120;
    }
  }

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

  player.animTimer += dt * (speed / 420);
  if (player.animTimer > 0.11) {
    player.animTimer = 0;
    player.runFrame = 1 - player.runFrame;
  }

  rockTimer -= dt;
  if (rockTimer <= 0) {
    const cluster = tier >= 1 && Math.random() < Math.min(0.4, tier * 0.1) ? 2 : 1;
    for (let c = 0; c < cluster; c++) {
      const tall = Math.random() < 0.35;
      const rw = tall ? 38 : 48;
      const rh = tall ? 66 : 42;
      rocks.push({ x: W + 40 + c * 42, y: GROUND_Y - rh, w: rw, h: rh });
    }
    const minRockGap = Math.max(0.75, 1.65 - tier * 0.12);
    rockTimer = minRockGap + Math.random() * 0.55;
  }

  for (let i = rocks.length - 1; i >= 0; i--) {
    rocks[i].x -= speed * dt;
    if (rocks[i].x + rocks[i].w < 0) rocks.splice(i, 1);
  }

  // Random board-wide falling asteroids
  asteroidTimer -= dt;
  if (asteroidTimer <= 0) {
    const salvoCount = Math.min(3, 1 + Math.floor(tier / 2));
    for (let s = 0; s < salvoCount; s++) {
      const size = Math.random() < 0.4 ? 44 : 34;
      const targetX = 60 + Math.random() * (W - 120);
      const vy = 490 + tier * 36 + Math.random() * 80;
      const vx = -130 - tier * 15 - Math.random() * 130;
      const fallDuration = (GROUND_Y + 60) / vy;
      const startX = targetX - vx * fallDuration;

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
    const minAstGap = Math.max(0.95, 2.25 - tier * 0.16);
    asteroidTimer = minAstGap + Math.random() * 0.6;
  }

  for (let i = asteroids.length - 1; i >= 0; i--) {
    const ast = asteroids[i];
    if (ast.warn > 0) {
      ast.warn -= dt;
      continue;
    }
    ast.x += ast.vx * dt;
    ast.y += ast.vy * dt;

    if (ast.y + ast.h >= GROUND_Y) {
      spawnParticles(ast.x + ast.w / 2, GROUND_Y, "#ff7b39", 14);
      playBeep(110, 0.16, "sawtooth", 45);
      asteroids.splice(i, 1);
    }
  }

  const shouldUfoBeActive = newCyclePos >= 700;
  if (shouldUfoBeActive && !ufo.active) {
    ufo.active = true;
    ufo.x = W + 140;
    ufo.dropTimer = 0.8;
    playBeep(280, 0.25, "sawtooth", 560);
  } else if (!shouldUfoBeActive && ufo.active) {
    ufo.active = false;
  }

  if (ufo.active) {
    ufo.bobTimer += dt * 3.2;
    ufo.targetX = W * 0.52 + Math.sin(ufo.bobTimer * 0.7) * 320;
    ufo.x += (ufo.targetX - ufo.x) * Math.min(1, dt * 3.5);
    ufo.y = 110 + Math.sin(ufo.bobTimer * 2) * 16;

    ufo.dropTimer -= dt;
    if (ufo.dropTimer <= 0) {
      bombs.push({
        x: ufo.x - 16,
        y: ufo.y + 34,
        w: 32,
        h: 32,
        vx: -speed * 0.42,
        vy: 440 + tier * 24,
        blastRadius: 105
      });
      ufo.dropTimer = Math.max(0.75, 1.2 - tier * 0.05);
      playBeep(390, 0.1, "triangle", 190);
    }
  } else if (ufo.x < W + 180) {
    ufo.x += 520 * dt;
  }

  for (let i = bombs.length - 1; i >= 0; i--) {
    const b = bombs[i];
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    if (b.y + b.h >= GROUND_Y) {
      const impactX = b.x + b.w / 2;
      spawnParticles(impactX, GROUND_Y - 6, "#ef4444", 22);
      spawnParticles(impactX, GROUND_Y - 10, "#facc15", 14);
      playBeep(85, 0.26, "sawtooth", 32);

      const playerCenterX = player.x + player.w / 2;
      if (player.grounded && Math.abs(playerCenterX - impactX) < b.blastRadius) {
        bombs.splice(i, 1);
        return triggerGameOver();
      }
      bombs.splice(i, 1);
    }
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 900 * dt;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }

  const hitbox = {
    x: player.x + 8,
    y: player.y + 8,
    w: player.w - 16,
    h: player.h - 12
  };

  for (const r of rocks) {
    if (aabb(hitbox, r)) return triggerGameOver();
  }
  for (const ast of asteroids) {
    if (ast.warn <= 0 && aabb(hitbox, ast)) return triggerGameOver();
  }
  for (const b of bombs) {
    if (aabb(hitbox, b)) return triggerGameOver();
  }
}

async function triggerGameOver() {
  state = "GAMEOVER";
  const finalScore = Math.floor(score);
  newRecordBanner = await recordPlayerScore(playerName, finalScore);
  highScore = getPlayerBestScore(playerName);
  spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#ff4d6d", 24);
  playBeep(180, 0.35, "sawtooth", 50);
}

function drawMountains(layer) {
  const fillCol = lerpHex(layer.nightColor, layer.dayColor, skyBlend);
  ctx.fillStyle = fillCol;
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

    ctx.fillStyle = `rgba(255, 255, 255, ${lerp(0.14, 0.32, skyBlend)})`;
    ctx.beginPath();
    ctx.moveTo(peakX, peakY);
    ctx.lineTo(peakX - layer.step * 0.14, peakY + h * 0.24);
    ctx.lineTo(peakX + layer.step * 0.14, peakY + h * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = fillCol;
  }
}

function drawPlayer() {
  const px = Math.floor(player.x);
  const py = Math.floor(player.y);

  ctx.fillStyle = "#5eead4";
  ctx.fillRect(px + 8, py + 8, player.w - 16, player.h - 20);
  ctx.fillRect(px + 14, py, player.w - 14, 22);
  ctx.fillStyle = "#0b0e17";
  ctx.fillRect(px + player.w - 12, py + 6, 6, 6);
  ctx.fillStyle = "#2dd4bf";
  ctx.fillRect(px, py + 16, 10, 14);
  ctx.fillStyle = "#5eead4";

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

function drawSpaceship() {
  if (!ufo.active && ufo.x >= W + 170) return;
  const ux = Math.floor(ufo.x);
  const uy = Math.floor(ufo.y);

  ctx.fillStyle = "rgba(239, 68, 68, 0.14)";
  ctx.beginPath();
  ctx.moveTo(ux - 24, uy + 24);
  ctx.lineTo(ux + 24, uy + 24);
  ctx.lineTo(ux + 64, GROUND_Y);
  ctx.lineTo(ux - 64, GROUND_Y);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#38bdf8";
  ctx.fillRect(ux - 26, uy - 22, 52, 24);
  ctx.fillStyle = "#bae6fd";
  ctx.fillRect(ux - 16, uy - 18, 16, 10);

  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(ux - 56, uy, 112, 18);
  ctx.fillStyle = "#64748b";
  ctx.fillRect(ux - 40, uy + 18, 80, 10);

  const blink = Math.floor(ufo.bobTimer * 4) % 2 === 0;
  ctx.fillStyle = blink ? "#ef4444" : "#facc15";
  ctx.fillRect(ux - 42, uy + 6, 10, 6);
  ctx.fillRect(ux - 5, uy + 6, 10, 6);
  ctx.fillRect(ux + 32, uy + 6, 10, 6);
}

function drawBomb(b) {
  const bx = Math.floor(b.x);
  const by = Math.floor(b.y);

  if (by > 260) {
    const alpha = Math.min(0.65, (by - 260) / 320);
    ctx.fillStyle = `rgba(239, 68, 68, ${alpha})`;
    ctx.fillRect(bx + b.w / 2 - b.blastRadius, GROUND_Y - 5, b.blastRadius * 2, 5);
  }

  ctx.fillStyle = "#1e293b";
  ctx.fillRect(bx + 4, by, b.w - 8, b.h);
  ctx.fillRect(bx, by + 4, b.w, b.h - 8);
  ctx.fillStyle = "#ef4444";
  ctx.fillRect(bx + 6, by + 6, b.w - 12, b.h - 12);
  ctx.fillStyle = "#facc15";
  ctx.fillRect(bx + 11, by + 11, 10, 10);
}

function render() {
  const skyColor = lerpHex("#0f172a", "#7dd3fc", skyBlend);
  ctx.fillStyle = skyColor;
  ctx.fillRect(0, 0, W, H);

  if (skyBlend < 0.85) {
    ctx.fillStyle = `rgba(226, 232, 240, ${1 - skyBlend})`;
    for (const s of stars) ctx.fillRect(s.x, s.y, s.size, s.size);
  }

  if (skyBlend > 0.15) {
    ctx.fillStyle = `rgba(255, 255, 255, ${skyBlend * 0.85})`;
    for (const c of clouds) {
      ctx.fillRect(c.x, c.y, c.w, 20);
      ctx.fillRect(c.x + 14, c.y - 12, c.w - 28, 14);
    }
  }

  if (skyBlend < 0.5) {
    ctx.fillStyle = "#fef08a";
    ctx.fillRect(W - 210, 75, 56, 56);
    ctx.fillStyle = skyColor;
    ctx.fillRect(W - 190, 75, 42, 42);
  } else {
    ctx.fillStyle = "#fde047";
    ctx.fillRect(W - 214, 72, 62, 62);
    ctx.fillStyle = "#fef9c3";
    ctx.fillRect(W - 204, 82, 42, 42);
  }

  for (const layer of mountainLayers) drawMountains(layer);

  ctx.fillStyle = lerpHex("#1e293b", "#4d7c0f", skyBlend);
  ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
  ctx.fillStyle = lerpHex("#475569", "#84cc16", skyBlend);
  ctx.fillRect(0, GROUND_Y, W, 6);

  for (const r of rocks) drawRock(r);
  for (const ast of asteroids) drawAsteroid(ast);
  drawSpaceship();
  for (const b of bombs) drawBomb(b);
  drawPlayer();

  for (const p of particles) {
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
  }

  const hudColor = skyBlend > 0.55 ? "#0f172a" : "#f8fafc";
  ctx.fillStyle = milestoneFlash > 0 && Math.floor(milestoneFlash * 16) % 2 === 0 ? "#facc15" : hudColor;
  ctx.font = "bold 24px 'Courier New', monospace";
  ctx.textAlign = "right";
  const labelName = playerName || "GUEST";
  ctx.fillText(`${labelName}  •  HI ${String(highScore).padStart(5, "0")}   ${String(Math.floor(score)).padStart(5, "0")}`, W - 36, 48);

  if (state === "PLAYING" && score % 1000 >= 700) {
    ctx.textAlign = "left";
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(130, 22, 290, 36);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 20px 'Courier New', monospace";
    ctx.fillText("UFO INVASION • 3X SCORE!", 142, 46);
  }

  if (state === "START") {
    ctx.fillStyle = "rgba(11, 14, 23, 0.72)";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = "#5eead4";
    ctx.font = "bold 54px 'Courier New', monospace";
    ctx.fillText("ASTEROID RUNNER", W / 2, H / 2 - 40);
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "bold 24px 'Courier New', monospace";
    ctx.fillText("SPACE / W / UP OR TAP TO JUMP  •  DOWN / S TO DUCK", W / 2, H / 2 + 20);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "18px 'Courier New', monospace";
    ctx.fillText("SPEED RISES EVERY 200 • DAY AT 500 • 3X UFO FRENZY AT 700", W / 2, H / 2 + 62);
  } else if (state === "GAMEOVER") {
    ctx.fillStyle = "rgba(11, 14, 23, 0.80)";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ff4d6d";
    ctx.font = "bold 48px 'Courier New', monospace";
    ctx.fillText("IMPACT! GAME OVER", W / 2, H / 2 - 125);

    if (newRecordBanner) {
      ctx.fillStyle = "#facc15";
      ctx.font = "bold 22px 'Courier New', monospace";
      ctx.fillText(`NEW PERSONAL RECORD FOR ${playerName}!`, W / 2, H / 2 - 84);
    }

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 24px 'Courier New', monospace";
    ctx.fillText(`SCORE: ${Math.floor(score)}   |   BEST: ${highScore}`, W / 2, H / 2 - 48);

    // Inline Top 5 Leaderboard on Game Over screen
    ctx.fillStyle = "#5eead4";
    ctx.font = "bold 20px 'Courier New', monospace";
    ctx.fillText("— TOP 5 RUNNERS —", W / 2, H / 2 - 6);

    const top5 = leaderboard.slice(0, 5);
    top5.forEach((entry, i) => {
      const yPos = H / 2 + 28 + i * 30;
      const isMe = playerName && entry.name.toUpperCase() === playerName.toUpperCase();
      ctx.fillStyle = i === 0 ? "#facc15" : isMe ? "#5eead4" : "#cbd5e1";
      ctx.font = "bold 20px 'Courier New', monospace";
      ctx.fillText(`#${i + 1}  ${entry.name.padEnd(16, " ")}  ${String(entry.score).padStart(5, "0")}`, W / 2, yPos);
    });

    ctx.fillStyle = "#94a3b8";
    ctx.font = "20px 'Courier New', monospace";
    ctx.fillText("PRESS SPACE OR TAP TO PLAY AGAIN", W / 2, H / 2 + 195);
  }
}

function loop(timestamp) {
  const dt = Math.min(0.05, (timestamp - lastTime) / 1000);
  lastTime = timestamp;
  update(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);