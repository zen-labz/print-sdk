export declare class ZenPrintError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
export declare class ZenPrintConnectionError extends ZenPrintError {
    constructor(message: string);
}
export declare class ZenPrintTimeoutError extends ZenPrintError {
    constructor(message: string);
}
//# sourceMappingURL=errors.d.ts.map