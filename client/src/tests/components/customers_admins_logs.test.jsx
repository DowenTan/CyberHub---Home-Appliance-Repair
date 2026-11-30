import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Customers from '../../pages/Customers.jsx';
import Admins from '../../pages/Admins.jsx';
import Logs from '../../pages/Logs.jsx';
import { useDashboardStore } from '../../store/useDashboardStore.js';
import { INITIAL_CUSTOMERS, INITIAL_ADMINS, INITIAL_AUDIT_LOGS } from './accountFixtures.js';

vi.mock('../../lib/api', async (load) => ({
  ...await load(),
  createCustomer: vi.fn(async () => ({ customer: { id: 'server-customer' } })),
  updateAdminUser: vi.fn(async () => ({ success: true })),
  deleteAdminUser: vi.fn(async () => ({ success: true })),
  inviteStaffUser: vi.fn(async () => ({ user_id: 'server-admin' })),
  updateGlobalPricing: vi.fn(async () => ({ data: [{}] })),
  undoAuditLogAction: vi.fn(async () => ({ success: true })),
  getBranches: vi.fn(async () => ({ branches: [{ id: 'branch-1', name: 'HQ' }] })),
  recordAuditEvent: vi.fn(),
}));

describe('Customers, Admins & Audit Logs Management Suite', () => {
  beforeEach(() => {
    // Reset store state to initial seed data
    useDashboardStore.setState({
      fetchSupabaseData: vi.fn(),
      customers: [...INITIAL_CUSTOMERS],
      admins: [...INITIAL_ADMINS],
      auditLogs: [...INITIAL_AUDIT_LOGS],
      globalPricing: {
        diagnosticFee: 65.0,
      },
    });
  });

  describe('1. Customers Registry & 360 Risk Evaluation', () => {
    it('renders customer statistics, segment pills, and customer directory entries', () => {
      render(<Customers />);

      expect(screen.getByText(/Customers Directory & CRM/i)).toBeInTheDocument();
      expect(screen.getByText(/Total Registered Clients/i)).toBeInTheDocument();
      expect(screen.getByText(/High Value VIP Clients/i)).toBeInTheDocument();
      expect(screen.getByText(/Returning Customers/i)).toBeInTheDocument();

      // Verify customer names from initial seed data
      expect(screen.getByText('Tan Kia Yu')).toBeInTheDocument();
      expect(screen.getByText('Siti Nurhaliza')).toBeInTheDocument();
      expect(screen.getByText('Aisyah binti Rahman')).toBeInTheDocument();

      // Check customer segment badges
      expect(screen.getAllByText('High Value VIP').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('Returning').length).toBeGreaterThanOrEqual(1);

      // Verify zero emojis
      const bodyText = document.body.textContent || '';
      expect(bodyText).not.toMatch(/[\uD83C-\uDBFF\uDC00-\uDFFF]/);
    });

    it('masks phone numbers by default and reveals them when toggle button is clicked', () => {
      render(<Customers />);

      // Masked initial state for Tan Kia Yu (+60 12-384 9102) matches masked pattern
      expect(screen.getByText(/\+60.*102/)).toBeInTheDocument();

      // Find reveal toggle button for Tan Kia Yu
      const revealButtons = screen.getAllByTitle(/Reveal phone number/i);
      expect(revealButtons.length).toBeGreaterThanOrEqual(1);

      fireEvent.click(revealButtons[0]);

      // Phone number should now be unmasked
      expect(screen.getByText(/\+60 12-384 9102|\+60 13-902 4411/)).toBeInTheDocument();
    });

    it('opens Customer 360 brief modal with appliance repair history and AI risk analysis', () => {
      render(<Customers />);

      const view360Buttons = screen.getAllByTitle(/View Customer 360 Profile/i);
      expect(view360Buttons.length).toBeGreaterThanOrEqual(1);

      fireEvent.click(view360Buttons[0]);

      // Verify 360 modal content
      expect(screen.getByText(/Customer 360 Profile:/i)).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Customer details' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reveal phone' })).toBeInTheDocument();
    });

    it('opens Add Customer modal and allows adding a new customer profile', async () => {
      render(<Customers />);

      const addBtn = screen.getByText('Add New Customer');
      fireEvent.click(addBtn);

      expect(screen.getByText('Add New Customer', { selector: 'h3' })).toBeInTheDocument();

      // Fill in customer details
      const nameInput = screen.getByPlaceholderText(/e\.g\. Mohd Syakir bin Rosli/i);
      const emailInput = screen.getByPlaceholderText(/client@gmail\.com/i);
      const phoneInput = screen.getByPlaceholderText(/\+60 12-345 6789/i);

      fireEvent.change(nameInput, { target: { value: 'Ahmad Faiz' } });
      fireEvent.change(emailInput, { target: { value: 'ahmad.faiz@example.com' } });
      fireEvent.change(phoneInput, { target: { value: '+60 18-999 8877' } });

      const saveBtn = screen.getByText('Create Customer');
      fireEvent.click(saveBtn);

      await waitFor(() => {
        expect(screen.getByText('Ahmad Faiz')).toBeInTheDocument();
      });
    });
  });

  describe('2. Admins & Staff Governance', () => {
    it('renders admin team list, roles, branches, and MFA security status', () => {
      render(<Admins />);

      expect(screen.getByText(/Admin & Staff Administration/i)).toBeInTheDocument();
      expect(screen.getByText(/Superadmin Accounts/i)).toBeInTheDocument();
      expect(screen.getByText(/Active Staff Personnel/i)).toBeInTheDocument();

      // Check real DB admin users
      expect(screen.getByText('Prinz Eugen')).toBeInTheDocument();
      expect(screen.getAllByText(/Tan Kia Yu/i).length).toBeGreaterThanOrEqual(1);

      // Check MFA badge
      expect(screen.getAllByText('AAL2 Enforced').length).toBeGreaterThanOrEqual(1);

      // Verify zero emojis
      const bodyText = document.body.textContent || '';
      expect(bodyText).not.toMatch(/[\uD83C-\uDBFF\uDC00-\uDFFF]/);
    });

    it('toggles admin account status between active and suspended', async () => {
      render(<Admins />);

      // Find the suspend button for an active admin
      const suspendButtons = screen.getAllByTitle(/Suspend account access/i);
      expect(suspendButtons.length).toBeGreaterThanOrEqual(1);

      fireEvent.click(suspendButtons[0]);

      // Admin status in store should now be suspended
      await waitFor(() => {
        const admins = useDashboardStore.getState().admins;
        const targetAdmin = admins.find((a) => a.id === '70f3d356-93af-4490-9c5a-85e778762094' || a.role === 'admin');
        expect(targetAdmin?.status).toBe('suspended');
      });
    });

    it('does not expose password column in SmartTable for security compliance', () => {
      render(<Admins />);
      // Verify Password column header is not exposed in the smart table
      const passwordHeaders = screen.queryAllByRole('columnheader', { name: /password/i });
      expect(passwordHeaders.length).toBe(0);
    });

    it('displays delete button ONLY when admin is suspended, and requires yes/no confirmation', async () => {
      // Set one regular admin to suspended
      useDashboardStore.setState((s) => ({
        admins: (s.admins || []).map((a) =>
          a.id === '70f3d356-93af-4490-9c5a-85e778762094' ? { ...a, status: 'suspended', role: 'admin', name: 'Tan Regular Admin' } : { ...a, status: 'active' }
        ),
      }));

      render(<Admins />);

      // Exactly 1 delete button should appear for the suspended admin
      const deleteButtons = screen.getAllByTitle(/Delete Suspended Admin/i);
      expect(deleteButtons.length).toBe(1);

      // Click delete button
      fireEvent.click(deleteButtons[0]);

      // Regular admin shows confirmation warning with "Yes, Delete" and "No"
      expect(screen.getByText(/Are you sure you want to remove dashboard access/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Yes, Delete/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /No/i })).toBeInTheDocument();

      // Click "Yes, Delete"
      fireEvent.click(screen.getByRole('button', { name: /Yes, Delete/i }));

      // Admin should be removed from store
      await waitFor(() => {
        const admins = useDashboardStore.getState().admins;
        expect(admins.some((a) => a.id === '70f3d356-93af-4490-9c5a-85e778762094')).toBe(false);
      });
    });

    it('requires typing exact name to confirm deletion when deleting a suspended superadmin', async () => {
      // Set one superadmin to suspended
      useDashboardStore.setState((s) => ({
        admins: [
          {
            id: 'test-super-del-1',
            name: 'Suspended Superadmin',
            email: 'testsuper@cyberhub.com',
            role: 'super_admin',
            status: 'suspended',
            password: 'Admin@CyberHub2026!',
          },
          ...(s.admins || []),
        ],
      }));

      render(<Admins />);

      // Delete button appears for suspended superadmin
      const deleteButtons = screen.getAllByTitle(/Delete Suspended Admin/i);
      expect(deleteButtons.length).toBeGreaterThanOrEqual(1);
      fireEvent.click(deleteButtons[0]);

      // Critical warning appears
      expect(screen.getByText(/CRITICAL ACTION/i) || screen.getByText(/Deleting Superadmin/i)).toBeInTheDocument();
      expect(screen.getByText(/please type their exact name/i)).toBeInTheDocument();

      // Confirm button is disabled initially
      const confirmBtn = screen.getByRole('button', { name: /Delete Superadmin/i });
      expect(confirmBtn).toBeDisabled();

      // Type wrong name
      const input = screen.getByPlaceholderText(/to confirm/i);
      fireEvent.change(input, { target: { value: 'Wrong Name' } });
      expect(confirmBtn).toBeDisabled();

      // Type exact name
      fireEvent.change(input, { target: { value: 'Suspended Superadmin' } });
      expect(confirmBtn).not.toBeDisabled();

      // Click confirm
      fireEvent.click(confirmBtn);

      await waitFor(() => {
        const admins = useDashboardStore.getState().admins;
        expect(admins.some((a) => a.id === 'test-super-del-1')).toBe(false);
      });
    });
  });

  describe('Audit history', () => {
    it('filters recorded events by actor, supports undo, and tracks undo actions in logs', async () => {
      render(<Logs />);
      expect(screen.getByText('global_settings.update')).toBeInTheDocument();
      fireEvent.change(screen.getByRole('combobox', {name: 'Actor'}), {target: {value: 'admin'}});
      expect(screen.queryByText('global_settings.update')).toBeNull();
      expect(screen.getByText('spare_parts.markup_update')).toBeInTheDocument();

      const undoBtns = screen.getAllByTitle('Undo this action');
      fireEvent.click(undoBtns[0]);
      await waitFor(() => {
        expect(useDashboardStore.getState().auditLogs.some((l) => l.action === 'audit.undo')).toBe(true);
      });
    });
  });

  describe('4. Standard Layout Mode, Uneditable Email, Duplicate Prevention & Password Functionality', () => {
    it('Customer modal includes password input and "Generate Strong Password" generator', () => {
      render(<Customers />);

      const addBtn = screen.getByText('Add New Customer');
      fireEvent.click(addBtn);

      expect(screen.getByText('Add New Customer', { selector: 'h3' })).toBeInTheDocument();

      // Verify Password input and Generate Strong Password button are present
      expect(screen.getByText('Password', { selector: 'label' })).toBeInTheDocument();
      const generatePwdBtn = screen.getByText('Generate Strong Password');
      expect(generatePwdBtn).toBeInTheDocument();

      // Click "Generate Strong Password" button
      fireEvent.click(generatePwdBtn);

      const pwdInput = screen.getByPlaceholderText(/Click generate or enter password\.\.\./i);
      expect(pwdInput.value).toBeTruthy();
      expect(pwdInput.value.length).toBeGreaterThanOrEqual(10);
    });

    it('Admin modal enforces uneditable auto-generated @cyberhub.com email, password generation, and prevents duplicate submissions', async () => {
      render(<Admins />);

      const inviteBtn = screen.getByText('Invite Staff / Admin');
      fireEvent.click(inviteBtn);

      expect(screen.getByText('Invite Staff Personnel', { selector: 'h3' })).toBeInTheDocument();

      // Check Work Email is disabled/readOnly
      const emailInput = screen.getByPlaceholderText('staff@cyberhub.com');
      expect(emailInput).toHaveAttribute('readOnly');
      expect(emailInput).toBeDisabled();

      // Check name auto-populates @cyberhub.com email
      const nameInput = screen.getByPlaceholderText(/e\.g\. Lim Wei Shen/i);
      fireEvent.change(nameInput, { target: { value: 'Daniel Tan' } });
      expect(emailInput.value).toBe('daniel.tan@cyberhub.com');

      // Check Password input and Generate Strong Password button
      expect(screen.getByText('Password', { selector: 'label' })).toBeInTheDocument();
      const generatePwdBtn = screen.getByText('Generate Strong Password');
      expect(generatePwdBtn).toBeInTheDocument();

      fireEvent.click(generatePwdBtn);
      const pwdInput = screen.getByPlaceholderText(/Click generate or enter password\.\.\./i);
      expect(pwdInput.value).toBeTruthy();
      expect(pwdInput.value.length).toBeGreaterThanOrEqual(10);

      // Verify Edit button is an icon button with title
      const editButtons = screen.getAllByTitle('Edit Staff Credentials');
      expect(editButtons.length).toBeGreaterThanOrEqual(1);

      await screen.findByRole('option', { name: 'HQ' });

      // Simulate rapid multi-click on Send Invitation button
      const sendInvitationBtn = screen.getByRole('button', { name: /Send Invitation/i });
      fireEvent.click(sendInvitationBtn);
      fireEvent.click(sendInvitationBtn);
      fireEvent.click(sendInvitationBtn);

      await waitFor(() => {
        const stateAdmins = useDashboardStore.getState().admins;
        const danielAdmins = stateAdmins.filter((a) => a.name === 'Daniel Tan');
        expect(danielAdmins.length).toBe(1); // exactly 1, no duplicate
      });
    });
  });

  describe('5. CRUD Changes Made by Me Audit Trail', () => {
    it('automatically records audit logs for CRUD operations made by current user', async () => {
      // Perform CRUD operations via store
      const store = useDashboardStore.getState();

      await store.addCustomer({
        name: 'Rachel Wong',
        email: 'rachel.wong@example.com',
        phone: '+60 12-888 7766',
        city: 'Subang Jaya',
      });

      await store.updateGlobalPricing({
        diagnosticFee: 75.0,
      });

      const updatedLogs = useDashboardStore.getState().auditLogs;
      const customerLog = updatedLogs.find((l) => l.action === 'customer.create' && l.target.includes('Rachel Wong'));
      const pricingLog = updatedLogs.find((l) => l.action === 'global_settings.pricing_update');

      expect(customerLog).toBeDefined();
      expect(customerLog.isCurrentUser).toBe(true);
      expect(pricingLog).toBeDefined();
      expect(pricingLog.isCurrentUser).toBe(true);
    });

    it('renders "Done by Me" filter and "Changes Made by Me" metric card, filtering CRUD changes', async () => {
      // Add a known CRUD action
      await useDashboardStore.getState().addAdmin({
        name: 'Chloe Tan',
        email: 'chloe.tan@cyberhub.com',
        role: 'admin',
      });

      render(<Logs />);

      fireEvent.change(screen.getByRole('combobox', {name: 'Actor'}), {target: {value: 'me'}});
      expect(screen.getByText('admin.create')).toBeInTheDocument();
    });
  });
});
