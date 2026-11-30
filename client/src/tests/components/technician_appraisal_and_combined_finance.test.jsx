import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TechnicianAppraisalModal from '../../components/TechnicianAppraisalModal.jsx';
import FinancialReportModal from '../../components/FinancialReportModal.jsx';

const MOCK_FLEET = [
  {
    id: 1,
    code: 'T-001',
    name: 'Sarah Izzah',
    specialty: 'Heating and Cooling (HVAC)',
    zone: 'Kuala Lumpur (Cheras / Ampang / Bukit Bintang)',
    rating: 4.9,
    completedJobs: 42,
    firstFixRate: '92%',
    avatar: '/logo1.png',
  },
  {
    id: 2,
    code: 'T-002',
    name: 'Jason Rahman',
    specialty: 'Laundry & Fabric Care',
    zone: 'Selangor (Petaling Jaya / Subang Jaya / Sunway)',
    rating: 4.4,
    completedJobs: 26,
    firstFixRate: '84%',
    avatar: '/logo1.png',
  },
];

describe('Technician report', () => {
  it('changes the displayed performance fields with the selected technician', () => {
    render(<TechnicianAppraisalModal isOpen technician={MOCK_FLEET[0]} fleet={MOCK_FLEET} onClose={vi.fn()} />);
    expect(screen.getByText('42')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox'), {target: {value: 'T-002'}});
    expect(screen.getByText('26')).toBeInTheDocument();
    expect(screen.queryByText('42')).toBeNull();
  });
  it('retains an unrated technician and zero completed jobs', () => {
    render(<TechnicianAppraisalModal isOpen technician={{code: 'T-3', name: 'New technician', completedJobs: 0}} />);
    expect(screen.getByText('Unrated')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
  });
});
