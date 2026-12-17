/**
 * 선문야사: 흑야 IF — WebAudio 느와르 효과음 신시사이저 (외부 오디오 파일 0개)
 * 사용자 첫 터치/클릭 이후 오디오 컨텍스트가 자동 활성화됩니다.
 */
let ctx = null;
let muted = false;
try {
  muted = localStorage.getItem('noir-if-mute') === '1';
} catch {
  muted = false;
}

export function unlockAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return;
  }
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) ctx = new AudioCtx();
  } catch {
    ctx = null;
  }
}

export function isMuted() {
  return muted;
}

export function setMuted(val) {
  muted = Boolean(val);
  try {
    localStorage.setItem('noir-if-mute', muted ? '1' : '0');
  } catch {}
}

function playNotes(notes, { type = 'triangle', vol = 0.06, gap = 0.01 } = {}) {
  if (muted || !ctx) return;
  try {
    let t = ctx.currentTime + 0.01;
    for (const [freq, dur] of notes) {
      if (freq > 0) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(vol, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + dur + 0.02);
      }
      t += dur + gap;
    }
  } catch {}
}

function playNoiseBurst(dur = 0.14, vol = 0.08, cutoff = 900) {
  if (muted || !ctx) return;
  try {
    const sr = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * dur));
    const buf = ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start();
  } catch {}
}

export const noirSfx = {
  siren() {
    playNotes([[440, 0.16], [330, 0.22], [440, 0.16], [330, 0.26]], { type: 'sawtooth', vol: 0.035, gap: 0.02 });
  },
  gunshot() {
    playNoiseBurst(0.18, 0.11, 1200);
    playNotes([[110, 0.14], [65, 0.18]], { type: 'sawtooth', vol: 0.06, gap: 0 });
  },
  coin() {
    playNotes([[988, 0.05], [1319, 0.12]], { type: 'triangle', vol: 0.05, gap: 0.01 });
  },
  typewriter() {
    playNotes([[780, 0.025], [820, 0.025], [760, 0.025], [880, 0.04]], { type: 'square', vol: 0.025, gap: 0.03 });
  },
  jail() {
    playNoiseBurst(0.09, 0.07, 650);
    playNotes([[180, 0.12], [130, 0.22]], { type: 'square', vol: 0.045, gap: 0.02 });
  },
  sip() {
    playNotes([[520, 0.05], [660, 0.06], [784, 0.09]], { type: 'sine', vol: 0.045, gap: 0.015 });
  },
};
