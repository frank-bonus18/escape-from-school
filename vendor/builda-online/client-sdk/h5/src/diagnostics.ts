import { sanitizeDiagnosticText } from './protocol.js'

/** Bounded, payload-free evidence retained by one Socket. Includes both wall-clock and local monotonic timestamps. */
export interface NetworkDiagnostic {
  sequence: number
  elapsedMs: number
  occurredAtMs: number
  stage: string
  switchId?: string
  origin?: 'notice' | 'restore' | 'recovery'
  phase?: string
  connectionEpoch?: number
  requestSequence?: number
  requestType?: string
  durationMs?: number
  receiveIdleMs?: number
  open?: boolean
  closeCode?: number
  wireCode?: number
  errorCode?: string
  lastErrorCode?: string
  authReason?: string
  busyKind?: string
  conflictReason?: string
  errorKind?: string
  upstreamStatusCode?: number
  retryAfterMs?: number
  traceId?: string
  requestId?: string
  roomId?: string
  ticketId?: string
  message?: string
}

/** Kept separate from gameplay events: diagnostics never invoke game callbacks or print payloads. */
export class NetworkDiagnostics {
  private readonly started = performance.now()
  private sequence = 0
  private readonly events: NetworkDiagnostic[] = []

  record(event: Omit<NetworkDiagnostic, 'sequence' | 'elapsedMs' | 'occurredAtMs'>): void {
    const sanitized: NetworkDiagnostic = {
      ...event,
      ...(event.message !== undefined ? { message: sanitizeDiagnosticText(event.message, 256) } : {}),
      sequence: ++this.sequence,
      elapsedMs: Math.max(0, Math.round(performance.now() - this.started)),
      occurredAtMs: Date.now(),
    }
    this.events.push(sanitized)
    if (this.events.length > 64) this.events.shift()
  }

  snapshot(): NetworkDiagnostic[] { return this.events.map(event => ({ ...event })) }
}
