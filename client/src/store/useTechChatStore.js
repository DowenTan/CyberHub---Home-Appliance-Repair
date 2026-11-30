import { create } from 'zustand';
export const FREQUENT_DISPATCH_TEXTS = [
  { label: 'Ask ETA', text: 'What is your current ETA to client location?' },
  { label: 'Upload Photos', text: 'Please upload customer site & fault photos upon arrival.' },
  { label: 'Parts Ready', text: 'Required replacement parts are verified & ready for pickup at Hub.' },
  { label: 'Emergency Expedite', text: 'Emergency dispatch: high priority job, please expedite transit.' },
  { label: 'Call Customer', text: 'Customer is on-site waiting. Please call before entering property.' },
  { label: 'Reschedule', text: 'Customer requested reschedule to a later time window today.' },
  { label: 'Quote Approved', text: 'Quote & extra labor approved by supervisor. Proceed with repair.' },
  { label: 'Diagnostic Status', text: 'Diagnostic complete? Update fault status in the app.' },
  { label: 'Job Verified', text: 'Job verified completed. Proceed to next assigned queue.' },
  { label: 'Weather / Traffic', text: 'Heavy rain & slow traffic reported in your sector. Drive safely.' },
];

export const useTechChatStore = create((set) => ({
  isOpen: false,
  activeTech: null,
  openChatWithTech: (tech) => {
    const code = tech?.code || tech?.employee_code;
    if (!code) return;
    set({ isOpen: true, activeTech: {
      ...tech, code, name: tech.name || tech.full_name || code, avatar: tech.avatar || tech.avatar_url || '/logo1.png',
    } });
  },
  closeChat: () => set({ isOpen: false }),
}));
