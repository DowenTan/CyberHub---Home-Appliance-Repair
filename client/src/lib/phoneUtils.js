/**
 * Unified Malaysian & International Phone Number Formatter.
 * Enforces unified format:
 * - 9-digit Malaysian mobile: +60 12-345 6789
 * - 10-digit Malaysian mobile: +60 11-1234 5678
 * - 8-digit Singapore mobile: +65 1234 5678
 */

export function formatUnifiedPhone(rawPhone) {
  if (!rawPhone) return '—';
  const str = String(rawPhone).trim();
  if (!str || str === '—' || str === '-') return '—';

  // Normalize: extract clean string without spaces or dashes
  const clean = str.replace(/[\s-]/g, '');

  // Malaysian phone number detection (+60, 60, or local 01x / 1x)
  if (clean.startsWith('+60') || clean.startsWith('60') || /^0?1\d{8,9}$/.test(clean)) {
    let local = clean;
    if (local.startsWith('+60')) local = local.slice(3);
    else if (local.startsWith('60')) local = local.slice(2);
    local = local.replace(/^0+/, ''); // strip leading 0

    if (local.length === 9) {
      return `+60 ${local.slice(0, 2)}-${local.slice(2, 5)} ${local.slice(5)}`;
    }
    if (local.length === 10) {
      return `+60 ${local.slice(0, 2)}-${local.slice(2, 6)} ${local.slice(6)}`;
    }
    if (local.length >= 8) {
      return `+60 ${local.slice(0, 2)}-${local.slice(2, 5)} ${local.slice(5)}`;
    }
    return `+60 ${local}`;
  }

  // Singapore numbers (+65)
  if (clean.startsWith('+65') || clean.startsWith('65')) {
    const digits = clean.startsWith('+65') ? clean.slice(3) : clean.slice(2);
    if (digits.length === 8) {
      return `+65 ${digits.slice(0, 4)} ${digits.slice(4)}`;
    }
    return `+65 ${digits}`;
  }

  // International numbers with explicit country code
  if (clean.startsWith('+')) {
    return clean.replace(/^(\+\d{1,3})(\d{3,4})(\d{4})$/, '$1 $2 $3');
  }

  return str;
}

export function maskUnifiedPhone(rawPhone) {
  const formatted = formatUnifiedPhone(rawPhone);
  if (!formatted || formatted === '—') return '—';
  // Example: +60 12-345 6789 -> +60 12-••• •789
  const match = formatted.match(/^(\+\d+\s+\d{2}-)(\d{3,4})\s+(\d+)/);
  if (match) {
    const dots = '•'.repeat(match[2].length);
    const end = match[3];
    const maskedEnd = '•' + end.slice(1);
    return `${match[1]}${dots} ${maskedEnd}`;
  }
  return formatted.slice(0, 6) + ' ••• •' + formatted.slice(-3);
}
