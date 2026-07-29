import { encodePrintData, requiresAuth, signRequest } from "./crypto.js";
import { ZenPrintConnectionError, ZenPrintError, ZenPrintTimeoutError, } from "./errors.js";
export class ZenPrint {
    constructor(options) {
        this.socket = null;
        this.connectPromise = null;
        this.reconnectTimer = null;
        this.intentionalClose = false;
        this.listeners = new Set();
        this.pending = new Map();
        this.url = options.url ?? "ws://127.0.0.1:8181";
        this.certificateFingerprint = options.certificateFingerprint;
        this.privateKeyPem = options.privateKeyPem;
        this.reconnect = options.reconnect ?? true;
        this.requestTimeoutMs = options.requestTimeoutMs ?? 30000;
        this.reconnectDelayMs = options.reconnectDelayMs ?? 1000;
    }
    onEvent(handler) {
        this.listeners.add(handler);
        return () => {
            this.listeners.delete(handler);
        };
    }
    get connected() {
        return this.socket?.readyState === WebSocket.OPEN;
    }
    async connect() {
        if (this.connected) {
            return;
        }
        if (this.connectPromise) {
            return this.connectPromise;
        }
        this.intentionalClose = false;
        this.connectPromise = this.openSocket().finally(() => {
            this.connectPromise = null;
        });
        return this.connectPromise;
    }
    disconnect() {
        this.intentionalClose = true;
        this.clearReconnectTimer();
        this.rejectAllPending(new ZenPrintConnectionError("Disconnected"));
        this.socket?.close();
        this.socket = null;
    }
    async ping() {
        return this.request("agent.ping");
    }
    async version() {
        return this.request("agent.version");
    }
    async listPrinters() {
        const result = await this.request("printers.list");
        if (!result || !Array.isArray(result.printers)) {
            throw new ZenPrintError("INVALID_RESPONSE", "Agent returned an invalid printers.list response");
        }
        return result.printers;
    }
    async defaultPrinter() {
        const result = await this.request("printers.default");
        return result.printer;
    }
    async printRaw(options) {
        const encoded = encodePrintData(options.data, options.encoding);
        return this.request("print.raw", {
            printer: options.printer,
            data: encoded.data,
            encoding: encoded.encoding,
        });
    }
    async request(method, params = {}) {
        await this.connect();
        const id = crypto.randomUUID();
        const envelope = {
            id,
            method,
            params,
        };
        if (requiresAuth(method)) {
            const signed = await signRequest(method, params, this.certificateFingerprint, this.privateKeyPem);
            envelope.meta = signed.meta;
            envelope.signature = signed.signature;
        }
        const response = await this.sendEnvelope(envelope);
        return response;
    }
    sendEnvelope(envelope) {
        if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
            return Promise.reject(new ZenPrintConnectionError("WebSocket is not connected"));
        }
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(envelope.id);
                reject(new ZenPrintTimeoutError(`Request timed out after ${this.requestTimeoutMs}ms`));
            }, this.requestTimeoutMs);
            this.pending.set(envelope.id, {
                resolve: (value) => resolve(value),
                reject,
                timer,
            });
            this.socket.send(JSON.stringify(envelope));
        });
    }
    openSocket() {
        return new Promise((resolve, reject) => {
            this.emit({ type: "connecting", url: this.url });
            const socket = new WebSocket(this.url);
            this.socket = socket;
            socket.addEventListener("open", () => {
                this.emit({ type: "connected", url: this.url });
                resolve();
            });
            socket.addEventListener("message", (event) => {
                this.handleMessage(String(event.data));
            });
            socket.addEventListener("close", (event) => {
                this.emit({
                    type: "disconnected",
                    code: event.code,
                    reason: event.reason,
                });
                this.socket = null;
                this.rejectAllPending(new ZenPrintConnectionError("WebSocket connection closed"));
                if (!this.intentionalClose && this.reconnect) {
                    this.scheduleReconnect();
                }
            });
            socket.addEventListener("error", () => {
                const error = new ZenPrintConnectionError("Failed to connect to Zen Print");
                this.emit({ type: "error", error });
                reject(error);
            });
        });
    }
    handleMessage(raw) {
        let envelope;
        try {
            envelope = JSON.parse(raw);
        }
        catch {
            return;
        }
        const pending = this.pending.get(envelope.id);
        if (!pending) {
            return;
        }
        clearTimeout(pending.timer);
        this.pending.delete(envelope.id);
        if (envelope.ok) {
            pending.resolve(envelope.result);
            return;
        }
        const code = envelope.error?.code ?? "UNKNOWN_ERROR";
        const message = envelope.error?.message ?? "Unknown Zen Print error";
        pending.reject(new ZenPrintError(code, message));
    }
    scheduleReconnect() {
        this.clearReconnectTimer();
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            void this.connect().catch((error) => {
                this.emit({
                    type: "error",
                    error: error instanceof Error
                        ? error
                        : new ZenPrintConnectionError(String(error)),
                });
                if (!this.intentionalClose && this.reconnect) {
                    this.scheduleReconnect();
                }
            });
        }, this.reconnectDelayMs);
    }
    clearReconnectTimer() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
    }
    rejectAllPending(error) {
        for (const [id, pending] of this.pending.entries()) {
            clearTimeout(pending.timer);
            pending.reject(error);
            this.pending.delete(id);
        }
    }
    emit(event) {
        for (const listener of this.listeners) {
            listener(event);
        }
    }
}
//# sourceMappingURL=client.js.map