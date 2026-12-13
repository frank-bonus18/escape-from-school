/** Builda Online client wire protocol major version. */
export const CLIENT_PROTOCOL_VERSION = 1;
/**
 * Legacy numeric wire code for transient upstream errors.
 * @deprecated Compare against UPSTREAM_UNAVAILABLE_CODE or specific string error codes instead.
 */
export const CONTROL_UPSTREAM_ERROR = 2002;
/**
 * Legacy numeric wire code for client/server version incompatibility.
 * @deprecated Compare against CLIENT_SERVER_VERSION_UNSUPPORTED_CODE instead.
 */
export const CLIENT_SERVER_VERSION_UNSUPPORTED_ERROR = 2003;
/** Stable string error code when an upstream service is temporarily unavailable. */
export const UPSTREAM_UNAVAILABLE_CODE = 'UPSTREAM_UNAVAILABLE';
/** Stable string error code when the current client Bundle has no activated compatible server Release. */
export const CLIENT_SERVER_VERSION_UNSUPPORTED_CODE = 'CLIENT_SERVER_VERSION_UNSUPPORTED';
/** Stable string error code when Room automatic reconnect exhausts its offline grace budget. */
export const ROOM_RECONNECT_TIMEOUT_CODE = 'ROOM_RECONNECT_TIMEOUT';
/** Stable error code when the Room game data plane hits a per-user or per-Room bandwidth limit. */
export const ROOM_BANDWIDTH_LIMIT_EXCEEDED = 'ROOM_BANDWIDTH_LIMIT_EXCEEDED';
/** Normalize server wire error codes so numeric-only 2003/2002 payloads resolve to stable string codes. */
export function normalizeControlErrorCode(rawErrorCode, rawCode) {
    const numeric = typeof rawCode === 'number' && Number.isFinite(rawCode)
        ? Math.trunc(rawCode)
        : (typeof rawCode === 'string' && /^\d+$/.test(rawCode.trim()) ? Number.parseInt(rawCode.trim(), 10) : undefined);
    const stringCode = typeof rawErrorCode === 'string'
        ? rawErrorCode.trim()
        : (typeof rawErrorCode === 'number' && Number.isFinite(rawErrorCode) ? String(Math.trunc(rawErrorCode)) : '');
    if (stringCode) {
        if (stringCode === String(CLIENT_SERVER_VERSION_UNSUPPORTED_ERROR)) {
            return { code: CLIENT_SERVER_VERSION_UNSUPPORTED_CODE, ...(numeric !== undefined ? { wireCode: numeric } : { wireCode: CLIENT_SERVER_VERSION_UNSUPPORTED_ERROR }) };
        }
        if (stringCode === String(CONTROL_UPSTREAM_ERROR)) {
            return { code: UPSTREAM_UNAVAILABLE_CODE, ...(numeric !== undefined ? { wireCode: numeric } : { wireCode: CONTROL_UPSTREAM_ERROR }) };
        }
        if (stringCode === '2001') {
            return { code: 'AUTH_REQUIRED', ...(numeric !== undefined ? { wireCode: numeric } : { wireCode: 2001 }) };
        }
        if (stringCode === '1002') {
            return { code: 'INVALID_MESSAGE', ...(numeric !== undefined ? { wireCode: numeric } : { wireCode: 1002 }) };
        }
        return { code: stringCode, ...(numeric !== undefined ? { wireCode: numeric } : {}) };
    }
    if (numeric === CLIENT_SERVER_VERSION_UNSUPPORTED_ERROR) {
        return { code: CLIENT_SERVER_VERSION_UNSUPPORTED_CODE, wireCode: numeric };
    }
    if (numeric === CONTROL_UPSTREAM_ERROR) {
        return { code: UPSTREAM_UNAVAILABLE_CODE, wireCode: numeric };
    }
    if (numeric === 2001) {
        return { code: 'AUTH_REQUIRED', wireCode: numeric };
    }
    if (numeric === 1002) {
        return { code: 'INVALID_MESSAGE', wireCode: numeric };
    }
    const fallback = rawCode !== undefined && rawCode !== null && String(rawCode).trim() !== ''
        ? String(rawCode).trim()
        : 'CONTROL_ERROR';
    return { code: fallback, ...(numeric !== undefined ? { wireCode: numeric } : {}) };
}
/** Redact URLs, tokens, credentials, headers, SDP/ICE material, and signed parameters before storing or exporting diagnostics. */
export function sanitizeDiagnosticText(input, maxChars = 512) {
    if (!input)
        return '';
    let text = String(input);
    // Strip raw multi-line or leading single-line WebRTC SDP / ICE lines before collapsing whitespace.
    text = text.replace(/(?:^|[\r\n])[ \t]*(?:v=0(?:[ \t][^\r\n]*)?|o=[^\r\n]*|s=[^\r\n]*|c=[^\r\n]*|t=[^\r\n]*|m=[^\r\n]*|a=(?:ice-ufrag|ice-pwd|fingerprint|candidate|crypto|setup|mid|msid|ssrc|rtpmap|fmtp|extmap|group)[^\r\n]*)/gim, ' [redacted-sdp]');
    // Redact JSON secrets (plain, escaped, and single-quoted) and line-scoped auth/cookie/api-key headers before collapsing newlines.
    text = text.replace(/\\"(authorization|cookie|set-cookie|x-api-key|x-amz-[a-z0-9-]+|ossaccesskeyid|signature|sdp|candidate|ice[_-]?pwd|ice[_-]?ufrag|[a-z0-9_-]*(?:token|secret|password|passwd|credentials?|api[_-]?key))\\"\s*:\s*\\"(?:[^"\\]|\\[^"])*\\"/gi, '\\"$1\\":\\"[redacted]\\"');
    text = text.replace(/"(authorization|cookie|set-cookie|x-api-key|x-amz-[a-z0-9-]+|ossaccesskeyid|signature|sdp|candidate|ice[_-]?pwd|ice[_-]?ufrag|[a-z0-9_-]*(?:token|secret|password|passwd|credentials?|api[_-]?key))"\s*:\s*"(?:[^"\\]|\\.)*"/gi, '"$1":"[redacted]"');
    text = text.replace(/'(authorization|cookie|set-cookie|x-api-key|x-amz-[a-z0-9-]+|ossaccesskeyid|signature|sdp|candidate|ice[_-]?pwd|ice[_-]?ufrag|[a-z0-9_-]*(?:token|secret|password|passwd|credentials?|api[_-]?key))'\s*:\s*'(?:[^'\\]|\\.)*'/gi, "'$1':'[redacted]'");
    text = text.replace(/\bBearer\s+[^\s"',;}\r\n]+/gi, 'Bearer [redacted]');
    text = text.replace(/\bAuthorization[ \t]*[:=][ \t]*[^\r\n}]+/gi, 'Authorization: [redacted]');
    text = text.replace(/\b(Set-Cookie|Cookie)[ \t]*[:=][ \t]*[^\r\n}]+/gi, '$1: [redacted]');
    text = text.replace(/\b(X-Api-Key)[ \t]*[:=][ \t]*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"',;}\r\n]+)/gi, '$1: [redacted]');
    text = text.replace(/[\r\n\t]+/g, ' ');
    // Strip bare JWTs, collapsed / inline / URL-encoded SDP blocks, and ICE candidates.
    text = text.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[redacted-jwt]');
    text = text.replace(/\bv=0\s+o=[^"'\r\n]+/gi, '[redacted-sdp]');
    text = text.replace(/\ba=(?:ice-ufrag|ice-pwd|fingerprint|crypto):[^\s"',;}\r\n]+/gi, '[redacted-sdp]');
    text = text.replace(/\b(?:a=)?candidate:[^"',;}\r\n]+/gi, '[redacted-sdp]');
    text = text.replace(/(?:a%3D)?(?:ice-ufrag|ice-pwd|fingerprint|crypto|candidate)%3A[^&\s"',;}\r\n]+/gi, '[redacted-sdp]');
    text = text.replace(/v%3D0(?:%0D|%0A|%20|\+)+o%3D[^&\s"',;}\r\n]+/gi, '[redacted-sdp]');
    // Strip full URLs (including userinfo, host, path, query, and TURN/STUN URIs).
    text = text.replace(/\b(?:https?|wss?):\/\/[^\s"'<>)\]}]+/gi, '[redacted-url]');
    text = text.replace(/\b(?:turns?|stuns?):[^\s"'<>)\]}]+/gi, '[redacted-url]');
    // Strip query and fragment from relative path-like references.
    text = text.replace(/(\/[^\s?#"'<>]+)[?#][^\s"'<>]*/g, '$1');
    text = text.replace(/([?&])([^=&\s"'<>]+)=([^&\s#"'<>]+)/g, '$1$2=[redacted]');
    // Redact quoted and unquoted key=value / key:value secret and OSS/S3 signature parameters.
    text = text.replace(/\b(x-api-key|OSSAccessKeyId|X-Amz-[A-Za-z0-9-]+|Expires|signature|ice[_-]?pwd|ice[_-]?ufrag|[A-Za-z0-9_-]*(?:token|secret|password|passwd|credentials?|api[_-]?key))\s*[:=]\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/gi, '$1=[redacted]');
    text = text.replace(/\b(x-api-key|OSSAccessKeyId|X-Amz-[A-Za-z0-9-]+|Expires|signature|ice[_-]?pwd|ice[_-]?ufrag|[A-Za-z0-9_-]*(?:token|secret|password|passwd|credentials?|api[_-]?key))\s*[:=]\s*[^\s&;,"'}\r\n]+/gi, '$1=[redacted]');
    text = text.replace(/\s{2,}/g, ' ').trim();
    if (text.length <= maxChars)
        return text;
    return Array.from(text).slice(0, maxChars).join('');
}
/** Stable definitions of the three Room DataChannels; keep the Godot and Unity SDKs in sync when changing them. */
export const ROOM_CHANNELS = {
    control_reliable: { id: 1, ordered: true },
    game_reliable: { id: 2, ordered: true },
    state_unreliable: { id: 3, ordered: false, maxRetransmits: 0 },
};
/** Control message types currently exposed by the Gateway. */
export const CONTROL_MESSAGES = {
    auth: 'auth',
    matchJoinRoom: 'match_join_room_v2',
    matchJoinPool: 'match_join_pool_v2',
    matchJoinFactionPool: 'match_join_pool_v3',
    matchJoinFactionRankPool: 'match_join_rank_pool_v3',
    matchJoinRankPool: 'match_join_rank_pool_v2',
    networkClustersGet: 'network_clusters_get',
    networkQualityReport: 'network_quality_report_v1',
    roomSwitchState: 'room_switch_state',
    roomSwitchCurrent: 'room_switch_current',
    matchTicketGet: 'match_ticket_get',
    matchTicketHeartbeat: 'match_ticket_heartbeat',
    matchTicketCancel: 'match_ticket_cancel',
    matchTicketUpdated: 'match_ticket_updated',
    partyCreate: 'party_create',
    partyCurrent: 'party_current',
    partyGet: 'party_get',
    partyJoin: 'party_join',
    partyInvite: 'party_invite',
    partyInviteList: 'party_invite_list',
    partyInviteReject: 'party_invite_reject',
    partyInviteRevoke: 'party_invite_revoke',
    partyInvitesUpdated: 'party_invites_updated',
    partyLeave: 'party_leave',
    partyTransferLeader: 'party_transfer_leader',
    partyHeartbeat: 'party_heartbeat',
    partySetState: 'party_set_state',
    partyUpdated: 'party_updated',
    roomGet: 'room_get',
    roomList: 'room_list_v2',
    roomPrivateCreate: 'room_private_create',
    roomCredential: 'room_credential',
    roomLeave: 'room_leave',
    roomConnect: 'room_connect',
    localRoomJoin: 'local_room_join',
    localRoomData: 'local_room_data',
    localRoomLeave: 'local_room_leave',
    localRoomMessage: 'local_room_message',
    error: 'error',
    ping: 'ping',
    pong: 'pong',
};
export const TRANSPORT_PING = '__cysj_transport_ping';
export const TRANSPORT_PONG = '__cysj_transport_pong';
export const TRANSPORT_LEAVE = '__cysj_room_leave';
export const TRANSPORT_LEFT = '__cysj_room_left';
export const MATCH_CONNECTION_PENDING = 'match_connection_pending';
