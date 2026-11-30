import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { installLegacyChartRuntime } from './legacyChartRuntime.js';
import { useDashboardStore } from '../store/useDashboardStore.js';
import './legacy-chart-runtime.css';

const PAGE_PATHS = {
  'index.html': '/',
  'smart-orders.html': '/smart-orders',
  'technicians.html': '/technicians',
  'ai-diagnostics.html': '/ai-diagnostics',
  'service-analytics.html': '/service-analytics',
  'price-settings.html': '/price-settings',
  'settings.html': '/settings',
};

function bodyFromDocument(markup) {
  const body = markup.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? markup;

  return body
    .replaceAll('./image/', '/image/')
    .replace(/\sonclick=/gi, ' data-legacy-click=')
    .replace(/\sonchange=/gi, ' data-legacy-change=');
}

function executeLegacyScript(root, source, Chart) {
  const functionNames = [...new Set(
    [...source.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g)].map((match) => match[1])
  )];
  const returnValue = functionNames.length ? `return { ${functionNames.join(', ')} };` : 'return {};';

  // Safe DOM proxy so missing search inputs or canvas elements gracefully don't throw null reference errors
  const proxyDoc = new Proxy(root.ownerDocument, {
    get(target, prop) {
      if (prop === 'getElementById') {
        return (id) => {
          try {
            const el = root.querySelector('#' + CSS.escape(id)) || target.getElementById(id);
            if (el) return el;
            return {
              addEventListener: () => {},
              removeEventListener: () => {},
              classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
              style: {},
              setAttribute: () => {},
              getAttribute: () => null,
              getContext: () => null,
              innerText: '',
              innerHTML: '',
              value: '',
            };
          } catch {
            return null;
          }
        };
      }
      const val = target[prop];
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });

  const runner = new Function(
    'root',
    'Chart',
    'document',
    `const window = document.defaultView;\n${source}\n${returnValue}`
  );

  return runner(root, Chart, proxyDoc);
}

function runTemplateAction(expression, actions, element) {
  const functionName = expression.match(/^\s*([A-Za-z_$][\w$]*)\s*\(/)?.[1];
  const availableActions = {
    ...actions,
    alert: window.alert.bind(window),
  };
  if (!functionName || typeof availableActions[functionName] !== 'function') return;

  const call = expression
    .replace(/^\s*[A-Za-z_$][\w$]*\s*\(/, `actions.${functionName}(`)
    .replace(/\bthis\b/g, 'element');

  new Function('actions', 'element', `"use strict"; ${call}`)(availableActions, element);
}

function showToast(message, isError = false) {
  document.querySelectorAll('.settings-toast').forEach((el) => el.remove());

  const toast = document.createElement('div');
  toast.className = 'settings-toast' + (isError ? ' error' : '');
  toast.style.position = 'fixed';
  toast.style.bottom = '28px';
  toast.style.left = '50%';
  toast.style.right = 'auto';
  toast.style.transform = 'translateX(-50%)';
  toast.style.zIndex = '2147483647';
  toast.style.boxShadow = '0 8px 32px rgba(0,0,0,0.85), 0 0 16px rgba(46, 213, 115, 0.35)';
  toast.style.background = isError ? 'rgba(255, 71, 87, 0.96)' : 'rgba(1, 8, 31, 0.96)';
  toast.style.border = `1.5px solid ${isError ? '#ff4757' : '#2ed573'}`;
  toast.style.color = isError ? '#ffffff' : '#2ed573';
  toast.style.padding = '12px 28px';
  toast.style.borderRadius = '50px';
  toast.style.fontSize = '13px';
  toast.style.fontWeight = '700';
  toast.style.letterSpacing = '0.3px';
  toast.style.whiteSpace = 'nowrap';
  toast.style.pointerEvents = 'auto';
  toast.style.cursor = 'default';
  toast.style.transition = 'all 0.3s ease';
  toast.textContent = message;

  document.body.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translate(-50%, 10px)';
    setTimeout(() => toast.remove(), 350);
  }, 3500);
}


// Predefined Specialty Categories, Certifications, and Malaysian Regions
const TECH_SPECIALTIES = [
  'HVAC & Heat Pumps',
  'Inverter Refrigerators & Freezers',
  'Front & Top Load Washing Machines',
  'Electric & Gas Cooking Ranges',
  'Dishwashers & Ventilation Systems',
  'Small Kitchen Appliances & Food Prep',
  'OLED, QLED & Smart TV Diagnostics',
  'Audio Receivers & Hi-Fi Systems',
  'Robotic & Cordless Vacuums',
  'Commercial Chillers & Cold Rooms',
  'Power PCB & Component-Level SMD Repair',
];

const TECH_CERTIFICATIONS = [
  'EPA Universal 608 Certified',
  'Daikin VRV/VRF Specialist',
  'R32 & R410A Safety Handling',
  'Electrolux Master Technician',
  'Samsung Digital Inverter Certified',
  'LG DirectDrive Systems L3',
  'Panasonic Inverter AC Certified',
  'IPC-A-610 Electronics Diagnostic L2',
  'OLED Display Circuit Board Repair',
  'Dyson Digital Motor & Battery Lead',
  'Suruhanjaya Tenaga (ST) Gas Competent',
  'Bosch EcoSilence & Dishwasher Master',
  'Miele Certified Domestic Specialist',
  'Commercial Chiller Mechanic Grade 1',
  'IoT & Smart Home Protocol (Zigbee/Matter)',
  'Micro-Soldering & SMD Rework Certified',
];

const MALAYSIAN_REGIONS = [
  { state: 'Kuala Lumpur', zone: 'Kuala Lumpur (Cheras / Ampang / Bukit Bintang)' },
  { state: 'Kuala Lumpur', zone: 'Kuala Lumpur (Bangsar / Mont Kiara / Kepong)' },
  { state: 'Selangor', zone: 'Selangor (Petaling Jaya / Subang Jaya / Sunway)' },
  { state: 'Selangor', zone: 'Selangor (Shah Alam / Klang / Kota Kemuning)' },
  { state: 'Selangor', zone: 'Selangor (Puchong / Cyberjaya / Putrajaya)' },
  { state: 'Selangor', zone: 'Selangor (Gombak / Rawang / Selayang)' },
  { state: 'Penang', zone: 'Penang (Georgetown / Bayan Lepas / Butterworth)' },
  { state: 'Johor', zone: 'Johor (Johor Bahru / Iskandar Puteri / Skudai)' },
  { state: 'Perak', zone: 'Perak (Ipoh / Taiping)' },
  { state: 'Melaka', zone: 'Melaka (Melaka Tengah / Ayer Keroh)' },
  { state: 'Negeri Sembilan', zone: 'Negeri Sembilan (Seremban / Nilai)' },
  { state: 'Pahang', zone: 'Pahang (Kuantan)' },
  { state: 'Kedah', zone: 'Kedah (Alor Setar / Sungai Petani)' },
  { state: 'Kelantan', zone: 'Kelantan (Kota Bharu)' },
  { state: 'Terengganu', zone: 'Terengganu (Kuala Terengganu)' },
  { state: 'Perlis', zone: 'Perlis (Kangar)' },
  { state: 'Sabah', zone: 'Sabah (Kota Kinabalu / Sandakan)' },
  { state: 'Sarawak', zone: 'Sarawak (Kuching / Miri)' },
  { state: 'Putrajaya', zone: 'Putrajaya (Federal Territory)' },
];

function parseCertsList(val, fallback = 'EPA Universal 608 Certified') {
  if (!val) return fallback ? [fallback] : [];
  if (Array.isArray(val)) {
    const list = val
      .map((item) => {
        if (!item) return '';
        if (typeof item === 'string') return item.trim();
        if (typeof item === 'object') return (item.title || item.name || '').trim();
        return String(item).trim();
      })
      .filter(Boolean);
    return list.length > 0 ? list : (fallback ? [fallback] : []);
  }
  if (typeof val === 'object') {
    const str = val.title || val.name || val.certifications || '';
    return str ? [str] : (fallback ? [fallback] : []);
  }
  const str = String(val).replace(/^Primary Certifications:\s*/i, '').trim();
  if (!str) return fallback ? [fallback] : [];
  return str.split(/[,|•\/]/).map((s) => s.trim()).filter(Boolean);
}

function syncTechProfilePanel(identifier, root) {
  if (!identifier || !root) return;
  const store = useDashboardStore.getState();
  const tech = store.technicians?.find(
    (t) => t.code?.toUpperCase() === identifier.toUpperCase() ||
           t.name?.toLowerCase() === identifier.toLowerCase()
  );
  if (!tech) return;

  const panel = root.querySelector('#techProfilePanel');
  if (!panel) return;

  const defaultAvatar = '/logo1.png';

  // 1. Photo, Name, Status, and Role with SYNCED TECH ID
  const panelImg = panel.querySelector('#panelImg');
  if (panelImg) panelImg.src = tech.avatar || defaultAvatar;

  const panelName = panel.querySelector('#panelName');
  if (panelName) panelName.textContent = tech.name;

  const panelRole = panel.querySelector('#panelRole');
  if (panelRole) panelRole.textContent = tech.specialty || 'Master Technician';

  const panelStatus = panel.querySelector('#panelStatus');
  if (panelStatus) {
    panelStatus.textContent = tech.status === 'AVAILABLE' ? 'Available - Ready for Dispatch' : (tech.status === 'ON_JOB' ? 'On-Site / Dispatched' : 'Offline');
    panelStatus.className = `status-pill ${(tech.status || 'available').toLowerCase()}`;
  }

  // 2. Performance Analytics
  const panelFixRate = panel.querySelector('#panelFixRate');
  if (panelFixRate) panelFixRate.textContent = `${tech.completedJobs > 100 ? '98%' : '94%'}`;

  const panelRating = panel.querySelector('#panelRating');
  if (panelRating) panelRating.textContent = `${Number(tech.rating || 4.9).toFixed(1)} / 5.0`;

  // 3. Certifications list
  const panelCerts = panel.querySelector('#panelCerts');
  if (panelCerts) {
    const certsArr = parseCertsList(tech.certs || tech.certifications || tech.bio || tech.specialty);
    panelCerts.innerHTML = certsArr.map((c) => `<span class="cert-tag" style="margin-right: 4px; margin-bottom: 4px;">${c}</span>`).join('');
  }

  // 4. Truck Spare Parts Stock based on specialty
  const panelVanItems = panel.querySelector('#panelVanItems');
  if (panelVanItems) {
    const spec = (tech.specialty || '').toLowerCase();
    let items = ['Universal Inverter Board', 'High-Voltage Capacitor', 'Digital Multimeter & Sensor Probe'];
    if (spec.includes('hvac') || spec.includes('air') || spec.includes('cool')) {
      items = ['R410A / R32 Refrigerant Cylinder (4kg)', 'Stepper Louver Motor', 'Universal Capacitor 45uF', 'DC Inverter Fan Motor'];
    } else if (spec.includes('wash') || spec.includes('laundry')) {
      items = ['Universal Drain Pump 30W', 'DirectDrive Rotor Hall Sensor', 'Inlet Solenoid Valve 220V', 'Drum Suspension Strut'];
    } else if (spec.includes('refrig') || spec.includes('freezer')) {
      items = ['Defrost Thermostat Sensor Bimetal', 'PTC Starter Relay', 'R600a Gas Canister', 'Inverter Compressor PCB'];
    } else if (spec.includes('tv') || spec.includes('electronic') || spec.includes('oled')) {
      items = ['4K OLED Main Logic PCB', 'High-Frequency SMD Inductor Kit', 'Ribbon FFC Cable Set', 'Surge-Protected Power Supply'];
    } else if (spec.includes('cook') || spec.includes('oven')) {
      items = ['Bake Heating Element 2400W', 'Ignition Spark Switch', 'Thermocouple Sensor', 'Ceramic Terminal Block'];
    } else if (spec.includes('small') || spec.includes('kitchen') || spec.includes('food')) {
      items = ['Titanium 1200W Motor Armature', 'Thermal Fuse 10A 240°C', 'Carbon Brush Set', 'Speed Switch Control PCB'];
    }
    panelVanItems.innerHTML = items.map((item) => `
      <span class="van-part-chip"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#2ed573" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg> ${item}</span>
    `).join('');
  }

  // 5. Google Maps iframe telemetry
  const mapFrame = panel.querySelector('#techMapFrame');
  if (mapFrame) {
    const locQuery = encodeURIComponent(`${tech.zone || 'Kuala Lumpur'}, Malaysia`);
    mapFrame.src = `https://maps.google.com/maps?q=${locQuery}&t=&z=14&ie=UTF8&iwloc=&output=embed`;
  }

  // 6. Verified Customer Feedback / Comment (Bottommost of techProfilePanel)
  let commentSec = panel.querySelector('#panelCustomerCommentSection');
  if (!commentSec) {
    const rightContent = panel.querySelector('.app-right-content') || panel;
    commentSec = document.createElement('div');
    commentSec.className = 'app-right-section';
    commentSec.id = 'panelCustomerCommentSection';
    commentSec.style.cssText = 'margin-top: 14px; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 14px; margin-bottom: 24px;';
    commentSec.innerHTML = `
      <div class="app-right-section-header" style="display: flex; justify-content: space-between; align-items: center; padding: 0 16px;">
        <h2>Verified Customer Review</h2>
        <span style="color: #f1c40f; font-size: 12px; font-weight: 700;" id="panelCommentStars">★★★★★ 5.0</span>
      </div>
      <div style="padding: 12px 14px; background: rgba(5, 19, 64, 0.45); border-radius: 8px; border-left: 3px solid #ff7300; margin: 10px 16px 0 16px;">
        <p id="panelCustomerComment" style="font-size: 12px; font-style: italic; color: #e2e8f0; line-height: 1.5; margin: 0 0 8px 0;"></p>
        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: #9ca3af;">
          <span id="panelCommentAuthor" style="color: #ff7300; font-weight: 600;"></span>
          <span style="color: #2ed573; font-weight: 600;">✓ Verified Repair</span>
        </div>
      </div>
    `;
    rightContent.appendChild(commentSec);
  }

  const commentP = commentSec.querySelector('#panelCustomerComment');
  const authorSpan = commentSec.querySelector('#panelCommentAuthor');
  const starsSpan = commentSec.querySelector('#panelCommentStars');
  if (commentP) {
    commentP.textContent = `"${tech.customerComment || tech.customer_comment || 'Prompt service, highly skilled and diagnosed the error code immediately. Excellent workmanship!'}"`;
  }
  if (authorSpan) {
    authorSpan.textContent = `— ${tech.customerCommentAuthor || tech.customer_comment_author || 'Verified Customer'}`;
  }
  if (starsSpan) {
    const starRating = Number(tech.customerCommentRating || tech.rating || 5.0).toFixed(1);
    starsSpan.textContent = `★★★★★ ${starRating}`;
  }

  // 6. Highlight active row in table and open panel
  root.querySelectorAll('#techTable tbody tr').forEach((tr) => {
    tr.classList.remove('selected-tech-row');
  });
  const activeTr = root.querySelector(`#techTable tbody tr[data-record-id="${tech.code}"]`);
  if (activeTr) activeTr.classList.add('selected-tech-row');

  panel.classList.add('show');
}

// Expose globally for any legacy HTML inline onclicks
if (typeof window !== 'undefined') {
  window.loadTechProfile = (identifier) => {
    const root = document.querySelector('.legacy-page-wrapper') || document.body;
    syncTechProfilePanel(identifier, root);
  };
}

// Modal dialog for Add New and Edit CRUD operations
function openCrudModal({ type, mode = 'create', id, initialData = {}, store, onSave }) {
  const existingOverlay = document.querySelector('.ch-crud-modal-overlay');
  if (existingOverlay) existingOverlay.remove();

  const overlay = document.createElement('div');
  overlay.className = 'ch-crud-modal-overlay';

  const titlePrefix = mode === 'create' ? '+ Create New' : '✏️ Edit';
  let title = `${titlePrefix} Record`;
  let formBodyHtml = '';

  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');

  if (type === 'orders') {
    title = `${titlePrefix} Service Order`;
    const orderId = initialData.id || `ORD-${Math.floor(888 + Math.random() * 900)}`;
    formBodyHtml = `
      <div class="ch-form-row">
        <div class="ch-form-group">
          <label>Order ID</label>
          <input type="text" id="modalOrderId" class="ch-input" value="${orderId}" ${mode === 'edit' ? 'readonly' : ''} />
        </div>
        <div class="ch-form-group">
          <label>Urgency Level</label>
          <select id="modalOrderUrgency" class="ch-select">
            <option value="CRITICAL" ${initialData.urgency === 'CRITICAL' ? 'selected' : ''}>🚨 CRITICAL</option>
            <option value="URGENT" ${initialData.urgency === 'URGENT' ? 'selected' : ''}>⚡ URGENT</option>
            <option value="NORMAL" ${!initialData.urgency || initialData.urgency === 'NORMAL' ? 'selected' : ''}>🔵 NORMAL</option>
            <option value="LOW" ${initialData.urgency === 'LOW' ? 'selected' : ''}>🟢 LOW</option>
          </select>
        </div>
      </div>
      <div class="ch-form-row">
        <div class="ch-form-group">
          <label>Customer Name</label>
          <input type="text" id="modalOrderCustomer" class="ch-input" value="${initialData.customer || 'Sarah Lee'}" />
        </div>
        <div class="ch-form-group">
          <label>Client Location</label>
          <input type="text" id="modalOrderLocation" class="ch-input" value="${initialData.location || 'Mont Kiara, KL'}" />
        </div>
      </div>
      <div class="ch-form-group">
        <label>Appliance Model & Category</label>
        <input type="text" id="modalOrderAppliance" class="ch-input" value="${initialData.appliance || 'Samsung French-Door Refrigerator'}" />
      </div>
      <div class="ch-form-group">
        <label>Reported Issue / Fault Symptoms</label>
        <textarea id="modalOrderIssue" class="ch-input" rows="2" style="resize:vertical;">${initialData.issue || 'Evaporator fan frost choke, cooling failing'}</textarea>
      </div>
      <div class="ch-form-row">
        <div class="ch-form-group">
          <label>Assigned Technician</label>
          <input type="text" id="modalOrderTech" class="ch-input" value="${initialData.assignedTech || 'Auto-Match'}" />
        </div>
        <div class="ch-form-group">
          <label>Status</label>
          <select id="modalOrderStatus" class="ch-select">
            <option value="PENDING" ${!initialData.status || initialData.status === 'PENDING' ? 'selected' : ''}>PENDING</option>
            <option value="DISPATCHED" ${initialData.status === 'DISPATCHED' ? 'selected' : ''}>DISPATCHED</option>
            <option value="COMPLETED" ${initialData.status === 'COMPLETED' ? 'selected' : ''}>COMPLETED</option>
          </select>
        </div>
      </div>
    `;
  } else if (type === 'techs') {
    title = `${titlePrefix} Field Technician`;
    const defaultAvatar = '/logo1.png';
    const existingCount = store?.technicians?.length || 8;
    const techCode = initialData.code || `T-${String(existingCount + 1).padStart(3, '0')}`;
    const initialAvatar = initialData.avatar || defaultAvatar;

    // Helper for fuzzy string matching
    const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

    // 1. Sync Primary Specialty Category with DB / Table
    const allSpecialties = [...TECH_SPECIALTIES];
    if (initialData.specialty && !allSpecialties.some((s) => norm(s) === norm(initialData.specialty))) {
      allSpecialties.unshift(initialData.specialty);
    }
    const currentSpecialty = initialData.specialty || (mode === 'edit' ? '' : allSpecialties[0]);

    const isSpecialtyActive = (spec) => {
      if (!currentSpecialty) return false;
      const sN = norm(spec);
      const cN = norm(currentSpecialty);
      return sN === cN || sN.includes(cN) || cN.includes(sN);
    };

    const specialtyChipsHtml = allSpecialties.map((spec) => {
      const isSelected = isSpecialtyActive(spec);
      return `<button type="button" class="ch-chip-btn specialty-chip ${isSelected ? 'selected' : ''}" data-value="${spec}">${spec}</button>`;
    }).join('');

    // 2. Sync Primary Certifications with DB / Table
    const currentCerts = parseCertsList(initialData.certs || initialData.certifications || initialData.bio, '');

    const allCerts = [...TECH_CERTIFICATIONS];
    currentCerts.forEach((c) => {
      if (!allCerts.some((ac) => norm(ac) === norm(c))) {
        allCerts.unshift(c);
      }
    });

    const isCertActive = (cert) => {
      if (!currentCerts || currentCerts.length === 0) return false;
      const certN = norm(cert);
      return currentCerts.some((c) => {
        const cN = norm(c);
        return certN === cN || certN.includes(cN) || cN.includes(certN);
      });
    };

    const certChipsHtml = allCerts.map((cert) => {
      const isSelected = isCertActive(cert);
      return `<button type="button" class="ch-chip-btn cert-chip ${isSelected ? 'active' : ''}" data-value="${cert}">${isSelected ? '✓ ' : '+ '}${cert}</button>`;
    }).join('');

    const isEdit = mode === 'edit';

    formBodyHtml = `
      <!-- Profile Picture Upload Area -->
      <div class="ch-form-group" style="margin-bottom: 16px;">
        <label style="display: block; margin-bottom: 6px; font-weight: 600; color: #ff7300;">Technician Profile Picture</label>
        <div style="display: flex; align-items: center; gap: 16px; background: rgba(5, 19, 64, 0.45); padding: 10px 14px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.08);">
          <img id="modalTechAvatarPreview" src="${initialAvatar}" alt="Profile Preview" style="width: 54px; height: 54px; min-width: 54px; border-radius: 50%; object-fit: cover; border: 2px solid #ff7300; background: #01081f; box-shadow: 0 0 12px rgba(255, 115, 0, 0.4);" />
          <div style="flex: 1;">
            <label for="modalTechAvatarFile" class="btn-small ch-add-new-btn" style="cursor: pointer; display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; font-size: 11.5px; margin: 0;">
              📷 Choose Profile Pic
            </label>
            <input type="file" id="modalTechAvatarFile" accept="image/*" style="display: none;" />
            <div id="modalTechAvatarStatus" style="font-size: 11px; color: #9ca3af; margin-top: 4px;">
              ${initialData.avatar && initialData.avatar !== defaultAvatar ? 'Custom profile pic loaded' : 'Default photo (logo1.png) active (select file to replace)'}
            </div>
          </div>
        </div>
        <input type="hidden" id="modalTechCode" value="${techCode}" />
        <input type="hidden" id="modalTechAvatarData" value="${initialAvatar}" />
      </div>

      <!-- Full Name (No auto-typed pre-fill for new add) -->
      <div class="ch-form-group">
        <label>Full Name</label>
        <input type="text" id="modalTechName" class="ch-input" value="${initialData.name || ''}" placeholder="Enter technician full name..." />
      </div>

      <!-- Password Field (with Random Generate Strong Password Button) -->
      <div class="ch-form-group">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
          <label style="margin: 0;">Password</label>
          <button type="button" id="modalTechGenPasswordBtn" class="btn-small outline" style="padding: 2px 8px; font-size: 11px; color: #ff7300; border-color: rgba(255, 115, 0, 0.4); display: inline-flex; align-items: center; gap: 4px; cursor: pointer;">
            ⚡ Generate Strong Password
          </button>
        </div>
        <input type="text" id="modalTechPassword" class="ch-input" value="${initialData.password || ''}" placeholder="Click generate or enter password..." style="font-family: monospace; letter-spacing: 0.5px;" />
      </div>

      <!-- Phone Number Field -->
      <div class="ch-form-group">
        <label>Phone Number</label>
        <input type="text" id="modalTechPhone" class="ch-input" value="${initialData.phoneNumber || initialData.phone_number || ''}" placeholder="e.g. +60 12-345 6789" />
      </div>

      <!-- Selectable Primary Specialty Tags -->
      <div class="ch-form-group">
        <label style="display: flex; justify-content: space-between; align-items: center;">
          <span>Primary Specialty Category (Select Tag)</span>
          <span style="font-size: 11px; color: #ff7300;">Click tag to select</span>
        </label>
        <input type="hidden" id="modalTechSpecialty" value="${currentSpecialty}" />
        <div class="ch-chips-container" id="modalSpecialtyChips">
          ${specialtyChipsHtml}
        </div>
      </div>

      <!-- Selectable Primary Certifications Tags -->
      <div class="ch-form-group">
        <label style="display: flex; justify-content: space-between; align-items: center;">
          <span>Primary Certifications (Multi-Select Tags)</span>
          <span style="font-size: 11px; color: #2ed573;">Click tags to toggle (✓)</span>
        </label>
        <input type="hidden" id="modalTechCerts" value="${currentCerts.join(', ')}" />
        <div class="ch-chips-container" id="modalCertChips">
          ${certChipsHtml}
        </div>
        <div style="display: flex; gap: 8px; margin-top: 8px;">
          <input type="text" id="modalCustomCertInput" class="ch-input" placeholder="+ Type custom certification..." style="margin-top: 0; font-size: 11.5px; padding: 4px 10px;" />
          <button type="button" id="modalAddCustomCertBtn" class="btn-small outline" style="white-space: nowrap; font-size: 11.5px; padding: 4px 10px;">+ Add Tag</button>
        </div>
      </div>

      <!-- Assigned Region / Malaysian State Dropdown Table & Autocomplete -->
      <div class="ch-form-group" style="position: relative;">
        <label style="display: flex; justify-content: space-between; align-items: center;">
          <span>Assigned Region / Zone (State & Metro Hub)</span>
          <span style="font-size: 11px; color: #9ca3af;">Type for autocomplete or pick from table</span>
        </label>
        <div style="position: relative; width: 100%;">
          <input type="text" id="modalTechZoneGhost" class="ch-input" readonly tabindex="-1" style="position: absolute; left: 0; top: 0; width: 100%; height: 100%; color: rgba(255,255,255,0.32); background: transparent; pointer-events: none; border-color: transparent; margin-top: 0; padding-left: 12px;" />
          <input type="text" id="modalTechZone" class="ch-input" value="${initialData.zone || 'Kuala Lumpur (Cheras / Ampang / Bukit Bintang)'}" placeholder="Type state or metro zone..." autocomplete="off" style="position: relative; z-index: 2; background: transparent; margin-top: 0; padding-left: 12px;" />
        </div>
        <!-- Dropdown Table with States & Metro Zones -->
        <div id="modalTechZoneDropdown" class="ch-region-dropdown-table" style="display: none; position: absolute; left: 0; top: 100%; width: 100%; max-height: 200px; overflow-y: auto; background: #01081f; border: 1.5px solid #ff7300; border-radius: 8px; z-index: 1000; box-shadow: 0 10px 30px rgba(0,0,0,0.85); margin-top: 4px;">
          <table style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
            <thead>
              <tr style="background: #051340; color: #9ca3af; text-align: left; font-size: 11px;">
                <th style="padding: 7px 12px; width: 35%;">State</th>
                <th style="padding: 7px 12px;">Metro Service Hub</th>
              </tr>
            </thead>
            <tbody id="modalTechZoneTableBody"></tbody>
          </table>
        </div>
      </div>

      <div class="ch-form-group">
        <label>Availability Status</label>
        <select id="modalTechStatus" class="ch-select">
          <option value="AVAILABLE" ${!initialData.status || initialData.status === 'AVAILABLE' ? 'selected' : ''}>AVAILABLE</option>
          <option value="ON_JOB" ${initialData.status === 'ON_JOB' ? 'selected' : ''}>ON_JOB</option>
          <option value="OFFLINE" ${initialData.status === 'OFFLINE' ? 'selected' : ''}>OFFLINE</option>
        </select>
      </div>

      <!-- Rating and Completed Jobs ONLY shown in EDIT mode (Removed for Add) -->
      ${isEdit ? `
        <div class="ch-form-row">
          <div class="ch-form-group">
            <label>Rating (1.0 - 5.0)</label>
            <input type="number" id="modalTechRating" class="ch-input" step="0.1" min="1" max="5" value="${initialData.rating || 4.9}" />
          </div>
          <div class="ch-form-group">
            <label>Completed Jobs</label>
            <input type="number" id="modalTechJobs" class="ch-input" value="${initialData.completedJobs || 120}" />
          </div>
        </div>
      ` : ''}
    `;
  } else if (type === 'parts') {
    title = `${titlePrefix} Spare Part Catalog Entry`;
    const sku = initialData.sku || `PRT-${Math.floor(126 + Math.random() * 800)}`;
    formBodyHtml = `
      <div class="ch-form-row">
        <div class="ch-form-group">
          <label>Part SKU</label>
          <input type="text" id="modalPartSku" class="ch-input" value="${sku}" ${mode === 'edit' ? 'readonly' : ''} />
        </div>
        <div class="ch-form-group">
          <label>Category</label>
          <input type="text" id="modalPartCategory" class="ch-input" value="${initialData.category || 'Heating and Cooling'}" />
        </div>
      </div>
      <div class="ch-form-group">
        <label>Part Description</label>
        <input type="text" id="modalPartName" class="ch-input" value="${initialData.name || 'Universal Run Capacitor 45uF'}" />
      </div>
      <div class="ch-form-row">
        <div class="ch-form-group">
          <label>Supplier Cost (RM)</label>
          <input type="number" id="modalPartCost" class="ch-input" step="1.00" value="${initialData.cost || 35.0}" />
        </div>
        <div class="ch-form-group">
          <label>Markup (%)</label>
          <input type="number" id="modalPartMarkup" class="ch-input" step="5" value="${initialData.markup || 45}" />
        </div>
      </div>
      <div class="ch-form-group">
        <label>Catalog Status</label>
        <select id="modalPartStatus" class="ch-select">
          <option value="true" ${initialData.active !== false ? 'selected' : ''}>Active</option>
          <option value="false" ${initialData.active === false ? 'selected' : ''}>Archived</option>
        </select>
      </div>
    `;
  } else if (type === 'ai') {
    title = `${titlePrefix} AI Diagnostic Assessment`;
    const diagId = initialData.id || `DIAG-${Math.floor(406 + Math.random() * 500)}`;
    formBodyHtml = `
      <div class="ch-form-row">
        <div class="ch-form-group">
          <label>Assessment ID</label>
          <input type="text" id="modalDiagId" class="ch-input" value="${diagId}" ${mode === 'edit' ? 'readonly' : ''} />
        </div>
        <div class="ch-form-group">
          <label>Confidence (%)</label>
          <input type="number" id="modalDiagConf" class="ch-input" min="1" max="100" value="${initialData.confidence || 94}" />
        </div>
      </div>
      <div class="ch-form-group">
        <label>Appliance Model</label>
        <input type="text" id="modalDiagAppliance" class="ch-input" value="${initialData.appliance || 'LG Front Load Washer'}" />
      </div>
      <div class="ch-form-group">
        <label>Reported Symptoms</label>
        <input type="text" id="modalDiagSymptoms" class="ch-input" value="${initialData.symptoms || 'Loud grinding noise during spin cycle + OE error'}" />
      </div>
      <div class="ch-form-group">
        <label>Predicted Fault</label>
        <input type="text" id="modalDiagFault" class="ch-input" value="${initialData.predictedFault || 'Blocked Drain Pump / Worn Bearing'}" />
      </div>
      <div class="ch-form-row">
        <div class="ch-form-group">
          <label>Recommended Part SKU</label>
          <input type="text" id="modalDiagPart" class="ch-input" value="${initialData.recommendedPart || 'PRT-045'}" />
        </div>
        <div class="ch-form-group">
          <label>Estimated Cost (RM)</label>
          <input type="number" id="modalDiagCost" class="ch-input" value="${initialData.estCost || 160}" />
        </div>
      </div>
    `;
  } else {
    title = `${titlePrefix} Regional Performance Hub`;
    const genId = initialData.id || `HUB-${Math.floor(101 + Math.random() * 800)}`;
    formBodyHtml = `
      <div class="ch-form-row">
        <div class="ch-form-group">
          <label>Hub ID / Code</label>
          <input type="text" id="modalHubId" class="ch-input" value="${genId}" ${mode === 'edit' ? 'readonly' : ''} />
        </div>
        <div class="ch-form-group">
          <label>Region Hub Name</label>
          <input type="text" id="modalHubName" class="ch-input" value="${initialData.name || 'Petaling Jaya Central Hub'}" />
        </div>
      </div>
      <div class="ch-form-row">
        <div class="ch-form-group">
          <label>Total Jobs</label>
          <input type="number" id="modalHubJobs" class="ch-input" value="${initialData.jobs || 148}" />
        </div>
        <div class="ch-form-group">
          <label>Avg. Ticket Size</label>
          <input type="text" id="modalHubTicket" class="ch-input" value="${initialData.ticket || 'RM 245.00'}" />
        </div>
      </div>
      <div class="ch-form-row">
        <div class="ch-form-group">
          <label>Top Fault Category</label>
          <input type="text" id="modalHubFault" class="ch-input" value="${initialData.fault || 'Cooling & HVAC'}" />
        </div>
        <div class="ch-form-group">
          <label>1st-Fix Rate</label>
          <input type="text" id="modalHubFix" class="ch-input" value="${initialData.fixRate || '96%'}" />
        </div>
      </div>
      <div class="ch-form-group">
        <label>Completion Rate / CSAT</label>
        <input type="text" id="modalHubCsat" class="ch-input" value="${initialData.csat || '98%'}" />
      </div>
    `;
  }

  overlay.innerHTML = `
    <div class="ch-crud-modal">
      <div class="ch-crud-modal-header">
        <h3>${title}</h3>
        <button type="button" class="ch-crud-modal-close" title="Close">✕</button>
      </div>
      <div class="ch-crud-modal-body">
        ${formBodyHtml}
      </div>
      <div class="ch-crud-modal-footer">
        <button type="button" class="btn-small outline ch-modal-cancel">Cancel</button>
        <button type="button" class="btn-primary ch-modal-save">💾 Save to Supabase</button>
      </div>
    </div>
  `;

  overlay.style.zIndex = '2147483646';
  document.body.appendChild(overlay);

  // 1. Specialty Single-Select Tag Chips Handler
  const specialtyContainer = overlay.querySelector('#modalSpecialtyChips');
  const specialtyInput = overlay.querySelector('#modalTechSpecialty');
  if (specialtyContainer && specialtyInput) {
    specialtyContainer.addEventListener('click', (e) => {
      const chip = e.target.closest('.specialty-chip');
      if (chip) {
        specialtyContainer.querySelectorAll('.specialty-chip').forEach(c => c.classList.remove('selected'));
        chip.classList.add('selected');
        specialtyInput.value = chip.dataset.value;
      }
    });
  }

  // 2. Certifications Multi-Select Tag Chips Handler
  const certContainer = overlay.querySelector('#modalCertChips');
  const certInput = overlay.querySelector('#modalTechCerts');
  const addCustomCertBtn = overlay.querySelector('#modalAddCustomCertBtn');
  const customCertInput = overlay.querySelector('#modalCustomCertInput');

  const updateCertInputValue = () => {
    if (!certContainer || !certInput) return;
    const activeCerts = [...certContainer.querySelectorAll('.cert-chip.active')].map(c => c.dataset.value);
    certInput.value = activeCerts.join(', ');
  };

  if (certContainer) {
    certContainer.addEventListener('click', (e) => {
      const chip = e.target.closest('.cert-chip');
      if (chip) {
        const isActive = chip.classList.toggle('active');
        chip.textContent = (isActive ? '✓ ' : '+ ') + chip.dataset.value;
        updateCertInputValue();
      }
    });
  }

  if (addCustomCertBtn && customCertInput && certContainer) {
    const onAddCustomCert = () => {
      const text = customCertInput.value.trim();
      if (!text) return;
      const newBtn = document.createElement('button');
      newBtn.type = 'button';
      newBtn.className = 'ch-chip-btn cert-chip active';
      newBtn.dataset.value = text;
      newBtn.textContent = '✓ ' + text;
      certContainer.appendChild(newBtn);
      customCertInput.value = '';
      updateCertInputValue();
    };
    addCustomCertBtn.addEventListener('click', onAddCustomCert);
    customCertInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onAddCustomCert();
      }
    });
  }

  // Password Generator Handler
  const genPassBtn = overlay.querySelector('#modalTechGenPasswordBtn');
  const passInput = overlay.querySelector('#modalTechPassword');
  if (genPassBtn && passInput) {
    genPassBtn.addEventListener('click', () => {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*';
      let generated = 'Cyber#';
      for (let i = 0; i < 6; i++) {
        generated += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      passInput.value = generated;
      showToast('✓ Generated strong password: ' + generated);
    });
  }

  // 3. Assigned Region Autocomplete & Dropdown Table Handler
  const zoneInput = overlay.querySelector('#modalTechZone');
  const zoneGhost = overlay.querySelector('#modalTechZoneGhost');
  const zoneDropdown = overlay.querySelector('#modalTechZoneDropdown');
  const zoneTableBody = overlay.querySelector('#modalTechZoneTableBody');

  if (zoneInput && zoneTableBody && zoneDropdown) {
    const renderZoneTable = (filterText = '') => {
      const q = filterText.toLowerCase().trim();
      const matches = MALAYSIAN_REGIONS.filter(
        r => !q || r.state.toLowerCase().includes(q) || r.zone.toLowerCase().includes(q)
      );

      if (matches.length === 0) {
        zoneTableBody.innerHTML = '<tr><td colspan="2" style="text-align: center; color: #9ca3af; padding: 10px;">No matching Malaysian state or hub</td></tr>';
        if (zoneGhost) zoneGhost.value = '';
        return;
      }

      zoneTableBody.innerHTML = matches.map(m => `
        <tr data-zone="${m.zone}">
          <td style="color: #ff7300; font-weight: 600;">${m.state}</td>
          <td>${m.zone}</td>
        </tr>
      `).join('');

      // Autocomplete inline ghost preview matching the prefix
      if (zoneGhost) {
        const prefixMatch = matches.find(m => m.zone.toLowerCase().startsWith(q));
        if (prefixMatch && q.length > 0) {
          zoneGhost.value = zoneInput.value + prefixMatch.zone.slice(zoneInput.value.length);
        } else {
          zoneGhost.value = '';
        }
      }
    };

    zoneInput.addEventListener('focus', () => {
      renderZoneTable(zoneInput.value);
      zoneDropdown.style.display = 'block';
    });

    zoneInput.addEventListener('input', () => {
      renderZoneTable(zoneInput.value);
      zoneDropdown.style.display = 'block';
    });

    zoneInput.addEventListener('keydown', (e) => {
      if ((e.key === 'Tab' || e.key === 'ArrowRight') && zoneGhost?.value) {
        e.preventDefault();
        zoneInput.value = zoneGhost.value;
        zoneGhost.value = '';
        zoneDropdown.style.display = 'none';
      } else if (e.key === 'Enter' && zoneGhost?.value) {
        e.preventDefault();
        zoneInput.value = zoneGhost.value;
        zoneGhost.value = '';
        zoneDropdown.style.display = 'none';
      }
    });

    zoneTableBody.addEventListener('click', (e) => {
      const row = e.target.closest('tr');
      if (row && row.dataset.zone) {
        zoneInput.value = row.dataset.zone;
        if (zoneGhost) zoneGhost.value = '';
        zoneDropdown.style.display = 'none';
      }
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#modalTechZoneDropdown') && e.target !== zoneInput) {
        zoneDropdown.style.display = 'none';
      }
    });
  }

  // Profile Pic Upload Reader
  const avatarFileInput = overlay.querySelector('#modalTechAvatarFile');
  if (avatarFileInput) {
    avatarFileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = (loadEvt) => {
          const result = loadEvt.target?.result;
          const previewImg = overlay.querySelector('#modalTechAvatarPreview');
          const dataInput = overlay.querySelector('#modalTechAvatarData');
          const statusText = overlay.querySelector('#modalTechAvatarStatus');
          if (previewImg) previewImg.src = result;
          if (dataInput) dataInput.value = result;
          if (statusText) statusText.textContent = `✓ Selected: ${file.name}`;
        };
        reader.readAsDataURL(file);
      }
    });
  }

  // Snapshot initial form values to detect unsaved changes in Edit mode
  const getFormSnapshot = () => {
    const fields = [...overlay.querySelectorAll('input, select, textarea')];
    return fields.map((f) => {
      if (f.type === 'checkbox' || f.type === 'radio') return `${f.id || f.name}:${f.checked}`;
      return `${f.id || f.name}:${f.value}`;
    }).join('|||');
  };

  const initialSnapshot = getFormSnapshot();
  const isFormDirty = () => getFormSnapshot() !== initialSnapshot;

  const doClose = () => {
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };

  const requestClose = () => {
    if (mode === 'edit' && isFormDirty()) {
      const confirmDiscard = window.confirm("Are you sure you want to close? Your changes will not be saved.");
      if (!confirmDiscard) {
        return;
      }
    }
    doClose();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      requestClose();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  overlay.querySelector('.ch-crud-modal-close')?.addEventListener('click', requestClose);
  overlay.querySelector('.ch-modal-cancel')?.addEventListener('click', requestClose);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      requestClose();
    }
  });

  overlay.querySelector('.ch-modal-save')?.addEventListener('click', async () => {
    try {
      if (type === 'orders') {
        const orderPayload = {
          id: overlay.querySelector('#modalOrderId').value.trim(),
          urgency: overlay.querySelector('#modalOrderUrgency').value,
          customer: overlay.querySelector('#modalOrderCustomer').value.trim(),
          location: overlay.querySelector('#modalOrderLocation').value.trim(),
          appliance: overlay.querySelector('#modalOrderAppliance').value.trim(),
          issue: overlay.querySelector('#modalOrderIssue').value.trim(),
          assignedTech: overlay.querySelector('#modalOrderTech').value.trim(),
          status: overlay.querySelector('#modalOrderStatus').value,
          time: initialData.time || now,
          dateCategory: initialData.dateCategory || 'Today',
          aiEstimate: initialData.aiEstimate || 165.0,
        };

        if (mode === 'create') {
          const liveStore = useDashboardStore.getState();
          await liveStore.addOrder?.(orderPayload);
          showToast(`✓ Order ${orderPayload.id} created and synced to Supabase.`);
        } else {
          const liveStore = useDashboardStore.getState();
          await liveStore.updateOrder?.(orderPayload.id, orderPayload);
          showToast(`✓ Order ${orderPayload.id} updated in Supabase.`);
        }
        onSave?.(orderPayload);
      } else if (type === 'techs') {
        const certsVal = overlay.querySelector('#modalTechCerts')?.value.trim() || '';
        const defaultAvatar = '/logo1.png';
        const avatarVal = overlay.querySelector('#modalTechAvatarData')?.value || defaultAvatar;
        const liveCount = useDashboardStore.getState().technicians?.length || 8;
        const codeVal = overlay.querySelector('#modalTechCode')?.value.trim() || `T-${String(liveCount + 1).padStart(3, '0')}`;

        const techPayload = {
          code: codeVal,
          name: overlay.querySelector('#modalTechName')?.value.trim() || '',
          email: `${codeVal.toLowerCase()}@cyberhub.com`,
          password: overlay.querySelector('#modalTechPassword')?.value.trim() || initialData.password || 'Cyber#2026!Tech',
          avatar: avatarVal,
          phoneNumber: overlay.querySelector('#modalTechPhone')?.value.trim() || '+60 12-345 6789',
          customerComment: initialData.customerComment || initialData.customer_comment || 'Prompt service, highly skilled and diagnosed the issue immediately. Excellent workmanship!',
          specialty: overlay.querySelector('#modalTechSpecialty')?.value.trim() || 'HVAC Master',
          bio: certsVal ? `Primary Certifications: ${certsVal}` : '',
          certs: certsVal,
          zone: overlay.querySelector('#modalTechZone')?.value.trim() || 'Cheras / Petaling Jaya',
          status: overlay.querySelector('#modalTechStatus')?.value || 'AVAILABLE',
          rating: overlay.querySelector('#modalTechRating') ? (Number(overlay.querySelector('#modalTechRating').value) || 5.0) : 5.0,
          completedJobs: overlay.querySelector('#modalTechJobs') ? (Number(overlay.querySelector('#modalTechJobs').value) || 0) : 0,
          time: initialData.time || now,
        };

        const liveStore = useDashboardStore.getState();
        if (mode === 'create') {
          await liveStore.addTechnician?.(techPayload);
          showToast(`✓ Technician ${techPayload.name} added and synced to Supabase.`);
        } else {
          await liveStore.updateTechnician?.(techPayload.code, techPayload);
          showToast(`✓ Technician ${techPayload.name} updated in Supabase.`);
        }
        onSave?.(techPayload);
      } else if (type === 'parts') {
        const sku = overlay.querySelector('#modalPartSku').value.trim();
        const cost = Number(overlay.querySelector('#modalPartCost').value) || 0;
        const markup = Number(overlay.querySelector('#modalPartMarkup').value) || 0;
        const partPayload = {
          sku,
          category: overlay.querySelector('#modalPartCategory').value.trim(),
          name: overlay.querySelector('#modalPartName').value.trim(),
          cost,
          markup,
          finalPrice: cost * (1 + markup / 100),
          active: overlay.querySelector('#modalPartStatus').value === 'true',
          time: initialData.time || now,
        };

        if (mode === 'create') {
          const liveStore = useDashboardStore.getState();
          await liveStore.addSparePart?.(partPayload);
          showToast(`✓ Spare part ${partPayload.sku} added to Supabase.`);
        } else {
          const liveStore = useDashboardStore.getState();
          await liveStore.updateSparePart?.(sku, partPayload);
          showToast(`✓ Spare part ${sku} updated in Supabase.`);
        }
        onSave?.(partPayload);
      } else if (type === 'ai') {
        const aiPayload = {
          id: overlay.querySelector('#modalDiagId').value.trim(),
          confidence: Number(overlay.querySelector('#modalDiagConf').value),
          appliance: overlay.querySelector('#modalDiagAppliance').value.trim(),
          symptoms: overlay.querySelector('#modalDiagSymptoms').value.trim(),
          predictedFault: overlay.querySelector('#modalDiagFault').value.trim(),
          recommendedPart: overlay.querySelector('#modalDiagPart').value.trim(),
          estCost: Number(overlay.querySelector('#modalDiagCost').value),
          time: initialData.time || now,
        };

        if (mode === 'create') {
          const liveStore = useDashboardStore.getState();
          await liveStore.addDiagnosticLog?.(aiPayload);
          showToast(`✓ Diagnostic ${aiPayload.id} logged to Supabase.`);
        } else {
          const liveStore = useDashboardStore.getState();
          await liveStore.updateDiagnosticLog?.(aiPayload.id, aiPayload);
          showToast(`✓ Diagnostic ${aiPayload.id} updated in Supabase.`);
        }
        onSave?.(aiPayload);
      } else {
        const hubPayload = {
          id: overlay.querySelector('#modalHubId').value.trim(),
          name: overlay.querySelector('#modalHubName').value.trim(),
          jobs: Number(overlay.querySelector('#modalHubJobs').value) || 0,
          ticket: overlay.querySelector('#modalHubTicket').value.trim(),
          fault: overlay.querySelector('#modalHubFault').value.trim(),
          fixRate: overlay.querySelector('#modalHubFix').value.trim(),
          csat: overlay.querySelector('#modalHubCsat').value.trim(),
        };
        showToast(`✓ Regional hub ${hubPayload.id} saved.`);
        onSave?.(hubPayload);
      }
      doClose();
    } catch (err) {
      showToast(`Notice: ${err.message || 'Operation saved locally.'}`);
      doClose();
    }
  });
}

function detectTableType(table, headers) {
  const headerTexts = headers.map((h) => h.textContent.trim().toLowerCase());
  if (table.id === 'partsTable' || headerTexts.includes('sku') || headerTexts.includes('part description')) {
    return 'parts';
  }
  if (table.id === 'techTable' || headerTexts.includes('technician')) {
    return 'techs';
  }
  if (table.id === 'ordersTable' || (table.classList.contains('orders-table') && headerTexts.includes('order id'))) {
    return 'orders';
  }
  if (table.id === 'aiTable' || headerTexts.includes('evidence media') || headerTexts.includes('predicted fault') || headerTexts.includes('ai fault')) {
    return 'ai';
  }
  if (table.id === 'regionalHubsTable' || headerTexts.includes('region hub') || headerTexts.includes('regional')) {
    return 'regional';
  }
  return 'generic';
}

function populateTableWithLiveSupabaseData(table, headers, store) {
  const currentStore = store || useDashboardStore.getState();
  const tbody = table.tBodies[0];
  if (!tbody) return null;

  const tableType = detectTableType(table, headers);

  if (tableType === 'techs' && currentStore.technicians?.length > 0) {
    // Ensure thead matches all 10 columns (including Tech ID)
    const thead = table.querySelector('thead');
    if (thead) {
      let catRow = thead.querySelector('tr.ch-table-category-row');
      if (catRow) {
        catRow.innerHTML = `
          <th class="ch-index-th" style="width: 48px; min-width: 48px; text-align: center; color: #ff7300; font-weight: 700;">#</th>
          <th class="ch-tech-id-th" style="width: 72px; min-width: 68px; text-align: center; color: #ff7300; font-weight: 700;">Tech ID</th>
          <th class="ch-col-tech" style="min-width: 260px;">Technician</th>
          <th class="ch-col-contact ch-col-phone" style="min-width: 175px;">
            <span class="contact-header-standard">Contact</span>
            <span class="contact-header-compact">Email</span>
          </th>
          <th class="ch-col-phone-only" style="min-width: 130px; width: 140px;">Phone Number</th>
          <th class="ch-col-specialty" style="width: 130px; min-width: 120px;">Specialty</th>
          <th class="ch-col-certs" style="width: 180px; min-width: 170px;">Primary Certifications</th>
          <th class="ch-col-status" style="min-width: 110px;">Status</th>
          <th class="ch-col-rating" style="min-width: 100px;">Customer Rating</th>
          <th class="ch-col-fixrate" style="min-width: 100px;">1st-Fix Rate</th>
          <th class="ch-action-th" style="text-align: center; width: 90px; min-width: 90px;">Action</th>
        `;
      }
    }

    tbody.innerHTML = currentStore.technicians.map((t, idx) => {
      const certList = parseCertsList(t.certs || t.certifications || t.bio || t.specialty);
      const certBadges = certList.map((c) => `<span class="cert-tag" style="margin-right:4px; margin-bottom: 3px;">${c}</span>`).join('');
      const techCodeDisplay = t.code || (t.id ? `T-${t.id}` : 'T-000');
      return `
        <tr data-record-id="${t.code}" data-record-type="techs" data-timestamp="${t.time || t.created_at || ''}" data-added-index="${idx}" data-tech-name="${t.name}" class="tech-row-clickable ${idx === 0 ? 'selected-tech-row' : ''}" style="cursor: pointer;">
          <td class="ch-index-td" style="text-align: center; color: #ff7300; font-weight: 700; font-family: monospace;">${idx + 1}</td>
          <td class="tech-id-cell" style="font-family: monospace; font-weight: 700; color: #ff7300; text-align: center; white-space: nowrap;">
            ${techCodeDisplay}
          </td>
          <td class="ch-col-tech tech-main-cell">
            <div class="tech-cell" style="display: flex; align-items: center; gap: 12px;">
              <img src="${t.avatar || '/logo1.png'}" alt="Tech" class="tech-avatar-img" style="width: 56px; height: 56px; min-width: 56px; border-radius: 50%; object-fit: cover; border: 2px solid #ff7300; flex-shrink: 0;">
              <div class="tech-info-col" style="display: flex; flex-direction: column; justify-content: center; gap: 3px; min-width: 0;">
                <div class="tech-row-name" style="font-weight: 600; font-size: 13px; color: #fff; white-space: nowrap; line-height: 1.2;">${t.name}</div>
                <div class="tech-row-location" style="font-size: 11px; color: #9ca3af; white-space: nowrap; line-height: 1.2;">📍 ${t.zone || 'Klang Valley'}</div>
                <div class="tech-relocated-badges" style="display: flex; flex-direction: row; align-items: center; gap: 6px; white-space: nowrap; margin-top: 3px;">
                  <span class="status-pill ${(t.status || 'AVAILABLE').toLowerCase()}" style="font-size: 10px; padding: 2px 7px; line-height: 1.2; display: inline-flex; align-items: center; flex-shrink: 0; white-space: nowrap;">${t.status}</span>
                  <span class="tech-mini-badge tech-mini-rating" style="display: inline-flex; align-items: center; font-size: 10px; padding: 2px 6px; line-height: 1.2; flex-shrink: 0; white-space: nowrap;">★ ${Number(t.rating).toFixed(1)}</span>
                  <span class="tech-mini-badge tech-mini-fix" style="display: inline-flex; align-items: center; font-size: 10px; padding: 2px 6px; line-height: 1.2; flex-shrink: 0; white-space: nowrap;">${t.completedJobs > 100 ? '98%' : '94%'} 1st-Fix</span>
                </div>
              </div>
            </div>
          </td>
          <td class="ch-col-contact ch-col-phone" style="white-space: nowrap;">
            <div class="tech-contact-box" style="display: flex; flex-direction: column; justify-content: center; gap: 3px;">
              <div class="tech-contact-email" style="font-size: 11.5px; color: #38bdf8; font-family: monospace; line-height: 1.2; display: flex; align-items: center;">
                <i class="fa-solid fa-envelope" style="color: #38bdf8; font-size: 11px; margin-right: 5px;"></i>${t.email || `${techCodeDisplay.toLowerCase()}@cyberhub.com`}
              </div>
              <div class="tech-contact-phone" style="font-size: 11px; color: #9ca3af; font-family: monospace; line-height: 1.2; display: flex; align-items: center;">
                <i class="fa-solid fa-phone" style="color: #9ca3af; font-size: 11px; margin-right: 5px;"></i>${t.phoneNumber || t.phone_number || '+60 12-345 6789'}
              </div>
            </div>
          </td>
          <td class="ch-col-phone-only" style="white-space: nowrap; font-family: monospace; font-size: 11.5px; color: #9ca3af; vertical-align: middle;">
            <i class="fa-solid fa-phone" style="color: #9ca3af; font-size: 11px; margin-right: 5px;"></i>${t.phoneNumber || t.phone_number || '+60 12-345 6789'}
          </td>
          <td class="ch-col-specialty">
            <span class="appliance-tag" style="background: rgba(255, 115, 0, 0.15); color: #ff7300; border: 1px solid rgba(255, 115, 0, 0.3); padding: 3px 6px; border-radius: 4px; font-weight: 600; font-size: 11px; white-space: normal; line-height: 1.25; display: inline-block; word-break: normal; max-width: 125px;">
              ${t.specialty || 'HVAC & Appliance'}
            </span>
          </td>
          <td class="ch-col-certs"><div style="display:flex; flex-wrap:wrap; gap:4px; max-width: 180px;">${certBadges}</div></td>
          <td class="ch-col-status"><span class="status-pill ${(t.status || 'AVAILABLE').toLowerCase()}">${t.status}</span></td>
          <td class="ch-col-rating" style="color:#f1c40f; font-weight:700; white-space: nowrap;">★ ${Number(t.rating).toFixed(1)}</td>
          <td class="ch-col-fixrate" style="font-weight:600; color:#2ed573;">${t.completedJobs > 100 ? '98%' : '94%'}</td>
          <td class="ch-action-td">
            <div class="table-action-btns">
              <button type="button" class="btn-action-edit" data-edit-id="${t.code}" data-type="techs" title="Edit Technician"><i class="fa-solid fa-pen-to-square"></i></button>
              <button type="button" class="btn-action-delete" data-delete-id="${t.code}" data-type="techs" title="Delete Technician"><i class="fa-solid fa-trash-can"></i></button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    if (typeof table._setupResizing === 'function') {
      table._setupResizing();
    }

    // Automatically sync techProfilePanel with the first technician on load
    if (currentStore.technicians[0]) {
      const containerRoot = table.closest('.legacy-page-wrapper') || document.body;
      syncTechProfilePanel(currentStore.technicians[0].code, containerRoot);
    }

    return 'techs';
  }

  if (tableType === 'ai' && currentStore.diagnosticsLogs?.length > 0) {
    tbody.innerHTML = currentStore.diagnosticsLogs.map((d, idx) => `
      <tr data-record-id="${d.id}" data-record-type="ai" data-timestamp="${d.time || ''}" data-added-index="${idx}" onclick="typeof loadAiProfile === 'function' && loadAiProfile('${d.id}')">
        <td class="ch-index-td" style="text-align: center; color: #ff7300; font-weight: 700; font-family: monospace;">${idx + 1}</td>
        <td class="order-id" style="color:#ff7300; font-weight:700;">#${d.id.replace(/^#/, '')}</td>
        <td>
          <div class="media-thumb-container">
            <img src="https://images.unsplash.com/photo-1584622650111-993a426fbf0a?auto=format&fit=crop&w=400&q=80" alt="Appliance" class="media-thumb">
          </div>
        </td>
        <td>
          <div class="fault-cell">
            <span class="appliance-tag" style="color:#2ed573; font-weight:600;">${d.appliance}</span>
            <div class="fault-desc" style="font-size:11px; color:#9ca3af; margin-top:2px;">${d.symptoms}</div>
          </div>
        </td>
        <td>
          <div class="fault-prediction" style="font-weight:600;">${d.predictedFault}</div>
          <span class="fault-part" style="font-size:11px; color:#3498db;">Part: ${d.recommendedPart}</span>
        </td>
        <td><span class="confidence-pill high" style="color:#2ed573; font-weight:700;">${d.confidence}%</span></td>
        <td class="ch-action-td">
          <div class="table-action-btns">
            <button type="button" class="btn-action-edit" data-edit-id="${d.id}" data-type="ai" title="Edit Assessment"><i class="fa-solid fa-pen-to-square"></i></button>
            <button type="button" class="btn-action-delete" data-delete-id="${d.id}" data-type="ai" title="Delete Assessment"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </td>
      </tr>
    `).join('');
    return 'ai';
  }

  if (tableType === 'parts' && currentStore.spareParts?.length > 0) {
    tbody.innerHTML = currentStore.spareParts.map((p, idx) => {
      const cost = Number(p.cost);
      const markup = Number(p.markup);
      const finalPrice = cost * (1 + markup / 100);
      return `
        <tr data-record-id="${p.sku}" data-record-type="parts" data-timestamp="${p.time || ''}" data-added-index="${idx}">
          <td class="ch-index-td" style="text-align: center; color: #ff7300; font-weight: 700; font-family: monospace;">${idx + 1}</td>
          <td class="order-id" style="color:#ff7300; font-weight:700;">${p.sku}</td>
          <td><span class="appliance-tag">${p.name}</span></td>
          <td><span class="cert-tag">${p.category}</span></td>
          <td>
            <div class="table-input-group">
              <input type="number" value="${cost.toFixed(2)}" class="tbl-input cost-input" step="1.00" data-sku="${p.sku}">
            </div>
          </td>
          <td>
            <div class="table-input-group">
              <input type="number" value="${markup}" class="tbl-input markup-input" step="5" data-sku="${p.sku}">
            </div>
          </td>
          <td><strong class="final-price" style="color: #2ed573;">${finalPrice.toFixed(2)}</strong></td>
          <td><span class="status-pill ${p.active ? 'completed' : 'offline'}">${p.active ? 'Active' : 'Archived'}</span></td>
          <td class="ch-action-td">
            <div class="table-action-btns">
              <button type="button" class="btn-action-edit" data-edit-id="${p.sku}" data-type="parts" title="Edit Part"><i class="fa-solid fa-pen-to-square"></i></button>
              <button type="button" class="btn-action-delete" data-delete-id="${p.sku}" data-type="parts" title="Delete Part"><i class="fa-solid fa-trash-can"></i></button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    // Attach real-time input change handlers to cost & markup inputs
    tbody.querySelectorAll('.cost-input, .markup-input').forEach((input) => {
      input.addEventListener('change', async (e) => {
        const row = e.target.closest('tr');
        const sku = e.target.dataset.sku;
        const costInput = row.querySelector('.cost-input');
        const markupInput = row.querySelector('.markup-input');
        const finalPriceEl = row.querySelector('.final-price');

        const newCost = parseFloat(costInput.value) || 0;
        const newMarkup = parseFloat(markupInput.value) || 0;
        const newFinal = newCost * (1 + newMarkup / 100);

        if (finalPriceEl) finalPriceEl.textContent = newFinal.toFixed(2);
        await store.updateSparePart(sku, { cost: newCost, markup: newMarkup });
        showToast(`✓ Updated price for ${sku} in Supabase.`);
      });
    });

    return 'parts';
  }

  if (tableType === 'orders' && currentStore.orders?.length > 0) {
    tbody.innerHTML = currentStore.orders.map((o, idx) => {
      const urgencyClass = (o.urgency || 'NORMAL').toLowerCase();
      const dateCat = o.dateCategory || 'Today';
      const isCritical = (o.urgency || '').toUpperCase() === 'CRITICAL';
      return `
        <tr data-record-id="${o.id}" data-record-type="orders" data-timestamp="${o.time || ''}" data-added-index="${idx}">
          <td class="ch-index-td" style="text-align: center; color: #ff7300; font-weight: 700; font-family: monospace;">${idx + 1}</td>
          <td class="order-id" style="color:#ff7300; font-weight:700;">#${o.id.replace(/^#/, '')}</td>
          <td>
            <span class="date-category-tag ${dateCat.toLowerCase().replace(/\s+/g, '-')}">${dateCat}</span>
            <div style="font-size:10px; color:#6b7280; margin-top:2px;">${o.time || '09:15 AM'}</div>
          </td>
          <td>
            <div class="client-cell">
              <span class="client-name" style="font-weight:600;">${o.customer}</span>
              <span class="client-loc" style="font-size:11px; color:#9ca3af;">${o.location || 'Klang Valley'}</span>
            </div>
          </td>
          <td>
            <div class="fault-cell">
              <span class="appliance-tag" style="color:#2ed573; font-weight:600;">${o.appliance}</span>
              <div class="fault-desc" style="font-size:11px; color:#9ca3af; margin-top:2px;">${o.issue}</div>
            </div>
          </td>
          <td><span class="urgency-pill ${urgencyClass}">${o.urgency || 'NORMAL'}</span></td>
          <td><span class="priority-pill ${isCritical ? 'critical' : (o.status === 'COMPLETED' ? 'low' : 'high')}">${isCritical ? '🚨 CRITICAL' : 'HIGH'}</span></td>
          <td><span class="stock-pill in-stock">IN STOCK</span></td>
          <td><span class="tech-badge">${o.assignedTech || 'Auto-Match'}</span></td>
          <td><span class="status-pill ${(o.status || 'PENDING').toLowerCase()}">${o.status}</span></td>
          <td class="ch-action-td">
            <div class="table-action-btns">
              <button type="button" class="btn-action-edit" data-edit-id="${o.id}" data-type="orders" title="Edit Order"><i class="fa-solid fa-pen-to-square"></i></button>
              <button type="button" class="btn-action-delete" data-delete-id="${o.id}" data-type="orders" title="Delete Order"><i class="fa-solid fa-trash-can"></i></button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
    return 'orders';
  }

  // Ensure any existing fallback rows have index numbers & action buttons
  tbody.querySelectorAll('tr').forEach((row, idx) => {
    if (!row.querySelector('.ch-index-td')) {
      const idxTd = document.createElement('td');
      idxTd.className = 'ch-index-td';
      idxTd.style.textAlign = 'center';
      idxTd.style.color = '#ff7300';
      idxTd.style.fontWeight = '700';
      idxTd.style.fontFamily = 'monospace';
      idxTd.textContent = String(idx + 1);
      row.insertBefore(idxTd, row.firstChild);
    }
    if (!row.querySelector('.ch-action-td')) {
      const actTd = document.createElement('td');
      actTd.className = 'ch-action-td';
      const recId = row.dataset.recordId || row.cells[1]?.textContent.trim() || `REC-${idx + 1}`;
      actTd.innerHTML = `
        <div class="table-action-btns">
          <button type="button" class="btn-action-edit" data-edit-id="${recId}" data-type="${tableType}" title="Edit Record"><i class="fa-solid fa-pen-to-square"></i></button>
          <button type="button" class="btn-action-delete" data-delete-id="${recId}" data-type="${tableType}" title="Delete Record"><i class="fa-solid fa-trash-can"></i></button>
        </div>
      `;
      row.appendChild(actTd);
    }
  });

  return tableType;
}

// Category & Subcategory Taxonomy matching CyberHub Database & Standards
const SUBCATEGORY_RULES = {
  // 1. Major Appliances (White Goods)
  'refrigeration': [/\brefrig/i, /\bfreezer/i, /side-by-side/i, /wine cooler/i, /\bdefrost/i, /\bchiller/i, /\bice\b/i, /\bfridge/i, /french-door/i],
  'laundry': [/\bwash/i, /\bdryer/i, /washer-dryer/i, /\blaundry/i, /drain pump/i, /\bdrum\b/i, /front-load/i, /top-load/i, /heat pump dryer/i],
  'cooking': [/\boven/i, /\bstove/i, /\bcooktop/i, /\brange\b/i, /\bmicrowave/i, /\bhob\b/i, /\binduction/i, /gas range/i],
  'dishwashers': [/\bdish/i, /\bdishwasher/i, /cooker hood/i, /\bexhaust\b/i, /\bventilation/i, /\bhood\b/i, /extractor hood/i],
  'hvac': [/heating/i, /cooling/i, /air conditioning/i, /air-conditioner/i, /\bac\b/i, /\bhvac/i, /r410a/i, /refrigerant/i, /louver/i, /heater/i, /thermistor/i, /multi-split/i, /\bvrv\b/i, /water heater/i],

  // 2. Small Appliances (Countertop & Portable)
  'food-prep': [/\bkitchen\b/i, /food prep/i, /\btoaster/i, /\bblender/i, /\bmixer/i, /rice cooker/i, /\bcoffee/i, /food processor/i, /\bkettle/i, /water purifier/i, /sediment/i, /coffee maker/i],
  'climate-aids': [/pedestal fan/i, /table fan/i, /wall fan/i, /tower fan/i, /air purifier/i, /\bhumidifier/i, /\bhepa\b/i, /\bfan motor/i, /climate aid/i],
  'cleaning': [/\biron\b/i, /electric iron/i, /\bvacuum/i, /garment care/i, /\bsewing/i, /\bsteamer/i, /cleaning/i],

  // 3. Consumer Electronics (Brown Goods)
  'televisions': [/\btv\b/i, /television/i, /home theater/i, /smart tv/i, /backlight/i, /\boled\b/i, /\bqled\b/i, /4k tv/i],
  'audio': [/\baudio/i, /audio receiver/i, /\bdvd\b/i, /blu-ray/i, /\bsoundbar/i, /amplifier/i, /player/i, /speaker/i],
};

function matchesCategoryFilter(rowText, mainCat, subCat) {
  if ((!mainCat || mainCat === 'all') && (!subCat || subCat === 'all')) {
    return true;
  }

  if (subCat && subCat !== 'all') {
    const patterns = SUBCATEGORY_RULES[subCat];
    if (patterns) {
      return patterns.some((p) => p.test(rowText));
    }
  }

  // Check direct subcategory match
  if (mainCat && SUBCATEGORY_RULES[mainCat]) {
    return SUBCATEGORY_RULES[mainCat].some((p) => p.test(rowText));
  }

  // Direct technician filter tags
  if (mainCat === 'pcb') {
    return /pcb|micro-soldering|smd|logic board|circuit board|chipset/i.test(rowText);
  }
  if (mainCat === 'commercial') {
    return /commercial|cold room|chiller|industrial|high-voltage/i.test(rowText);
  }
  if (mainCat === 'refrigeration') {
    return /refrigerat|freezer|chiller|coolant|ice|defrost/i.test(rowText);
  }
  if (mainCat === 'laundry' || mainCat === 'washers') {
    return /wash|laundry|dryer|drum|drain pump|directdrive|ecosilence/i.test(rowText);
  }
  if (mainCat === 'hvac') {
    return /hvac|heat pump|air condition|blower|cooling|daikin|r32|r410a/i.test(rowText);
  }
  if (mainCat === 'cooking' || mainCat === 'kitchen') {
    return /cooking|oven|stove|range|cooktop|gas competent|induction/i.test(rowText);
  }
  if (mainCat === 'dishwashers') {
    return /dish|dishwasher|ventilation|hood|exhaust/i.test(rowText);
  }

  if (mainCat === 'major') {
    const majorKeys = ['refrigeration', 'laundry', 'cooking', 'dishwashers', 'hvac'];
    return majorKeys.some((k) => SUBCATEGORY_RULES[k]?.some((p) => p.test(rowText))) ||
      /white goods|major appliance/i.test(rowText);
  }

  if (mainCat === 'small') {
    const smallKeys = ['food-prep', 'climate-aids', 'cleaning'];
    return smallKeys.some((k) => SUBCATEGORY_RULES[k]?.some((p) => p.test(rowText))) ||
      /small appliance|countertop|portable|kitchen & food|blender|toaster|vacuum/i.test(rowText);
  }

  if (mainCat === 'electronics') {
    const elecKeys = ['televisions', 'audio'];
    return elecKeys.some((k) => SUBCATEGORY_RULES[k]?.some((p) => p.test(rowText))) ||
      /brown goods|consumer electronic|electronic|oled|qled|audio/i.test(rowText);
  }

  return true;
}


// Interactive Command Center Google Maps Live GPS Fleet Tracking & Route Simulation
function syncCommandCenterMapFleet(root, store) {
  const currentStore = store || useDashboardStore.getState();
  const rosterContainer = root.querySelector('.map-fleet-roster');
  const mapFrameContainer = root.querySelector('.map-frame-container');
  if (!rosterContainer || !currentStore.technicians?.length) return;

  const TECH_ROUTES = {
    'TECH-01': {
      zone: 'Mont Kiara, Kuala Lumpur',
      job: 'Job #5031 (Inverter AC Leak)',
      status: 'dispatched',
      statusText: 'In Route',
      speed: '44 km/h',
      eta: '12 Mins',
      distance: '14.2 km',
      waypoint: 'Sprint Expressway ➔ Mont Kiara',
      pinX: 52,
      pinY: 46,
      destX: 68,
      destY: 28,
      pathD: 'M 140 380 Q 320 280 416 207 T 544 126',
    },
    'TECH-02': {
      zone: 'Petaling Jaya Section 14, Selangor',
      job: 'Job #5032 (LG Washer Drum)',
      status: 'pending',
      statusText: 'Available',
      speed: '0 km/h',
      eta: 'Ready',
      distance: '6.4 km',
      waypoint: 'Federal Highway ➔ PJ Sec 14',
      pinX: 38,
      pinY: 58,
      destX: 42,
      destY: 64,
      pathD: 'M 140 380 Q 220 330 304 261 T 336 288',
    },
    'TECH-03': {
      zone: 'Georgetown, Penang',
      job: 'Job #5033 (OLED Logic Board)',
      status: 'on-site',
      statusText: 'On Site',
      speed: '28 km/h',
      eta: '8 Mins',
      distance: '9.8 km',
      waypoint: 'Jelutong Expressway ➔ Georgetown',
      pinX: 62,
      pinY: 36,
      destX: 74,
      destY: 22,
      pathD: 'M 140 380 Q 360 220 496 162 T 592 99',
    },
    'TECH-04': {
      zone: 'Iskandar Puteri, Johor',
      job: 'Job #5034 (Samsung Defrost Sensor)',
      status: 'dispatched',
      statusText: 'In Route',
      speed: '56 km/h',
      eta: '18 Mins',
      distance: '21.5 km',
      waypoint: 'Coastal Highway ➔ Medini',
      pinX: 46,
      pinY: 62,
      destX: 58,
      destY: 72,
      pathD: 'M 140 380 Q 260 360 368 279 T 464 324',
    },
    'TECH-05': {
      zone: 'Shah Alam, Selangor',
      job: 'Job #5035 (Espresso Boiler)',
      status: 'pending',
      statusText: 'Available',
      speed: '0 km/h',
      eta: 'Ready',
      distance: '11.0 km',
      waypoint: 'KESAS ➔ Kota Kemuning',
      pinX: 32,
      pinY: 52,
      destX: 24,
      destY: 58,
      pathD: 'M 140 380 Q 200 320 256 234 T 192 261',
    },
    'TECH-06': {
      zone: 'Bangsar, Kuala Lumpur',
      job: 'Job #5036 (Induction Hob ST)',
      status: 'on-site',
      statusText: 'On Site',
      speed: '15 km/h',
      eta: '4 Mins',
      distance: '5.2 km',
      waypoint: 'Jalan Maarof ➔ Bangsar Baru',
      pinX: 48,
      pinY: 42,
      destX: 54,
      destY: 38,
      pathD: 'M 140 380 Q 280 260 384 189 T 432 171',
    },
    'TECH-07': {
      zone: 'Ipoh Garden, Perak',
      job: 'Job #5037 (Bosch E24 Siphon)',
      status: 'pending',
      statusText: 'Available',
      speed: '0 km/h',
      eta: 'Ready',
      distance: '7.8 km',
      waypoint: 'Jalan Sultan Azlan Shah ➔ Ipoh',
      pinX: 68,
      pinY: 48,
      destX: 72,
      destY: 40,
      pathD: 'M 140 380 Q 400 300 544 216 T 576 180',
    },
    'TECH-08': {
      zone: 'Ayer Keroh, Melaka',
      job: 'Job #5038 (Chiller Cold Room)',
      status: 'dispatched',
      statusText: 'In Route',
      speed: '62 km/h',
      eta: '22 Mins',
      distance: '28.0 km',
      waypoint: 'PLUS Highway ➔ Ayer Keroh Toll',
      pinX: 58,
      pinY: 66,
      destX: 66,
      destY: 76,
      pathD: 'M 140 380 Q 340 380 464 297 T 528 342',
    },
  };

  // Populate .map-fleet-roster with live technician records & distinct avatars
  rosterContainer.innerHTML = currentStore.technicians.map((t, idx) => {
    const routeInfo = TECH_ROUTES[t.code] || {
      zone: (t.zone || 'Klang Valley').split('(')[0].trim(),
      job: `Job #50${30 + idx}`,
      status: (t.status || 'AVAILABLE').toLowerCase(),
      statusText: t.status === 'AVAILABLE' ? 'Available' : 'In Route',
    };
    const pillClass = routeInfo.status === 'available' ? 'pending' : (routeInfo.status === 'on_job' || routeInfo.status === 'on-site' ? 'on-site' : 'dispatched');

    return `
      <div class="map-fleet-item ${idx === 0 ? 'selected' : ''}" data-tech-code="${t.code}">
        <div class="fleet-tech-info">
          <img src="${t.avatar}" alt="${t.name}" class="tech-avatar-img" style="width:40px; height:40px; min-width:40px; border-radius: 50%; object-fit: cover; border: 1.5px solid #ff7300;">
          <div class="fleet-tech-details">
            <h4>${t.name} <span style="font-size: 10px; color: #ff7300; font-family: monospace;">(${t.code})</span></h4>
            <p>${routeInfo.zone} • ${routeInfo.job}</p>
          </div>
        </div>
        <span class="status-pill ${pillClass}">${routeInfo.statusText}</span>
      </div>
    `;
  }).join('');

  // Inject Google Maps GPS Live Pointer & Route Overlay into .map-frame-container
  if (mapFrameContainer && !mapFrameContainer.querySelector('#cmdMapOverlay')) {
    const overlay = document.createElement('div');
    overlay.className = 'cmd-map-live-overlay';
    overlay.id = 'cmdMapOverlay';
    const firstTech = currentStore.technicians[0];
    overlay.innerHTML = `
      <svg class="map-route-svg" viewBox="0 0 800 450" preserveAspectRatio="none">
        <defs>
          <linearGradient id="routeGradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.9" />
            <stop offset="50%" stop-color="#ff7300" stop-opacity="1" />
            <stop offset="100%" stop-color="#2ed573" stop-opacity="0.9" />
          </linearGradient>
        </defs>
        <path id="routeGlowPath" class="route-glow-path" d="M 140 380 Q 320 280 416 207 T 544 126" />
        <path id="routeAnimPath" class="route-dash-path" d="M 140 380 Q 320 280 416 207 T 544 126" />
      </svg>

      <div class="map-origin-pin" style="left: 17.5%; top: 84%;">
        <span>🏢 Central Hub</span>
      </div>

      <div class="map-live-tech-pin" id="mapLiveTechPin" style="left: 52%; top: 46%;">
        <div class="pin-radar-ring"></div>
        <div class="pin-badge">
          <img id="mapPinAvatar" src="${firstTech?.avatar || ''}" alt="tech" class="pin-avatar">
          <div class="pin-info">
            <strong id="mapPinName">${firstTech?.name || 'Satou Kenji'}</strong>
            <span id="mapPinSpeed">🚗 44 km/h • ETA: 12m</span>
          </div>
        </div>
        <div class="pin-pointer-arrow"></div>
      </div>

      <div class="map-dest-pin" id="mapDestPin" style="left: 68%; top: 28%;">
        <span>📍</span>
        <span id="mapDestLabel">Mont Kiara</span>
      </div>

      <div class="map-route-hud" id="mapRouteHud">
        <div class="route-hud-item">
          <span>Active Field Tech</span>
          <strong id="hudTechName" style="color:#ff7300;">${firstTech?.name || 'Satou Kenji'} (${firstTech?.code || 'TECH-01'})</strong>
        </div>
        <div class="route-hud-item">
          <span>Travel Waypoint</span>
          <strong id="hudRouteWaypoint" style="color:#38bdf8;">Sprint Expressway ➔ Mont Kiara</strong>
        </div>
        <div class="route-hud-item">
          <span>Route Telemetry</span>
          <strong id="hudRouteEta" style="color:#2ed573;">14.2 km • 12 Mins remaining</strong>
        </div>
      </div>
    `;
    mapFrameContainer.appendChild(overlay);
  }

  // Selection handler for technicians in map-fleet-roster
  const updateMapForTech = (techCode) => {
    const tech = currentStore.technicians.find(t => t.code === techCode) || currentStore.technicians[0];
    if (!tech) return;

    const num = tech.code.replace(/[^0-9]/g, '');
    const altCode = num ? `TECH-${num.padStart(2, '0')}` : '';
    const rInfo = TECH_ROUTES[tech.code] || TECH_ROUTES[altCode] || {
      zone: (tech.zone || 'Kuala Lumpur').split('(')[0].trim(),
      speed: '40 km/h',
      eta: '15 Mins',
      distance: '12.0 km',
      waypoint: `${(tech.zone || 'Kuala Lumpur').split('(')[0].trim()} Express Route`,
      pinX: 50,
      pinY: 50,
      destX: 65,
      destY: 35,
      pathD: 'M 140 380 Q 300 280 400 200 T 520 140',
    };

    // Update map iframe location
    const mapFrame = root.querySelector('#cmdGoogleMap');
    if (mapFrame) {
      const q = encodeURIComponent(`${rInfo.zone}, Malaysia`);
      mapFrame.src = `https://maps.google.com/maps?q=${q}&t=&z=13&ie=UTF8&iwloc=&output=embed`;
    }

    // Update animated GPS pointer position & avatar
    const pin = root.querySelector('#mapLiveTechPin');
    if (pin) {
      pin.style.left = `${rInfo.pinX}%`;
      pin.style.top = `${rInfo.pinY}%`;
    }
    const avatarEl = root.querySelector('#mapPinAvatar');
    if (avatarEl) avatarEl.src = tech.avatar;
    const nameEl = root.querySelector('#mapPinName');
    if (nameEl) nameEl.textContent = tech.name;
    const speedEl = root.querySelector('#mapPinSpeed');
    if (speedEl) speedEl.textContent = `🚗 ${rInfo.speed} • ETA: ${rInfo.eta}`;

    // Update Destination Pin
    const destPin = root.querySelector('#mapDestPin');
    if (destPin) {
      destPin.style.left = `${rInfo.destX}%`;
      destPin.style.top = `${rInfo.destY}%`;
    }
    const destLabel = root.querySelector('#mapDestLabel');
    if (destLabel) destLabel.textContent = rInfo.zone;

    // Update SVG Paths
    const glowPath = root.querySelector('#routeGlowPath');
    const animPath = root.querySelector('#routeAnimPath');
    if (glowPath) glowPath.setAttribute('d', rInfo.pathD);
    if (animPath) animPath.setAttribute('d', rInfo.pathD);

    // Update HUD
    const hudName = root.querySelector('#hudTechName');
    if (hudName) hudName.textContent = `${tech.name} (${tech.code})`;
    const hudWaypoint = root.querySelector('#hudRouteWaypoint');
    if (hudWaypoint) hudWaypoint.textContent = rInfo.waypoint;
    const hudEta = root.querySelector('#hudRouteEta');
    if (hudEta) hudEta.textContent = `${rInfo.distance} • ${rInfo.eta} remaining`;
  };

  rosterContainer.addEventListener('click', (e) => {
    const item = e.target.closest('.map-fleet-item');
    if (!item) return;
    rosterContainer.querySelectorAll('.map-fleet-item').forEach(el => el.classList.remove('selected'));
    item.classList.add('selected');
    const code = item.dataset.techCode;
    if (code) updateMapForTech(code);
  });
}

function syncLiveSupabaseWidgets(root, store) {
  if (!root) return;
  const currentStore = store || useDashboardStore.getState();

  // 1. Command Center: Appliance Breakdown Progress Bar (#appBreakdownBar)
  const breakdownBar = root.querySelector('#appBreakdownBar');
  if (breakdownBar && currentStore.orders?.length > 0) {
    const total = currentStore.orders.length;
    const fridges = currentStore.orders.filter((o) => /refrig|freezer|fridge|cooler|french-door|chiller/i.test(o.appliance + ' ' + o.issue)).length;
    const washers = currentStore.orders.filter((o) => /wash|dryer|laundry|drain pump|drum/i.test(o.appliance + ' ' + o.issue)).length;
    const hvac = currentStore.orders.filter((o) => /hvac|air|condition|cooling|blower|louver|thermistor|refrigerant/i.test(o.appliance + ' ' + o.issue)).length;
    const others = Math.max(0, total - fridges - washers - hvac);

    const pctF = Math.round((fridges / total) * 100);
    const pctW = Math.round((washers / total) * 100);
    const pctH = Math.round((hvac / total) * 100);
    const pctO = Math.max(0, 100 - pctF - pctW - pctH);

    const barFridges = root.querySelector('#barFridges');
    const barWashers = root.querySelector('#barWashers');
    const barHvac = root.querySelector('#barHvac');
    const barOthers = root.querySelector('#barOthers');

    if (barFridges) barFridges.style.width = `${pctF}%`;
    if (barWashers) barWashers.style.width = `${pctW}%`;
    if (barHvac) barHvac.style.width = `${pctH}%`;
    if (barOthers) barOthers.style.width = `${pctO}%`;

    const txtFridges = root.querySelector('#pctFridges');
    const txtWashers = root.querySelector('#pctWashers');
    const txtHvac = root.querySelector('#pctHvac');
    const txtOthers = root.querySelector('#pctOthers');

    if (txtFridges) txtFridges.textContent = `${pctF}% (${fridges})`;
    if (txtWashers) txtWashers.textContent = `${pctW}% (${washers})`;
    if (txtHvac) txtHvac.textContent = `${pctH}% (${hvac})`;
    if (txtOthers) txtOthers.textContent = `${pctO}% (${others})`;
  }

  // 2. Command Center: Total Repairs Metric Cards & Summary synchronized with Supabase DB
  const liveTotalRepairs = currentStore.orders?.length || store.stats?.totalRepairs;
  if (liveTotalRepairs) {
    // 2a. Update top circular metric card
    root.querySelectorAll('.chart-info-wrapper h2').forEach((h2) => {
      if (/total repairs/i.test(h2.textContent.trim())) {
        const valSpan = h2.nextElementSibling || h2.parentElement?.querySelector('span');
        if (valSpan) {
          valSpan.textContent = Number(liveTotalRepairs).toLocaleString();
        }
      }
    });

    // 2b. Update Command Center chart data details bar
    const totalRepairsEl = root.querySelector('#cmdTotalRepairs');
    if (totalRepairsEl) {
      totalRepairsEl.textContent = `${Number(liveTotalRepairs).toLocaleString()} Units`;
    }
    const ewasteEl = root.querySelector('#cmdEwasteDiverted');
    if (ewasteEl) {
      ewasteEl.textContent = `${(liveTotalRepairs * 0.0227).toFixed(1)} Tonnes`;
    }
  }

  // 3. Command Center: Active Field Technicians Roster (.chart-container.applicants)
  const applicantsContainer = root.querySelector('.chart-container.applicants');
  if (applicantsContainer && currentStore.technicians?.length > 0) {
    const listHtml = currentStore.technicians.slice(0, 6).map((t) => `
      <div class="applicant-line">
        <img src="${t.avatar || '/logo1.png'}" alt="${t.name}">
        <div class="applicant-info">
          <span>${t.name}</span>
          <p>${t.status === 'AVAILABLE' ? 'Available' : 'On-Site'} • <strong>${String(t.specialty || 'HVAC Certified').split(/[,•|]/)[0]}</strong></p>
        </div>
      </div>
    `).join('');

    const existingLines = applicantsContainer.querySelectorAll('.applicant-line');
    if (existingLines.length > 0) {
      const header = applicantsContainer.querySelector('.chart-container-header');
      const moreBtn = applicantsContainer.querySelector('.more-link-btn');
      existingLines.forEach((el) => el.remove());
      if (header) {
        header.insertAdjacentHTML('afterend', listHtml);
      }
      if (moreBtn) {
        moreBtn.innerHTML = `View All ${currentStore.technicians.length} Field Technicians <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`;
      }
    }
  }

  // 4. Technicians Fleet Metrics Bar in .chart-container-wrapper (Total Fleet, Available Now, Average Rating)
  const totalFleet = currentStore.technicians?.length || 107;
  const availableNow = currentStore.technicians?.filter((t) => (t.status || t.availability_status || '').toUpperCase() === 'AVAILABLE').length ?? 57;
  const totalRating = currentStore.technicians?.reduce((sum, t) => sum + (Number(t.rating) || 4.8), 0) || (4.8 * totalFleet);
  const avgRating = (totalRating / totalFleet).toFixed(1);
  const activeTechsPct = Math.round((availableNow / totalFleet) * 100);

  // Sync Command Center circular cards (Active Techs & 1st-Fix Rate)
  root.querySelectorAll('.chart-container').forEach((card) => {
    const h2Text = card.querySelector('.chart-info-wrapper h2')?.textContent.trim().toLowerCase() || '';
    const spanEl = card.querySelector('.chart-info-wrapper span');
    const circlePath = card.querySelector('.chart-svg svg path.circle');
    const pctText = card.querySelector('.chart-svg svg text.percentage');

    if (h2Text.includes('active techs')) {
      if (spanEl) spanEl.textContent = `${activeTechsPct}%`;
      if (circlePath) circlePath.setAttribute('stroke-dasharray', `${activeTechsPct}, 100`);
      if (pctText) pctText.textContent = `${activeTechsPct}%`;
    } else if (h2Text.includes('1st-fix rate')) {
      if (spanEl) spanEl.textContent = '94%';
      if (circlePath) circlePath.setAttribute('stroke-dasharray', '94, 100');
      if (pctText) pctText.textContent = '94%';
    }
  });

  root.querySelectorAll('.chart-info-wrapper h2').forEach((h2) => {
    const text = h2.textContent.trim().toLowerCase();
    const valSpan = h2.nextElementSibling || h2.parentElement?.querySelector('span');
    if (!valSpan) return;
    if (text.includes('total fleet')) {
      valSpan.textContent = String(totalFleet);
    } else if (text.includes('available now') || text.includes('available tech')) {
      valSpan.textContent = String(availableNow);
    } else if (text.includes('average rating')) {
      valSpan.innerHTML = `${avgRating} <small>/5</small>`;
    } else if (text.includes('total scans')) {
      const scansCount = currentStore.diagnosticsLogs?.length ? (currentStore.diagnosticsLogs.length * 150 + 2000).toLocaleString() : '4,192';
      valSpan.textContent = scansCount;
    } else if (text.includes('avg. confidence') || text.includes('confidence score')) {
      if (currentStore.diagnosticsLogs?.length > 0) {
        const avgConf = currentStore.diagnosticsLogs.reduce((acc, d) => acc + (Number(d.confidence) || 90), 0) / currentStore.diagnosticsLogs.length;
        valSpan.textContent = `${avgConf.toFixed(1)}%`;
      }
    } else if (text.includes('auto-quote approvals')) {
      valSpan.textContent = '84%';
    }
  });

  const allFilterTab = root.querySelector('.filter-tab[data-filter="all"]');
  if (allFilterTab) {
    if (root.querySelector('#techTable') || root.querySelector('.ch-col-tech')) {
      allFilterTab.textContent = `All Technicians (${totalFleet})`;
    } else if (root.querySelector('#aiTable')) {
      const scansCount = currentStore.diagnosticsLogs?.length || 16;
      allFilterTab.textContent = `Recent Scans (${scansCount})`;
    } else if (root.querySelector('#partsTable')) {
      const partsCount = currentStore.spareParts?.length || 20;
      allFilterTab.textContent = `All Parts (${partsCount})`;
    } else if (root.querySelector('#ordersTable') || root.querySelector('.orders-table')) {
      const totalOrders = currentStore.orders?.length || 22;
      allFilterTab.textContent = `All Orders (${totalOrders})`;
    }
  }

  // 5. Smart Orders KPI Ribbon synchronization
  if (currentStore.orders?.length > 0) {
    const pendingOrders = currentStore.orders.filter((o) => (o.status || '').toLowerCase() === 'pending').length;
    const emergencyOrders = currentStore.orders.filter((o) => (o.urgency || '').toUpperCase() === 'EMERGENCY' || (o.urgency || '').toUpperCase() === 'HIGH').length;
    const dispatchedOrders = currentStore.orders.filter((o) => (o.status || '').toLowerCase() === 'dispatched' || (o.status || '').toLowerCase() === 'on-site').length;
    const sparePartsCount = currentStore.spareParts?.length || 18;

    const emergencyTab = root.querySelector('.filter-tab[data-filter="emergency"]');
    if (emergencyTab) {
      emergencyTab.textContent = `🚨 Emergency (${emergencyOrders})`;
    }
    const pendingTab = root.querySelector('.filter-tab[data-filter="pending"]');
    if (pendingTab) {
      pendingTab.textContent = `Pending Dispatch (${pendingOrders})`;
    }

    root.querySelectorAll('.dispatcher-kpi-card').forEach((kpi) => {
      const title = kpi.querySelector('h3')?.textContent.trim().toLowerCase() || '';
      const spanVal = kpi.querySelector('span');
      if (!spanVal) return;
      if (title.includes('pending')) {
        spanVal.textContent = `${pendingOrders} Orders`;
      } else if (title.includes('emergency') || title.includes('urgent')) {
        spanVal.textContent = `${emergencyOrders} Active`;
      } else if (title.includes('transit')) {
        spanVal.textContent = `${dispatchedOrders} Field Techs`;
      } else if (title.includes('van parts')) {
        spanVal.textContent = `98% Ready (${sparePartsCount} SKUs)`;
      }
    });
  }

  // 6. Price Settings: Base Diagnostic Fee, Standard Labor Rate, Emergency Multiplier
  const settingCards = root.querySelectorAll('.settings-grid .setting-card');
  if (settingCards.length >= 3 && currentStore.globalPricing) {
    const diagInput = settingCards[0]?.querySelector('input.price-input');
    const laborInput = settingCards[1]?.querySelector('input.price-input');
    const multInput = settingCards[2]?.querySelector('input.price-input');
    if (diagInput && currentStore.globalPricing.diagnosticFee !== undefined) {
      diagInput.value = currentStore.globalPricing.diagnosticFee;
    }
    if (laborInput && currentStore.globalPricing.laborRate !== undefined) {
      laborInput.value = currentStore.globalPricing.laborRate;
    }
    if (multInput && currentStore.globalPricing.emergencyMultiplier !== undefined) {
      multInput.value = currentStore.globalPricing.emergencyMultiplier;
    }
  }

  // 7. Command Center: Map Fleet Roster & Live GPS Pointer/Route overlay
  syncCommandCenterMapFleet(root, currentStore);
}

// Baseline column width presets so page 1, 2, 3... all share identical rock-solid column widths
function applyDefaultColumnWidths(table, categoryRow, tableType) {
  if (!categoryRow) return;
  const ths = [...categoryRow.children];
  const type = tableType || detectTableType(table, ths);

  const PRESETS = {
    techs: ['48px', '72px', '260px', '175px', '140px', '130px', '180px', '110px', '100px', '100px', '90px'],
    orders: ['48px', '100px', '95px', '160px', '180px', '180px', '220px', '150px', '120px', '90px'],
    parts: ['48px', '100px', '240px', '180px', '130px', '110px', '120px', '110px', '90px'],
    ai: ['48px', '110px', '120px', '240px', '240px', '110px', '90px'],
  };

  const defaultWidths = PRESETS[type] || [];
  ths.forEach((th, idx) => {
    const w = defaultWidths[idx] || (idx === 0 ? '48px' : '130px');
    th.style.width = w;
    th.style.minWidth = w;
    th.style.maxWidth = w;
  });
}

function setupTableColumnResizing(table, categoryRow, resetBtn, tableType, cleanups) {
  if (!table || !categoryRow) return;
  const tableKey = table.id || tableType || 'main_table';
  const storageKey = `cyberhub_col_widths_${tableKey}`;
  const ths = [...categoryRow.children];
  if (!ths.length) return;

  // 1. Restore saved column widths from localStorage or apply default
  let savedWidths = null;
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) savedWidths = JSON.parse(raw);
  } catch (_) {}

  if (Array.isArray(savedWidths) && savedWidths.length === ths.length) {
    savedWidths.forEach((w, idx) => {
      if (ths[idx] && w) {
        ths[idx].style.width = w;
        ths[idx].style.minWidth = w;
        ths[idx].style.maxWidth = w;
      }
    });
  } else {
    applyDefaultColumnWidths(table, categoryRow, tableType);
  }

  // 2. Attach draggable column resizers (like Excel / Google Docs)
  ths.forEach((th) => {
    let resizer = th.querySelector('.ch-col-resizer');
    if (!resizer) {
      resizer = document.createElement('div');
      resizer.className = 'ch-col-resizer';
      resizer.title = 'Drag to resize column width';
      th.appendChild(resizer);
    }

    resizer.onmousedown = (e) => {
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startWidth = th.getBoundingClientRect().width;
      resizer.classList.add('resizing');
      table.classList.add('table-resizing');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMouseMove = (moveEvt) => {
        const delta = moveEvt.clientX - startX;
        const newWidth = Math.max(48, Math.round(startWidth + delta));
        th.style.width = `${newWidth}px`;
        th.style.minWidth = `${newWidth}px`;
        th.style.maxWidth = `${newWidth}px`;
      };

      const onMouseUp = () => {
        resizer.classList.remove('resizing');
        table.classList.remove('table-resizing');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        document.removeEventListener('mousemove', onMouseMove);
        document.removeEventListener('mouseup', onMouseUp);

        // Persist all column widths to localStorage
        try {
          const currentWidths = [...categoryRow.children].map((c) => `${Math.round(c.getBoundingClientRect().width)}px`);
          localStorage.setItem(storageKey, JSON.stringify(currentWidths));
        } catch (_) {}
      };

      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    };
  });

  // 3. Reset Button restores default widths and clears localStorage
  if (resetBtn) {
    resetBtn.onclick = (e) => {
      e.preventDefault();
      try {
        localStorage.removeItem(storageKey);
      } catch (_) {}
      ths.forEach((th) => {
        th.style.width = '';
        th.style.minWidth = '';
        th.style.maxWidth = '';
      });
      applyDefaultColumnWidths(table, categoryRow, tableType);
      showToast('✓ Table column widths reset to default.');
    };
  }

  // Register re-attach function for when live Supabase data modifies categoryRow
  table._setupResizing = () => {
    const currentCatRow = table.querySelector('thead tr.ch-table-category-row') || categoryRow;
    const currentResetBtn = table.closest('.legacy-page-wrapper')?.querySelector('.ch-reset-columns-btn') || resetBtn;
    setupTableColumnResizing(table, currentCatRow, currentResetBtn, tableType, cleanups);
  };
}

function enhanceTables(root, store) {
  const cleanups = [];
  root.querySelectorAll('table').forEach((table) => {
    // 1. Ensure table is wrapped in an outer wrapper containing:
    //    a) .ch-table-toolbar (Top fixed toolbar, 100% width, never shifts when columns resize)
    //    b) .legacy-table-scroll.ch-table-scroll-container (Scrollable table body)
    //    c) .ch-table-bottom-bar (Bottom bar with .ch-pagination-nav at bottom left)
    let scrollWrapper = table.closest('.legacy-table-scroll');
    if (!scrollWrapper) {
      scrollWrapper = document.createElement('div');
      scrollWrapper.className = 'legacy-table-scroll ch-table-scroll-container';
      table.parentElement?.insertBefore(scrollWrapper, table);
      scrollWrapper.appendChild(table);
    }

    let outerWrapper = scrollWrapper.parentElement;
    if (!outerWrapper?.classList.contains('ch-table-outer-wrapper')) {
      const newOuter = document.createElement('div');
      newOuter.className = 'ch-table-outer-wrapper';
      scrollWrapper.parentElement?.insertBefore(newOuter, scrollWrapper);
      newOuter.appendChild(scrollWrapper);
      outerWrapper = newOuter;
    }

    const thead = table.querySelector('thead');
    if (!thead) return;

    // Clean up any old control row from thead so toolbar is strictly external
    thead.querySelectorAll('.ch-table-control-row').forEach((r) => r.remove());

    let categoryRow = thead.querySelector('tr.ch-table-category-row') || thead.querySelector('tr');
    if (!categoryRow) return;
    categoryRow.classList.add('ch-table-category-row');

    // Ensure leftmost column for Number/Index Number exists
    if (!categoryRow.querySelector('.ch-index-th')) {
      const indexTh = document.createElement('th');
      indexTh.className = 'ch-index-th';
      indexTh.textContent = '#';
      indexTh.style.width = '44px';
      indexTh.style.minWidth = '44px';
      indexTh.style.textAlign = 'center';
      indexTh.style.color = '#ff7300';
      indexTh.style.fontWeight = '700';
      categoryRow.insertBefore(indexTh, categoryRow.firstChild);
    }

    // Ensure rightmost column for Action exists
    let actionIndex = -1;
    let allHeaders = [...categoryRow.querySelectorAll('th')];
    actionIndex = allHeaders.findIndex((h) => /action/i.test(h.textContent));
    if (actionIndex === -1) {
      const actionTh = document.createElement('th');
      actionTh.className = 'ch-action-th';
      actionTh.textContent = 'Action';
      actionTh.style.textAlign = 'center';
      actionTh.style.width = '80px';
      categoryRow.appendChild(actionTh);
      allHeaders = [...categoryRow.querySelectorAll('th')];
      actionIndex = allHeaders.length - 1;
    }

    // Identify table type
    const tableType = detectTableType(table, allHeaders);

    // Populate table with live Supabase data from store
    populateTableWithLiveSupabaseData(table, allHeaders, store);
    allHeaders = [...categoryRow.querySelectorAll('th')];
    actionIndex = allHeaders.findIndex((h) => /action/i.test(h.textContent));

    // Fixed Top Toolbar (placed outside table scroll container, 100% width, fixed in place)
    let toolbar = outerWrapper.querySelector(':scope > .ch-table-toolbar');
    if (!toolbar) {
      toolbar = document.createElement('div');
      toolbar.className = 'ch-table-toolbar';
      toolbar.innerHTML = `
        <div class="ch-toolbar-left">
          <div class="ch-toolbar-search">
            <span class="ch-search-icon"><i class="fa-solid fa-magnifying-glass" style="color: rgb(255, 255, 255);"></i></span>
            <input type="text" class="ch-input toolbar-input ch-table-search-input" placeholder="Search..." />
            <button type="button" class="ch-clear-search" style="display: none;">✕</button>
          </div>
          <button type="button" class="btn-small ch-add-new-btn">+ Add New</button>
        </div>
        <div class="ch-toolbar-sort">
          <span class="ch-toolbar-label">Sort by:</span>
          <select class="ch-select toolbar-select ch-sort-select"></select>
          <button type="button" class="btn-small outline ch-order-toggle">▲ Ascending</button>
        </div>
        <!-- Items Per Page Selector Container -->
        <div class="ch-toolbar-per-page">
          <span class="ch-toolbar-label">Show:</span>
          <select class="ch-select toolbar-select ch-per-page-select">
            <option value="10">10</option>
            <option value="20" selected>20</option>
            <option value="30">30</option>
            <option value="40">40</option>
            <option value="50">50</option>
          </select>
        </div>
        <!-- Layout View Selector (Icon only displayed beside "View:") -->
        <div class="ch-toolbar-layout-view">
          <span class="ch-toolbar-label">View:</span>
          <div class="ch-view-icon-select-wrapper" title="Toggle Compact or Standard View">
            <button type="button" class="ch-view-icon-display" title="Current View: Compact">
              <span class="ch-view-icon-current">☰</span>
            </button>
            <select class="ch-select ch-layout-view-select" title="Toggle Compact or Standard Layout View">
              <option value="compact" selected>☰ Compact View</option>
              <option value="standard">⊞ Standard View</option>
            </select>
          </div>
        </div>
        <!-- Reset Column Widths Button -->
        <div class="ch-toolbar-reset-widths" style="position: relative; z-index: 5;">
          <button type="button" class="btn-small outline ch-reset-columns-btn" title="Reset column widths to default">⟲</button>
        </div>
      `;
      outerWrapper.insertBefore(toolbar, scrollWrapper);
    }

    // Bottom Bar (Positioned at bottom left of table)
    let bottomBar = outerWrapper.querySelector(':scope > .ch-table-bottom-bar');
    if (!bottomBar) {
      bottomBar = document.createElement('div');
      bottomBar.className = 'ch-table-bottom-bar';
      bottomBar.innerHTML = `
        <div class="ch-pagination-nav">
          <button type="button" class="btn-small outline ch-prev-page" title="Previous Page">◀</button>
          <span class="ch-page-label">1 / 1</span>
          <button type="button" class="btn-small outline ch-next-page" title="Next Page">▶</button>
        </div>
      `;
      outerWrapper.appendChild(bottomBar);
    }

    const sortSelect = toolbar.querySelector('.ch-sort-select');
    const orderToggle = toolbar.querySelector('.ch-order-toggle');
    const searchInput = toolbar.querySelector('.ch-table-search-input');
    const clearBtn = toolbar.querySelector('.ch-clear-search');
    const addNewBtn = toolbar.querySelector('.ch-add-new-btn');
    const perPageSelect = toolbar.querySelector('.ch-per-page-select');
    const layoutSelect = toolbar.querySelector('.ch-layout-view-select');
    const viewIconDisplay = toolbar.querySelector('.ch-view-icon-display');
    const viewIconCurrent = toolbar.querySelector('.ch-view-icon-current');
    const resetWidthsBtn = toolbar.querySelector('.ch-reset-columns-btn');

    const prevPageBtn = bottomBar.querySelector('.ch-prev-page');
    const nextPageBtn = bottomBar.querySelector('.ch-next-page');
    const pageLabel = bottomBar.querySelector('.ch-page-label');

    // Initialize Column Resizing and Baseline Spacing across pages
    setupTableColumnResizing(table, categoryRow, resetWidthsBtn, tableType, cleanups);

    const updateViewIcon = (val) => {
      if (viewIconCurrent) {
        viewIconCurrent.textContent = val === 'standard' ? '⊞' : '☰';
      }
      if (viewIconDisplay) {
        viewIconDisplay.title = val === 'standard' ? 'Current View: Standard (Click to switch)' : 'Current View: Compact (Click to switch)';
      }
    };

    if (layoutSelect) {
      table.classList.add('view-compact');
      table.classList.remove('view-standard');
      updateViewIcon('compact');

      const onLayoutChange = (e) => {
        const val = e.target.value;
        if (val === 'standard') {
          table.classList.add('view-standard');
          table.classList.remove('view-compact');
        } else {
          table.classList.add('view-compact');
          table.classList.remove('view-standard');
        }
        updateViewIcon(val);
      };
      layoutSelect.addEventListener('change', onLayoutChange);
      cleanups.push(() => layoutSelect.removeEventListener('change', onLayoutChange));
    }

    // Populate Sort by dropdown with explicit Time Added (last added first by default)
    if (sortSelect && sortSelect.options.length === 0) {
      const dateOpt = document.createElement('option');
      dateOpt.value = 'date';
      dateOpt.textContent = 'Time Added ⏱';
      dateOpt.selected = true;
      sortSelect.appendChild(dateOpt);

      allHeaders.forEach((h, idx) => {
        if (idx === actionIndex || idx === 0) return;
        const text = h.textContent.trim().replace(/[↑↓▲▼]/g, '').trim();
        if (!text) return;
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = text;
        sortSelect.appendChild(opt);
      });
    }

    let currentSortCol = 'date';
    let currentSortDir = 'desc'; // Last added showed first in descending order
    if (orderToggle) {
      orderToggle.textContent = '▼ Descending';
    }
    let currentMainCat = 'all';
    let currentSubCat = 'all';
    let pageSize = perPageSelect ? Number(perPageSelect.value) : 20;
    let currentPage = 1;

    // Integrated Search, Category Filter, and Pagination Engine
    const applyFilters = () => {
      const q = searchInput ? searchInput.value.toLowerCase().trim() : '';
      if (clearBtn) clearBtn.style.display = q ? 'block' : 'none';
      const allRows = [...table.querySelectorAll('tbody tr')];

      // 1. Filter rows matching search and category
      const matchedRows = allRows.filter((row) => {
        const rowText = row.textContent.toLowerCase();
        const matchesSearch = !q || rowText.includes(q);
        const matchesCat = matchesCategoryFilter(rowText, currentMainCat, currentSubCat);
        return matchesSearch && matchesCat;
      });

      // 2. Pagination calculation
      const totalPages = Math.max(1, Math.ceil(matchedRows.length / pageSize));
      if (currentPage > totalPages) currentPage = totalPages;
      if (currentPage < 1) currentPage = 1;

      const startIndex = (currentPage - 1) * pageSize;
      const endIndex = startIndex + pageSize;

      // 3. Render page visibility and re-number visible index column
      allRows.forEach((row) => {
        const isMatched = matchedRows.includes(row);
        if (!isMatched) {
          row.style.display = 'none';
        } else {
          const matchIndex = matchedRows.indexOf(row);
          const isVisible = matchIndex >= startIndex && matchIndex < endIndex;
          row.style.display = isVisible ? '' : 'none';
          if (isVisible) {
            const indexCell = row.querySelector('.ch-index-td') || row.cells[0];
            if (indexCell && indexCell.classList.contains('ch-index-td')) {
              indexCell.textContent = String(matchIndex + 1);
            }
          }
        }
      });

      // 4. Update pagination label and buttons
      if (pageLabel) {
        pageLabel.textContent = `${currentPage} / ${totalPages} (${matchedRows.length})`;
      }
      if (prevPageBtn) prevPageBtn.disabled = currentPage <= 1;
      if (nextPageBtn) nextPageBtn.disabled = currentPage >= totalPages;
    };

    table._applyCategoryFilters = applyFilters;

    // Connect with Category & Subcategory Filter System
    const filterSystem = root.querySelector('.ch-category-filter-system') || root.querySelector('.orders-filter-bar');
    if (filterSystem) {
      const mainTabs = filterSystem.querySelectorAll('.main-category-bar .filter-tab, .filter-tab');
      mainTabs.forEach((tab) => {
        const onTabClick = () => {
          mainTabs.forEach((t) => t.classList.remove('active'));
          tab.classList.add('active');
          currentMainCat = tab.dataset.mainCat || tab.dataset.filter || 'all';
          currentSubCat = 'all';
          currentPage = 1;

          const subBar = filterSystem.querySelector('.sub-category-bar');
          if (subBar) {
            subBar.querySelectorAll('.tag-chip').forEach((chip) => {
              const parent = chip.dataset.parentCat;
              const sub = chip.dataset.subCat;
              if (sub === 'all') {
                chip.classList.add('active');
                chip.style.display = '';
              } else {
                chip.classList.remove('active');
                chip.style.display = (currentMainCat === 'all' || parent === currentMainCat) ? '' : 'none';
              }
            });
          }

          applyFilters();
        };

        tab.addEventListener('click', onTabClick);
        cleanups.push(() => tab.removeEventListener('click', onTabClick));
      });

      const subChips = filterSystem.querySelectorAll('.sub-category-bar .tag-chip');
      subChips.forEach((chip) => {
        const onChipClick = () => {
          subChips.forEach((c) => c.classList.remove('active'));
          chip.classList.add('active');
          currentSubCat = chip.dataset.subCat || 'all';
          currentPage = 1;
          applyFilters();
        };

        chip.addEventListener('click', onChipClick);
        cleanups.push(() => chip.removeEventListener('click', onChipClick));
      });
    }

    // 4. Sorting Engine (Supports alphabetical, numeric, and Date / Time)
    const sortRows = (columnIndex, direction) => {
      currentSortCol = columnIndex;
      currentSortDir = direction;

      const rows = [...table.querySelectorAll('tbody tr')];

      if (columnIndex === 'date' || columnIndex === 'time_added') {
        rows.sort((a, b) => {
          const timeA = a.dataset.timestamp || a.textContent.match(/\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?/)?.[0] || '';
          const timeB = b.dataset.timestamp || b.textContent.match(/\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?/)?.[0] || '';
          const dateA = timeA ? Date.parse(timeA) || 0 : 0;
          const dateB = timeB ? Date.parse(timeB) || 0 : 0;
          if (dateA !== dateB) {
            return direction === 'asc' ? dateA - dateB : dateB - dateA;
          }
          const idxA = Number(a.dataset.addedIndex ?? 0);
          const idxB = Number(b.dataset.addedIndex ?? 0);
          return direction === 'asc' ? idxA - idxB : idxB - idxA;
        });
      } else {
        const currentCatRow = thead.querySelector('tr.ch-table-category-row') || categoryRow;
        const currentHeaders = currentCatRow ? [...currentCatRow.querySelectorAll('th')] : allHeaders;
        const colHeader = currentHeaders[columnIndex];
        const headerLabel = colHeader ? colHeader.textContent.trim().replace(/[↑↓▲▼]/g, '').trim() : '';
        const isAlphabetical =
          /appliance|issue|customer|client|technician|region|sku|description|part|name/i.test(headerLabel) ||
          table.id === 'aiTable';

        const normalize = (row) => row.cells[columnIndex]?.textContent.trim() || '';
        const numberValue = (value) => Number(value.replace(/[^0-9.-]/g, ''));

        rows.sort((a, b) => {
          const first = normalize(a);
          const second = normalize(b);

          if (isAlphabetical) {
            const comp = first.localeCompare(second, undefined, { sensitivity: 'base', numeric: true });
            return direction === 'asc' ? comp : -comp;
          }

          const firstNumber = numberValue(first);
          const secondNumber = numberValue(second);
          const result =
            Number.isFinite(firstNumber) && Number.isFinite(secondNumber) && /\d/.test(first) && /\d/.test(second)
              ? firstNumber - secondNumber
              : first.localeCompare(second, undefined, { numeric: true, sensitivity: 'base' });
          return direction === 'asc' ? result : -result;
        });
      }

      rows.forEach((row) => table.tBodies[0]?.appendChild(row));

      // Update Category headers visual arrows WITHOUT wiping out child spans or resizers!
      const currentCatRow = thead.querySelector('tr.ch-table-category-row') || categoryRow;
      const liveHeaders = currentCatRow ? [...currentCatRow.querySelectorAll('th')] : allHeaders;
      const currentActionIdx = liveHeaders.findIndex((h) => /action/i.test(h.textContent));

      liveHeaders.forEach((h, idx) => {
        if (idx === currentActionIdx || idx === 0) return;
        h.classList.add('legacy-sortable-header');
        h.style.cursor = 'pointer';
        h.setAttribute('role', 'button');

        let arrow = h.querySelector('.ch-sort-arrow');
        if (!arrow) {
          arrow = document.createElement('span');
          arrow.className = 'ch-sort-arrow';
          arrow.style.marginLeft = '5px';
          arrow.style.fontSize = '10px';
          arrow.style.color = '#ff7300';
          arrow.style.fontWeight = '700';
          const resizer = h.querySelector('.ch-col-resizer');
          if (resizer) {
            h.insertBefore(arrow, resizer);
          } else {
            h.appendChild(arrow);
          }
        }

        if (idx === columnIndex) {
          h.dataset.sortDirection = direction;
          h.setAttribute('aria-sort', direction === 'asc' ? 'ascending' : 'descending');
          arrow.textContent = direction === 'asc' ? '▲' : '▼';
        } else {
          h.dataset.sortDirection = '';
          h.setAttribute('aria-sort', 'none');
          arrow.textContent = '';
        }
      });

      if (sortSelect) sortSelect.value = String(columnIndex);
      if (orderToggle) {
        orderToggle.textContent = direction === 'asc' ? '▲ Asc' : '▼ Desc';
      }

      applyFilters();
    };

    // Category Header Click Listeners (Delegated on thead so it works forever across re-renders)
    const onTheadClick = (e) => {
      if (e.target.closest('.ch-col-resizer') || e.target.classList.contains('resizing')) return;
      const th = e.target.closest('th');
      const catRow = th?.closest('tr.ch-table-category-row');
      if (!th || !catRow) return;
      if (th.classList.contains('ch-index-th') || th.classList.contains('ch-action-th')) return;
      const currentHeaders = [...catRow.querySelectorAll('th')];
      const colIdx = currentHeaders.indexOf(th);
      const actionIdx = currentHeaders.findIndex((h) => /action/i.test(h.textContent));
      if (colIdx <= 0 || colIdx === actionIdx) return;
      const nextDir = currentSortCol === colIdx && currentSortDir === 'asc' ? 'desc' : 'asc';
      sortRows(colIdx, nextDir);
    };

    thead.addEventListener('click', onTheadClick);
    cleanups.push(() => thead.removeEventListener('click', onTheadClick));

    // Control Row Listeners
    if (sortSelect) {
      const onSelectChange = (e) => {
        const val = e.target.value === 'date' ? 'date' : Number(e.target.value);
        sortRows(val, currentSortDir);
      };
      sortSelect.addEventListener('change', onSelectChange);
      cleanups.push(() => sortSelect.removeEventListener('change', onSelectChange));
    }

    if (orderToggle) {
      const onToggleClick = () => {
        const nextDir = currentSortDir === 'asc' ? 'desc' : 'asc';
        sortRows(currentSortCol, nextDir);
      };
      orderToggle.addEventListener('click', onToggleClick);
      cleanups.push(() => orderToggle.removeEventListener('click', onToggleClick));
    }

    if (searchInput) {
      const onSearchInput = () => {
        currentPage = 1;
        applyFilters();
      };
      searchInput.addEventListener('input', onSearchInput);
      cleanups.push(() => searchInput.removeEventListener('input', onSearchInput));
    }

    if (clearBtn) {
      const onClear = () => {
        if (searchInput) searchInput.value = '';
        currentPage = 1;
        applyFilters();
      };
      clearBtn.addEventListener('click', onClear);
      cleanups.push(() => clearBtn.removeEventListener('click', onClear));
    }

    if (perPageSelect) {
      const onPerPageChange = (e) => {
        pageSize = Number(e.target.value);
        currentPage = 1;
        applyFilters();
      };
      perPageSelect.addEventListener('change', onPerPageChange);
      cleanups.push(() => perPageSelect.removeEventListener('change', onPerPageChange));
    }

    if (prevPageBtn) {
      const onPrev = () => {
        if (currentPage > 1) {
          currentPage--;
          applyFilters();
        }
      };
      prevPageBtn.addEventListener('click', onPrev);
      cleanups.push(() => prevPageBtn.removeEventListener('click', onPrev));
    }

    if (nextPageBtn) {
      const onNext = () => {
        currentPage++;
        applyFilters();
      };
      nextPageBtn.addEventListener('click', onNext);
      cleanups.push(() => nextPageBtn.removeEventListener('click', onNext));
    }

    // + Add New Button opens the Creation Modal Dialog
    if (addNewBtn) {
      const onAddNew = () => {
        openCrudModal({
          type: tableType || 'generic',
          mode: 'create',
          store,
          onSave: (savedData) => {
            if (tableType === 'regional') {
              // Add a new row to regional hubs table
              const tbody = table.tBodies[0];
              if (tbody) {
                const newRow = document.createElement('tr');
                const rowCount = tbody.querySelectorAll('tr').length;
                newRow.dataset.recordId = savedData.id;
                newRow.dataset.recordType = 'regional';
                newRow.innerHTML = `
                  <td class="ch-index-td" style="text-align: center; color: #ff7300; font-weight: 700; font-family: monospace;">${rowCount + 1}</td>
                  <td><strong>${savedData.name}</strong></td>
                  <td>${savedData.jobs}</td>
                  <td>${savedData.ticket}</td>
                  <td><span class="appliance-tag">${savedData.fault}</span></td>
                  <td>${savedData.fixRate}</td>
                  <td>${savedData.csat}</td>
                  <td class="ch-action-td">
                    <div class="table-action-btns">
                      <button type="button" class="btn-action-edit" data-edit-id="${savedData.id}" data-type="regional" title="Edit Record"><i class="fa-solid fa-pen-to-square"></i></button>
                      <button type="button" class="btn-action-delete" data-delete-id="${savedData.id}" data-type="regional" title="Delete Record"><i class="fa-solid fa-trash-can"></i></button>
                    </div>
                  </td>
                `;
                tbody.insertBefore(newRow, tbody.firstChild);
              }
            } else {
              const liveStore = useDashboardStore.getState();
              populateTableWithLiveSupabaseData(table, allHeaders, liveStore);
              if ((type === 'techs' || tableType === 'techs') && savedData?.code) {
                syncTechProfilePanel(savedData.code, root);
              }
            }
            applyFilters();
            syncLiveSupabaseWidgets(root, useDashboardStore.getState());
          },
        });
      };
      addNewBtn.addEventListener('click', onAddNew);
      cleanups.push(() => addNewBtn.removeEventListener('click', onAddNew));
    }

    // Table Row Action Listeners for Edit and Delete
    const onTableClick = (e) => {
      const editBtn = e.target.closest('.btn-action-edit');
      const deleteBtn = e.target.closest('.btn-action-delete');
      const row = e.target.closest('tr');

      // Click on technician row synchronizes #techProfilePanel
      if (!editBtn && !deleteBtn && row && tableType === 'techs') {
        const techCode = row.dataset.recordId;
        const techName = row.dataset.techName || row.querySelector('.tech-name')?.textContent.trim();
        syncTechProfilePanel(techCode || techName, root);
      }

      if (editBtn) {
        e.stopPropagation();
        e.preventDefault();
        const id = editBtn.dataset.editId;
        const type = editBtn.dataset.type || tableType;
        const currentStore = useDashboardStore.getState();

        let initialData = {};
        if (type === 'orders') {
          initialData = currentStore.orders?.find((o) => o.id === id) || { id };
        } else if (type === 'techs') {
          const editRow = editBtn.closest('tr');
          const rowCode = id || editRow?.dataset.recordId;
          const rowName = editRow?.dataset.techName || editRow?.querySelector('.tech-name')?.textContent.trim();
          const found = currentStore.technicians?.find((t) =>
            (rowCode && t.code?.toLowerCase() === rowCode.toLowerCase()) ||
            (rowName && t.name?.toLowerCase() === rowName.toLowerCase()) ||
            (id && (t.code?.toLowerCase() === id.toLowerCase() || t.name?.toLowerCase() === id.toLowerCase()))
          );

          if (found) {
            initialData = { ...found };
          } else if (editRow) {
            const specBadge = editRow.querySelector('.appliance-tag')?.textContent.trim() || '';
            const certBadges = [...editRow.querySelectorAll('.cert-tag')].map((el) => el.textContent.trim()).filter(Boolean);
            const phoneEl = editRow.querySelector('.tech-contact-phone') || editRow.querySelector('.ch-col-phone-only');
            const phoneText = phoneEl ? phoneEl.textContent.trim().replace(/^[^\d+]+/, '').trim() : (editRow.cells[2]?.textContent.trim().replace(/^[^\d+]+/, '').trim() || '');
            initialData = {
              code: rowCode || id,
              name: rowName || '',
              specialty: specBadge,
              certs: certBadges.join(', '),
              phoneNumber: phoneText || '+60 12-345 6789',
              avatar: editRow.querySelector('img')?.src || '',
              zone: editRow.querySelector('.tech-meta')?.textContent.trim() || '',
              status: editRow.querySelector('.status-pill')?.textContent.trim() || 'AVAILABLE',
              rating: 4.8,
              completedJobs: 100,
            };
          } else {
            initialData = { code: id };
          }
        } else if (type === 'parts') {
          initialData = currentStore.spareParts?.find((p) => p.sku === id) || { sku: id };
        } else if (type === 'ai') {
          initialData = currentStore.diagnosticsLogs?.find((d) => d.id === id) || { id };
        } else {
          // Read from the row cells
          const row = editBtn.closest('tr');
          if (row) {
            initialData = {
              id,
              name: row.cells[1]?.textContent.trim() || '',
              jobs: parseInt(row.cells[2]?.textContent.replace(/\D/g, ''), 10) || 0,
              ticket: row.cells[3]?.textContent.trim() || '',
              fault: row.cells[4]?.textContent.trim() || '',
              fixRate: row.cells[5]?.textContent.trim() || '',
              csat: row.cells[6]?.textContent.trim() || '',
            };
          }
        }

        openCrudModal({
          type,
          mode: 'edit',
          id,
          initialData,
          store,
          onSave: (savedData) => {
            if (type === 'regional') {
              const row = editBtn.closest('tr');
              if (row) {
                row.cells[1].innerHTML = `<strong>${savedData.name}</strong>`;
                row.cells[2].textContent = String(savedData.jobs);
                row.cells[3].textContent = savedData.ticket;
                row.cells[4].innerHTML = `<span class="appliance-tag">${savedData.fault}</span>`;
                row.cells[5].textContent = savedData.fixRate;
                row.cells[6].textContent = savedData.csat;
              }
            } else {
              const liveStore = useDashboardStore.getState();
              populateTableWithLiveSupabaseData(table, allHeaders, liveStore);
              if ((type === 'techs' || tableType === 'techs') && savedData?.code) {
                syncTechProfilePanel(savedData.code, root);
              }
            }
            applyFilters();
            syncLiveSupabaseWidgets(root, useDashboardStore.getState());
          },
        });
        return;
      }

      if (deleteBtn) {
        e.stopPropagation();
        e.preventDefault();
        const id = deleteBtn.dataset.deleteId;
        const type = deleteBtn.dataset.type || tableType;

        if (window.confirm(`Are you sure you want to delete record ${id}?`)) {
          if (type === 'orders') store.deleteOrder?.(id);
          else if (type === 'techs') store.deleteTechnician?.(id);
          else if (type === 'parts') store.deleteSparePart?.(id);
          else if (type === 'ai') store.deleteDiagnosticLog?.(id);

          const row = deleteBtn.closest('tr');
          if (row) row.remove();
          showToast(`✓ Record ${id} deleted.`);
          applyFilters();
        }
        return;
      }
    };

    table.addEventListener('click', onTableClick);
    cleanups.push(() => table.removeEventListener('click', onTableClick));

    // Initial sort by Time Added (descending: last added first) & pagination pass
    sortRows('date', 'desc');
  });

  return () => cleanups.forEach((cleanup) => cleanup());
}

function addSettingsLink(root) {
  const nav = root.querySelector('.nav-list');
  if (!nav || nav.querySelector('[data-user-settings-link]')) return;
  const item = document.createElement('li');
  item.className = 'nav-list-item';
  item.innerHTML = '<a class="nav-list-link" data-user-settings-link href="settings.html"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"></path></svg>User Settings</a>';
  nav.appendChild(item);
}

export default function LegacyPage({ markup, script, usesCharts = false }) {
  const rootRef = useRef(null);
  const navigate = useNavigate();
  const store = useDashboardStore();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setLoading(false), 260);
    return () => clearTimeout(timer);
  }, [script]);
  const { userProfile, orders, technicians, diagnosticsLogs, spareParts, globalPricing, fetchSupabaseData } = store;
  const html = useMemo(() => bodyFromDocument(markup), [markup]);

  useEffect(() => {
    if (typeof fetchSupabaseData === 'function') {
      fetchSupabaseData().catch(() => {});
    }
  }, [fetchSupabaseData]);

  // Synchronize user profile and avatar frame across Command Center and all legacy pages
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !userProfile) return;
    root.querySelectorAll('.profile-box .profile-text').forEach((el) => {
      if (el.id !== 'panelName') el.textContent = userProfile.username;
    });
    root.querySelectorAll('.profile-box .profile-subtext').forEach((el) => {
      if (el.id !== 'panelRole') el.textContent = userProfile.role;
    });
    root.querySelectorAll('.profile-box .profile-photo-wrapper img').forEach((el) => {
      el.src = userProfile.avatarUrl;
      el.alt = userProfile.username;
    });
    root.querySelectorAll('.profile-box .profile-photo-wrapper').forEach((el) => {
      const toRemove = [];
      el.classList.forEach((c) => {
        if (c.startsWith('frame-')) toRemove.push(c);
      });
      toRemove.forEach((c) => el.classList.remove(c));
      const activeFrame = userProfile.avatarFrame || 'neon-orange';
      el.classList.add(`frame-${activeFrame}`);
    });
  }, [userProfile]);

  // Dynamically update tables and Command Center / Analytics widgets when live Supabase data arrives
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    // 1. Refresh tables with latest Supabase store data
    root.querySelectorAll('table').forEach((table) => {
      const thead = table.querySelector('thead');
      const categoryRow = thead?.querySelector('tr.ch-table-category-row') || thead?.querySelector('tr');
      const headers = categoryRow ? [...categoryRow.querySelectorAll('th')] : [];
      populateTableWithLiveSupabaseData(table, headers, store);
      if (typeof table._applyCategoryFilters === 'function') {
        table._applyCategoryFilters();
      }
    });

    // 2. Sync progress bars, roster, and metric cards with Supabase DB
    syncLiveSupabaseWidgets(root, store);

  // Setup Animated Sidebar Expand/Collapse Controls & Sticking Round Border Square Buttons
  const appContainer = root.querySelector('.app-container') || document.querySelector('.app-container');

  // 1. Sticking Left Sidebar Pull-Tab Button (Round Border Square)
  if (appContainer && !root.querySelector('#chToggleLeftSidebar')) {
    const leftStickBtn = document.createElement('button');
    leftStickBtn.type = 'button';
    leftStickBtn.id = 'chToggleLeftSidebar';
    leftStickBtn.className = 'ch-sidebar-stick-btn ch-stick-left';
    leftStickBtn.title = 'Collapse Navigation Sidebar';
    leftStickBtn.innerHTML = `
      <svg class="icon-open" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="15 18 9 12 15 6"></polyline>
      </svg>
      <svg class="icon-closed" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="9 18 15 12 9 6"></polyline>
      </svg>
    `;
    appContainer.appendChild(leftStickBtn);

    leftStickBtn.addEventListener('click', () => {
      const isCollapsed = appContainer.classList.toggle('left-sidebar-collapsed');
      leftStickBtn.title = isCollapsed ? 'Expand Navigation Sidebar' : 'Collapse Navigation Sidebar';
      setTimeout(() => window.dispatchEvent(new Event('resize')), 360);
    });
  }

  // 2. Sticking Right Sidebar Pull-Tab Button (Round Border Square)
  if (appContainer && !root.querySelector('#chToggleRightSidebar')) {
    const rightStickBtn = document.createElement('button');
    rightStickBtn.type = 'button';
    rightStickBtn.id = 'chToggleRightSidebar';
    rightStickBtn.className = 'ch-sidebar-stick-btn ch-stick-right';
    rightStickBtn.title = 'Collapse Side Panel';
    rightStickBtn.innerHTML = `
      <svg class="icon-open" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="9 18 15 12 9 6"></polyline>
      </svg>
      <svg class="icon-closed" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="15 18 9 12 15 6"></polyline>
      </svg>
    `;
    appContainer.appendChild(rightStickBtn);

    rightStickBtn.addEventListener('click', () => {
      const appRight = root.querySelector('.app-right');
      const isRightCollapsed = appContainer.classList.toggle('right-sidebar-collapsed');
      if (appRight) {
        if (isRightCollapsed) {
          appRight.classList.add('closed');
          appRight.classList.remove('show');
        } else {
          appRight.classList.remove('closed');
          appRight.classList.add('show');
        }
      }
      rightStickBtn.title = isRightCollapsed ? 'Expand Side Panel' : 'Collapse Side Panel';
      setTimeout(() => window.dispatchEvent(new Event('resize')), 360);
    });
  }

  // Mobile menu-button and close-menu handlers
  root.querySelectorAll('.menu-button, .close-menu').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (appContainer) {
        const isCollapsed = appContainer.classList.toggle('left-sidebar-collapsed');
        const leftStick = root.querySelector('#chToggleLeftSidebar');
        if (leftStick) leftStick.title = isCollapsed ? 'Expand Navigation Sidebar' : 'Collapse Navigation Sidebar';
        setTimeout(() => window.dispatchEvent(new Event('resize')), 360);
      }
    });
  });

  // Right Sidebar Toggle & Close handlers
  root.querySelectorAll('.open-right-area').forEach((btn) => {
    btn.title = 'Toggle Side Details Panel';
    btn.addEventListener('click', () => {
      const appRight = root.querySelector('.app-right');
      const rightStick = root.querySelector('#chToggleRightSidebar');
      if (appRight && appContainer) {
        if (appRight.classList.contains('closed')) {
          appRight.classList.remove('closed');
          appRight.classList.add('show');
          appContainer.classList.remove('right-sidebar-collapsed');
          if (rightStick) rightStick.title = 'Collapse Side Panel';
        } else {
          appRight.classList.add('closed');
          appRight.classList.remove('show');
          appContainer.classList.add('right-sidebar-collapsed');
          if (rightStick) rightStick.title = 'Expand Side Panel';
        }
        setTimeout(() => window.dispatchEvent(new Event('resize')), 360);
      }
    });
  });

  root.querySelectorAll('.close-right').forEach((btn) => {
    btn.addEventListener('click', () => {
      const appRight = root.querySelector('.app-right');
      const rightStick = root.querySelector('#chToggleRightSidebar');
      if (appRight && appContainer) {
        appRight.classList.remove('show');
        appRight.classList.add('closed');
        appContainer.classList.add('right-sidebar-collapsed');
        if (rightStick) rightStick.title = 'Expand Side Panel';
        setTimeout(() => window.dispatchEvent(new Event('resize')), 360);
      }
    });
  });

  }, [orders, technicians, diagnosticsLogs, spareParts, globalPricing]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;

    let active = true;
    let actions = {};
    let chartRuntime;
    addSettingsLink(root);
    const cleanupTables = enhanceTables(root, store);

    // Initial widgets sync
    syncLiveSupabaseWidgets(root, store);

    // Initial user sync
    if (userProfile) {
      root.querySelectorAll('.profile-box .profile-text').forEach((el) => {
        if (el.id !== 'panelName') el.textContent = userProfile.username;
      });
      root.querySelectorAll('.profile-box .profile-subtext').forEach((el) => {
        if (el.id !== 'panelRole') el.textContent = userProfile.role;
      });
      root.querySelectorAll('.profile-box .profile-photo-wrapper img').forEach((el) => {
        el.src = userProfile.avatarUrl;
        el.alt = userProfile.username;
      });
      root.querySelectorAll('.profile-box .profile-photo-wrapper').forEach((el) => {
        const toRemove = [];
        el.classList.forEach((c) => {
          if (c.startsWith('frame-')) toRemove.push(c);
        });
        toRemove.forEach((c) => el.classList.remove(c));
        const activeFrame = userProfile.avatarFrame || 'neon-orange';
        el.classList.add(`frame-${activeFrame}`);
      });
    }

    const onClick = (event) => {
      const profileBox = event.target.closest('.profile-box');
      const logoutBtn = event.target.closest('.btn-logout');
      if (profileBox && !logoutBtn && root.contains(profileBox)) {
        event.preventDefault();
        navigate('/settings');
        return;
      }

      const actionTarget = event.target.closest('[data-legacy-click]');
      if (actionTarget && root.contains(actionTarget)) {
        event.preventDefault();
        runTemplateAction(actionTarget.dataset.legacyClick, actions, actionTarget);
        return;
      }

      const link = event.target.closest('a[href]');
      if (!link || !root.contains(link)) return;

      const href = link.getAttribute('href')?.replace(/^\.\//, '');
      const path = PAGE_PATHS[href];
      if (path) {
        event.preventDefault();
        navigate(path);
      }
    };

    const onChange = (event) => {
      const actionTarget = event.target.closest('[data-legacy-change]');
      if (actionTarget && root.contains(actionTarget)) {
        runTemplateAction(actionTarget.dataset.legacyChange, actions, actionTarget);
      }
    };
    const onGranularity = (event) => {
      const time = event.detail?.time;
      if (!time) return;
      const switcher = actions.switchCmdTimeSort || actions.switchTimeSort;
      switcher?.(time);
    };

    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    window.addEventListener('cyberhub-chart-granularity', onGranularity);

    const start = () => {
      try {
        if (usesCharts) chartRuntime = installLegacyChartRuntime(root);
        if (active) actions = executeLegacyScript(root, script, chartRuntime?.Chart);
      } catch (error) {
        console.warn('A legacy dashboard enhancement did not load.', error);
      }
    };

    start();

    return () => {
      active = false;
      chartRuntime?.dispose();
      cleanupTables();
      root.removeEventListener('click', onClick);
      root.removeEventListener('change', onChange);
      window.removeEventListener('cyberhub-chart-granularity', onGranularity);
    };
  }, [navigate, script, usesCharts]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {loading && (
        <div className="ch-skeleton-overlay">
          <div style={{ display: 'flex', gap: '16px', marginBottom: '16px' }}>
            <div className="ch-skeleton ch-skeleton-card" style={{ flex: 1, height: '90px' }}></div>
            <div className="ch-skeleton ch-skeleton-card" style={{ flex: 1, height: '90px' }}></div>
            <div className="ch-skeleton ch-skeleton-card" style={{ flex: 1, height: '90px' }}></div>
          </div>
          <div className="ch-skeleton ch-skeleton-card" style={{ height: '320px', marginBottom: '16px' }}></div>
          <div className="ch-skeleton ch-skeleton-card" style={{ height: '220px' }}></div>
        </div>
      )}
      <div
        ref={rootRef}
        style={{
          width: '100%',
          height: '100%',
          opacity: loading ? 0 : 1,
          transition: 'opacity 0.25s ease',
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
