export class MarketAudio {
  private ctx?: AudioContext
  private out!: GainNode
  private noise?: AudioBuffer
  muted = false

  private background = false

  setBackground(hidden: boolean) {
    this.background = hidden
    if (!this.ctx) return
    this.out.gain.value = hidden || this.muted ? 0 : 0.65
    const change = hidden ? this.ctx.suspend() : this.ctx.resume()
    void change.catch(() => {})
  }

  unlock() {
    if (this.background) return
    if (!this.ctx && typeof window !== 'undefined') {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      const c = (this.ctx = new Ctor())
      this.out = c.createGain()
      this.out.connect(c.destination)
      const len = Math.floor(c.sampleRate * 0.45)
      const buf = c.createBuffer(1, len, c.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp((-4.5 * i) / len)
      this.noise = buf
    }
    if (!this.ctx) return
    this.out.gain.value = this.muted ? 0 : 0.65
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  setMuted(muted: boolean) {
    this.muted = muted
    if (this.ctx) this.out.gain.value = muted || this.background ? 0 : 0.65
  }

  order(side: 'long' | 'short') {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    const freqs = side === 'long' ? [523.25, 659.25] : [440, 349.23]
    freqs.forEach((f, i) => {
      const o = c.createOscillator()
      const g = c.createGain()
      o.type = 'triangle'
      o.frequency.setValueAtTime(f, t + i * 0.045)
      g.gain.setValueAtTime(0.0001, t + i * 0.045)
      g.gain.linearRampToValueAtTime(0.16, t + i * 0.045 + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.045 + 0.12)
      o.connect(g).connect(this.out)
      o.start(t + i * 0.045)
      o.stop(t + i * 0.045 + 0.13)
    })
  }

  profit(big = false) {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    const notes = big ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880]
    notes.forEach((f, i) => {
      const at = t + i * 0.055
      const o = c.createOscillator()
      const g = c.createGain()
      o.type = 'sine'
      o.frequency.setValueAtTime(f, at)
      g.gain.setValueAtTime(0.0001, at)
      g.gain.linearRampToValueAtTime(big ? 0.18 : 0.14, at + 0.012)
      g.gain.exponentialRampToValueAtTime(0.0001, at + (big ? 0.28 : 0.18))
      o.connect(g).connect(this.out)
      o.start(at)
      o.stop(at + 0.3)
    })
  }

  loss() {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = 'sawtooth'
    const f = c.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = 560
    o.frequency.setValueAtTime(260, t)
    o.frequency.exponentialRampToValueAtTime(110, t + 0.26)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.14, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28)
    o.connect(f).connect(g).connect(this.out)
    o.start(t)
    o.stop(t + 0.3)
  }

  milestone(mult: number) {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    const base = Math.min(1200, 440 + mult * 24)
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = 'sine'
    o.frequency.setValueAtTime(base, t)
    o.frequency.exponentialRampToValueAtTime(base * 1.25, t + 0.14)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.1, t + 0.015)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
    o.connect(g).connect(this.out)
    o.start(t)
    o.stop(t + 0.2)
  }

  shill(paid = false) {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = paid ? 'square' : 'triangle'
    o.frequency.setValueAtTime(paid ? 660 : 520, t)
    o.frequency.exponentialRampToValueAtTime(paid ? 990 : 720, t + (paid ? 0.16 : 0.09))
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(paid ? 0.12 : 0.1, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + (paid ? 0.22 : 0.12))
    o.connect(g).connect(this.out)
    o.start(t)
    o.stop(t + 0.24)
  }

  betrayal() {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    const notes: [number, number][] = [
      [740, 0],
      [587.33, 0.08],
      [987.77, 0.16]
    ]
    for (const [freq, delay] of notes) {
      const at = t + delay
      const o = c.createOscillator()
      const g = c.createGain()
      o.type = 'triangle'
      o.frequency.setValueAtTime(freq, at)
      g.gain.setValueAtTime(0.0001, at)
      g.gain.linearRampToValueAtTime(0.16, at + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.12)
      o.connect(g).connect(this.out)
      o.start(at)
      o.stop(at + 0.13)
    }
  }

  squeeze() {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = 'sawtooth'
    const f = c.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.setValueAtTime(480, t)
    f.frequency.exponentialRampToValueAtTime(2400, t + 0.35)
    o.frequency.setValueAtTime(220, t)
    o.frequency.exponentialRampToValueAtTime(880, t + 0.35)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.16, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4)
    o.connect(f).connect(g).connect(this.out)
    o.start(t)
    o.stop(t + 0.42)
  }

  longFlush() {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = 'sawtooth'
    const f = c.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.setValueAtTime(1600, t)
    f.frequency.exponentialRampToValueAtTime(320, t + 0.36)
    o.frequency.setValueAtTime(520, t)
    o.frequency.exponentialRampToValueAtTime(140, t + 0.36)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.15, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4)
    o.connect(f).connect(g).connect(this.out)
    o.start(t)
    o.stop(t + 0.42)
  }

  liquidation() {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = 'triangle'
    o.frequency.setValueAtTime(150, t)
    o.frequency.exponentialRampToValueAtTime(38, t + 0.42)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.3, t + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.48)
    o.connect(g).connect(this.out)
    o.start(t)
    o.stop(t + 0.5)

    if (this.noise) {
      const src = c.createBufferSource()
      src.buffer = this.noise
      const f = c.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.setValueAtTime(980, t + 0.04)
      f.frequency.exponentialRampToValueAtTime(220, t + 0.38)
      const ng = c.createGain()
      ng.gain.setValueAtTime(0.2, t + 0.04)
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.4)
      src.connect(f).connect(ng).connect(this.out)
      src.start(t + 0.04)
    }
  }

  dangerPing() {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    ;[880, 1174.66].forEach((freq, i) => {
      const at = t + i * 0.075
      const o = c.createOscillator()
      const g = c.createGain()
      o.type = 'sine'
      o.frequency.setValueAtTime(freq, at)
      g.gain.setValueAtTime(0.0001, at)
      g.gain.linearRampToValueAtTime(0.11, at + 0.008)
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.085)
      o.connect(g).connect(this.out)
      o.start(at)
      o.stop(at + 0.095)
    })
  }

  nearMissSurvive() {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    ;[523.25, 659.25, 987.77].forEach((freq, i) => {
      const at = t + i * 0.05
      const o = c.createOscillator()
      const g = c.createGain()
      o.type = 'triangle'
      o.frequency.setValueAtTime(freq, at)
      g.gain.setValueAtTime(0.0001, at)
      g.gain.linearRampToValueAtTime(0.14, at + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22)
      o.connect(g).connect(this.out)
      o.start(at)
      o.stop(at + 0.24)
    })
  }

  botLiqPop() {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = 'triangle'
    o.frequency.setValueAtTime(310, t)
    o.frequency.exponentialRampToValueAtTime(125, t + 0.075)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.08, t + 0.006)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.085)
    o.connect(g).connect(this.out)
    o.start(t)
    o.stop(t + 0.09)
  }

  rugpull() {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    const sub = c.createOscillator()
    const sg = c.createGain()
    sub.type = 'triangle'
    sub.frequency.setValueAtTime(175, t)
    sub.frequency.exponentialRampToValueAtTime(42, t + 0.48)
    sg.gain.setValueAtTime(0.0001, t)
    sg.gain.linearRampToValueAtTime(0.32, t + 0.015)
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.56)
    sub.connect(sg).connect(this.out)
    sub.start(t)
    sub.stop(t + 0.58)

    if (this.noise) {
      const src = c.createBufferSource()
      src.buffer = this.noise
      const f = c.createBiquadFilter()
      f.type = 'bandpass'
      f.frequency.setValueAtTime(1200, t + 0.12)
      f.frequency.exponentialRampToValueAtTime(280, t + 0.48)
      const ng = c.createGain()
      ng.gain.setValueAtTime(0.24, t + 0.12)
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.5)
      src.connect(f).connect(ng).connect(this.out)
      src.start(t + 0.12)
    }
  }

  rescueTap() {
    const c = this.ctx
    if (!c || this.background || this.muted) return
    const t = c.currentTime
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = 'triangle'
    o.frequency.setValueAtTime(340 + Math.random() * 140, t)
    o.frequency.exponentialRampToValueAtTime(620, t + 0.05)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.14, t + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.065)
    o.connect(g).connect(this.out)
    o.start(t)
    o.stop(t + 0.07)
  }

  rescueDone() {
    this.profit(true)
  }

  close() {
    void this.ctx?.close()
  }
}
