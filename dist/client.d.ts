import type { AgentVersion, PingResult, ZenPrintEventHandler, ZenPrintOptions, PrinterInfo, PrintRawOptions, PrintRawResult } from "./types.js";
export declare class ZenPrint {
    private readonly url;
    private readonly certificateFingerprint;
    private readonly privateKeyPem;
    private readonly reconnect;
    private readonly requestTimeoutMs;
    private readonly reconnectDelayMs;
    private socket;
    private connectPromise;
    private reconnectTimer;
    private intentionalClose;
    private readonly listeners;
    private readonly pending;
    constructor(options: ZenPrintOptions);
    onEvent(handler: ZenPrintEventHandler): () => void;
    get connected(): boolean;
    connect(): Promise<void>;
    disconnect(): void;
    ping(): Promise<PingResult>;
    version(): Promise<AgentVersion>;
    listPrinters(): Promise<PrinterInfo[]>;
    defaultPrinter(): Promise<string | null>;
    printRaw(options: PrintRawOptions): Promise<PrintRawResult>;
    private request;
    private sendEnvelope;
    private openSocket;
    private handleMessage;
    private scheduleReconnect;
    private clearReconnectTimer;
    private rejectAllPending;
    private emit;
}
//# sourceMappingURL=client.d.ts.map