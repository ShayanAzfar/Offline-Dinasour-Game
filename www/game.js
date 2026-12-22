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

let rocks = [];
let asteroids = [];
let particles = [];
let stars = Array.from({ length: 45 }, () => ({
  x: Math.random() * W,
  y: Math.random() * (GROUND_Y - 180),
  size: Math.random() < 0.5 ? 2 : 4
}));

const mountainLayers = [
  { speedFactor: 0.12, color: "#182238", peakH: 250, step: 180, offset: 0, seed: 1.3 },
  { speedFactor: 0.28, color: "#21304d", peakH: 185, step: 140, offset: 0, seed: 2.7 },
  { speedFactor: 0.52, color: "#2b3e63", peakH: 120, step: 100, offset: 0, seed: 4.1 }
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
  rocks = [];
  asteroids = [];
  particles = [];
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
      vx: (Math.random() - 0.5) * 320,
      vy: -Math.random() * 260 - 40,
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

  score += dt * 12;
  speed = Math.min(920, 420 + score * 0.45);

  for (const layer of mountainLayers) {
    layer.offset = (layer.offset + speed * layer.speedFactor * dt) % (layer.step * 8);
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

  player.animTimer += dt;
  if (player.animTimer > 0.1) {
    player.animTimer = 0;
    player.runFrame = 1 - player.runFrame;
  }

  rockTimer -= dt;
  if (rockTimer <= 0) {
    const tall = Math.random() < 0.35;
    const rw = tall ? 38 : 48;
    const rh = tall ? 66 : 42;
    rocks.push({ x: W + 40, y: GROUND_Y - rh, w: rw, h: rh });
    rockTimer = Math.max(0.75, 1.85 - score * 0.0012) + Math.random() * 0.6;
  }

  for (let i = rocks.length - 1; i >= 0; i--) {
    rocks[i].x -= speed * dt;
    if (rocks[i].x + rocks[i].w < 0) rocks.splice(i, 1);
  }

  asteroidTimer -= dt;
  if (asteroidTimer <= 0) {
    const size = Math.random() < 0.4 ? 44 : 34;
    const targetX = player.x + 80 + Math.random() * 520;
    asteroids.push({
      x: targetX + 140,
      y: -60,
      w: size,
      h: size,
      vx: -210 - Math.random() * 90,
      vy: 520 + Math.min(260, score * 0.3),
      warn: 0.65,
      targetX
    });
    asteroidTimer = Math.max(0.85, 2.2 - score * 0.0015) + Math.random() * 0.7;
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

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 900 * dt;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }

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
}

function triggerGameOver() {
  state = "GAMEOVER";
  const finalScore = Math.floor(score);
  if (finalScore > highScore) {
    highScore = finalScore;
    localStorage.setItem("asteroid_runner_hi", String(highScore));
  }
  spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#ff4d6d", 22);
  playBeep(180, 0.35, "sawtooth", 50);
}

function drawMountains(layer) {
  ctx.fillStyle = layer.color;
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

    ctx.fillStyle = "rgba(220, 235, 255, 0.14)";
    ctx.beginPath();
    ctx.moveTo(peakX, peakY);
    ctx.lineTo(peakX - layer.step * 0.14, peakY + h * 0.24);
    ctx.lineTo(peakX + layer.step * 0.14, peakY + h * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = layer.color;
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

function render() {
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#e2e8f0";
  for (const s of stars) ctx.fillRect(s.x, s.y, s.size, s.size);

  ctx.fillStyle = "#fef08a";
  ctx.fillRect(W - 210, 75, 56, 56);
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(W - 190, 75, 42, 42);

  for (const layer of mountainLayers) drawMountains(layer);

  ctx.fillStyle = "#1e293b";
  ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
  ctx.fillStyle = "#475569";
  ctx.fillRect(0, GROUND_Y, W, 6);

  for (const r of rocks) drawRock(r);
  for (const ast of asteroids) drawAsteroid(ast);
  drawPlayer();

  for (const p of particles) {
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);
  }

  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 26px 'Courier New', monospace";
  ctx.textAlign = "right";
  ctx.fillText(`HI ${String(highScore).padStart(5, "0")}   ${String(Math.floor(score)).padStart(5, "0")}`, W - 36, 48);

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
    ctx.fillText("DODGE GROUND ROCKS & FALLING ASTEROIDS", W / 2, H / 2 + 62);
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