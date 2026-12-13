function connectionLabel(value) {
    return typeof value === 'string' && value.length <= 32 && value.trim() === value
        && /^[A-Za-z0-9_-]+$/.test(value) ? value : null;
}
/** Bounded, monotonic-clock statistics for the current authenticated Room connection. */
export class RoomNetworkMonitor {
    constructor(now = () => performance.now()) {
        this.now = now;
        this.rooms = new Map();
        this.sequence = 0;
    }
    start(roomId, identity, local = false, region, clusterId) {
        this.rooms.set(roomId, { identity, region: local ? null : connectionLabel(region),
            clusterId: local ? null : connectionLabel(clusterId), phase: local ? 'unavailable' : 'measuring', next: this.now(),
            published: -Infinity, emitted: '', samples: [], results: [], smooth: null, jitter: null });
    }
    suspend(roomId) {
        const s = this.rooms.get(roomId);
        if (s) {
            s.phase = 'reconnecting';
            s.pending = undefined;
            s.samples = [];
            s.results = [];
            s.smooth = s.jitter = null;
        }
    }
    remove(roomId) { this.rooms.delete(roomId); return this.get(roomId); }
    roomIds() { return Array.from(this.rooms.keys()); }
    clear() { this.rooms.clear(); }
    get(roomId) {
        const s = this.rooms.get(roomId), now = this.now();
        const recent = s?.samples.filter(v => now - v.at <= 60000) ?? [];
        const last = recent[recent.length - 1], age = last ? Math.max(0, now - last.at) : null;
        const results = s?.results.filter(v => now - v.at <= 60000) ?? [];
        const status = !s ? 'closed' : s.phase === 'reconnecting' || s.phase === 'unavailable' ? s.phase
            : age !== null ? age < 15000 ? 'ready' : 'stale' : results.length ? 'unavailable' : 'measuring';
        return { roomId, status, region: s && s.phase !== 'reconnecting' ? s.region : null,
            clusterId: s && s.phase !== 'reconnecting' ? s.clusterId : null,
            rttMs: status === 'ready' ? Math.round(s.smooth) : null,
            lastRttMs: last ? Math.round(last.rtt) : null, jitterMs: last ? Math.round(s.jitter) : null,
            probeTimeoutRate: results.length ? results.filter(v => v.timeout).length / results.length : null,
            sampleAgeMs: age === null ? null : Math.round(age) };
    }
    tick(roomId, send) {
        const s = this.rooms.get(roomId), now = this.now();
        if (!s || s.phase === 'reconnecting' || s.phase === 'unavailable')
            return;
        s.samples = s.samples.filter(v => now - v.at <= 60000).slice(-31);
        s.results = s.results.filter(v => now - v.at <= 60000).slice(-31);
        if (s.pending && now - s.pending.started >= 2500) {
            s.results.push({ at: now, timeout: true });
            s.pending = undefined;
        }
        if (now < s.next)
            return;
        // A timer resumed after suspension sends one probe, never a backlog of missed heartbeats.
        s.next = now + 3000;
        const nonce = `network-${++this.sequence}`;
        s.pending = { nonce, started: now };
        try {
            send(nonce);
        }
        catch {
            s.pending = undefined;
            s.results.push({ at: now, timeout: true });
        }
    }
    pong(roomId, identity, nonce) {
        const s = this.rooms.get(roomId), now = this.now();
        if (!s || s.identity !== identity || s.pending?.nonce !== nonce || now - s.pending.started >= 2500)
            return false;
        const rtt = Math.max(0, now - s.pending.started), previous = s.samples[s.samples.length - 1];
        if (!previous || now - previous.at >= 15000) {
            s.samples = [];
            s.smooth = null;
            s.jitter = null;
        }
        const delta = previous && now - previous.at < 15000 ? Math.abs(rtt - previous.rtt) : 0;
        s.smooth = s.smooth === null ? rtt : s.smooth * .8 + rtt * .2;
        s.jitter = s.jitter === null ? delta : s.jitter * .8 + delta * .2;
        s.samples.push({ at: now, rtt });
        s.samples = s.samples.slice(-32);
        s.results.push({ at: now, timeout: false });
        s.results = s.results.slice(-32);
        s.pending = undefined;
        return true;
    }
    publication(roomId) {
        const s = this.rooms.get(roomId);
        if (!s)
            return;
        const value = this.get(roomId), now = this.now();
        if (value.status === s.emitted && now - s.published < 5000)
            return;
        s.emitted = value.status;
        s.published = now;
        return value;
    }
}
