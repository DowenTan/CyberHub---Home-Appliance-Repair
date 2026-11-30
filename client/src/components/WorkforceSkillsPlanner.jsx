import { useState } from 'react';

export default function WorkforceSkillsPlanner({ technicians = [], onClose }) {
  const [zone, setZone] = useState('');
  const roster = technicians.filter((tech) => !zone || tech.zone === zone);
  const specialties = new Map();
  for (const tech of roster) {
    const names = String(tech.specialty || '').split(/[,|]/).map((name) => name.trim()).filter(Boolean);
    for (const name of new Set(names)) specialties.set(name, (specialties.get(name) || 0) + 1);
  }
  const dated = roster.flatMap((tech) => (Array.isArray(tech.certifications) ? tech.certifications : [])
    .filter((cert) => cert.expiresOn).map((cert) => ({ ...cert, code: tech.code, name: tech.name })))
    .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
  return <section className="ch-card"><header className="chart-container-header"><h2>Workforce coverage</h2><button onClick={onClose}>Close</button></header>
    <label>Coverage zone <select value={zone} onChange={(event) => setZone(event.target.value)}>
      <option value="">All zones</option>{[...new Set(technicians.map((tech) => tech.zone).filter(Boolean))].sort().map((name) => <option key={name}>{name}</option>)}</select></label>
    <p>{roster.length} technicians</p>
    <h3>Specialties</h3>{specialties.size ? <table className="orders-table"><thead><tr><th>Specialty</th><th>Technicians</th></tr></thead>
      <tbody>{[...specialties].sort(([a],[b]) => a.localeCompare(b)).map(([name, count]) => <tr key={name}><td>{name}</td><td>{count}</td></tr>)}</tbody>
    </table> : <p>No specialties recorded.</p>}
    <h3>Certification expiry dates</h3>{dated.length ? <ul>{dated.map((cert) =>
      <li key={cert.code + cert.title + cert.expiresOn}>{cert.name} ({cert.code}) &middot; {cert.title} &middot; {cert.expiresOn}</li>)}</ul> : <p>No expiry dates recorded.</p>}
  </section>;
}
