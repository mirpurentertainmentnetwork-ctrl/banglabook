class RingtoneController {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private playToneBurst(frequencies: number[], durationSec: number, gainLevel = 0.06) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainLevel, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    gain.connect(ctx.destination);

    for (const freq of frequencies) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(gain);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    }
  }

  startIncoming() {
    this.stop();
    const ring = () => {
      this.playToneBurst([523.25, 659.25], 0.35, 0.07);
      window.setTimeout(() => {
        if (this.timer !== null) {
          this.playToneBurst([587.33, 783.99], 0.42, 0.07);
        }
      }, 420);
    };
    ring();
    this.timer = window.setInterval(ring, 2400);
  }

  startOutgoing() {
    this.stop();
    const dial = () => {
      this.playToneBurst([440, 480], 0.85, 0.045);
    };
    dial();
    this.timer = window.setInterval(dial, 2800);
  }

  stop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const ringtone = new RingtoneController();
