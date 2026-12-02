export const iso = (d: Date) => d.toISOString();
export const isoOrNull = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Date kolona (@db.Date) → "YYYY-MM-DD". */
export const dateOnly = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
export const parseDateOnly = (s: string) => new Date(`${s}T00:00:00.000Z`);

export const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);
