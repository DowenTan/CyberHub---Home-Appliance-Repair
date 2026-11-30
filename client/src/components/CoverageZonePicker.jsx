import { useState, useEffect, useRef, useMemo } from 'react';
import { MALAYSIAN_REGIONS, isValidServiceZone } from '../lib/locationZones.js';

export const CoverageZonePicker = ({
  value,
  onChange,
  label = 'Assigned Region / Zone (State & Metro Hub)',
  required = true,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [filterText, setFilterText] = useState(value || '');
  const containerRef = useRef(null);

  useEffect(() => {
    setFilterText(value || '');
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const isInvalid = Boolean(value && !isValidServiceZone(value));

  const filteredRegions = useMemo(() => {
    const q = (filterText || '').toLowerCase().trim();
    if (!q) return MALAYSIAN_REGIONS;
    return MALAYSIAN_REGIONS.filter(
      (r) => r.state.toLowerCase().includes(q) || r.zone.toLowerCase().includes(q)
    );
  }, [filterText]);

  return (
    <div className="ch-form-group" ref={containerRef} style={{ position: 'relative' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
        <span className="modal-label" style={{ margin: 0 }}>
          {label} {required && <span style={{ color: '#ff7300' }}>*</span>}
        </span>
        {isInvalid && (
          <span style={{ fontSize: '11px', color: '#ff4757', fontWeight: 600 }}>
            * Must select listed hub from dropdown
          </span>
        )}
      </div>
      <div style={{ position: 'relative', width: '100%' }}>
        <input
          type="text"
          className="ch-input"
          value={filterText}
          placeholder="Select or search state / metro service hub..."
          style={{
            width: '100%',
            borderColor: isInvalid ? '#ff4757' : undefined,
            boxShadow: isInvalid ? '0 0 8px rgba(255, 71, 87, 0.4)' : undefined,
          }}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            const val = e.target.value;
            setFilterText(val);
            onChange(val);
            setIsOpen(true);
          }}
          autoComplete="off"
        />
      </div>

      {isOpen && (
        <div
          className="ch-region-dropdown-table"
          style={{
            position: 'absolute',
            left: 0,
            top: '100%',
            width: '100%',
            maxHeight: '210px',
            overflowY: 'auto',
            background: '#01081f',
            border: '1.5px solid #ff7300',
            borderRadius: '8px',
            zIndex: 1000,
            boxShadow: '0 10px 30px rgba(0,0,0,0.85)',
            marginTop: '4px',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
            <thead>
              <tr style={{ background: '#051340', color: '#9ca3af', textAlign: 'left', fontSize: '11px' }}>
                <th style={{ padding: '7px 12px', width: '35%' }}>State</th>
                <th style={{ padding: '7px 12px' }}>Metro Service Hub</th>
              </tr>
            </thead>
            <tbody>
              {filteredRegions.length === 0 ? (
                <tr>
                  <td colSpan="2" style={{ textAlign: 'center', color: '#9ca3af', padding: '10px' }}>
                    No matching Malaysian service zone found
                  </td>
                </tr>
              ) : (
                filteredRegions.map((m) => (
                  <tr
                    key={m.zone}
                    className="zone-row-hover"
                    style={{
                      cursor: 'pointer',
                      borderBottom: '1px solid rgba(255,255,255,0.05)',
                      background: m.zone.toLowerCase() === (value || '').toLowerCase() ? 'rgba(255,115,0,0.18)' : 'transparent',
                    }}
                    onClick={() => {
                      setFilterText(m.zone);
                      onChange(m.zone);
                      setIsOpen(false);
                    }}
                  >
                    <td style={{ color: '#ff7300', fontWeight: 600, padding: '7px 12px' }}>{m.state}</td>
                    <td style={{ padding: '7px 12px', color: '#e5e7eb' }}>{m.zone}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default CoverageZonePicker;
