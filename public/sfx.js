// Every sound is synthesised, so there is nothing to download and nothing to lag.
let ctx, out, noise;

// iPhones treat game sound like a ringtone: silent mode mutes it. While a real audio track is playing,
// Safari uses the media channel instead, so a silent loop keeps the game audible. No other phone needs this.
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let loop, stale = false;
function mediaChannel() {
  if (!loop) {
    const n = 8000, u32 = (x) => String.fromCharCode(x & 255, (x >> 8) & 255, (x >> 16) & 255, x >> 24);
    const wav = 'RIFF' + u32(36 + n) + 'WAVEfmt ' + u32(16) + '\x01\0\x01\0' + u32(8000) + u32(8000) + '\x01\0\x08\0data' + u32(n) + '\x80'.repeat(n);
    loop = new Audio('data:audio/wav;base64,' + btoa(wav));
    loop.loop = true;
  }
  if (loop.paused) loop.play().catch(() => {});
}
if (iphone) document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') loop?.pause();
  else stale = true; // sound can come back broken after a lock or app switch, so start it fresh on the next tap
});
let on = true;
try { on = localStorage.getItem('tabo.sound') !== 'off'; } catch {}

export const soundOn = () => on;
export function setSound(v) {
  on = v;
  try { localStorage.setItem('tabo.sound', v ? 'on' : 'off'); } catch {}
  if (!on) loop?.pause();
  if (on) { unlock(); setTimeout(() => sfx.slam(1), 30); }
}

export function unlock() {
  if (!on) return; // muted: leave the phone's music alone
  try {
    if (iphone) mediaChannel();
    if (stale && ctx) { ctx.close().catch(() => {}); ctx = null; }
    stale = false;
    if (!ctx) {
      if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone: play even with the silent switch on
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      out = ctx.createDynamicsCompressor();
      out.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch {}
}

function env(at, peak, dur) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  g.connect(out);
  return g;
}
function tone(type, f0, f1, dur, peak, delay = 0) {
  const at = ctx.currentTime + delay, o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  o.frequency.exponentialRampToValueAtTime(f1, at + dur);
  o.connect(env(at, peak, dur));
  o.start(at); o.stop(at + dur + 0.02);
}
function hiss(type, f, q, dur, peak, delay = 0) {
  const at = ctx.currentTime + delay, s = ctx.createBufferSource(), b = ctx.createBiquadFilter();
  s.buffer = noise; b.type = type; b.frequency.value = f; b.Q.value = q;
  s.connect(b).connect(env(at, peak, dur));
  s.start(at, Math.random() * 0.5, dur + 0.05);
}

const SCALE = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568]; // climbs while a team is on a roll
const raw = {
  // a stiff card hitting a wooden table: slap, knock, then a warm marimba note
  slam(streak = 1) {
    hiss('bandpass', 2600, 0.8, 0.05, 0.9);
    hiss('lowpass', 700, 0.7, 0.09, 0.8);
    tone('sine', 170, 52, 0.16, 0.95);
    const f = SCALE[Math.min(streak, SCALE.length) - 1];
    tone('sine', f, f, 0.42, 0.28, 0.03);
    tone('sine', f * 4, f * 4, 0.09, 0.09, 0.03);
  },
  lift() { hiss('highpass', 3000, 0.5, 0.06, 0.1); },
  smack() { hiss('bandpass', 1300, 0.6, 0.09, 1); tone('triangle', 260, 90, 0.1, 0.7); },
  buzz() { tone('sawtooth', 125, 118, 0.5, 0.33, 0.06); tone('square', 93, 88, 0.5, 0.22, 0.06); },
  skip() { hiss('bandpass', 1900, 1.2, 0.13, 0.35); },
  tick(hot) { tone('square', hot ? 1250 : 880, hot ? 1250 : 880, 0.045, hot ? 0.14 : 0.08); },
  count() { tone('triangle', 440, 440, 0.16, 0.45); },
  go() { tone('triangle', 880, 880, 0.35, 0.5); tone('triangle', 1320, 1320, 0.35, 0.25); },
  gong() { [196, 294, 392, 523].forEach((f, i) => tone('triangle', f, f * 0.995, 1.1, 0.3, i * 0.012)); hiss('highpass', 5000, 0.5, 0.5, 0.12); },
  win() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone('triangle', f, f, 0.32, 0.38, i * 0.12)); },
};
export const sfx = Object.fromEntries(Object.entries(raw).map(([k, fn]) => [k, (x) => {
  if (!on || !ctx || ctx.state !== 'running') return;
  try { fn(x); } catch {}
}]));

// Android vibrates. Safari has no vibration API, but toggling a switch control taps the iPhone's haptic
// motor on some iOS versions; on the rest this is silently nothing.
let tap;
export function buzz(pattern) {
  try {
    if (navigator.vibrate) return navigator.vibrate(pattern);
    if (!tap) {
      tap = document.createElement('label');
      tap.className = 'vh'; tap.style.cssText = 'position:fixed!important;top:0;left:0'; tap.setAttribute('aria-hidden', 'true');
      const i = document.createElement('input');
      i.type = 'checkbox'; i.tabIndex = -1; i.setAttribute('switch', '');
      tap.append(i); document.body.append(tap);
    }
    const f = document.activeElement;
    tap.click();
    if (f && f !== document.activeElement) { document.activeElement?.blur(); f.focus({ preventScroll: true }); }
  } catch {}
}
