export class OnlineError extends Error {
    /** Create a stable SDK error that contains no credentials and no full payload. */
    constructor(code, message, requestId = '', details) {
        super(message);
        this.code = code;
        this.requestId = requestId;
        this.name = 'OnlineError';
        if (details?.wireCode !== undefined)
            this.wireCode = details.wireCode;
        if (details?.errorKind !== undefined)
            this.errorKind = details.errorKind;
        if (details?.upstreamStatusCode !== undefined)
            this.upstreamStatusCode = details.upstreamStatusCode;
        if (details?.retryAfterMs !== undefined)
            this.retryAfterMs = details.retryAfterMs;
        if (details?.traceId !== undefined)
            this.traceId = details.traceId;
        if (details?.authReason !== undefined)
            this.authReason = details.authReason;
        if (details?.busyKind !== undefined)
            this.busyKind = details.busyKind;
        if (details?.conflictReason !== undefined)
            this.conflictReason = details.conflictReason;
        if (details?.stage !== undefined)
            this.stage = details.stage;
    }
}
