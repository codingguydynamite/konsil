// Text/binary detection, EOL normalization and content hashing (SPEC §5.4).
// No `vscode` import (src/core rule).

import * as crypto from "node:crypto";
import type { Sha256 } from "./types";

/** Number of leading bytes inspected for the binary test (SPEC §5.4). */
const BINARY_PROBE_LEN = 8000;
const NUL = 0x00;
const CR = 0x0d;
const LF = 0x0a;

/**
 * A file is **binary** when its first 8000 bytes contain a NUL byte
 * (SPEC §5.4). Otherwise it is treated as text.
 */
export function isBinary(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, BINARY_PROBE_LEN);
  for (let i = 0; i < n; i++) {
    if (bytes[i] === NUL) return true;
  }
  return false;
}

/**
 * Normalize CRLF and lone CR to LF so that text that differs only by line
 * ending hashes identically (SPEC §5.4). Bytes are otherwise copied verbatim.
 */
export function normalizeEol(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  let o = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === CR) {
      if (i + 1 < bytes.length && bytes[i + 1] === LF) i++; // swallow the LF of a CRLF pair
      out[o++] = LF;
    } else {
      out[o++] = b;
    }
  }
  return out.slice(0, o);
}

/**
 * SHA-256 hex of the file content. Text is normalized to LF before hashing;
 * binary files are hashed as raw bytes (SPEC §5.4).
 */
export function contentHash(bytes: Uint8Array): Sha256 {
  const data = isBinary(bytes) ? bytes : normalizeEol(bytes);
  return crypto.createHash("sha256").update(data).digest("hex");
}
