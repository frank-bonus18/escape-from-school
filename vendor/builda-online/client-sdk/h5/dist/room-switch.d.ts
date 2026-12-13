import type { NetworkDiagnostic } from './diagnostics.js';
/** Platform-driven room changes. Game callbacks only observe the protocol. */
export interface SwitchSnapshot {
    switch_id: string;
    phase: string;
    source_room_id: string;
    target_room_id?: string;
    target_generation?: number;
    expected_presence_epoch?: number;
    current_room_id?: string | null;
    error_code?: string;
}
export interface RoomSwitchEvent<T = unknown> {
    switchId: string;
    sourceRoomId: string;
    targetRoomId?: string | undefined;
    currentRoomId?: string | undefined;
    errorCode?: string | undefined;
    committed?: boolean | undefined;
    room?: T | undefined;
}
export interface SwitchDriverHost<T> {
    query(switchId: string): Promise<SwitchSnapshot>;
    prepare(snapshot: SwitchSnapshot): Promise<T>;
    isReady?(snapshot: SwitchSnapshot, room: T): boolean;
    discardTarget(roomId: string): void;
    retireSource(roomId: string): void;
    holdSource(roomId: string, hold: boolean): void;
    notify(kind: 'started' | 'completed' | 'failed', event: RoomSwitchEvent<T>): void;
    diagnostic?(event: Omit<NetworkDiagnostic, 'sequence' | 'elapsedMs' | 'occurredAtMs'>): void;
}
/** H5 and Cocos share bounded automation and query authority before recovering a room. */
export declare class RoomSwitchDriver<T> {
    private readonly host;
    private readonly delay;
    private readonly attempts;
    private readonly operations;
    private readonly finished;
    private generation;
    constructor(host: SwitchDriverHost<T>, delay?: (ms: number) => Promise<void>, attempts?: number);
    dispose(): void;
    /** 已确认终结的操作不能被迟到推送重新挂到来源房间。 */
    hasFinished(switchId: string): boolean;
    offer(switchId: string, origin?: 'notice' | 'restore' | 'recovery'): Promise<void>;
    private notice;
    private trace;
    private run;
}
