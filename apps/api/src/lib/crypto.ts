import { createHash, randomBytes, randomInt } from 'node:crypto';

/** Nasumičan token za URL/kolačić (256 bita). */
export const randomToken = () => randomBytes(32).toString('base64url');

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** Bez 0/O, 1/I/L – lako se prepisuje sa ekrana. Mora da odgovara InviteCode regex-u u contracts. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function inviteCode(length = 8): string {
  let out = '';
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}
