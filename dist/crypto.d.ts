import type { RequestMeta } from "./types.js";
export declare function requiresAuth(method: string): boolean;
export declare function canonicalParamsJson(params: Record<string, unknown>): string;
export declare function buildCanonicalString(method: string, params: Record<string, unknown>, meta: RequestMeta): string;
export declare function normalizePrivateKeyPem(privateKeyPem: string): string;
export declare function signRequest(method: string, params: Record<string, unknown>, certificateFingerprint: string, privateKeyPem: string): Promise<{
    meta: RequestMeta;
    signature: string;
}>;
export declare function encodePrintData(data: Uint8Array | string, encoding?: "base64" | "utf8"): {
    data: string;
    encoding: "base64" | "utf8";
};
//# sourceMappingURL=crypto.d.ts.map