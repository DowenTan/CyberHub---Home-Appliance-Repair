// Filter tab interactions including Emergency / Critical triage
document.querySelectorAll('.filter-tab').forEach(tab => {
  tab.addEventListener('click', function () {
    document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
    this.classList.add('active');

    const filter = this.getAttribute('data-filter');
    const rows = document.querySelectorAll('.orders-table tbody tr');
    rows.forEach(row => {
      const text = row.innerText.toLowerCase();
      if (filter === 'all') {
        row.style.display = '';
      } else if (filter === 'emergency') {
        row.style.display = (text.includes('critical') || text.includes('emergency') || text.includes('🚨')) ? '' : 'none';
      } else if (filter === 'pending') {
        row.style.display = text.includes('pending') ? '' : 'none';
      } else if (filter === 'dispatched') {
        row.style.display = (text.includes('in transit') || text.includes('on site') || text.includes('dispatched')) ? '' : 'none';
      } else if (filter === 'completed') {
        row.style.display = text.includes('completed') ? '' : 'none';
      }
    });
  });
});

// Shared Technician Profile Pictures with Technicians Fleet Page
const techPhotos = {
  "Satou Kenji": "https://images.unsplash.com/photo-1543965170-4c01a586684e?auto=format&fit=crop&w=300&q=80",
  "Elena Tan": "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=300&q=80",
  "Ahmad Razak": "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=300&q=80",
  "Marcus Vance": "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=300&q=80",
  "Chloe Lim": "https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=300&q=80",
  "Siti Nurhaliza": "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=300&q=80",
  "David Fernandez": "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=300&q=80",
  "Vikram Singh": "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=300&q=80",
  "Kevin Chang": "https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?auto=format&fit=crop&w=300&q=80",
  "Farah Diana": "https://images.unsplash.com/photo-1567532939604-b6b5b0db2604?auto=format&fit=crop&w=300&q=80",
  "Harish Kumar": "https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?auto=format&fit=crop&w=300&q=80",
  "Michelle Lee": "https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=300&q=80",
  "Zulqarnain Ismail": "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=300&q=80",
  "Brandon Teoh": "https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=300&q=80",
  "Ananya Patel": "https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?auto=format&fit=crop&w=300&q=80",
  "Daniel O'Connor": "https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=300&q=80",
  "Hafizuddin Bakar": "https://images.unsplash.com/photo-1560250097-0b93528c311a?auto=format&fit=crop&w=300&q=80",
  "Rachel Tan": "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=300&q=80",
  "Raymond Wong": "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=300&q=80",
  "Nurul Huda": "https://images.unsplash.com/photo-1531746020798-e6953c6e8e04?auto=format&fit=crop&w=300&q=80",
  "Steven Nair": "https://images.unsplash.com/photo-1501196354995-cbb51c65aaea?auto=format&fit=crop&w=300&q=80"
};

// Advanced Dispatch Modal Logic with AI Match & Truck Spare Parts Stock
function openDispatchModal(orderId, techName, appliance, destination, requiredPart, stockStatus, matchScore) {
  const modalOrderEl = document.getElementById('modalOrderId');
  if (modalOrderEl) modalOrderEl.innerText = '#' + orderId;
  
  const modalTechEl = document.getElementById('modalTech');
  if (modalTechEl) modalTechEl.innerText = techName;
  
  const modalAppEl = document.getElementById('modalAppliance');
  if (modalAppEl) modalAppEl.innerText = appliance;
  
  const modalDestEl = document.getElementById('modalDest');
  if (modalDestEl) modalDestEl.innerText = destination;

  const modalPartEl = document.getElementById('modalRequiredPart');
  if (modalPartEl && requiredPart) modalPartEl.innerText = requiredPart;

  const modalStockEl = document.getElementById('modalPartStock');
  if (modalStockEl && stockStatus) {
    modalStockEl.innerText = stockStatus;
    modalStockEl.className = stockStatus.includes('Hub') ? 'truck-stock-tag hub-stock' : 'truck-stock-tag in-stock';
  }

  const modalScoreEl = document.getElementById('modalMatchScore');
  if (modalScoreEl && matchScore) modalScoreEl.innerText = matchScore + ' Match';

  const avatarEl = document.getElementById('modalAvatarInitials');
  if (avatarEl && techName) {
    const photo = techPhotos[techName];
    if (photo) {
      avatarEl.innerHTML = `<img src="${photo}" alt="${techName}" style="width: 100%; height: 100%; object-fit: cover; border-radius: 50%;">`;
      avatarEl.style.padding = '0';
      avatarEl.style.overflow = 'hidden';
    } else {
      const parts = techName.split(' ');
      avatarEl.innerText = parts.length > 1 ? (parts[0][0] + parts[1][0]).toUpperCase() : parts[0].substring(0, 2).toUpperCase();
    }
  }

  document.getElementById('dispatchModal').classList.add('show');
}

function closeDispatchModal() {
  document.getElementById('dispatchModal').classList.remove('show');
}

function confirmDispatch() {
  const orderId = document.getElementById('modalOrderId').innerText;
  const tech = document.getElementById('modalTech').innerText;
  alert(`✓ Smart Dispatch Confirmed for ${orderId}!\n• Assigned Specialist: ${tech}\n• Turn-by-turn navigation sent to field terminal.\n• Client ETA tracking link generated.`);
  closeDispatchModal();
}

function sendCustomerWhatsAppAlert() {
  const orderId = document.getElementById('modalOrderId').innerText;
  const tech = document.getElementById('modalTech').innerText;
  const dest = document.getElementById('modalDest').innerText;
  alert(`📲 WhatsApp Automated Notification Sent to Client at ${dest}:\n\n"Hello from CyberHub Service! Your certified technician ${tech} is on the way for Order ${orderId}. Live GPS tracking link: https://cyberhub.my/live/${orderId.replace('#','')}"`);
}

// Search filter
document.getElementById('orderSearch').addEventListener('keyup', function () {
  let val = this.value.toLowerCase();
  let rows = document.querySelectorAll('.orders-table tbody tr');
  rows.forEach(row => {
    let text = row.innerText.toLowerCase();
    row.style.display = text.includes(val) ? '' : 'none';
  });
});
