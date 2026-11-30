import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TechnicianChatModal from '../../components/TechnicianChatModal.jsx';
import { useTechChatStore } from '../../store/useTechChatStore.js';
import { useDashboardStore } from '../../store/useDashboardStore.js';

import { QueryClientProvider, QueryClient } from '@tanstack/react-query';
const queryClient = new QueryClient();

import Chats from '../../pages/Chats.jsx';
import { apiFetch } from '../../lib/api.js';
import { useAuthStore } from '../../store/useAuthStore.js';
vi.mock('../../lib/api.js', async (original) => ({ ...await original(), apiFetch: vi.fn() }));

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useLocation: () => ({ pathname: '/' }),
  };
});

describe('TechnicianChatModal Features', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();

    useDashboardStore.setState({
      technicians: [
        {
          id: 101,
          code: 'T-101',
          name: 'Sarah Izzah',
          specialty: 'HVAC Master',
          status: 'AVAILABLE',
          zone: 'Klang Valley',
          avatar: '/logo1.png',
        },
      ],
    });

    useTechChatStore.setState({
      isOpen: true,
      activeTech: {
        id: 101,
        code: 'T-101',
        name: 'Sarah Izzah',
        specialty: 'HVAC Master',
        status: 'AVAILABLE',
        zone: 'Klang Valley',
        avatar: '/logo1.png',
      },
      threads: {},
    });
  });

  it('renders Open Chat Page button (replacing cipher button) and reset buttons', () => {
    render(
      <MemoryRouter>
        <QueryClientProvider client={queryClient}><TechnicianChatModal /></QueryClientProvider>
      </MemoryRouter>
    );

    // Open chat page button
    const chatBtn = screen.getByTitle('Open dedicated full Chats page');
    expect(chatBtn).toBeInTheDocument();
    expect(screen.getByText('Chats')).toBeInTheDocument();

    // Reset buttons
    const resetPosBtn = screen.getByTitle('Reset position to default bottom-right');
    expect(resetPosBtn).toBeInTheDocument();
    expect(screen.getByText('Reset Pos')).toBeInTheDocument();

    const resetSizeBtn = screen.getByTitle('Reset size to default minimum (460x620)');
    expect(resetSizeBtn).toBeInTheDocument();
    expect(screen.getByText('Reset Size')).toBeInTheDocument();

    // Verify Cipher button is no longer present in header
    expect(screen.queryByTitle('Inspect Raw Encrypted Cipher Payload')).not.toBeInTheDocument();
  });

  it('navigates to /chats and closes modal when Chats button is clicked', () => {
    render(
      <MemoryRouter>
        <QueryClientProvider client={queryClient}><TechnicianChatModal /></QueryClientProvider>
      </MemoryRouter>
    );

    const chatBtn = screen.getByTitle('Open dedicated full Chats page');
    fireEvent.click(chatBtn);

    expect(mockNavigate).toHaveBeenCalledWith('/chats', { state: { selectedTechCode: 'T-101' } });
    expect(useTechChatStore.getState().isOpen).toBe(false);
  });

  it('resets position and size when reset buttons are clicked', () => {
    localStorage.setItem('cyberhub_tech_chat_pos', JSON.stringify({ x: 100, y: 150 }));
    localStorage.setItem('cyberhub_tech_chat_size', JSON.stringify({ width: 600, height: 750 }));

    render(
      <MemoryRouter>
        <QueryClientProvider client={queryClient}><TechnicianChatModal /></QueryClientProvider>
      </MemoryRouter>
    );

    const resetPosBtn = screen.getByText('Reset Pos');
    fireEvent.click(resetPosBtn);
    expect(localStorage.getItem('cyberhub_tech_chat_pos')).toBeNull();

    const resetSizeBtn = screen.getByText('Reset Size');
    fireEvent.click(resetSizeBtn);
    expect(localStorage.getItem('cyberhub_tech_chat_size')).toBeNull();
  });
});

describe('Shared technician inbox', () => {
  it('discovers a technician from the inbox and shows a second superadmin the same conversation and incoming replies', async () => {
    useDashboardStore.setState({ technicians: [] });
    const history = [{ id: '1', text: 'Ready for dispatch', sender_role: 'technician', sender_name: 'Sam' }];
    const threadId = 'tech:T-508';
    const sent = [];
    apiFetch.mockImplementation(async (path, options) => {
      if (path === '/api/chat/threads') {
        return { threads: [{ thread_id: threadId, participant_name: 'Sam', last_message: history.at(-1).text }] };
      }
      if (options.method === 'POST') {
        const body = JSON.parse(options.body);
        sent.push(body);
        const message = { ...body, id: '2', sender_role: 'super_admin' };
        history.push(message);
        return { message };
      }
      return { messages: new URL(path, 'https://test.invalid').searchParams.get('thread_id') === threadId ? [...history] : [] };
    });
    const openInbox = (id) => {
      useTechChatStore.setState({ activeTech: null, isOpen: false });
      useAuthStore.setState({ session: { user: { id }, access_token: id }, profile: { full_name: id } });
      return render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Chats /></MemoryRouter></QueryClientProvider>);
    };
    const first = openInbox('Supervisor A');
    const input = await screen.findByPlaceholderText(/Type message to Sam/);
    fireEvent.change(input, { target: { value: 'Assignment confirmed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send', exact: true }));
    await screen.findAllByText('Assignment confirmed');
    expect(sent[0]).toMatchObject({ thread_id: threadId, sender_name: 'Supervisor A' });
    first.unmount();
    openInbox('Supervisor B');
    expect(await screen.findByText('Supervisor A')).toBeInTheDocument();
    history.push({ id: '3', text: 'Travel started', sender_role: 'technician', sender_name: 'Sam' });
    expect((await screen.findAllByText('Travel started', {}, { timeout: 4500 })).length).toBeGreaterThan(0);
  }, 7000);
});

describe('AdminCopilot Resizable and Reset Size', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('renders Reset Size button in AdminCopilot and clears stored size on reset', async () => {
    const { default: AdminCopilot } = await import('../../components/AdminCopilot.jsx');
    localStorage.setItem('cyberhub_copilot_size', JSON.stringify({ width: 500, height: 650 }));

    render(
      <MemoryRouter>
        <AdminCopilot />
      </MemoryRouter>
    );

    // Verify Reset Size button is in the header
    const resetSizeBtn = screen.getByTitle('Reset Copilot size to default minimum (360x500)');
    expect(resetSizeBtn).toBeInTheDocument();

    fireEvent.click(resetSizeBtn);
    expect(localStorage.getItem('cyberhub_copilot_size')).toBeNull();
  });
});

describe('SmartOrders Standard View Layout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('merges urgency, priority, and partsStock under Client & Location in standard view', async () => {
    const { default: SmartOrders } = await import('../../pages/SmartOrders.jsx');

    useDashboardStore.setState({
      orders: [
        {
          id: 'ORD-999',
          customer: 'David Tan',
          location: 'Petaling Jaya',
          appliance: 'Refrigerator',
          issue: 'Compressor clicking sound',
          urgency: 'CRITICAL',
          priority: 'Critical',
          partsStock: 'Van Stocked',
          status: 'PENDING',
          cost: 'RM 220.00',
          time: '2026-11-14 10:00',
          dateCategory: 'Today',
        },
      ],
    });

    render(
      <MemoryRouter>
        <SmartOrders />
      </MemoryRouter>
    );

    // In standard view (default):
    // 1. Client & Location cell contains the merged badges
    expect(screen.getByText('David Tan')).toBeInTheDocument();
    expect(screen.getByText('Petaling Jaya')).toBeInTheDocument();
    expect(screen.getByText('CRITICAL')).toBeInTheDocument();
    expect(screen.getByText('Critical')).toBeInTheDocument();
    expect(screen.getByText('Van Stocked')).toBeInTheDocument();

    // 2. Standalone column headers for Urgency, Priority, Parts Stock, and Status should be hidden in standard view
    const colHeaders = screen.getAllByRole('columnheader').map((th) => th.textContent);
    expect(colHeaders).not.toContain('Urgency');
    expect(colHeaders).not.toContain('Priority');
    expect(colHeaders).not.toContain('Parts Stock');
    expect(colHeaders).not.toContain('Status');
    expect(colHeaders.some((h) => h.includes('Matched Tech & Status'))).toBe(true);
  });

  it('shows an unspecified dispatch as unassigned, merges status into matched tech, and uses icon dispatch/track with tooltips', async () => {
    const { default: SmartOrders } = await import('../../pages/SmartOrders.jsx');

    useDashboardStore.setState({
      orders: [
        {
          id: 'ORD-101',
          customer: 'Amina Kassim',
          location: 'Shah Alam',
          appliance: 'Washing Machine',
          issue: 'Drum spinning error',
          urgency: 'NORMAL',
          priority: 'Normal',
          partsStock: 'Van Stocked',
          status: 'PENDING',
          assignedTech: 'Auto-Dispatched Field Unit',
          matchedTech: 'Auto-Dispatched',
          cost: 'RM 190.00',
          time: '2026-11-14 11:00',
          dateCategory: 'Today',
        },
        {
          id: 'ORD-102',
          customer: 'Liam Chen',
          location: 'Subang Jaya',
          appliance: 'Air Conditioner',
          issue: 'Sensor flashing red',
          urgency: 'NORMAL',
          priority: 'Normal',
          partsStock: 'Van Stocked',
          status: 'DISPATCHED',
          assignedTech: 'Jason Rahman',
          matchedTech: 'Jason Rahman',
          cost: 'RM 250.00',
          time: '2026-11-14 11:30',
          dateCategory: 'Today',
        },
      ],
    });

    render(
      <MemoryRouter>
        <SmartOrders />
      </MemoryRouter>
    );

    // 1. Matched tech should not display 'Auto-Dispatched'
    expect(screen.queryByText('Auto-Dispatched Field Unit')).not.toBeInTheDocument();
    expect(screen.queryByText('Auto-Dispatched')).not.toBeInTheDocument();
    expect(screen.getByText('Unassigned')).toBeInTheDocument();
    expect(screen.getByText('Jason Rahman')).toBeInTheDocument();

    // 2. Status pills rendered inside matched tech
    expect(screen.getAllByText('Pending Dispatch').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('In Route')).toBeInTheDocument();

    // 3. Dispatch and Live Track buttons are icons with tooltips
    const dispatchBtn = screen.getByTitle('Smart Dispatch Technician');
    expect(dispatchBtn).toBeInTheDocument();
    expect(dispatchBtn).toHaveClass('btn-dispatch-icon');

    const liveTrackBtn = screen.getByTitle('Dispatch details');
    expect(liveTrackBtn).toBeInTheDocument();
    expect(liveTrackBtn).toHaveClass('btn-livetrack-icon');

    // 4. Verify no chat button inside tech cell, but present in table-action-btns
    const techCells = document.querySelectorAll('.tech-cell');
    expect(techCells.length).toBeGreaterThan(0);
    techCells.forEach((tc) => {
      expect(tc.querySelector('.btn-action-chat')).toBeNull();
    });

    const actionChatBtns = document.querySelectorAll('.table-action-btns .btn-action-chat');
    expect(actionChatBtns.length).toBeGreaterThan(0);
  });

  it('opens and interacts with advanced features in Smart Dispatch and Live Tracking consoles', async () => {
    const { default: SmartOrders } = await import('../../pages/SmartOrders.jsx');

    useDashboardStore.setState({
      orders: [
        {
          id: 'ORD-201',
          customer: 'Kamal Hasan',
          location: 'Petaling Jaya',
          appliance: 'Bosch Dishwasher',
          issue: 'Drain pump blockage',
          urgency: 'NORMAL',
          priority: 'Normal',
          partsStock: 'Van Stocked',
          status: 'PENDING',
          assignedTech: 'Sarah Izzah',
          matchedTech: 'Sarah Izzah',
          cost: 'RM 180.00',
          time: '2026-11-14 12:00',
          dateCategory: 'Today',
        },
        {
          id: 'ORD-202',
          customer: 'Grace Ooi',
          location: 'Kuala Lumpur',
          appliance: 'Samsung Refrigerator',
          issue: 'Inverter cooling fault',
          urgency: 'URGENT',
          priority: 'High',
          partsStock: 'Van Stocked',
          status: 'DISPATCHED',
          assignedTech: 'Jason Rahman',
          matchedTech: 'Jason Rahman',
          cost: 'RM 280.00',
          time: '2026-11-14 12:30',
          dateCategory: 'Today',
        },
      ],
      technicians: [
        { name: 'Sarah Izzah', code: 'T-001', zone: 'Kuala Lumpur', status: 'AVAILABLE' },
        { name: 'Jason Rahman', code: 'T-002', zone: 'Petaling Jaya', status: 'ON_JOB' },
        { name: 'Kelvin Kaur', code: 'T-004', zone: 'Penang', status: 'AVAILABLE' },
      ],
    });

    render(
      <MemoryRouter>
        <SmartOrders />
      </MemoryRouter>
    );

    // 1. Open Smart Dispatch Console
    const dispatchBtn = screen.getByTitle('Smart Dispatch Technician');
    fireEvent.click(dispatchBtn);

    const assign = vi.fn().mockRejectedValueOnce(new Error('Assignment rejected')).mockResolvedValueOnce({});
    useDashboardStore.setState({dispatchTechnician: assign});
    fireEvent.change(screen.getByRole('combobox', {name: 'Technician'}), {target: {value: 'T-004'}});
    fireEvent.click(screen.getByText('Confirm assignment'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Assignment rejected');
    fireEvent.click(screen.getByText('Confirm assignment'));
    expect(assign).toHaveBeenLastCalledWith('ORD-201', 'T-004');
    fireEvent.click(screen.getByTitle('Dispatch details'));
    expect(await screen.findByRole('dialog', { name: 'Dispatch details' })).toHaveTextContent('ORD-202');
    expect(screen.queryByText('Live Speed')).toBeNull();
  });
});
