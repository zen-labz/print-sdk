import type { RequestMeta } from "./types.js";

const PROTECTED_METHODS = new Set([
  "printers.list",
  "printers.default",
  "print.raw",
]);

export function requiresAuth(method: string): boolean {
  return PROTECTED_METHODS.has(method);
}

export function buildCanonicalString(
  method: string,
  params: Record<string, unknown>,
  meta: RequestMeta,
): string {
  return [
    "v1",
    method,
    JSON.stringify(params),
    meta.certFingerprint,
    meta.timestamp,
    meta.nonce,
  ].join("|");
}

function pemToDer(pem: string): ArrayBuffer {
  const cleaned = pem
    .trim()
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

async function importPrivateKey(privateKeyPem: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "pkcs8",
    pemToDer(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export async function signRequest(
  method: string,
  params: Record<string, unknown>,
  certificateFingerprint: string,
  privateKeyPem: string,
): Promise<{ meta: RequestMeta; signature: string }> {
  const meta: RequestMeta = {
    certFingerprint: certificateFingerprint.trim(),
    timestamp: Math.floor(Date.now() / 1000),
    nonce: crypto.randomUUID(),
  };

  const canonical = buildCanonicalString(method, params, meta);
  const privateKey = await importPrivateKey(privateKeyPem);
  const signatureBuffer = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    new TextEncoder().encode(canonical),
  );

  return {
    meta,
    signature: bytesToBase64(new Uint8Array(signatureBuffer)),
  };
}

export function encodePrintData(
  data: Uint8Array | string,
  encoding: "base64" | "utf8" = "base64",
): { data: string; encoding: "base64" | "utf8" } {
  if (typeof data === "string") {
    return { data, encoding: encoding === "utf8" ? "utf8" : "base64" };
  }

  return {
    data: bytesToBase64(data),
    encoding: "base64",
  };
}
