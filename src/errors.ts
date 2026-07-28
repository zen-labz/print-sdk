export class ZenPrintError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ZenPrintError";
    this.code = code;
  }
}

export class ZenPrintConnectionError extends ZenPrintError {
  constructor(message: string) {
    super("CONNECTION_ERROR", message);
    this.name = "ZenPrintConnectionError";
  }
}

export class ZenPrintTimeoutError extends ZenPrintError {
  constructor(message: string) {
    super("TIMEOUT", message);
    this.name = "ZenPrintTimeoutError";
  }
}
