import { useEffect, useMemo, useState } from 'react';
import { useDashboardStore } from '../store/useDashboardStore.js';
import SmartTable from '../components/SmartTable.jsx';
import { apiFetch } from '../lib/api.js';
import { DEFAULT_TAXONOMY, buildTaxonomy } from '../lib/categories.js';

const toPart = (p) => ({
  sku: p.sku,
  time: (p.created_at || '').slice(0, 16).replace('T', ' '),
  name: p.name,
  category: p.category || 'Uncategorised',
  cost: Number(p.supplier_cost),
  markup: Number(p.markup_percentage),
  active: p.is_active,
});

const PriceSettings = () => {
  const { globalPricing, spareParts, updateGlobalPricing, updateSparePart, addSparePart, setSpareParts } =
    useDashboardStore();
  const [group, setGroup] = useState('All');
  const [category, setCategory] = useState('All');
  const [taxonomy, setTaxonomy] = useState(DEFAULT_TAXONOMY);
  const [live, setLive] = useState(false); // true once the FastAPI/Supabase backend answered

  // Load parts, categories and global rates from the backend; fall back to the local demo data if it is offline.
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch('/api/admin/pricing/parts'),
      apiFetch('/api/admin/pricing/categories'),
      apiFetch('/api/admin/pricing/global'),
    ])
      .then(([parts, categories, g]) => {
        if (cancelled) return;
        setSpareParts(parts.map(toPart));
        setTaxonomy(buildTaxonomy(categories));
        updateGlobalPricing({
          diagnosticFee: Number(g.diagnostic_fee),
          laborRate: Number(g.standard_labor_rate),
          emergencyMultiplier: Number(g.emergency_multiplier),
        });
        setLive(true);
      })
      .catch(() => {
        if (!cancelled) setLive(false);
      });
    return () => {
      cancelled = true;
    };
  }, [setSpareParts, updateGlobalPricing]);

  // groups -> categories, plus an "Other" bucket for any category that is not in the tree
  const tree = useMemo(() => {
    const known = new Set(taxonomy.flatMap((g) => g.categories));
    const extra = [...new Set(spareParts.map((p) => p.category))].filter((c) => !known.has(c)).sort();
    return extra.length ? [...taxonomy, { group: 'Other', categories: extra }] : taxonomy;
  }, [taxonomy, spareParts]);

  const categoryNames = useMemo(
    () => (group === 'All' ? tree.flatMap((g) => g.categories) : tree.find((g) => g.group === group)?.categories ?? []),
    [tree, group]
  );

  const countIn = (names) => spareParts.filter((p) => names.includes(p.category)).length;
  const visibleParts = spareParts.filter((p) =>
    category !== 'All' ? p.category === category : categoryNames.includes(p.category)
  );
  const scopeLabel = category !== 'All' ? category : group !== 'All' ? group : 'All categories';
  const avgMarkup = visibleParts.length
    ? visibleParts.reduce((sum, p) => sum + p.markup, 0) / visibleParts.length
    : 0;

  const savePart = (part) => {
    if (!live) return;
    apiFetch(`/api/admin/pricing/parts/${encodeURIComponent(part.sku)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        sku: part.sku,
        markup_percentage: Math.round(part.markup),
        supplier_cost: part.cost,
        is_active: part.active,
      }),
    }).catch(() => {});
  };

  const saveGlobal = () => {
    if (!live) return;
    apiFetch('/api/admin/pricing/global', {
      method: 'POST',
      body: JSON.stringify({
        diagnostic_fee: globalPricing.diagnosticFee,
        standard_labor_rate: globalPricing.laborRate,
        emergency_multiplier: globalPricing.emergencyMultiplier,
      }),
    }).catch(() => {});
  };

  const handleAddPart = async () => {
    const nums = spareParts.map((p) => parseInt(String(p.sku).replace(/\D/g, ''), 10)).filter(Number.isFinite);
    const sku = `PRT-${String(Math.max(0, ...nums) + 1).padStart(3, '0')}`;
    const part = {
      sku,
      time: new Date().toISOString().slice(0, 16).replace('T', ' '),
      name: 'New Spare Part',
      category: category !== 'All' ? category : categoryNames[0] || 'Heating and Cooling',
      cost: 20.0,
      markup: 50,
      active: true,
    };
    if (live) {
      try {
        await apiFetch('/api/admin/pricing/parts', {
          method: 'POST',
          body: JSON.stringify({
            sku,
            name: part.name,
            category: part.category,
            supplier_cost: part.cost,
            markup_percentage: part.markup,
            is_active: true,
          }),
        });
      } catch {
        return;
      }
    }
    addSparePart(part);
  };

  const columns = [
    { key: 'sku', label: 'Part SKU', className: 'accent-text mono' },
    { key: 'time', label: 'Time', className: 'mono' },
    { key: 'name', label: 'Component Name', sortType: 'alphabetical' },
    { key: 'category', label: 'Category', sortType: 'alphabetical' },
    {
      key: 'cost',
      label: 'Supplier Cost (RM)',
      render: (part) => (
        <input
          type="number"
          step="0.5"
          className="ch-input compact"
          value={part.cost}
          onChange={(e) => updateSparePart(part.sku, { cost: parseFloat(e.target.value) || 0 })}
          onBlur={() => savePart(part)}
        />
      ),
    },
    {
      key: 'markup',
      label: 'Markup (%)',
      render: (part) => (
        <input
          type="number"
          step="1"
          className="ch-input compact"
          value={part.markup}
          onChange={(e) => updateSparePart(part.sku, { markup: parseFloat(e.target.value) || 0 })}
          onBlur={() => savePart(part)}
        />
      ),
    },
    {
      key: 'finalPrice',
      label: 'Final Retail Price',
      getValue: (part) => part.cost * (1 + part.markup / 100),
      render: (part) => {
        const finalPrice = part.cost * (1 + part.markup / 100);
        return <span className="mono green-text">RM {finalPrice.toFixed(2)}</span>;
      },
    },
    {
      key: 'action',
      label: 'Action',
      sortable: false,
      render: (part) => (
        <span className="ch-static-action-badge">{part.active ? 'Catalog Synced' : 'Archived'}</span>
      ),
    },
  ];

  return (
    <div className="page-wrapper">
      <div className="page-header">
        <div>
          <h1>Price Settings & Spare Parts Matrix</h1>
          <p className="subtitle">
            Changes sync immediately with the AI Copilot and customer quote engine.{' '}
            <span className="mono" style={{ fontSize: '11px', color: live ? '#2ed573' : '#9ca3af' }}>
              {live ? '● Live (Supabase)' : '○ Demo data (backend offline)'}
            </span>
          </p>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="ch-card">
          <span className="kpi-label">Base Diagnostic Fee (RM)</span>
          <input
            type="number"
            step="1"
            className="ch-input large-Input"
            value={globalPricing.diagnosticFee}
            onChange={(e) => updateGlobalPricing({ diagnosticFee: parseFloat(e.target.value) || 0 })}
            onBlur={saveGlobal}
          />
        </div>
        <div className="ch-card">
          <span className="kpi-label">Standard Labor Rate (RM / Hour)</span>
          <input
            type="number"
            step="1"
            className="ch-input large-Input"
            value={globalPricing.laborRate}
            onChange={(e) => updateGlobalPricing({ laborRate: parseFloat(e.target.value) || 0 })}
            onBlur={saveGlobal}
          />
        </div>
        <div className="ch-card">
          <span className="kpi-label">Emergency Surge Multiplier (x)</span>
          <input
            type="number"
            step="0.1"
            className="ch-input large-Input"
            value={globalPricing.emergencyMultiplier}
            onChange={(e) => updateGlobalPricing({ emergencyMultiplier: parseFloat(e.target.value) || 1 })}
            onBlur={saveGlobal}
          />
        </div>
      </div>

      <div className="pill-group" style={{ marginBottom: '8px' }}>
        <button
          className={`filter-pill ${group === 'All' ? 'active' : ''}`}
          onClick={() => {
            setGroup('All');
            setCategory('All');
          }}
        >
          All groups ({spareParts.length})
        </button>
        {tree.map((g) => (
          <button
            key={g.group}
            className={`filter-pill ${group === g.group ? 'active' : ''}`}
            onClick={() => {
              setGroup(g.group);
              setCategory('All');
            }}
          >
            {g.group} ({countIn(g.categories)})
          </button>
        ))}
      </div>
      <div className="pill-group" style={{ marginBottom: '10px' }}>
        <button className={`filter-pill ${category === 'All' ? 'active' : ''}`} onClick={() => setCategory('All')}>
          All categories
        </button>
        {categoryNames.map((name) => (
          <button
            key={name}
            className={`filter-pill ${category === name ? 'active' : ''}`}
            onClick={() => setCategory(name)}
          >
            {name} ({countIn([name])})
          </button>
        ))}
      </div>
      <p className="mono" style={{ fontSize: '12px', color: '#9ca3af', margin: '0 0 12px 2px' }}>
        {scopeLabel}: {visibleParts.length} parts · average markup {avgMarkup.toFixed(1)}%
      </p>

    </div>
  );
};

export default PriceSettings;
