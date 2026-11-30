import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useDashboardStore } from '../../store/useDashboardStore';
import Customers from '../../pages/Customers';
import * as api from '../../lib/api';

vi.mock('../../lib/api', async (load) => ({
  ...await load(),
  createCustomer: vi.fn(), createOrder: vi.fn(), updateOrder: vi.fn(),
  createTechnician: vi.fn(), inviteStaffUser: vi.fn(), createSparePart: vi.fn(),
  recordAuditEvent: vi.fn(), updateGlobalPricing: vi.fn(),
  getOrders: vi.fn(), getTechnicians: vi.fn(), getSpareParts: vi.fn(), getGlobalPricing: vi.fn(),
  listCustomers: vi.fn(), listAdminUsers: vi.fn(), listAuditLogs: vi.fn(),
}));

const refresh = useDashboardStore.getState().fetchSupabaseData;

beforeEach(() => {
  useDashboardStore.setState({ fetchSupabaseData: vi.fn(), orders: [], customers: [], technicians: [], admins: [], spareParts: [], auditLogs: [] });
});
afterEach(() => vi.restoreAllMocks());

it.each([
  ['addCustomer', 'createCustomer', { name: 'Test' }, 'customers'],
  ['addTechnician', 'createTechnician', { name: 'Test' }, 'technicians'],
  ['addAdmin', 'inviteStaffUser', { name: 'Test' }, 'admins'],
  ['addSparePart', 'createSparePart', { sku: 'PRT-1' }, 'spareParts'],
  ['addOrder', 'createOrder', { id: 'ORD-1' }, 'orders'],
])('%s leaves the directory and audit history unchanged on rejection', async (action, method, draft, collection) => {
  api[method].mockRejectedValueOnce(new Error('Save failed'));
  await expect(useDashboardStore.getState()[action](draft)).rejects.toThrow('Save failed');
  expect(useDashboardStore.getState()[collection]).toEqual([]);
  expect(useDashboardStore.getState().auditLogs).toEqual([]);
});

it('retains the customer draft after a failed submit and uses the confirmed customer ID on retry', async () => {
  api.createCustomer.mockRejectedValueOnce(new Error('Customer save failed'));
  api.createCustomer.mockResolvedValueOnce({ customer: { id: 'server-customer' } });
  render(<Customers />);
  fireEvent.click(screen.getByText('Add New Customer'));
  const name = screen.getByPlaceholderText(/Mohd Syakir/);
  fireEvent.change(name, { target: { value: 'New Customer' } });
  fireEvent.change(screen.getByPlaceholderText(/client@gmail/), { target: { value: 'user@example.com' } });
  fireEvent.click(screen.getByText('Create Customer'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Customer save failed');
  expect(name).toHaveValue('New Customer');
  fireEvent.click(screen.getByText('Create Customer'));
  expect(await screen.findByText('New Customer')).toBeInTheDocument();
  expect(useDashboardStore.getState().customers[0].id).toBe('server-customer');
  expect(api.createCustomer.mock.lastCall[0]).toMatchObject({
    value_segment: 'STANDARD', risk_evaluation: 'LOW_RISK_LEGITIMATE',
  });
});

it('sends order details and targets the confirmed database ID on edit', async () => {
  api.createOrder.mockResolvedValue({ data: { id: 'server-order', booking_number: 'ORD-1' } });
  api.updateOrder.mockResolvedValue({ data: [{ id: 'server-order' }] });
  const details = { customer: 'A Customer', location: 'Penang', appliance: 'Oven', issue: 'No heat', priority: 'High', aiEstimate: 0 };
  await useDashboardStore.getState().addOrder({ id: 'ORD-1', ...details });
  expect(api.createOrder.mock.lastCall[0]).toMatchObject(details);
  await useDashboardStore.getState().updateOrder('ORD-1', { location: 'Johor', aiEstimate: 50 });
  expect(api.updateOrder).toHaveBeenCalledWith('server-order', expect.objectContaining({ location: 'Johor', aiEstimate: 50 }));
});


it('rebuilds directories from server rows, retaining booking IDs and CRM fields across refresh', async () => {
  api.getOrders.mockResolvedValue([{ id: 'ORD-123456789', raw_id: 'order-uuid', customer: 'Guest', cost: 'RM 0', aiEstimate: 0, matchedTech: '' }]);
  api.listCustomers.mockResolvedValue([{ id: 'CUST-1', raw_id: 'customer-uuid', value_segment: 'RETURNING', risk_evaluation: 'SCAM_FLAGGED', address: '' }]);
  api.getTechnicians.mockResolvedValue([{ id: 'tech-id', code: 'T-1', name: 'Technician', certs: '', avatar: 'uploaded-avatar' }]);
  api.getSpareParts.mockResolvedValue([{ sku: 'P-1', supplier_cost: 0, markup_percentage: 0, is_active: false }]);
  api.listAdminUsers.mockResolvedValue([{ id: 'staff-id', branch_id: 'branch', mfa_enabled: false, role: 'admin' }]);
  await refresh();
  const state = useDashboardStore.getState();
  expect(state.orders[0]).toMatchObject({ id: 'ORD-123456789', raw_id: 'order-uuid', cost: 'RM 0', aiEstimate: 0, matchedTech: '' });
  expect(state.customers[0]).toMatchObject({ id: 'CUST-1', raw_id: 'customer-uuid', segment: 'RETURNING', riskEvaluation: 'SCAM_FLAGGED', address: '' });
  expect(state.technicians[0]).toMatchObject({ id: 'tech-id', certs: '', avatar_url: 'uploaded-avatar' });
  expect(state.spareParts[0]).toMatchObject({ sku: 'P-1', cost: 0, markup: 0, active: false });
  expect(state.admins[0]).toMatchObject({ id: 'staff-id', branchId: 'branch', mfaEnabled: false });

  api.getOrders.mockResolvedValue([]);
  api.listCustomers.mockResolvedValue([]);
  api.getTechnicians.mockResolvedValue([]);
  api.getSpareParts.mockResolvedValue([]);
  api.listAdminUsers.mockResolvedValue([]);
  await refresh();
  for (const key of ['orders', 'customers', 'technicians', 'spareParts', 'admins']) {
    expect(useDashboardStore.getState()[key]).toEqual([]);
  }
});

it('saves complete pricing rates without losing overlapping field changes', async () => {
  useDashboardStore.setState({ globalPricing: { diagnosticFee: 12, laborRate: 60, emergencyMultiplier: 2 } });
  api.updateGlobalPricing.mockResolvedValue({ data: [{}] });
  const { updateGlobalPricing } = useDashboardStore.getState();
  await Promise.all([updateGlobalPricing({ diagnosticFee: 25 }), updateGlobalPricing({ laborRate: 70 })]);
  expect(api.updateGlobalPricing.mock.lastCall[0]).toEqual({ diagnostic_fee: 25, standard_labor_rate: 70, emergency_multiplier: 2 });
});


it('removes passwords from cached account rows, selected records, settings and nested audit history', async () => {
  const key = 'cyberhub-dashboard-state-v16';
  const oldRow = { id: 'server-customer', password: 'old-secret-value' };
  localStorage.setItem(key, JSON.stringify({ version: 0, state: {
    customers: [oldRow], selectedRecord: { type: 'customer', data: oldRow },
    userProfile: { username: 'test', password: 'old-secret-value' },
    auditLogs: [{ revertData: { previousData: oldRow } }],
  } }));
  await useDashboardStore.persist.rehydrate();
  expect(localStorage.getItem(key)).not.toContain('old-secret-value');
  expect(useDashboardStore.getState().customers).toEqual([]);
  api.createCustomer.mockResolvedValueOnce({ customer: { id: 'new-customer' } });
  await useDashboardStore.getState().addCustomer({ name: 'Customer', password: 'fresh-secret-value' });
  expect(api.createCustomer.mock.lastCall[0].password).toBe('fresh-secret-value');
  expect(localStorage.getItem(key)).not.toContain('fresh-secret-value');
  expect(useDashboardStore.getState().customers[0]).not.toHaveProperty('password');
});
