/**
 * Validates that a person's name contains only letters and spaces (no numbers or symbols).
 * Returns an error message string if invalid, or null if valid.
 */
export function validatePersonName(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return 'Name is required.';
  if (trimmed.length < 2) return 'Name must be at least 2 characters.';
  if (/[^\p{L}\s]/u.test(trimmed)) {
    return 'Name must contain letters and spaces only (no numbers or symbols).';
  }
  return null;
}

/**
 * Live validation while typing: immediately flags numbers or symbols,
 * and otherwise clears/updates an already-shown error.
 */
export function validatePersonNameLive(name, currentError = null) {
  const raw = String(name || '');
  if (/[^\p{L}\s]/u.test(raw)) {
    return 'Name must contain letters and spaces only (no numbers or symbols).';
  }
  if (currentError) {
    return validatePersonName(raw);
  }
  return null;
}
