/** "abcd efgh" → "ABCDEFGH" (isto pravilo kao InviteCode u contracts). */
export const normalizeCode = (v: string) => v.replace(/[\s-]/g, '').toUpperCase();

/** Prikaz koda dok korisnik kuca: "ABCD-EFGH". */
export function formatCode(v: string): string {
  const raw = normalizeCode(v)
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  return raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
}

export const inviteUrl = (code: string) => `${location.origin}/invite/${code}`;
