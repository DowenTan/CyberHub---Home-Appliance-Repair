import { useState } from 'react';
import { apiFetch } from '../lib/api.js';

export default function Customer360Card({ customer = {}, order = {} }) {
  const id = customer.id || order.id;
  const [revealedId, setRevealedId] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const phone = customer.phone || order.phone;
  async function reveal() {
    setError('');
    setPending(true);
    try {
      await apiFetch('/api/admin/customers/reveal', {
        method: 'POST', body: JSON.stringify({ customer_id: String(id), field: 'phone' }),
      });
      setRevealedId(id);
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }
  const facts = [
    ['Orders', customer.completed_orders_count ?? customer.lifetimeOrders],
    ['Total spend', customer.total_spend_myr != null ? 'RM ' + Number(customer.total_spend_myr).toFixed(2) : customer.lifetimePaid],
    ['Service area', customer.city || order.location],
  ].filter(([, value]) => value != null && value !== '');
  return (
    <section className="record-details">
      <h3>Customer details</h3>
      <p>{customer.name || order.customer || 'Name unavailable'}</p>
      {phone && <p>{id && revealedId === id ? phone : 'Ending in ' + String(phone).slice(-4)}{' '}
        {id && revealedId !== id && <button type="button" className="btn-small outline" onClick={reveal} disabled={pending}>Reveal phone</button>}
      </p>}
      {error && <p role="alert">{error}</p>}
      <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  );
}
