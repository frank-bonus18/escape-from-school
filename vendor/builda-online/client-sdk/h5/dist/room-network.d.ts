import type { RoomNetworkStatus } from './types.js';
/** Bounded, monotonic-clock statistics for the current authenticated Room connection. */
export declare class RoomNetworkMonitor {
    private readonly now;
    private readonly rooms;
    private sequence;
    constructor(now?: () => number);
    start(roomId: string, identity: object, local?: boolean, region?: unknown, clusterId?: unknown): void;
    suspend(roomId: string): void;
    remove(roomId: string): RoomNetworkStatus;
    roomIds(): string[];
    clear(): void;
    get(roomId: string): RoomNetworkStatus;
    tick(roomId: string, send: (nonce: string) => void): void;
    pong(roomId: string, identity: object, nonce: string): boolean;
    publication(roomId: string): RoomNetworkStatus | undefined;
}
