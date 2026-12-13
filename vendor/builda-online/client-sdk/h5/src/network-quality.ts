/** Network probes run after authentication and never delay Match Admission. */
export interface NetworkQuality {
  probe_version: number
  directory_revision?: string
  measured_at_millis: number
  clusters: Array<{ cluster_id: string; rtt_millis: number }>
}

const MAX_AGE_MS = 30 * 60_000
const REFRESH_MS = 10 * 60_000
const PROBE_TIMEOUT_MS = 3_000

export class NetworkQualityCache {
  private sample: NetworkQuality = { probe_version: 1, measured_at_millis: 0, clusters: [] }
  private timer: ReturnType<typeof setInterval> | undefined
  private refreshing = false
  private generation = 0
  private pendingRefresh = false
  private active = false
  private restart: (() => void) | undefined
  private controllers = new Set<AbortController>()
  private readonly cacheKey: string

  constructor(private readonly gameId: string) {
    this.cacheKey = `builda-online-network-quality-v1:${gameId}`
    try {
      const saved = JSON.parse(globalThis.localStorage?.getItem(this.cacheKey) ?? 'null') as NetworkQuality | null
      if (saved && this.valid(saved)) this.sample = saved
    } catch { /* Storage may be unavailable in a WebView. */ }
  }

  snapshot(): NetworkQuality {
    return this.valid(this.sample) ? this.sample : { probe_version: 1, measured_at_millis: 0, clusters: [] }
  }

  start(
    list: () => Promise<{ directory_revision?: string; clusters?: Array<{ cluster_id: string; probe_url: string }> }>,
    report: (quality: NetworkQuality) => Promise<unknown>,
  ): void {
    if (typeof window === 'undefined') return
    this.stop()
    this.active = true
    if (this.valid(this.sample)) void report(this.sample).catch(() => { /* A later probe retries the report. */ })
    const refresh = () => { void this.refresh(list, report) }
    this.restart = refresh
    this.pendingRefresh = this.refreshing
    refresh()
    this.timer = setInterval(refresh, REFRESH_MS)
    const onNetworkChange = () => {
      this.generation++
      this.sample = { probe_version: 1, measured_at_millis: 0, clusters: [] }
      try { globalThis.localStorage?.removeItem?.(this.cacheKey) } catch { /* Storage is optional. */ }
      for (const controller of this.controllers) controller.abort()
      this.pendingRefresh = true
      refresh()
    }
    globalThis.addEventListener?.('online', onNetworkChange)
    globalThis.addEventListener?.('offline', onNetworkChange)
    this.onOnline = onNetworkChange
    this.connection = (globalThis.navigator as (Navigator & { connection?: EventTarget }) | undefined)?.connection
    this.connection?.addEventListener('change', onNetworkChange)
  }

  private onOnline: (() => void) | undefined
  private connection: EventTarget | undefined

  stop(): void {
    this.active = false
    this.generation++
    this.pendingRefresh = false
    this.restart = undefined
    for (const controller of this.controllers) controller.abort()
    this.controllers.clear()
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    if (this.onOnline) {
      globalThis.removeEventListener?.('online', this.onOnline)
      globalThis.removeEventListener?.('offline', this.onOnline)
      this.connection?.removeEventListener('change', this.onOnline)
    }
    this.onOnline = undefined
    this.connection = undefined
  }

  private valid(value: NetworkQuality): boolean {
    const ids = new Set<string>()
    return value.probe_version === 1 && value.measured_at_millis > 0
      && value.measured_at_millis <= Date.now() + 60_000
      && Date.now() - value.measured_at_millis < MAX_AGE_MS
      && Array.isArray(value.clusters) && value.clusters.length > 0
      && value.clusters.length <= 32
      && value.clusters.every(sample => {
        if (!sample || typeof sample.cluster_id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(sample.cluster_id)
          || !Number.isInteger(sample.rtt_millis) || sample.rtt_millis < 1 || sample.rtt_millis > 5_000
          || ids.has(sample.cluster_id)) return false
        ids.add(sample.cluster_id)
        return true
      })
  }

  private async refresh(
    list: () => Promise<{ directory_revision?: string; clusters?: Array<{ cluster_id: string; probe_url: string }> }>,
    report: (quality: NetworkQuality) => Promise<unknown>,
  ): Promise<void> {
    if (this.refreshing || !this.active || typeof fetch !== 'function') return
    this.refreshing = true
    this.pendingRefresh = false
    const generation = this.generation
    try {
      const directory = await list()
      if (!this.active || generation !== this.generation) return
      const revision = directory.directory_revision
      if (revision && revision !== this.sample.directory_revision) {
        this.sample = { probe_version: 1, measured_at_millis: 0, clusters: [] }
        try { globalThis.localStorage?.removeItem?.(this.cacheKey) } catch { /* Storage is optional. */ }
      }
      const targets = directory.clusters ?? []
      const measurements = await Promise.all(targets.slice(0, 32).map(async target => {
        let url: URL
        try { url = new URL(target.probe_url) } catch { return null }
        if (!['http:', 'https:'].includes(url.protocol) || !/^[A-Za-z0-9_-]{1,32}$/.test(target.cluster_id)) return null
        const controller = new AbortController()
        this.controllers.add(controller)
        const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
        const started = performance.now()
        try {
          const response = await fetch(url, { method: 'HEAD', cache: 'no-store', credentials: 'omit', signal: controller.signal })
          if (!response.ok) return null
          return { cluster_id: target.cluster_id, rtt_millis: Math.max(1, Math.min(5_000, Math.round(performance.now() - started))) }
        } catch { return null }
        finally { clearTimeout(timeout); this.controllers.delete(controller) }
      }))
      const clusters = measurements.filter((sample): sample is NonNullable<typeof sample> => sample !== null)
      if (!clusters.length || !this.active || generation !== this.generation) return
      const sample: NetworkQuality = { probe_version: 1, measured_at_millis: Date.now(), clusters }
      if (revision) sample.directory_revision = revision
      this.sample = sample
      try { globalThis.localStorage?.setItem(this.cacheKey, JSON.stringify(sample)) } catch { /* Storage is optional. */ }
      await report(sample)
    } catch { /* Match Admission uses the last valid sample or the service default. */ }
    finally {
      this.refreshing = false
      if (this.active && this.pendingRefresh) this.restart?.()
    }
  }
}
