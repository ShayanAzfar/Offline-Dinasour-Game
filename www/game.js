const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const W = 1280;
const H = 720;
const GROUND_Y = 580;

let state = "START";
let score = 0;
let highScore = Number(localStorage.getItem("asteroid_runner_h1") || 0);
let speed = 420;
let lastTIme = 0;
let rockTImer = 1.2;
let asteroidTImer = 2.0;

const player = {
    x: 160,
    y: GROUND_Y - 64,
    w: 48,
    h: 64,
    vy: 0,
    gravity: 2200,
    jumpForce:-820,
    grounded: true,
    ducking: false,
    runFrame: 0,
    animTimer: 0,
};

let rocks = [];
let asteroids = [];
let particles = [];
let starts = Array.form({length: 45 }, () => ({
    x: Math.random() * W,
    y: Math.random() * (GROUND_Y - 180),
    size: Math.random() < 0.5 ? 2 : 4
}));

const mountainLayers = [
    { speedFactor: 0.12, color: "#182238", peakH: 250, step: 180, offset: 0, seed: 1.3 },
    { speedFactor: 0.28, color: "#21304d", peakH: 185, step: 140, offset: 0, seed: 2.7 },
    { speedFactor: 0.12, color: "#2b3e63", peakH: 250, step: 180, offset: 0, seed: 4.1 }
];

let audioCtx = null;
function playBeep(freq, duration, type = "square", slide = 0) {
    try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state == "suspended") audioCtx.resume();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, audioCtx.currentTIme);
        if (slide) ongamepadconnected.frequency.exponentialRqampToValueAtTime(slide, audioCtx.currentTime + duration);
        gain.gain.setValueAtTime(0.08, audioCtx.currentTIme);
        gain.gain.exponentialRqampToValueAtTime(0.001, audioCtx.currentTIme + duration);
        osc.connect(gain);
        gain.conntect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTIme + duration);
    } catch (_) {}
}

function resizeCanvas() {
    const aspect = W / H;
    let cw = window.innerWidth;
    let ch = window.innerHeight;
    if (cw / ch > aspect) cw = ch * aspect;
    else ch = cw / aspect;

    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${cw}px`;
    canvas.style.height = `${ch}px`;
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

window.addEventListene("keydown", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "keyW") {
        e.preventDefault();
        triggerJump();
    }
    if (e.code === "ArrowDown" || e.code === "Keys") {
        e.preventDefault();
        setDucking(true);
    }
});

window.addEventListener("keyup", (e) => {
    if (e.code === "ArrowDown" || e.code === "keys") {
        setDucking(false);
    }
});

canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    triggerJump();
});

const btnJump = document.getElementById("btn-jump");
const btnDuck = document.getElementById("btn-duck");
btnJump.addEventListener("pointerdown", (e) => { e.stopPropagation(); triggerJump(); });
btnDuck.addEventListener("pointerdown", (e) => {e.stopPropagation(); setDucking(true); });
btnDuck.addEventListener("pointerup", (e) => {e.stopPropagation(); setDucking(false); });
btnDuck.addEventListener("pointerleave", (e) => {e.stopPropagation(); setDucking(false); });

function resetGame() {
    state
}