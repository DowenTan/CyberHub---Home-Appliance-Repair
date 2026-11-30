import { useId } from 'react';
import { useDashboardStore } from '../store/useDashboardStore.js';

export default function OrderCustomerInput({ order, onChange }) {
  const listId = useId();
  const customers = useDashboardStore((state) => state.customers);
  const choices = customers.filter((customer) => customer.raw_id);
  const optionLabel = (customer) => `${customer.name} (${customer.email || customer.id})`;

  function selectCustomer(value) {
    const match = choices.find((customer) => optionLabel(customer) === value);
    onChange({ ...order, customer: match?.name ?? value, customer_id: match?.raw_id ?? null });
  }

  return (
    <>
      <input aria-label="Customer name" className="ch-input" type="text" list={listId}
        placeholder="e.g. Sarah Jenkins" value={order.customer || ''}
        onChange={(event) => selectCustomer(event.target.value)} required />
      <datalist id={listId}>
        {choices.map((customer) => <option key={customer.raw_id} value={optionLabel(customer)} />)}
      </datalist>
    </>
  );
}
