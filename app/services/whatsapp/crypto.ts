/**
 * Credential encryption for whatsapp_configs.credentials.
 *
 * AES-256-GCM. Stored format: base64(iv | tag | ciphertext).
 * Key from WHATSAPP_MASTER_KEY (32 raw bytes, base64-encoded in env).
 * Generate once: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 */

import crypto from "node:crypto";

const ALGO = "aes-256-gcm";
const IV_LEN = 12;
const TAG_LEN = 16;

function getKey(): Buffer {
  const k = process.env.WHATSAPP_MASTER_KEY;
  if (!k) throw new Error("WHATSAPP_MASTER_KEY not set");
  const buf = Buffer.from(k, "base64");
  if (buf.length !== 32) throw new Error("WHATSAPP_MASTER_KEY must decode to 32 bytes (base64)");
  return buf;
}

export function encryptCredentials(obj: object): string {
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, getKey(), iv);
  const plaintext = Buffer.from(JSON.stringify(obj), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString("base64");
}

export function decryptCredentials<T = Record<string, string>>(blob: string): T {
  const buf = Buffer.from(blob, "base64");
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const ciphertext = buf.subarray(IV_LEN + TAG_LEN);
  const decipher = crypto.createDecipheriv(ALGO, getKey(), iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString("utf8")) as T;
}
