import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Customer360Card from '../../components/Customer360Card.jsx';
import { apiFetch } from '../../lib/api.js';
vi.mock('../../lib/api.js', () => ({ apiFetch: vi.fn() }));

describe('Customer details', () => {
  it('displays the phone only after recording staff access', async () => {
    apiFetch.mockRejectedValueOnce(new Error('Audit unavailable')).mockResolvedValueOnce({ status: 'logged' });
    render(<Customer360Card customer={{ id: 'customer-1', phone: '5551234567', completed_orders_count: 0 }} />);
    expect(screen.getByText('Ending in 4567')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reveal phone' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Audit unavailable');
    expect(screen.queryByText('5551234567')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reveal phone' }));
    expect(await screen.findByText('5551234567')).toBeInTheDocument();
  });
  it('omits financial and contact details when none are supplied', () => {
    render(<Customer360Card customer={{ name: 'Rowan' }} />);
    expect(screen.queryByText('Total spend')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
