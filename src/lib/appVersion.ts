export const APP_VERSION = '1.0.10';

const envVersionCode = Number.parseInt(
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_APP_VERSION_CODE
    ? String(import.meta.env.VITE_APP_VERSION_CODE)
    : '',
  10
);

export const APP_VERSION_CODE =
  Number.isFinite(envVersionCode) && envVersionCode > 0 ? envVersionCode : 11;

const envBuildNumber =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_APP_BUILD_NUMBER
    ? String(import.meta.env.VITE_APP_BUILD_NUMBER).trim()
    : '';

export const APP_BUILD_NUMBER =
  /^\d+$/.test(envBuildNumber) && Number.parseInt(envBuildNumber, 10) > 0
    ? Number.parseInt(envBuildNumber, 10)
    : 0;

/**
 * Strips leading "v"/"V" and whitespace from a version string.
 */
export function normalizeVersion(value: string): string {
  return value.trim().replace(/^[vV]+/, '').trim();
}

/**
 * Compares two dot-separated version strings (e.g. "1.2.0" vs "1.10.0").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareVersions(a: string, b: string): number {
  const pa = normalizeVersion(a)
    .split('.')
    .map((n) => {
      const parsed = Number.parseInt(n.replace(/[^0-9].*$/, ''), 10);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    });
  const pb = normalizeVersion(b)
    .split('.')
    .map((n) => {
      const parsed = Number.parseInt(n.replace(/[^0-9].*$/, ''), 10);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    });

  const maxLen = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < maxLen; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Allows only safe http/https URLs (blocks javascript:, data:, etc.).
 */
export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isValidSemverLike(raw: string): boolean {
  const norm = normalizeVersion(raw);
  return /^\d+(\.\d+){0,3}$/.test(norm);
}
