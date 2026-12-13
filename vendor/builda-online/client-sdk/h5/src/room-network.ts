import type { RoomNetworkStatus } from './types.js'

function connectionLabel(value: unknown): string | null {
  return typeof value === 'string' && value.length <= 32 && value.trim() === value
    && /^[A-Za-z0-9_-]+$/.test(value) ? value : null
}

/** Bounded, monotonic-clock statistics for the current authenticated Room connection. */
export class RoomNetworkMonitor {
  private readonly rooms = new Map<string, {
    identity: object; region: string | null; clusterId: string | null; phase: RoomNetworkStatus['status']; next: number; published: number; emitted: string;
    pending?: { nonce: string; started: number } | undefined; samples: Array<{ at: number; rtt: number }>;
    results: Array<{ at: number; timeout: boolean }>; smooth: number | null; jitter: number | null;
  }>()
  private sequence = 0
  constructor(private readonly now: () => number = () => performance.now()) {}

  start(roomId: string, identity: object, local = false, region?: unknown, clusterId?: unknown): void {
    this.rooms.set(roomId, { identity, region: local ? null : connectionLabel(region),
      clusterId: local ? null : connectionLabel(clusterId), phase: local ? 'unavailable' : 'measuring', next: this.now(),
      published: -Infinity, emitted: '', samples: [], results: [], smooth: null, jitter: null })
  }
  suspend(roomId: string): void {
    const s = this.rooms.get(roomId)
    if (s) { s.phase = 'reconnecting'; s.pending = undefined; s.samples = []; s.results = []; s.smooth = s.jitter = null }
  }
  remove(roomId: string): RoomNetworkStatus { this.rooms.delete(roomId); return this.get(roomId) }
  roomIds(): string[] { return Array.from(this.rooms.keys()) }
  clear(): void { this.rooms.clear() }
  get(roomId: string): RoomNetworkStatus {
    const s = this.rooms.get(roomId), now = this.now()
    const recent = s?.samples.filter(v => now - v.at <= 60_000) ?? []
    const last = recent[recent.length - 1], age = last ? Math.max(0, now - last.at) : null
    const results = s?.results.filter(v => now - v.at <= 60_000) ?? []
    const status = !s ? 'closed' : s.phase === 'reconnecting' || s.phase === 'unavailable' ? s.phase
      : age !== null ? age < 15_000 ? 'ready' : 'stale' : results.length ? 'unavailable' : 'measuring'
    return { roomId, status, region: s && s.phase !== 'reconnecting' ? s.region : null,
      clusterId: s && s.phase !== 'reconnecting' ? s.clusterId : null,
      rttMs: status === 'ready' ? Math.round(s!.smooth!) : null,
      lastRttMs: last ? Math.round(last.rtt) : null, jitterMs: last ? Math.round(s!.jitter!) : null,
      probeTimeoutRate: results.length ? results.filter(v => v.timeout).length / results.length : null,
      sampleAgeMs: age === null ? null : Math.round(age) }
  }
  tick(roomId: string, send: (nonce: string) => void): void {
    const s = this.rooms.get(roomId), now = this.now()
    if (!s || s.phase === 'reconnecting' || s.phase === 'unavailable') return
    s.samples = s.samples.filter(v => now - v.at <= 60_000).slice(-31)
    s.results = s.results.filter(v => now - v.at <= 60_000).slice(-31)
    if (s.pending && now - s.pending.started >= 2_500) {
      s.results.push({ at: now, timeout: true }); s.pending = undefined
    }
    if (now < s.next) return
    // A timer resumed after suspension sends one probe, never a backlog of missed heartbeats.
    s.next = now + 3_000
    const nonce = `network-${++this.sequence}`
    s.pending = { nonce, started: now }
    try { send(nonce) } catch { s.pending = undefined; s.results.push({ at: now, timeout: true }) }
  }
  pong(roomId: string, identity: object, nonce: string): boolean {
    const s = this.rooms.get(roomId), now = this.now()
    if (!s || s.identity !== identity || s.pending?.nonce !== nonce || now - s.pending.started >= 2_500) return false
    const rtt = Math.max(0, now - s.pending.started), previous = s.samples[s.samples.length - 1]
    if (!previous || now - previous.at >= 15_000) { s.samples = []; s.smooth = null; s.jitter = null }
    const delta = previous && now - previous.at < 15_000 ? Math.abs(rtt - previous.rtt) : 0
    s.smooth = s.smooth === null ? rtt : s.smooth * .8 + rtt * .2
    s.jitter = s.jitter === null ? delta : s.jitter * .8 + delta * .2
    s.samples.push({ at: now, rtt }); s.samples = s.samples.slice(-32)
    s.results.push({ at: now, timeout: false }); s.results = s.results.slice(-32)
    s.pending = undefined
    return true
  }
  publication(roomId: string): RoomNetworkStatus | undefined {
    const s = this.rooms.get(roomId)
    if (!s) return
    const value = this.get(roomId), now = this.now()
    if (value.status === s.emitted && now - s.published < 5_000) return
    s.emitted = value.status; s.published = now
    return value
  }
}
