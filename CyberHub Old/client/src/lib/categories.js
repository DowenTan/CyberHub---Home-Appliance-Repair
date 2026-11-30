// Category tree shown in Price Settings and Service Analytics.
// Used as the offline/demo fallback; when the API is live the tree comes from the appliance_categories table.
export const DEFAULT_TAXONOMY = [
  {
    group: 'Major Appliances (White Goods)',
    categories: [
      'Refrigeration & Freezing',
      'Laundry Equipment',
      'Cooking Equipment',
      'Dishwashers & Ventilation',
      'Heating and Cooling',
    ],
  },
  {
    group: 'Small Appliances (Countertop & Portable)',
    categories: ['Kitchen & Food Prep', 'Fans & Climate Aids', 'Garment Care & Cleaning'],
  },
  {
    group: 'Consumer Electronics (Brown Goods)',
    categories: ['Televisions', 'Home Theater Systems & Audio Receivers', 'DVD & Media Players'],
  },
];

// rows: [{ name, group }] from /api/admin/pricing/categories (already ordered by sort_order)
export const buildTaxonomy = (rows) => {
  const groups = [];
  rows.forEach((row) => {
    const name = row.group || 'Other';
    let g = groups.find((x) => x.group === name);
    if (!g) {
      g = { group: name, categories: [] };
      groups.push(g);
    }
    g.categories.push(row.name);
  });
  return groups.length ? groups : DEFAULT_TAXONOMY;
};
