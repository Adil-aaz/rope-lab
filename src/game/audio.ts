/// <reference types="vite/client" />
import { Vector3, type Camera } from 'three'
import { kinds, type SoundFrame } from '../physics/sound.ts'
import sample from './rope-pull.mp3?inline'

type Settings = { master: number; rope: number; enabled: boolean }
const gains = [0.6, 0.43, 0.53, 0.33, 0.76, 0.29, 0.92, 0.13]
const cut = [2650, 1150, 2800, 1050, 3300, 1950, 460, 2150]
const fall = [0.024, 0.047, 0.037, 0.036, 0.052, 0.045, 0.032, 0.06]
const zeros = () => kinds.map(() => 0)
function texture(ctx: AudioContext, k: number) {
  const b = ctx.createBuffer(1, Math.round(ctx.sampleRate * (2.1 + k * 0.143)), ctx.sampleRate),
    a = b.getChannelData(0)
  let seed = 123456 + k * 153,
    body = 0,
    dry = 0,
    grain = 0,
    swell = 0,
    excite = 0,
    fine = 0
  const noise = () => (seed = (Math.imul(1664525, seed) + 1013904223) | 0) / 2147483648
  // Irregular fibre catches in two time bands, plus filtered surface noise.
  const decay = Math.exp(-1 / (ctx.sampleRate * (k === 3 ? 0.012 : 0.004)))
  let rms = 0
  for (let i = 0; i < a.length; i++) {
    const n = noise()
    body += 0.032 * (n - body)
    dry += 0.21 * (n - dry)
    fine += 0.66 * (n - fine)
    if (noise() > 1 - (k === 4 ? 310 : 125) / ctx.sampleRate) grain = 0.15 + 0.85 * Math.abs(noise())
    if (noise() > 1 - 35 / ctx.sampleRate) excite = Math.abs(noise())
    grain *= decay
    excite *= 0.99934
    swell += 0.006 * (excite - swell)
    const hiss = fine - dry,
      bass = dry - body
    const out =
      k === 6
        ? body + 0.22 * bass
        : k === 3
          ? (body + 0.6 * bass) * (0.06 + swell + grain ** 2)
          : k === 7
            ? dry * 0.8
            : k === 1
              ? (body + bass * 0.52) * (0.45 + swell) + hiss * grain * 0.19
              : (0.6 * bass + 0.18 * hiss) * (0.32 + swell) +
                grain * (0.6 * bass + (k === 4 ? 0.6 : 0.23) * hiss)
    a[i] = out * Math.min(1, i / 240, (a.length - i) / 240)
    rms += a[i] ** 2
  }
  const scale = 0.19 / Math.sqrt(rms / a.length)
  for (let i = 0; i < a.length; i++) a[i] *= scale
  return b
}
function voice(ctx: AudioContext, bus: GainNode, i: number) {
  const src = ctx.createBufferSource(),
    filter = ctx.createBiquadFilter(),
    pan = ctx.createStereoPanner(),
    amp = ctx.createGain()
  filter.type = 'lowpass'
  filter.Q.value = 0.18
  filter.frequency.value = cut[i]
  src.buffer = texture(ctx, i)
  src.loop = true
  amp.gain.value = 0
  src.connect(filter).connect(amp).connect(pan).connect(bus)
  src.start()
  return { src, filter, amp, pan, until: 0, active: false, pos: new Vector3(), side: 0 }
}
const set = (p: AudioParam, v: number, t: number, tau = 0.027) => p.setTargetAtTime(v, t, tau)
export class AudioEngine {
  ctx?: AudioContext
  master?: GainNode
  bus?: GainNode
  analyser?: AnalyserNode
  decoded?: AudioBuffer
  voices: ReturnType<typeof voice>[] = []
  shots = new Set<AudioBufferSourceNode>()
  samples = new Float32Array(1024)
  current?: SoundFrame
  pending?: SoundFrame
  settings: Settings = { master: 0.84, rope: 0.85, enabled: false }
  running = false
  focused = !document.hidden
  last = -1
  timestamp = 0
  next = 0
  seen = zeros()
  levels = zeros()
  dropped = 0
  peak = 0
  nowPeak = 0
  maxVoices = 0
  shotCount = 0
  responses = 0
  latency = 0
  worst = 0
  failure = ''
  constructor() {
    const unlock = (e: Event) => {
      if (e.isTrusted && this.settings.enabled && this.running) this.unlock()
    }
    window.addEventListener('pointerdown', unlock, true)
    window.addEventListener('keydown', unlock, true)
    const focus = (on: boolean) => {
      this.focused = on
      this.gate()
    }
    window.addEventListener('blur', () => focus(false))
    window.addEventListener('focus', () => focus(!document.hidden))
    document.addEventListener('visibilitychange', () => focus(!document.hidden && document.hasFocus()))
    window.addEventListener('pagehide', (e) => {
      if (e.persisted) focus(false)
      else this.dispose()
    })
    window.addEventListener('pageshow', () => focus(!document.hidden))
  }
  get enabled() {
    return this.settings.enabled && this.focused && this.running && this.ctx?.state === 'running'
  }
  configure(s: Settings) {
    this.settings = { master: s.master, rope: s.rope, enabled: s.enabled }
    if (this.running && s.enabled) this.unlock()
    this.gate()
  }
  play(on: boolean) {
    this.running = on
    if (on && this.settings.enabled) this.unlock()
    this.gate()
  }
  unlock() {
    if (!navigator.userActivation.isActive || this.ctx?.state === 'running') return
    try {
      if (!this.ctx) {
        const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }))
        this.bus = c.createGain()
        this.master = c.createGain()
        this.master.gain.value = 0
        const comp = c.createDynamicsCompressor(),
          limit = c.createWaveShaper()
        comp.threshold.value = -13
        comp.knee.value = 9
        comp.ratio.value = 4
        comp.attack.value = 0.003
        comp.release.value = 0.085
        limit.curve = Float32Array.from({ length: 2049 }, (_, j) => 0.93 * Math.tanh((j / 1024 - 1) * 1.6))
        this.analyser = c.createAnalyser()
        this.analyser.fftSize = 1024
        this.bus
          .connect(this.master)
          .connect(comp)
          .connect(limit)
          .connect(this.analyser)
          .connect(c.destination)
        this.voices = kinds.map((_, i) => voice(c, this.bus!, i))
        const bytes = Uint8Array.from(atob(sample.split(',')[1]), (s) => s.charCodeAt(0))
        void c
          .decodeAudioData(bytes.buffer)
          .then((b) => {
            if (this.ctx === c) this.decoded = b
          })
          .catch((e) => (this.failure = String(e)))
        this.gate()
      }
      void this.ctx.resume().catch((e) => (this.failure = String(e)))
    } catch (e) {
      this.failure = String(e)
    }
  }
  gate() {
    if (!this.ctx) return
    const t = this.ctx.currentTime,
      s = this.settings,
      on = this.running && this.focused && s.enabled
    set(this.master!.gain, on ? s.master : 0, t, 0.014)
    set(this.bus!.gain, s.rope, t)
    if (!on) this.fade()
  }
  fade() {
    this.pending = this.current = undefined
    if (!this.ctx) return
    const t = this.ctx.currentTime
    for (const v of this.voices) {
      set(v.amp.gain, 0, t, 0.009)
      v.active = false
      v.until = 0
    }
    for (const s of this.shots) s.stop(t + 0.06)
  }
  clear() {
    this.fade()
    this.last = -1
    this.next = 0
    this.seen = zeros()
    this.levels = zeros()
    this.maxVoices =
      this.shotCount =
      this.dropped =
      this.peak =
      this.nowPeak =
      this.responses =
      this.latency =
      this.worst =
        0
  }
  dispose() {
    this.fade()
    for (const v of this.voices) v.src.stop()
    void this.ctx?.close()
    this.ctx = undefined
    this.voices = []
    this.shots.clear()
    this.decoded = undefined
  }
  receive(p: SoundFrame | null) {
    if (!p || !this.enabled) return
    if (p.tick <= this.last) {
      this.dropped++
      return
    }
    this.last = p.tick
    if (!this.pending) this.timestamp = performance.now()
    for (const [i, w] of p.voices.entries()) {
      if (w[0] > 0.018) this.seen[i]++
      this.levels[i] = Math.max(this.levels[i], w[0])
      const old = this.pending?.voices[i]
      if (old && old[0] > w[0]) p.voices[i] = old
    }
    this.pending = p
  }
  private grain(i: number, a: number, t: number) {
    if (!this.decoded || t < this.voices[i].until) return
    if (this.shots.size >= 6) {
      this.dropped++
      return
    }
    const c = this.ctx!,
      src = c.createBufferSource(),
      gain = c.createGain(),
      hp = c.createBiquadFilter()
    const len = i === 0 ? 0.104 : i === 4 ? 0.17 : 0.125
    this.voices[i].until = t + len * (i === 4 ? 0.65 : 1.15) + Math.random() * 0.06
    src.buffer = this.decoded
    src.playbackRate.value = 0.74 + Math.random() * 0.32 + a * 0.16
    hp.type = 'highpass'
    hp.frequency.value = i === 4 ? 165 : 275
    gain.gain.value = 0
    gain.gain.linearRampToValueAtTime(a * (i === 4 ? 0.92 : i === 0 ? 0.74 : 0.39), t + 0.013)
    gain.gain.linearRampToValueAtTime(0, t + len)
    src.connect(hp).connect(gain).connect(this.voices[i].pan)
    this.shots.add(src)
    this.shotCount++
    src.onended = () => {
      this.shots.delete(src)
      src.disconnect()
      hp.disconnect()
      gain.disconnect()
    }
    src.start(t, 0.09 + Math.random() * Math.max(0, this.decoded.duration - 0.42))
    src.stop(t + len + 0.001)
  }
  update(cam: Camera) {
    const c = this.ctx
    if (!c || c.state !== 'running' || c.currentTime < this.next) return
    const t = c.currentTime,
      p = this.pending
    this.next = t + 1 / 65
    if (p) this.current = p
    this.pending = undefined
    let voiced = false
    this.voices.forEach((v, i) => {
      const w = p?.voices[i],
        a = w?.[0] ?? 0,
        b = w?.[1] ?? 0
      if (a > (v.active ? 0.009 : 0.018) && w) {
        v.pos.fromArray(w, 2)
        v.active = voiced = true
        set(v.amp.gain, a * gains[i], t, i === 0 || i === 6 ? 0.004 : 0.019)
        set(v.filter.frequency, cut[i] * (0.64 + 0.86 * b), t)
        set(v.src.playbackRate, 0.74 + 0.56 * b + 0.035 * Math.random(), t)
        if (i === 0 || ((i === 2 || i === 4 || i === 5 || i === 1) && a > 0.14)) this.grain(i, a, t)
      } else if (v.active) {
        v.active = false
        set(v.amp.gain, 0, t, fall[i])
      }
      if (v.active || v.amp.gain.value > 0.001 || t < v.until) {
        const q = v.pos.clone().applyMatrix4(cam.matrixWorldInverse)
        v.side = Math.tanh((2.4 * q.x) / Math.max(0.22, -q.z))
        set(v.pan.pan, v.side, t, 0.018)
      }
    })
    if (voiced) {
      const dt = performance.now() - this.timestamp
      this.responses++
      this.latency += dt
      this.worst = Math.max(dt, this.worst)
    }
    this.maxVoices = Math.max(this.maxVoices, this.active)
    this.analyser!.getFloatTimeDomainData(this.samples)
    let peak = 0
    for (const x of this.samples) peak = Math.max(peak, Math.abs(x))
    this.nowPeak = peak
    this.peak = Math.max(this.peak, peak)
  }
  get active() {
    return this.voices.filter((v) => v.active || v.amp.gain.value > 0.001).length + this.shots.size
  }
  snapshot() {
    const p = this.current
    return {
      state: this.ctx?.state ?? 'idle',
      loaded: !!this.decoded,
      error: this.failure,
      enabled: this.enabled,
      settings: this.settings,
      baseLatency: this.ctx?.baseLatency,
      peak: this.peak,
      nowPeak: this.nowPeak,
      active: this.active,
      maxVoices: this.maxVoices,
      sources: this.voices.length + this.shots.size,
      shots: this.shotCount,
      dropped: this.dropped,
      counts: this.seen,
      max: this.levels,
      pan: this.voices.map((v) => v.side),
      categories: kinds.filter((_, i) => this.voices[i]?.active),
      responses: this.responses,
      avgMs: this.latency / Math.max(1, this.responses),
      worstMs: this.worst,
      tick: this.last,
      tension: p?.tension,
      wood: p?.woodPower,
      power: p?.power,
      pairs: p?.pairs,
      slip: p?.slip,
      normal: p?.normal,
      speed: p?.speed,
    }
  }
  debug() {
    const q = this.snapshot(),
      f = (n = 0) => n.toFixed(3)
    return [
      q.state + ' · ' + q.active + ' гол. · пик ' + f(q.nowPeak) + ' · пропуск ' + q.dropped,
      q.categories.join(' · ') || '—',
      'T ' + f(q.tension) + ' Н · N ' + f(q.normal) + ' Н · ' + (q.pairs ?? 0) + ' пар',
      'Стол ' + f(q.wood) + ' Вт · трение ' + f(q.power) + ' Вт · ' + f(q.slip) + ' м/с',
      q.error,
    ].join('\n')
  }
}
