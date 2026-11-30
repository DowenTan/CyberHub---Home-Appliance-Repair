export const applianceFields = { category: 'Category', brand: 'Brand', model: 'Model', serial_number: 'Serial number', purchase_date: 'Purchase date', warranty_expiry_date: 'Warranty expiry date', retailer: 'Retailer', purchase_price: 'Purchase price (MYR)', notes: 'Notes' }
export type ApplianceDraft = Record<keyof typeof applianceFields,string>
export const emptyAppliance: ApplianceDraft = { category: 'Air conditioner', brand: '', model: '', serial_number: '', purchase_date: '', warranty_expiry_date: '', retailer: '', purchase_price: '', notes: '' }
export const applianceCategories = ['Refrigerator', 'Washing machine', 'Dryer', 'Air conditioner', 'TV', 'Microwave', 'Oven', 'Rice cooker', 'Water heater', 'Fan', 'Vacuum cleaner', 'Dishwasher', 'Water dispenser']
export const applianceBrands = ['Samsung', 'LG', 'Panasonic', 'Sony', 'Sharp', 'Toshiba', 'Daikin', 'Midea', 'Hisense', 'Haier', 'Philips', 'Khind', 'Pensonic', 'Bosch', 'Xiaomi']
export function applianceErrors(draft: ApplianceDraft, legacyCategory?: string) {
  const errors: Partial<Record<keyof ApplianceDraft, string>> = {}
  if (!draft.category.trim() || draft.category.trim().length > 120) errors.category = 'Choose a category or enter up to 120 characters for Other.'
  if (!draft.brand.trim()) errors.brand = 'Enter the appliance brand.'
  else if (draft.brand.trim().length > 120) errors.brand = 'Use up to 120 characters for the brand.'
  for (const key of ['purchase_date','warranty_expiry_date'] as const) {
    const value = draft[key].trim()
    if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value)) errors[key] = 'Choose a valid calendar date.'
  }
  if (!errors.purchase_date && !errors.warranty_expiry_date && draft.purchase_date && draft.warranty_expiry_date && draft.warranty_expiry_date.trim() < draft.purchase_date.trim()) errors.warranty_expiry_date = 'Warranty expiry cannot be before the purchase date.'
  if (draft.purchase_price.trim() && (!/^\d+(\.\d{1,2})?$/.test(draft.purchase_price.trim()) || Number(draft.purchase_price) > 99999999.99)) errors.purchase_price = 'Enter RM 0–99,999,999.99, with up to two decimals and no commas.'
  return errors
}
export function validateAppliance(draft: ApplianceDraft, legacyCategory?: string) {
  return Object.values(applianceErrors(draft, legacyCategory))[0] ?? ''
}
export function appliancePayload(draft: ApplianceDraft) {
  return Object.fromEntries(Object.entries(draft).map(([key,value]) => [key, value.trim() ? key === 'purchase_price' ? Number(value) : value.trim() : null]))
}
