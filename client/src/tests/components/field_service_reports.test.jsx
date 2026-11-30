import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import FieldServiceReportsModal from '../../components/FieldServiceReportsModal.jsx';

describe('FieldServiceReportsModal', () => {
  const sampleOrder = {
    id: 'ORD-501',
    customer: 'Tan Kia Yu',
    phone: '+6012-3456789',
    location: 'Petaling Jaya, Selangor',
    appliance: 'Samsung Inverter Refrigerator (520L)',
    modelNumber: 'RT53K6271BS/SL',
    serialNumber: 'SN-SAMS-98234-KL',
    techName: 'Satou Kenji',
    techCode: 'T-001',
    status: 'COMPLETED',
    date: '2026-11-14',
    completionTime: '14:30 MYT',
  };

  it('uses the saved repair details without manufacturing invoices or findings', () => {
    render(<FieldServiceReportsModal isOpen orderData={sampleOrder} onClose={vi.fn()} />);
    expect(screen.getByText(sampleOrder.serialNumber)).toBeInTheDocument();
    expect(screen.getByText(sampleOrder.techName)).toBeInTheDocument();
    expect(screen.queryByText(/PAID & SETTLED/i)).toBeNull();
  });

  it('includes a quotation when supplied for the selected order', () => {
    const order = {...sampleOrder, quotations: [{ id: 'q1', version: 2, description: 'Replace the relay', total_myr: 75, status: 'approved' }]};
    render(<FieldServiceReportsModal isOpen orderData={order} onClose={vi.fn()} />);
    expect(screen.getByText('Replace the relay')).toBeInTheDocument();
    expect(screen.getByText('RM 75.00')).toBeInTheDocument();
  });

  it('prints the selected service record', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    render(<FieldServiceReportsModal isOpen orderData={sampleOrder} onClose={vi.fn()} />);
    fireEvent.click(screen.getByText('Print report'));
    expect(print).toHaveBeenCalled();
  });
});
