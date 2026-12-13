import { TypedEmitter } from './emitter.js';
import { ROOM_CHANNELS } from './protocol.js';
import { OnlineError } from './types.js';
import { decodeRoomFrame, encodeRoomFrame } from './room-frame.js';
export const ICE_GATHERING_TIMEOUT_MS = 5000;
export const ROOM_CHANNEL_OPEN_TIMEOUT_MS = 15000;
export const ROOM_WEBSOCKET_OPEN_TIMEOUT_MS = 10000;
/**
 * Longest local idle time between a pre-opened Room WebSocket becoming open and its first authentication frame.
 * The server closes unauthenticated sockets after a short window; past this budget a fresh socket is used instead.
 */
export const ROOM_WEBSOCKET_PREOPEN_MAX_IDLE_MS = 2000;
const ROOM_CHANNEL_STATE_POLL_MS = 50;
const ROOM_WEBSOCKET_UNRELIABLE_BACKLOG_BYTES = 262144;
function roomWebSocketCloseReason(code, reason) {
    if (code === 4001)
        return 'ROOM_WEBSOCKET_AUTH_INVALID';
    if (code === 4003)
        return 'ROOM_WEBSOCKET_AUTH_REJECTED';
    if (code === 4004)
        return 'ROOM_WEBSOCKET_ROOM_NOT_JOINABLE';
    return reason || `websocket_${code}`;
}
/** Uses the browser-native RTCPeerConnection to carry the single online Room data plane. */
export class WebRtcRoomTransport extends TypedEmitter {
    /** Create a Room transport that has not started signaling yet. */
    constructor(configuration, factory, gatheringTimeoutMs = ICE_GATHERING_TIMEOUT_MS, channelOpenTimeoutMs = ROOM_CHANNEL_OPEN_TIMEOUT_MS) {
        super();
        this.configuration = configuration;
        this.factory = factory;
        this.gatheringTimeoutMs = gatheringTimeoutMs;
        this.channelOpenTimeoutMs = channelOpenTimeoutMs;
        this.channels = new Map();
        this.closed = false;
    }
    /** Create the fixed DataChannels, gather ICE and exchange SDP through the Gateway. */
    async connect(signaling) {
        let peer;
        try {
            peer = this.factory(this.configuration);
        }
        catch {
            throw new OnlineError('WEBRTC_OFFER_FAILED', 'WebRTC is unavailable in the current runtime');
        }
        this.peer = peer;
        const candidates = [];
        const gatheringComplete = new Promise((resolve) => {
            // Some network stacks may not fire gathering complete for a long time; after the timeout, continue signaling with the candidates gathered so far.
            this.gatheringTimeout = setTimeout(resolve, this.gatheringTimeoutMs);
            peer.addEventListener('icecandidate', (event) => {
                if (!event.candidate) {
                    resolve();
                    return;
                }
                candidates.push({
                    media: event.candidate.sdpMid ?? '',
                    index: event.candidate.sdpMLineIndex ?? 0,
                    candidate: event.candidate.candidate,
                });
            });
        });
        let signalingStarted = false;
        let signalingCompleted = false;
        try {
            for (const [name, definition] of Object.entries(ROOM_CHANNELS)) {
                const channel = peer.createDataChannel(name, { negotiated: true, ...definition });
                channel.binaryType = 'arraybuffer';
                channel.addEventListener('message', (event) => this.handleMessage(name, event.data));
                this.channels.set(name, channel);
            }
            peer.addEventListener('connectionstatechange', () => {
                if (!this.closed && ['failed', 'closed'].includes(peer.connectionState)) {
                    this.emit('disconnected', { reason: `webrtc_${peer.connectionState}` });
                }
            });
            peer.addEventListener('iceconnectionstatechange', () => {
                // Older WebViews may lack connectionState; fall back to the ICE connection state to dispatch disconnects, which upper layers handle idempotently per Room.
                if (!this.closed && ['failed', 'closed'].includes(peer.iceConnectionState)) {
                    this.emit('disconnected', { reason: `webrtc_ice_${peer.iceConnectionState}` });
                }
            });
            const offer = await peer.createOffer();
            await peer.setLocalDescription(offer);
            if (peer.iceGatheringState !== 'complete')
                await gatheringComplete;
            clearTimeout(this.gatheringTimeout);
            const offerSdp = peer.localDescription?.sdp;
            if (!offerSdp)
                throw new OnlineError('WEBRTC_OFFER_FAILED', 'WebRTC offer was not generated');
            const hasCandidate = candidates.length > 0 || offerSdp.split(/\r?\n/).some((line) => line.startsWith('a=candidate:'));
            if (!hasCandidate) {
                throw new OnlineError('WEBRTC_OFFER_FAILED', 'ICE gathering timed out without a usable candidate');
            }
            signalingStarted = true;
            const answerSdp = await signaling(offerSdp, candidates);
            signalingCompleted = true;
            await peer.setRemoteDescription({ type: 'answer', sdp: answerSdp });
            await this.waitForChannels(this.channelOpenTimeoutMs);
        }
        catch (error) {
            clearTimeout(this.gatheringTimeout);
            if (error instanceof OnlineError)
                throw error;
            if (signalingStarted && !signalingCompleted) {
                throw new OnlineError('ROOM_SIGNALING_FAILED', 'Room signaling failed');
            }
            throw new OnlineError('WEBRTC_OFFER_FAILED', 'WebRTC negotiation failed in the current runtime');
        }
    }
    /** Send a binary Room frame on the given protocol channel. */
    send(channelName, type, payload, sequence) {
        const channel = this.channels.get(channelName);
        if (!channel || channel.readyState !== 'open') {
            throw new OnlineError('ROOM_CHANNEL_CLOSED', `Room channel is unavailable: ${channelName}`);
        }
        if (channelName === 'state_unreliable' && channel.bufferedAmount > 262144) {
            throw new OnlineError('ROOM_CHANNEL_BUSY', 'Unreliable state channel backlog is too large');
        }
        channel.send(encodeRoomFrame(type, sequence, payload).buffer);
    }
    /** Return a network diagnostics snapshot without addresses, credentials, SDP or ICE candidates. */
    async snapshot() {
        return {
            transport: 'webrtc',
            degraded: false,
            connectionState: this.peer?.connectionState ?? 'closed',
            channels: Object.fromEntries(Array.from(this.channels).map(([name, channel]) => [name, channel.readyState])),
        };
    }
    /** Deterministically release the PeerConnection and all DataChannels. */
    close(reason) {
        if (this.closed)
            return;
        this.closed = true;
        clearTimeout(this.gatheringTimeout);
        for (const channel of this.channels.values())
            channel.close();
        this.channels.clear();
        this.peer?.close();
        this.emit('disconnected', { reason });
    }
    /** Wait for all three negotiated DataChannels to open. */
    waitForChannels(timeoutMs) {
        // Cocos Creator's loose transpilation does not spread a MapIterator correctly; always convert to an array explicitly.
        const allOpen = () => this.channels.size === 3 && Array.from(this.channels.values()).every((channel) => channel.readyState === 'open');
        if (allOpen())
            return Promise.resolve();
        return new Promise((resolve, reject) => {
            const channels = Array.from(this.channels.values());
            let settled = false;
            const cleanup = () => {
                clearTimeout(timeout);
                clearInterval(poll);
                for (const channel of channels)
                    channel.removeEventListener('open', checkOpen);
            };
            const finish = (error) => {
                if (settled)
                    return;
                settled = true;
                cleanup();
                if (error)
                    reject(error);
                else
                    resolve();
            };
            const checkOpen = () => {
                if (allOpen())
                    finish();
            };
            // Some host WebViews update readyState but miss the final open event; events plus bounded polling together converge on the real state.
            for (const channel of channels)
                channel.addEventListener('open', checkOpen);
            const poll = setInterval(checkOpen, Math.min(ROOM_CHANNEL_STATE_POLL_MS, Math.max(1, timeoutMs)));
            const timeout = setTimeout(() => {
                if (allOpen())
                    finish();
                else
                    finish(new OnlineError('WEBRTC_CHANNEL_TIMEOUT', 'Timed out waiting for Room DataChannels'));
            }, timeoutMs);
            checkOpen();
        });
    }
    /** Verify that the actual channel matches the envelope declaration before surfacing the message. */
    handleMessage(channel, data) {
        try {
            if (!(data instanceof ArrayBuffer))
                throw new TypeError('binary frame required');
            const frame = decodeRoomFrame(data);
            this.emit('message', { channel, type: frame.type, payload: frame.payload, seq: frame.sequence });
        }
        catch {
            // Full gameplay payloads must not be logged; the upper layer presents them uniformly through the protocol error event.
            this.emit('message', { channel: 'control_reliable', type: '__cysj_invalid_envelope', payload: new Uint8Array(), seq: 0 });
        }
    }
}
/** Standalone Room WebSocket data plane; the Main Gateway control WebSocket does not carry gameplay frames. */
export class WebSocketRoomTransport extends TypedEmitter {
    /**
     * Store the short-lived connection material issued by the server; callers must not assemble these fields from URLs or local configuration.
     * `degraded` is false only when the server configured the Room WebSocket as the primary transport; `preopened` is a socket
     * already opened to the same server-issued endpoint, which only needs the authentication frame.
     */
    constructor(credential, factory, openTimeoutMs = ROOM_WEBSOCKET_OPEN_TIMEOUT_MS, options = {}) {
        super();
        this.credential = credential;
        this.factory = factory;
        this.openTimeoutMs = openTimeoutMs;
        this.closed = false;
        this.pendingState = undefined;
        this.pendingStateTimer = undefined;
        this.degraded = options.degraded ?? true;
        this.preopened = options.preopened;
    }
    /** Establish a standalone WSS and complete Room authentication in the first frame; room_joined is still confirmed by the unified Room protocol. */
    connect() {
        if (this.closed)
            return Promise.reject(new OnlineError('ROOM_WEBSOCKET_CLOSED', 'Room WebSocket is closed'));
        const preopened = this.preopened;
        this.preopened = undefined;
        const socket = preopened ?? this.factory(this.credential.endpoint);
        this.socket = socket;
        socket.binaryType = 'arraybuffer';
        socket.addEventListener('message', (event) => this.handleMessage(event.data));
        socket.addEventListener('close', (event) => {
            if (!this.closed)
                this.emit('disconnected', { reason: roomWebSocketCloseReason(event.code, event.reason) });
        });
        return new Promise((resolve, reject) => {
            let settled = false;
            const finish = (error) => {
                if (settled)
                    return;
                settled = true;
                clearTimeout(timeout);
                socket.removeEventListener('open', onOpen);
                socket.removeEventListener('error', onError);
                if (error)
                    reject(error);
                else
                    resolve();
            };
            const onOpen = () => {
                try {
                    socket.send(JSON.stringify({
                        type: 'room_connect',
                        room_id: this.credential.roomId,
                        token: this.credential.token,
                        transport_epoch: this.credential.transportEpoch,
                        ...(this.credential.resume === true ? { resume: true } : {}),
                    }));
                    finish();
                }
                catch {
                    finish(new OnlineError('ROOM_WEBSOCKET_AUTH_FAILED', 'Failed to send Room WebSocket authentication'));
                }
            };
            const onError = () => finish(new OnlineError('ROOM_WEBSOCKET_CONNECT_FAILED', 'Failed to connect Room WebSocket'));
            const timeout = setTimeout(() => finish(new OnlineError('ROOM_WEBSOCKET_CONNECT_TIMEOUT', 'Timed out connecting Room WebSocket')), this.openTimeoutMs);
            socket.addEventListener('open', onOpen);
            socket.addEventListener('error', onError);
            // A pre-opened socket that is already open only needs the authentication frame; this removes the TCP/TLS/upgrade wait.
            if (socket.readyState === 1)
                onOpen();
        });
    }
    /** Wrap the original CYR1 frame with one stable channel byte; reliability semantics are still provided by CYR1 and the Room Runtime. */
    send(channelName, type, payload, sequence) {
        const socket = this.socket;
        if (!socket || socket.readyState !== 1) {
            throw new OnlineError('ROOM_WEBSOCKET_CLOSED', 'Room WebSocket is unavailable');
        }
        const frame = encodeRoomFrame(type, sequence, payload);
        const message = new Uint8Array(frame.byteLength + 1);
        message[0] = ROOM_CHANNELS[channelName].id;
        message.set(frame, 1);
        if (channelName === 'state_unreliable' && socket.bufferedAmount > ROOM_WEBSOCKET_UNRELIABLE_BACKLOG_BYTES) {
            // WSS is ordered/reliable; retain only the newest state snapshot and drop stale queued state.
            this.pendingState = message;
            this.scheduleStateFlush();
            return;
        }
        socket.send(message);
    }
    /** Return Room WebSocket diagnostics without the WSS address, token or epoch. */
    async snapshot() {
        const connectionState = websocketState(this.socket?.readyState);
        const channelState = connectionState === 'connected' ? 'open' : connectionState;
        return {
            // The legacy value is kept for compatibility; `degraded` tells a configured primary WebSocket apart from the WebRTC fallback.
            transport: 'websocket_degraded',
            degraded: this.degraded,
            connectionState,
            channels: {
                control_reliable: channelState,
                game_reliable: channelState,
                state_unreliable: connectionState === 'connected' ? 'degraded_reliable' : channelState,
            },
        };
    }
    /** Deterministically release the standalone Room WebSocket. */
    close(reason) {
        if (this.closed)
            return;
        this.closed = true;
        clearTimeout(this.pendingStateTimer);
        this.pendingState = undefined;
        this.socket?.close(1000, reason.slice(0, 123));
        this.emit('disconnected', { reason });
    }
    scheduleStateFlush() {
        if (this.pendingStateTimer || this.closed)
            return;
        this.pendingStateTimer = setTimeout(() => {
            this.pendingStateTimer = undefined;
            const socket = this.socket;
            const pending = this.pendingState;
            if (!socket || !pending || this.closed)
                return;
            if (socket.readyState === 1 && socket.bufferedAmount <= ROOM_WEBSOCKET_UNRELIABLE_BACKLOG_BYTES) {
                this.pendingState = undefined;
                socket.send(pending.buffer);
            }
            else if (socket.readyState === 1) {
                this.scheduleStateFlush();
            }
        }, 10);
    }
    /** Verify the outer channel byte, then reuse CYR1 decoding; text gameplay payloads are not accepted. */
    handleMessage(data) {
        try {
            if (!(data instanceof ArrayBuffer))
                throw new TypeError('binary frame required');
            const bytes = new Uint8Array(data);
            const channel = channelFromTransportId(bytes[0]);
            if (!channel || bytes.byteLength < 2)
                throw new TypeError('invalid channel');
            const frame = decodeRoomFrame(bytes.slice(1));
            this.emit('message', { channel, type: frame.type, payload: frame.payload, seq: frame.sequence });
        }
        catch {
            this.emit('message', { channel: 'control_reliable', type: '__cysj_invalid_envelope', payload: new Uint8Array(), seq: 0 });
        }
    }
}
/**
 * Opens a Room WebSocket to an endpoint the server already issued while a fresh credential is still being requested.
 * It never sends authentication; the socket is handed over only when the new credential names the same endpoint and the
 * socket is still connecting or freshly open, otherwise it is closed and the normal connect path opens a new socket.
 */
export class RoomWebSocketPreconnect {
    constructor(endpoint, factory, maxIdleMs = ROOM_WEBSOCKET_PREOPEN_MAX_IDLE_MS) {
        this.endpoint = endpoint;
        this.maxIdleMs = maxIdleMs;
        this.failed = false;
        this.onOpen = () => { this.openedAt = performance.now(); };
        this.onFailure = () => { this.failed = true; };
        try {
            const socket = factory(endpoint);
            socket.binaryType = 'arraybuffer';
            socket.addEventListener('open', this.onOpen);
            socket.addEventListener('error', this.onFailure);
            socket.addEventListener('close', this.onFailure);
            this.socket = socket;
        }
        catch {
            this.failed = true;
        }
    }
    /** Hand over the socket for the given endpoint when it is still usable; any other outcome releases it. */
    take(endpoint) {
        const socket = this.socket;
        this.socket = undefined;
        if (!socket)
            return undefined;
        socket.removeEventListener('open', this.onOpen);
        socket.removeEventListener('error', this.onFailure);
        socket.removeEventListener('close', this.onFailure);
        const fresh = socket.readyState === 0
            || (socket.readyState === 1 && this.openedAt !== undefined && performance.now() - this.openedAt <= this.maxIdleMs);
        if (!this.failed && endpoint === this.endpoint && fresh)
            return socket;
        closeQuietly(socket, 'preconnect_unused');
        return undefined;
    }
    /** Release an unused socket; safe to call more than once. */
    close() {
        const socket = this.socket;
        this.socket = undefined;
        if (socket)
            closeQuietly(socket, 'preconnect_unused');
    }
}
function closeQuietly(socket, reason) {
    try {
        if (socket.readyState === 0 || socket.readyState === 1)
            socket.close(1000, reason);
    }
    catch { /* Closing an unused socket is best effort. */ }
}
/** The local transport explicitly reuses the Room Mock loopback WebSocket; online credentials never enter this implementation. */
export class LocalRoomTransport extends TypedEmitter {
    /** Inject the local message send function managed by the Socket. */
    constructor(sendEvent, roomId) {
        super();
        this.sendEvent = sendEvent;
        this.roomId = roomId;
        this.closed = false;
    }
    /** The local transport does not perform WebRTC signaling. */
    async connect() { }
    /** Send gameplay messages through an explicit local Room envelope. */
    send(channel, type, payload, sequence) {
        if (this.closed)
            throw new OnlineError('LOCAL_ROOM_CLOSED', 'Local Room is closed');
        this.sendEvent('local_room_data', {
            match_id: this.roomId,
            channel,
            frame_base64: bytesToBase64(encodeRoomFrame(type, sequence, payload)),
        });
    }
    /** Inject gameplay envelopes returned by the local Mock. */
    receive(channel, frameBase64) {
        if (this.closed)
            return;
        const frame = decodeRoomFrame(base64ToBytes(frameBase64));
        this.emit('message', { channel, type: frame.type, payload: frame.payload, seq: frame.sequence });
    }
    /** Return diagnostics explicitly marked as the language Mock loopback WebSocket. */
    async snapshot() {
        return {
            transport: 'local_mock_websocket',
            roomRuntime: 'language_mock',
            degraded: false,
            connectionState: this.closed ? 'closed' : 'connected',
            channels: {},
        };
    }
    /** Notify the local Mock to leave the Room and release the transport. */
    close(reason) {
        if (this.closed)
            return;
        this.closed = true;
        if (reason !== 'server_close')
            this.sendEvent('local_room_leave', { match_id: this.roomId });
        this.emit('disconnected', { reason });
    }
}
export function bytesToBase64(bytes) {
    let value = '';
    for (const byte of bytes)
        value += String.fromCharCode(byte);
    return btoa(value);
}
function base64ToBytes(value) {
    return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}
function channelFromTransportId(value) {
    return Object.entries(ROOM_CHANNELS)
        .find(([, definition]) => definition.id === value)?.[0];
}
function websocketState(value) {
    if (value === 0)
        return 'connecting';
    if (value === 1)
        return 'connected';
    if (value === 2)
        return 'closing';
    return 'closed';
}
