const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const W = 1280;
const H = 720;
const GROUND_Y = 580;

let state = "START";
let score = 0;
let highScore = Number(localStorage.getItem("asteroid_runner_hi") || 0);
let speed = 420;
let lastTime = 0;
let rockTimer = 1.2;
let asteroidTimer = 2.0;
let lastMilestone = 0;
let milestoneFlash = 0;
let skyBlend = 0; // 0 = Night, 1 = Day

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
  if (state !== "PLAYING") return;
  player.ducking = active;
  if (active && !player.grounded) {
    player.vy = Math.max(player.vy, 650);
  }
}

window.addEventListener("keydown", (e) => {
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
  if (state !== "PLAYING") return;

  // Cycle position every 1000 points:
  // 0..499   -> Night (1x score)
  // 500..699 -> Day   (1x score)
  // 700..999 -> Day + Spaceship 3x frenzy (100 base points * 3 = 300 points -> reaches 1000, then resets to Night!)
  const cyclePos = score % 1000;
  const isDay = cyclePos >= 500;
  const isSpaceshipPhase = cyclePos >= 700;

  const multiplier = isSpaceshipPhase ? 3 : 1;
  score += dt * 12 * multiplier;

  // Check if crossing 1000-point boundary into Night
  const newCyclePos = score % 1000;
  const targetSky = newCyclePos >= 500 ? 1 : 0;
  skyBlend += (targetSky - skyBlend) * Math.min(1, dt * 2.5);

  // Every 200 score tier increases speed and obstacle frequency
  const tier = Math.floor(score / 200);
  const currentMilestone = tier * 200;
  if (currentMilestone > lastMilestone) {
    lastMilestone = currentMilestone;
    milestoneFlash = 0.7;
    playBeep(520, 0.08, "square", 780);
  }
  if (milestoneFlash > 0) milestoneFlash -= dt;

  // Gradual speed ramp + distinct jump every 200 score
  speed = Math.min(1100, 420 + score * 0.22 + tier * 55);

  // Parallax mountains & clouds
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

  // Player physics & ducking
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

  // Ground rocks (spawn faster every 200 score, and can spawn double clusters at higher tiers)
  rockTimer -= dt;
  if (rockTimer <= 0) {
    const cluster = tier >= 1 && Math.random() < Math.min(0.45, tier * 0.12) ? 2 : 1;
    for (let c = 0; c < cluster; c++) {
      const tall = Math.random() < 0.38;
      const rw = tall ? 38 : 48;
      const rh = tall ? 66 : 42;
      rocks.push({ x: W + 40 + c * 42, y: GROUND_Y - rh, w: rw, h: rh });
    }
    const minRockGap = Math.max(0.62, 1.55 - tier * 0.14);
    rockTimer = minRockGap + Math.random() * 0.55;
  }

  for (let i = rocks.length - 1; i >= 0; i--) {
    rocks[i].x -= speed * dt;
    if (rocks[i].x + rocks[i].w < 0) rocks.splice(i, 1);
  }

  // Falling asteroids (count per wave increases every 200 score)
  asteroidTimer -= dt;
  if (asteroidTimer <= 0) {
    const salvoCount = Math.min(4, 1 + Math.floor(tier / 2) + (tier % 2 === 1 && Math.random() < 0.5 ? 1 : 0));
    for (let s = 0; s < salvoCount; s++) {
      const size = Math.random() < 0.4 ? 44 : 34;
      const targetX = player.x + 70 + s * 145 + Math.random() * 110;
      asteroids.push({
        x: targetX + 140,
        y: -60 - s * 45,
        w: size,
        h: size,
        vx: -210 - tier * 22 - Math.random() * 70,
        vy: 520 + tier * 42,
        warn: 0.65 + s * 0.12,
        targetX
      });
    }
    const minAstGap = Math.max(0.85, 2.15 - tier * 0.18);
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

  // Spaceship event (700..999 of every 1000-point cycle)
  const shouldUfoBeActive = newCyclePos >= 700;
  if (shouldUfoBeActive && !ufo.active) {
    ufo.active = true;
    ufo.x = W + 140;
    ufo.dropTimer = 0.75;
    playBeep(280, 0.25, "sawtooth", 560);
  } else if (!shouldUfoBeActive && ufo.active) {
    ufo.active = false;
  }

  if (ufo.active) {
    ufo.bobTimer += dt * 3.2;
    ufo.targetX = W * 0.52 + Math.sin(ufo.bobTimer * 0.7) * 260;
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
        vy: 460 + tier * 28,
        blastRadius: 115
      });
      ufo.dropTimer = Math.max(0.65, 1.15 - tier * 0.06);
      playBeep(390, 0.1, "triangle", 190);
    }
  } else if (ufo.x < W + 180) {
    // Fly spaceship off screen once 1000 milestone is reached
    ufo.x += 520 * dt;
  }

  // Explosive bombs dropped by the spaceship
  for (let i = bombs.length - 1; i >= 0; i--) {
    const b = bombs[i];
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    if (b.y + b.h >= GROUND_Y) {
      const impactX = b.x + b.w / 2;
      spawnParticles(impactX, GROUND_Y - 6, "#ef4444", 22);
      spawnParticles(impactX, GROUND_Y - 10, "#facc15", 14);
      playBeep(85, 0.26, "sawtooth", 32);

      // Blast wave check near player on ground
      const playerCenterX = player.x + player.w / 2;
      if (player.grounded && Math.abs(playerCenterX - impactX) < b.blastRadius) {
        bombs.splice(i, 1);
        return triggerGameOver();
      }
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

  // Hitboxes
  const hitbox = {
    x: player.x + 6,
    y: player.y + 6,
    w: player.w - 12,
    h: player.h - 10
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

function triggerGameOver() {
  state = "GAMEOVER";
  const finalScore = Math.floor(score);
  if (finalScore > highScore) {
    highScore = finalScore;
    localStorage.setItem("asteroid_runner_hi", String(highScore));
  }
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

  // Tractor / warning glow beam
  ctx.fillStyle = "rgba(239, 68, 68, 0.14)";
  ctx.beginPath();
  ctx.moveTo(ux - 24, uy + 24);
  ctx.lineTo(ux + 24, uy + 24);
  ctx.lineTo(ux + 64, GROUND_Y);
  ctx.lineTo(ux - 64, GROUND_Y);
  ctx.closePath();
  ctx.fill();

  // Glass dome
  ctx.fillStyle = "#38bdf8";
  ctx.fillRect(ux - 26, uy - 22, 52, 24);
  ctx.fillStyle = "#bae6fd";
  ctx.fillRect(ux - 16, uy - 18, 16, 10);

  // Saucer hull
  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(ux - 56, uy, 112, 18);
  ctx.fillStyle = "#64748b";
  ctx.fillRect(ux - 40, uy + 18, 80, 10);

  // Blinking red/yellow lights
  const blink = Math.floor(ufo.bobTimer * 4) % 2 === 0;
  ctx.fillStyle = blink ? "#ef4444" : "#facc15";
  ctx.fillRect(ux - 42, uy + 6, 10, 6);
  ctx.fillRect(ux - 5, uy + 6, 10, 6);
  ctx.fillRect(ux + 32, uy + 6, 10, 6);
}

function drawBomb(b) {
  const bx = Math.floor(b.x);
  const by = Math.floor(b.y);

  // Ground blast radius indicator as bomb gets low
  if (by > 260) {
    const alpha = Math.min(0.65, (by - 260) / 320);
    ctx.fillStyle = `rgba(239, 68, 68, ${alpha})`;
    ctx.fillRect(bx + b.w / 2 - b.blastRadius, GROUND_Y - 5, b.blastRadius * 2, 5);
  }

  // Explosive orb
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(bx + 4, by, b.w - 8, b.h);
  ctx.fillRect(bx, by + 4, b.w, b.h - 8);
  ctx.fillStyle = "#ef4444";
  ctx.fillRect(bx + 6, by + 6, b.w - 12, b.h - 12);
  // Flashing core
  ctx.fillStyle = "#facc15";
  ctx.fillRect(bx + 11, by + 11, 10, 10);
}

function render() {
  // Sky transitions smoothly between Night (#0f172a) and Day (#7dd3fc)
  const skyColor = lerpHex("#0f172a", "#7dd3fc", skyBlend);
  ctx.fillStyle = skyColor;
  ctx.fillRect(0, 0, W, H);

  // Stars fade out during Day
  if (skyBlend < 0.85) {
    ctx.fillStyle = `rgba(226, 232, 240, ${1 - skyBlend})`;
    for (const s of stars) ctx.fillRect(s.x, s.y, s.size, s.size);
  }

  // Pixel clouds appear during Day
  if (skyBlend > 0.15) {
    ctx.fillStyle = `rgba(255, 255, 255, ${skyBlend * 0.85})`;
    for (const c of clouds) {
      ctx.fillRect(c.x, c.y, c.w, 20);
      ctx.fillRect(c.x + 14, c.y - 12, c.w - 28, 14);
    }
  }

  // Crescent Moon (Night) / Pixel Sun (Day)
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

  // Parallax mountains
  for (const layer of mountainLayers) drawMountains(layer);

  // Ground
  ctx.fillStyle = lerpHex("#1e293b", "#4d7c0f", skyBlend);
  ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
  ctx.fillStyle = lerpHex("#475569", "#84cc16", skyBlend);
  ctx.fillRect(0, GROUND_Y, W, 6);

  // Entities & Player
  for (const r of rocks) drawRock(r);
  for (const ast of asteroids) drawAsteroid(ast);
  drawSpaceship();
  for (const b of bombs) drawBomb(b);
  drawPlayer();

  // Particles
  for (const p of particles) {
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
  }

  // HUD
  const hudColor = skyBlend > 0.55 ? "#0f172a" : "#f8fafc";
  ctx.fillStyle = milestoneFlash > 0 && Math.floor(milestoneFlash * 16) % 2 === 0 ? "#facc15" : hudColor;
  ctx.font = "bold 26px 'Courier New', monospace";
  ctx.textAlign = "right";
  ctx.fillText(`HI ${String(highScore).padStart(5, "0")}   ${String(Math.floor(score)).padStart(5, "0")}`, W - 36, 48);

  // 3x Frenzy badge during Spaceship phase (700..999 of each 1000 cycle)
  if (state === "PLAYING" && score % 1000 >= 700) {
    ctx.textAlign = "left";
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(32, 24, 290, 36);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 20px 'Courier New', monospace";
    ctx.fillText("UFO INVASION • 3X SCORE!", 44, 48);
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
    ctx.fillStyle = "rgba(11, 14, 23, 0.75)";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ff4d6d";
    ctx.font = "bold 52px 'Courier New', monospace";
    ctx.fillText("IMPACT! GAME OVER", W / 2, H / 2 - 35);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 24px 'Courier New', monospace";
    ctx.fillText(`SCORE: ${Math.floor(score)}   |   BEST: ${highScore}`, W / 2, H / 2 + 18);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "20px 'Courier New', monospace";
    ctx.fillText("PRESS SPACE OR TAP TO PLAY AGAIN", W / 2, H / 2 + 64);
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