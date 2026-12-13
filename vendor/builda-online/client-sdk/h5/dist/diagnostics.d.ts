/** Bounded, payload-free evidence retained by one Socket. Includes both wall-clock and local monotonic timestamps. */
export interface NetworkDiagnostic {
    sequence: number;
    elapsedMs: number;
    occurredAtMs: number;
    stage: string;
    switchId?: string;
    origin?: 'notice' | 'restore' | 'recovery';
    phase?: string;
    connectionEpoch?: number;
    requestSequence?: number;
    requestType?: string;
    durationMs?: number;
    receiveIdleMs?: number;
    open?: boolean;
    closeCode?: number;
    wireCode?: number;
    errorCode?: string;
    lastErrorCode?: string;
    authReason?: string;
    busyKind?: string;
    conflictReason?: string;
    errorKind?: string;
    upstreamStatusCode?: number;
    retryAfterMs?: number;
    traceId?: string;
    requestId?: string;
    roomId?: string;
    ticketId?: string;
    message?: string;
}
/** Kept separate from gameplay events: diagnostics never invoke game callbacks or print payloads. */
export declare class NetworkDiagnostics {
    private readonly started;
    private sequence;
    private readonly events;
    record(event: Omit<NetworkDiagnostic, 'sequence' | 'elapsedMs' | 'occurredAtMs'>): void;
    snapshot(): NetworkDiagnostic[];
}
