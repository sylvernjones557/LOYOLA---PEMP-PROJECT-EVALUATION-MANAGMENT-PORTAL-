/**
 * "My Guide Students" matching.
 *
 * Staff names in the roster are free-text and inconsistent across sources
 * (e.g. live staff doc "Dr.C.Muthu" vs a typed list "Dr. Muthu C"), so we
 * compare order-insensitive alphanumeric token keys instead of raw strings.
 */
export function guideNameKey(name?: string | null): string {
  const tokens = String(name ?? '')
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  return tokens ? tokens.slice().sort().join(' ') : '';
}

export function isGuideStudent(
  student: { guideName?: string | null },
  facultyName?: string | null
): boolean {
  const studentKey = guideNameKey(student.guideName);
  const facultyKey = guideNameKey(facultyName);
  return studentKey !== '' && studentKey === facultyKey;
}
