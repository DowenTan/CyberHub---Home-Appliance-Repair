import { useState } from 'react';

export default function TechnicianAppraisalModal({ isOpen, onClose, technician, fleet = [] }) {
  if (!isOpen) return null;
  return <ProfileReport key={technician?.code} onClose={onClose} technician={technician} fleet={fleet} />;
}

function ProfileReport({ onClose, technician, fleet }) {
  const [code, setCode] = useState(technician?.code || fleet[0]?.code || '');
  const selected = fleet.find((tech) => tech.code === code) || (technician?.code === code ? technician : null);
  const fields = selected ? [
    ['Employee code', selected.code], ['Specialty', selected.specialty], ['Coverage zone', selected.zone],
    ['Completed jobs', selected.completedJobs], ['Customer rating', selected.rating > 0 ? selected.rating : 'Unrated'],
    ['Certifications', selected.certs], ['Customer comment', selected.customerComment],
  ].filter(([,value]) => value != null && value !== '') : [];
  return <div className="dispatch-modal-overlay show"><section className="dispatch-modal ch-crud-modal" role="dialog" aria-label="Technician report">
    <header className="modal-header"><h2>Technician report</h2><button onClick={onClose}>Close</button></header>
    {fleet.length > 1 && <label>Technician <select value={code} onChange={(event) => setCode(event.target.value)}>
      {fleet.map((tech) => <option key={tech.code} value={tech.code}>{tech.name} ({tech.code})</option>)}</select></label>}
    {selected ? <><h3>{selected.name}</h3><dl>{fields.map(([label,value]) => <div key={label} style={{marginBlock: 10}}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <button onClick={() => window.print()}>Print report</button></> : <p>No technician selected.</p>}
  </section></div>;
}
