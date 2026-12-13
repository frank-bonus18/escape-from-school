/** Network probes run after authentication and never delay Match Admission. */
export interface NetworkQuality {
    probe_version: number;
    directory_revision?: string;
    measured_at_millis: number;
    clusters: Array<{
        cluster_id: string;
        rtt_millis: number;
    }>;
}
export declare class NetworkQualityCache {
    private readonly gameId;
    private sample;
    private timer;
    private refreshing;
    private generation;
    private pendingRefresh;
    private active;
    private restart;
    private controllers;
    private readonly cacheKey;
    constructor(gameId: string);
    snapshot(): NetworkQuality;
    start(list: () => Promise<{
        directory_revision?: string;
        clusters?: Array<{
            cluster_id: string;
            probe_url: string;
        }>;
    }>, report: (quality: NetworkQuality) => Promise<unknown>): void;
    private onOnline;
    private connection;
    stop(): void;
    private valid;
    private refresh;
}
