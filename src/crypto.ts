import type { RequestMeta } from "./types.js";
import { ZenPrintError } from "./errors.js";

const PROTECTED_METHODS = new Set([
  "printers.list",
  "printers.default",
  "print.raw",
]);

export function requiresAuth(method: string): boolean {
  return PROTECTED_METHODS.has(method);
}

export function canonicalParamsJson(params: Record<string, unknown>): string {
  const keys = Object.keys(params).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${JSON.stringify(params[key])}`)
    .join(",")}}`;
}

export function buildCanonicalString(
  method: string,
  params: Record<string, unknown>,
  meta: RequestMeta,
): string {
  return [
    "v1",
    method,
    canonicalParamsJson(params),
    meta.certFingerprint,
    meta.timestamp,
    meta.nonce,
  ].join("|");
}

function assertCryptoAvailable(): void {
  if (!globalThis.crypto?.subtle) {
    throw new ZenPrintError(
      "INSECURE_CONTEXT",
      "Web Crypto is unavailable. Open the demo at http://localhost:3000 (not via LAN IP or file://).",
    );
  }
}

export function normalizePrivateKeyPem(privateKeyPem: string): string {
  const trimmed = privateKeyPem.trim();
  if (!trimmed) {
    throw new ZenPrintError(
      "INVALID_PRIVATE_KEY",
      "Private key PEM is empty. Paste the key from Zen Print → Copy → Private key → Raw.",
    );
  }

  const pkcs8Block = trimmed.match(
    /-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/,
  );
  if (pkcs8Block) {
    return pkcs8Block[0].trim();
  }

  const pkcs1Block = trimmed.match(
    /-----BEGIN RSA PRIVATE KEY-----[\s\S]*?-----END RSA PRIVATE KEY-----/,
  );
  if (pkcs1Block) {
    throw new ZenPrintError(
      "INVALID_PRIVATE_KEY",
      "PKCS#1 keys (BEGIN RSA PRIVATE KEY) are not supported in the browser. Use Copy → Private key → Raw from Zen Print, which exports PKCS#8.",
    );
  }

  if (trimmed.includes("BEGIN CERTIFICATE")) {
    throw new ZenPrintError(
      "INVALID_PRIVATE_KEY",
      "A certificate PEM was pasted instead of the private key. Use Copy → Private key → Raw.",
    );
  }

  const cleaned = trimmed.replace(/\s+/g, "");
  if (/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
    const wrapped = cleaned.match(/.{1,64}/g)?.join("\n") ?? cleaned;
    return `-----BEGIN PRIVATE KEY-----\n${wrapped}\n-----END PRIVATE KEY-----`;
  }

  throw new ZenPrintError(
    "INVALID_PRIVATE_KEY",
    "Could not parse the private key. Paste the full PEM from Zen Print → Copy → Private key → Raw.",
  );
}

function pemToDer(pem: string): ArrayBuffer {
  const normalized = normalizePrivateKeyPem(pem);
  const cleaned = normalized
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

type SigningKey =
  | { kind: "ecdsa"; key: CryptoKey }
  | { kind: "rsa"; key: CryptoKey };

function formatCryptoError(error: unknown): string {
  if (error instanceof DOMException) {
    return error.name || "DOMException";
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "unknown crypto error";
}

async function importSigningKey(privateKeyPem: string): Promise<SigningKey> {
  assertCryptoAvailable();
  const der = pemToDer(privateKeyPem);
  let rsaError: unknown;

  try {
    const key = await crypto.subtle.importKey(
      "pkcs8",
      der,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
    return { kind: "ecdsa", key };
  } catch (error) {
    rsaError = error;
  }

  try {
    const key = await crypto.subtle.importKey(
      "pkcs8",
      der,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
    return { kind: "rsa", key };
  } catch (error) {
    const detail = formatCryptoError(error ?? rsaError);
    throw new ZenPrintError(
      "INVALID_PRIVATE_KEY",
      `Could not load the private key (${detail}). Use Zen Print → Copy → Private key → Raw.`,
    );
  }
}

async function signBytes(
  signingKey: SigningKey,
  data: ArrayBuffer,
): Promise<ArrayBuffer> {
  if (signingKey.kind === "ecdsa") {
    return crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey.key, data);
  }

  return crypto.subtle.sign("RSASSA-PKCS1-v1_5", signingKey.key, data);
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
  const signingKey = await importSigningKey(privateKeyPem);
  const signatureBuffer = await signBytes(
    signingKey,
    new TextEncoder().encode(canonical).buffer,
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
