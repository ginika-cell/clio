class ClioAudioEngine {
  private ctx: AudioContext | null = null
  public enabled = false

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (AudioCtx) this.ctx = new AudioCtx()
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  public toggle(): boolean {
    this.enabled = !this.enabled
    if (this.enabled) {
      this.playTone(392, 0.14, 0.05)
      setTimeout(() => this.playTone(587.33, 0.18, 0.04), 70)
    }
    return this.enabled
  }

  public playTone(freq = 440, duration = 0.12, gainPeak = 0.04) {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, now)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + duration + 0.02)
  }

  public playSealStamp() {
    this.playTone(293.66, 0.16, 0.05)
    setTimeout(() => this.playTone(440, 0.22, 0.04), 60)
  }

  public playClick() {
    this.playTone(640, 0.055, 0.025)
  }
}

export const clioAudio = new ClioAudioEngine()
