export interface ZenPrintOptions {
    /** Insecure WebSocket URL. Defaults to ws://127.0.0.1:8181 */
    url?: string;
    /** Certificate fingerprint from Zen Print (sha256:...) */
    certificateFingerprint: string;
    /** PKCS#8 private key PEM for client-side signing */
    privateKeyPem: string;
    /** Reconnect automatically after disconnect. Default true */
    reconnect?: boolean;
    /** Per-request timeout in milliseconds. Default 30000 */
    requestTimeoutMs?: number;
    /** Delay before reconnect attempts in milliseconds. Default 1000 */
    reconnectDelayMs?: number;
}
export interface RequestMeta {
    certFingerprint: string;
    timestamp: number;
    nonce: string;
}
export interface RequestEnvelope {
    id: string;
    method: string;
    params: Record<string, unknown>;
    meta?: RequestMeta;
    signature?: string;
}
export interface ErrorBody {
    code: string;
    message: string;
}
export interface ResponseEnvelope<T = unknown> {
    id: string;
    ok: boolean;
    result?: T;
    error?: ErrorBody;
}
export interface PrinterInfo {
    name: string;
    isDefault: boolean;
    status: string;
}
export interface AgentVersion {
    name: string;
    version: string;
    platform: string;
    protocol: number;
}
export interface PingResult {
    pong: boolean;
    timestamp: string;
}
export interface PrintRawOptions {
    printer: string;
    data: Uint8Array | string;
    encoding?: "base64" | "utf8";
}
export interface PrintRawResult {
    jobId: string;
    printer: string;
    bytes: number;
}
export type ZenPrintEvent = {
    type: "connecting";
    url: string;
} | {
    type: "connected";
    url: string;
} | {
    type: "disconnected";
    code?: number;
    reason?: string;
} | {
    type: "error";
    error: Error;
};
export type ZenPrintEventHandler = (event: ZenPrintEvent) => void;
//# sourceMappingURL=types.d.ts.map