export function repairLabel(status: string) {
  const labels: Record<string, string> = { pending: 'Request submitted', awaiting_assignment: 'Awaiting assignment', offered: 'Assignment offered', scheduled: 'Accepted / scheduled', on_the_way: 'Technician on the way', arrived: 'Technician arrived', diagnosing: 'Checking', quoted: 'Quote available', in_progress: 'Repair in progress', completed: 'Repair completed', cancelled: 'Request cancelled', closed: 'Request closed' }
  return labels[status] || 'Status unavailable'
}
export function paymentLabel(status: string) {
  const labels: Record<string, string> = { unavailable: 'Payment not available yet', pending: 'Pending payment', processing: 'Payment processing', successful: 'Payment successful', failed: 'Pending payment · Last attempt failed', cancelled: 'Pending payment · Last attempt cancelled', verification_pending: 'Payment verification pending', review_required: 'Payment review required', refunded: 'Refund recorded' }
  return labels[status] || 'Payment status unavailable'
}
export function paymentAmount(amount: string | null, currency: string | null, locale = 'en-US') {
  if (amount === null || !currency || !Number.isFinite(Number(amount)) || Number(amount) < 0) return 'Not available yet'
  try { return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(Number(amount)) }
  catch { return 'Not available yet' }
}
export function validateRepair(value: { applianceId: string; title: string; description: string; addressId?: string; country?: string; postcode?: string; contactName: string; contactPhone: string }) {
  if (!value.applianceId) return 'Choose an appliance for this repair.'
  if (!value.title.trim() || value.title.trim().length > 120) return 'Enter an issue title of 1–120 characters.'
  if (!value.description.trim() || value.description.trim().length > 5000) return 'Describe the problem using 1–5000 characters.'
  if (!value.addressId) return 'Add or choose a service address.'
  if (!value.contactName.trim() || value.contactName.trim().length > 120) return 'Enter a contact name of 1–120 characters.'
  if (!/^\+?[\d ()-]{7,20}$/.test(value.contactPhone.trim()) || value.contactPhone.replace(/\D/g, '').length < 7) return 'Enter a valid contact phone number.'
  if (value.country !== 'Malaysia') return 'Service is currently available in Malaysia.'
  if (!/^\d{5}$/.test(value.postcode || '')) return 'Enter a five-digit Malaysian postcode.'
  return ''
}
