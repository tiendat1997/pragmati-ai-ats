/**
 * SHARED CORE — contact normalisation & dedupe keys.
 * Two records are the same person when the normalised email OR normalised phone matches
 * (never on names). Vietnamese phones are normalised to E.164.
 */

export function normalizeEmail(email: string | null | undefined): string | null {
  const e = (email ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/**
 * VN mobile 0xxxxxxxxx (10 digits) → +84xxxxxxxxx; landline 02xxxxxxxxx (11 digits) → +842…;
 * +CC… (8–15 digits) kept as given. Anything else → null (never guessed).
 */
export function normalizePhone(phone: string | null | undefined): string | null {
  const raw = (phone ?? "").trim();
  if (!raw) return null;
  const plus = raw.startsWith("+");
  const digits = raw.replace(/\D/g, "");
  if (plus) {
    if (digits.startsWith("84") && digits.length >= 11 && digits.length <= 12) return `+${digits}`;
    return digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0") ? `+${digits}` : null;
  }
  if (digits.startsWith("84") && (digits.length === 11 || digits.length === 12)) return `+${digits}`;
  if (/^0[35789]\d{8}$/.test(digits)) return `+84${digits.slice(1)}`;
  if (/^02\d{9}$/.test(digits)) return `+84${digits.slice(1)}`;
  return null;
}

export function maskEmail(e: string | null | undefined): string {
  if (!e) return "—";
  const [u, d] = e.split("@");
  return `${u.slice(0, 2)}${"•".repeat(Math.max(1, u.length - 2))}@${d}`;
}

export function maskPhone(p: string | null | undefined): string {
  if (!p) return "—";
  return `${p.slice(0, 4)}•••••${p.slice(-3)}`;
}

export function maskNationalId(id: string | null | undefined): string {
  if (!id) return "—";
  return `•••••••••${id.slice(-3)}`;
}
