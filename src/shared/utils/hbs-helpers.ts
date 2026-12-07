const HONORIFIC_PREFIXES = new Set([
  'dr',
  'dr.',
  'prof',
  'prof.',
  'mr',
  'mr.',
  'mrs',
  'mrs.',
  'ms',
  'ms.',
  'mx',
  'mx.',
  'sir',
]);

/**
 * Formats a user's display name for compact navbar pills:
 * returns the full name when it fits within `maxLength`,
 * or falls back to the user's first name (skipping leading honorifics).
 */
export function shortDisplayName(name?: string | null, maxLength = 14): string {
  const trimmed = String(name ?? '').trim();
  if (!trimmed) {
    return 'User';
  }
  if (trimmed.length <= maxLength) {
    return trimmed;
  }

  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return 'User';
  }

  if (parts.length > 1 && HONORIFIC_PREFIXES.has(parts[0].toLowerCase())) {
    return parts[1];
  }

  return parts[0];
}
