/**
 * Department register number format: YY-PDS-NNN
 *
 *   26   -> year of admission (2 digits)
 *   PDS  -> Postgraduate, Data Science
 *   017  -> student roll number (exactly 3 digits)
 *
 * Canonical stored form: "26-PDS-017".
 */

export const REG_NO_PATTERN = /^\d{2}-PDS-\d{3}$/;
/** Generic fallbacks — prefer the batch-derived helpers below for UI text. */
export const REG_NO_EXAMPLE = 'YY-PDS-017';
export const REG_NO_RULE = 'YY-PDS-NNN';
export const REG_NO_ERROR =
  'Registration number must be in YY-PDS-NNN format: 2-digit year of admission, PDS (PG Data Science), and a 3-digit roll number.';

export interface BatchYearSource {
  startYear?: number | null;
  name?: string | null;
  id?: string | null;
}

/**
 * Two-digit admission-year prefix for a batch, decoded from its startYear
 * field first, then the first 20xx year in its display name / id
 * (e.g. startYear 2025 or "Batch 2025-2027" -> "25"). Returns '' when the
 * batch carries no decodable year.
 */
export function batchYearPrefix(source?: BatchYearSource | null): string {
  const startYear = Number(source?.startYear);
  if (Number.isFinite(startYear) && startYear >= 2000 && startYear < 2100) {
    return String(startYear % 100).padStart(2, '0');
  }
  const text = `${source?.name ?? ''} ${source?.id ?? ''}`;
  const fullYear = /(20\d{2})/.exec(text);
  if (fullYear) return fullYear[1].slice(2);
  return '';
}

/** Batch-specific example reg. no.: 2025 batch -> "25-PDS-017". */
export function exampleRegNoForBatch(source?: BatchYearSource | null): string {
  const yy = batchYearPrefix(source);
  return yy ? `${yy}-PDS-017` : REG_NO_EXAMPLE;
}

/** Batch-specific example college email: 2025 batch -> "25pds017@loyolacollege.edu". */
export function exampleEmailForBatch(source?: BatchYearSource | null): string {
  const yy = batchYearPrefix(source);
  return yy ? `${yy}pds017@loyolacollege.edu` : 'YYpds017@loyolacollege.edu';
}

/** Batch-specific format rule text for form hints. */
export function regNoRuleForBatch(source?: BatchYearSource | null): string {
  const yy = batchYearPrefix(source);
  return yy ? `${yy}-PDS-NNN (e.g. ${yy}-PDS-017)` : REG_NO_RULE;
}

/** Batch-specific validation error for form hints. */
export function regNoErrorForBatch(source?: BatchYearSource | null): string {
  const yy = batchYearPrefix(source);
  return yy
    ? `Registration number must be in ${yy}-PDS-NNN format for this batch: 2-digit year of admission (${yy} = batch starting year), PDS (PG Data Science), and a 3-digit roll number.`
    : REG_NO_ERROR;
}

/** Uppercases, strips separators and re-applies the canonical hyphens. */
export function normalizeRegNo(raw: string): string {
  const compact = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const match = /^(\d{2})PDS(\d{3})$/.exec(compact);
  return match ? `${match[1]}-PDS-${match[2]}` : compact;
}

export function isValidRegNo(value: string): boolean {
  return REG_NO_PATTERN.test(String(value ?? '').trim().toUpperCase());
}

/**
 * Read-only display form: legacy compact values ("25PDS001") render as the
 * canonical "25-PDS-001". Anything unrecognised is returned trimmed/uppercased
 * untouched so imported or historic data is never mangled on screen.
 */
export function displayRegNo(raw: string): string {
  const value = String(raw ?? '').trim().toUpperCase();
  const canonical = normalizeRegNo(value);
  return REG_NO_PATTERN.test(canonical) ? canonical : value;
}

/** Progressive mask for the controlled input: 26 -> 26-P -> 26-PDS-017. */
export function formatRegNoInput(raw: string): string {
  const compact = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  if (compact.length <= 2) return compact;
  if (compact.length <= 5) return `${compact.slice(0, 2)}-${compact.slice(2)}`;
  return `${compact.slice(0, 2)}-${compact.slice(2, 5)}-${compact.slice(5)}`;
}

/** Loose search key: "26-PDS-017" and "26pds017" both match "pds017". */
export function regNoSearchKey(value: string): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function regNoMatches(regNo: string, query: string): boolean {
  const q = regNoSearchKey(query);
  if (!q) return true;
  return regNoSearchKey(regNo).includes(q);
}

/** Default college email local-part: 26-PDS-017 -> 26pds017. */
export function regNoEmailLocalPart(value: string): string {
  return normalizeRegNo(value).replace(/-/g, '').toLowerCase();
}
