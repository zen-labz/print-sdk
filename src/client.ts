import { encodePrintData, requiresAuth, signRequest } from "./crypto.js";
import {
  ZenPrintConnectionError,
  ZenPrintError,
  ZenPrintTimeoutError,
} from "./errors.js";
import type {
  AgentVersion,
  PingResult,
  ZenPrintEvent,
  ZenPrintEventHandler,
  ZenPrintOptions,
  PrinterInfo,
  PrintRawOptions,
  PrintRawResult,
  RequestEnvelope,
  ResponseEnvelope,
} from "./types.js";

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export class ZenPrint {
  private readonly url: string;
  private readonly certificateFingerprint: string;
  private readonly privateKeyPem: string;
  private readonly reconnect: boolean;
  private readonly requestTimeoutMs: number;
  private readonly reconnectDelayMs: number;

  private socket: WebSocket | null = null;
  private connectPromise: Promise<void> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionalClose = false;
  private readonly listeners = new Set<ZenPrintEventHandler>();
  private readonly pending = new Map<string, PendingRequest>();

  constructor(options: ZenPrintOptions) {
    this.url = options.url ?? "ws://127.0.0.1:8181";
    this.certificateFingerprint = options.certificateFingerprint;
    this.privateKeyPem = options.privateKeyPem;
    this.reconnect = options.reconnect ?? true;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000;
    this.reconnectDelayMs = options.reconnectDelayMs ?? 1_000;
  }

  onEvent(handler: ZenPrintEventHandler): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  get connected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  async connect(): Promise<void> {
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

  disconnect(): void {
    this.intentionalClose = true;
    this.clearReconnectTimer();
    this.rejectAllPending(new ZenPrintConnectionError("Disconnected"));
    this.socket?.close();
    this.socket = null;
  }

  async ping(): Promise<PingResult> {
    return this.request<PingResult>("agent.ping");
  }

  async version(): Promise<AgentVersion> {
    return this.request<AgentVersion>("agent.version");
  }

  async listPrinters(): Promise<PrinterInfo[]> {
    const result = await this.request<{ printers?: PrinterInfo[] }>(
      "printers.list",
    );
    if (!result || !Array.isArray(result.printers)) {
      throw new ZenPrintError(
        "INVALID_RESPONSE",
        "Agent returned an invalid printers.list response",
      );
    }
    return result.printers;
  }

  async defaultPrinter(): Promise<string | null> {
    const result = await this.request<{ printer: string | null }>(
      "printers.default",
    );
    return result.printer;
  }

  async printRaw(options: PrintRawOptions): Promise<PrintRawResult> {
    const encoded = encodePrintData(options.data, options.encoding);
    return this.request<PrintRawResult>("print.raw", {
      printer: options.printer,
      data: encoded.data,
      encoding: encoded.encoding,
    });
  }

  private async request<T>(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<T> {
    await this.connect();

    const id = crypto.randomUUID();
    const envelope: RequestEnvelope = {
      id,
      method,
      params,
    };

    if (requiresAuth(method)) {
      const signed = await signRequest(
        method,
        params,
        this.certificateFingerprint,
        this.privateKeyPem,
      );
      envelope.meta = signed.meta;
      envelope.signature = signed.signature;
    }

    const response = await this.sendEnvelope<T>(envelope);
    return response;
  }

  private sendEnvelope<T>(envelope: RequestEnvelope): Promise<T> {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(
        new ZenPrintConnectionError("WebSocket is not connected"),
      );
    }

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(envelope.id);
        reject(
          new ZenPrintTimeoutError(
            `Request timed out after ${this.requestTimeoutMs}ms`,
          ),
        );
      }, this.requestTimeoutMs);

      this.pending.set(envelope.id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
      });

      this.socket!.send(JSON.stringify(envelope));
    });
  }

  private openSocket(): Promise<void> {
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
        this.rejectAllPending(
          new ZenPrintConnectionError("WebSocket connection closed"),
        );
        if (!this.intentionalClose && this.reconnect) {
          this.scheduleReconnect();
        }
      });

      socket.addEventListener("error", () => {
        const error = new ZenPrintConnectionError(
          "Failed to connect to Zen Print",
        );
        this.emit({ type: "error", error });
        reject(error);
      });
    });
  }

  private handleMessage(raw: string): void {
    let envelope: ResponseEnvelope;
    try {
      envelope = JSON.parse(raw) as ResponseEnvelope;
    } catch {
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

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect().catch((error) => {
        this.emit({
          type: "error",
          error:
            error instanceof Error
              ? error
              : new ZenPrintConnectionError(String(error)),
        });
        if (!this.intentionalClose && this.reconnect) {
          this.scheduleReconnect();
        }
      });
    }, this.reconnectDelayMs);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private rejectAllPending(error: Error): void {
    for (const [id, pending] of this.pending.entries()) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }

  private emit(event: ZenPrintEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
