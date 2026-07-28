export class ZenPrintError extends Error {
    constructor(code, message) {
        super(message);
        this.name = "ZenPrintError";
        this.code = code;
    }
}
export class ZenPrintConnectionError extends ZenPrintError {
    constructor(message) {
        super("CONNECTION_ERROR", message);
        this.name = "ZenPrintConnectionError";
    }
}
export class ZenPrintTimeoutError extends ZenPrintError {
    constructor(message) {
        super("TIMEOUT", message);
        this.name = "ZenPrintTimeoutError";
    }
}
//# sourceMappingURL=errors.js.map