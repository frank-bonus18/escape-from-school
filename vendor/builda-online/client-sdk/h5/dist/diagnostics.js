import { sanitizeDiagnosticText } from './protocol.js';
/** Kept separate from gameplay events: diagnostics never invoke game callbacks or print payloads. */
export class NetworkDiagnostics {
    constructor() {
        this.started = performance.now();
        this.sequence = 0;
        this.events = [];
    }
    record(event) {
        const sanitized = {
            ...event,
            ...(event.message !== undefined ? { message: sanitizeDiagnosticText(event.message, 256) } : {}),
            sequence: ++this.sequence,
            elapsedMs: Math.max(0, Math.round(performance.now() - this.started)),
            occurredAtMs: Date.now(),
        };
        this.events.push(sanitized);
        if (this.events.length > 64)
            this.events.shift();
    }
    snapshot() { return this.events.map(event => ({ ...event })); }
}
