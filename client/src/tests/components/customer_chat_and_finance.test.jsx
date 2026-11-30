import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CustomerChatSubpage from '../../components/CustomerChatSubpage.jsx';
import FinancialReportModal from '../../components/FinancialReportModal.jsx';

import { useDashboardStore } from '../../store/useDashboardStore.js';
import { apiFetch } from '../../lib/api.js';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthStore } from '../../store/useAuthStore.js';

vi.mock('../../lib/api.js', async (original) => ({ ...await original(), apiFetch: vi.fn() }));

describe('Customer Chat Subpage & Financial Reports', () => {
  it('opens a mobile conversation and preserves a failed reply for retry', async () => {
    const thread = 'client:4fea3a5d-dcf1-46b4-8aca-e455f270a4d2';
    const history = [{ id: 'one', sender_role: 'customer', sender_name: 'Mira', text: 'Confirm the visit?' }];
    const posts = [];
    useAuthStore.setState({ session: { user: { id: 'staff' }, access_token: 'test-token' } });
    apiFetch.mockImplementation(async (path, options) => {
      if (path === '/api/chat/threads') return { threads: [{ thread_id: thread, participant_name: 'Mira' }] };
      if (options?.method === 'POST') {
        const body = JSON.parse(options.body);
        posts.push(body);
        if (posts.length === 1) throw new Error('Connection interrupted');
        const message = { ...body, id: 'saved', sender_role: 'super_admin' };
        history.push(message);
        return { message };
      }
      const id = new URL(path, 'https://test.invalid').searchParams.get('thread_id');
      return { messages: id === thread ? [...history] : [] };
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><CustomerChatSubpage /></QueryClientProvider>);
    const input = await screen.findByPlaceholderText(/Reply to Mira/i);
    expect(await screen.findByText('Confirm the visit?')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'Confirmed for Friday' } });
    fireEvent.click(screen.getByText('Send'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Connection interrupted/);
    expect(input).toHaveValue('Confirmed for Friday');
    expect(screen.queryByText('Confirmed for Friday')).toBeNull();
    fireEvent.click(screen.getByText('Send'));
    await waitFor(() => expect(input).toHaveValue(''));
    expect(posts[1]).toMatchObject({ thread_id: thread, text: 'Confirmed for Friday' });
    expect(await screen.findByText('Confirmed for Friday')).toBeInTheDocument();
  });

  it('starts one mobile conversation for a registered customer with multiple orders', async () => {
    const id = '6c822385-31aa-46b9-9ce5-17934ead4e19';
    useDashboardStore.setState({
      customers: [{ id: 'C-55', raw_id: id, name: 'Bao' }],
      orders: [{ id: 'ORD-301', customer_id: id, customer: 'Bao' }, { id: 'ORD-302', customer_id: id, customer: 'Bao' },
        { id: 'ORD-999', customer: 'Walk-in' }],
    });
    useAuthStore.setState({ session: { user: { id: 'superadmin-two' }, access_token: 'token-two' } });
    const sent = [];
    apiFetch.mockImplementation(async (path, options) => {
      if (path === '/api/chat/threads') return { threads: [] };
      if (options?.method === 'POST') {
        const body = JSON.parse(options.body);
        sent.push(body);
        return { message: { ...body, id: 'm2', sender_role: 'super_admin' } };
      }
      return { messages: [] };
    });
    render(<QueryClientProvider client={new QueryClient()}><CustomerChatSubpage /></QueryClientProvider>);
    expect(await screen.findByText('Customer Inquiries (1)')).toBeInTheDocument();
    const input = screen.getByPlaceholderText(/Reply to Bao/i);
    fireEvent.change(input, { target: { value: 'Your appointment is ready.' } });
    fireEvent.click(screen.getByText('Send'));
    await waitFor(() => expect(input).toHaveValue(''));
    expect(sent[0].thread_id).toBe(`client:${id}`);
    expect(screen.queryByText('Walk-in')).toBeNull();
  });

  it('renders recorded monthly revenue and jobs from analytics', async () => {
    apiFetch.mockResolvedValue([{bucket: '2026-11-01', revenue: 125.50, jobs: 3}]);
    render(<FinancialReportModal isOpen onClose={vi.fn()} />);
    expect(await screen.findByText('125.50')).toBeInTheDocument();
    expect(screen.getByText('2026-11')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    fireEvent.click(screen.getByText('Print'));
    expect(print).toHaveBeenCalled();
  });

  it('distinguishes an unavailable revenue report from an empty result', async () => {
    apiFetch.mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce([]);
    render(<FinancialReportModal isOpen onClose={vi.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Unavailable');
    fireEvent.click(screen.getByText('Retry'));
    expect(await screen.findByText('No revenue entries recorded.')).toBeInTheDocument();
  });
});
