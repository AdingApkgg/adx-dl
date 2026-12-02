import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function newTotpKey(): { seed: string; setupKey: string } {
  const key = randomBytes(20);
  let buffer = 0, bits = 0, setupKey = "";
  for (const byte of key) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      setupKey += alphabet[(buffer >>> bits) & 31];
    }
  }
  return { seed: key.toString("base64url"), setupKey };
}

export function totpCode(seed: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", Buffer.from(seed, "base64url")).update(counter).digest();
  const offset = digest[19] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export function matchingTotpStep(seed: string, code: string, now: number): number | null {
  const step = Math.floor(now / 30_000);
  const supplied = Buffer.from(code);
  if (!/^[0-9]{6}$/.test(code)) return null;
  let matched: number | null = null;
  for (const current of [step - 1, step, step + 1]) {
    if (current >= 0 && timingSafeEqual(Buffer.from(totpCode(seed, current)), supplied)) matched = current;
  }
  return matched;
}
