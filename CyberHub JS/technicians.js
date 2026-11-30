// Mock Data for 21 Certified Appliance Field Technicians with Live Google Maps coordinates & Van Inventory
const techData = {
  "Satou Kenji": {
    img: "https://images.unsplash.com/photo-1543965170-4c01a586684e?auto=format&fit=crop&w=300&q=80",
    role: "Master Technician • TCH-001",
    status: "In Transit - Job #5031",
    statusClass: "dispatched",
    certs: ["HVAC Level 3", "Smart Inverters", "Refrigeration & Coolant"],
    fixRate: "98%",
    rating: "4.9 / 5.0",
    mapQuery: "Mont Kiara, Kuala Lumpur, Malaysia",
    area: "Mont Kiara, KL",
    eta: "12 mins",
    speed: "42 km/h",
    vanInventory: ["R410A Freon (4kg)", "Universal Inverter Board", "DC Fan Motor", "Thermal Fuse Kit"]
  },
  "Elena Tan": {
    img: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=300&q=80",
    role: "Electronics Specialist • TCH-042",
    status: "Available - On Standby",
    statusClass: "pending",
    certs: ["PCB Micro-Soldering", "Washing Machines", "Appliance Motherboards"],
    fixRate: "94%",
    rating: "4.8 / 5.0",
    mapQuery: "Section 14, Petaling Jaya, Selangor, Malaysia",
    area: "PJ Section 14",
    eta: "Ready",
    speed: "0 km/h (Standby)",
    vanInventory: ["Logic Probe", "Micro-Capacitors Kit", "EEPROM Programmer", "Soldering Station"]
  },
  "Ahmad Razak": {
    img: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=300&q=80",
    role: "Senior Technician • TCH-015",
    status: "On Site - Job #5030",
    statusClass: "on-site",
    certs: ["White Goods", "Electric Ovens", "Microwave Magnetrons"],
    fixRate: "89%",
    rating: "4.7 / 5.0",
    mapQuery: "SS15, Subang Jaya, Selangor, Malaysia",
    area: "Subang Jaya SS15",
    eta: "On Site (45m)",
    speed: "Stationary",
    vanInventory: ["Heating Elements (2200W)", "Drain Pump Assortment", "Door Interlock Switch"]
  },
  "Marcus Vance": {
    img: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=300&q=80",
    role: "Senior HVAC • TCH-008",
    status: "On Site - Job #5028",
    statusClass: "on-site",
    certs: ["Commercial HVAC", "VRV / VRF", "Coolant Diagnostics"],
    fixRate: "96%",
    rating: "4.9 / 5.0",
    mapQuery: "Bangsar South, Kuala Lumpur, Malaysia",
    area: "Bangsar South, KL",
    eta: "On Site (20m)",
    speed: "Stationary",
    vanInventory: ["R32 Cylinder (5kg)", "Digital Manifold Gauge", "Vacuum Pump", "Flare Fittings"]
  },
  "Chloe Lim": {
    img: "https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=300&q=80",
    role: "Smart Appliances • TCH-022",
    status: "In Transit - Job #5029",
    statusClass: "dispatched",
    certs: ["Induction Hobs", "Microwave Modules", "IoT Sensor Hubs"],
    fixRate: "93%",
    rating: "4.8 / 5.0",
    mapQuery: "Cheras, Kuala Lumpur, Malaysia",
    area: "Cheras Leisure Mall",
    eta: "18 mins",
    speed: "38 km/h",
    vanInventory: ["Induction Coil Modules", "High-Voltage Diodes", "Capacitive Touch Panels"]
  },
  "Siti Nurhaliza": {
    img: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=300&q=80",
    role: "Refrigeration Lead • TCH-033",
    status: "Available - Ready for Dispatch",
    statusClass: "pending",
    certs: ["Refrigeration", "Coolant Recovery", "Inverter Compressors"],
    fixRate: "99%",
    rating: "5.0 / 5.0",
    mapQuery: "Cyberjaya, Selangor, Malaysia",
    area: "Cyberjaya Tech Hub",
    eta: "Ready",
    speed: "0 km/h (Standby)",
    vanInventory: ["R600a Canisters (x3)", "Nitrogen Purge Kit", "Filter Driers", "Brazing Torch"]
  },
  "David Fernandez": {
    img: "https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?auto=format&fit=crop&w=300&q=80",
    role: "Mechanics Specialist • TCH-051",
    status: "Available - On Standby",
    statusClass: "pending",
    certs: ["Dishwasher Pumps", "Hydraulic Valves", "Solenoid Motors"],
    fixRate: "91%",
    rating: "4.7 / 5.0",
    mapQuery: "Damansara Heights, Kuala Lumpur, Malaysia",
    area: "Damansara Heights",
    eta: "Ready",
    speed: "0 km/h (Standby)",
    vanInventory: ["Circulation Pumps", "Aquastop Valves", "Float Switch Microswitches"]
  },
  "Vikram Singh": {
    img: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=300&q=80",
    role: "Senior Fleet Tech • TCH-064",
    status: "On Site - Job #5025",
    statusClass: "on-site",
    certs: ["Industrial Washers", "Inverter Drives", "Drum Alignments"],
    fixRate: "95%",
    rating: "4.9 / 5.0",
    mapQuery: "Shah Alam, Selangor, Malaysia",
    area: "Shah Alam Sec 7",
    eta: "On Site (15m)",
    speed: "Stationary",
    vanInventory: ["Heavy Duty Drum Bearings", "Spider Arm Bracket", "Carbon Brushes (x4)"]
  },
  "Kevin Chang": {
    img: "https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?auto=format&fit=crop&w=300&q=80",
    role: "Microwave & Magnetron Spec. • TCH-019",
    status: "In Transit - Job #5021",
    statusClass: "dispatched",
    certs: ["Magnetron Diodes", "Waveguides", "High-Voltage Capacitors"],
    fixRate: "94%",
    rating: "4.8 / 5.0",
    mapQuery: "Kepong, Kuala Lumpur, Malaysia",
    area: "Kepong Metro Prima",
    eta: "14 mins",
    speed: "40 km/h",
    vanInventory: ["Universal Magnetron 2M214", "HV Capacitor 0.95uF", "Mica Waveguide Sheets"]
  },
  "Farah Diana": {
    img: "https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=300&q=80",
    role: "Smart Home & IoT Fridge Tech • TCH-028",
    status: "On Site - Job #5027",
    statusClass: "on-site",
    certs: ["Smart Diagnostics", "Defrost Thermostats", "Evaporator Fans"],
    fixRate: "97%",
    rating: "4.9 / 5.0",
    mapQuery: "Bangsar, Kuala Lumpur, Malaysia",
    area: "Bangsar Baru",
    eta: "On Site (35m)",
    speed: "Stationary",
    vanInventory: ["Defrost Bi-Metal Sensors", "12V Evaporator DC Fans", "Door Seal Gaskets"]
  },
  "Harish Kumar": {
    img: "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=300&q=80",
    role: "Commercial Ice Maker Spec. • TCH-047",
    status: "Available - Ready for Dispatch",
    statusClass: "pending",
    certs: ["Ice Maker Sensors", "Solenoid Water Valves", "Cold Rooms"],
    fixRate: "92%",
    rating: "4.7 / 5.0",
    mapQuery: "Puchong, Selangor, Malaysia",
    area: "Puchong Jaya",
    eta: "Ready",
    speed: "0 km/h (Standby)",
    vanInventory: ["Water Inlet Solenoids", "Ice Harvest Probes", "Food-Grade Descaler (5L)"]
  },
  "Michelle Lee": {
    img: "https://images.unsplash.com/photo-1567532939604-b6b5b0db2604?auto=format&fit=crop&w=300&q=80",
    role: "Heat Pump Dryer Lead • TCH-038",
    status: "On Site - Job #5026",
    statusClass: "on-site",
    certs: ["Heat Pump Thermodynamics", "Drum Rollers", "Lint Sensors"],
    fixRate: "96%",
    rating: "4.9 / 5.0",
    mapQuery: "Cyberjaya, Selangor, Malaysia",
    area: "Cyberjaya Cyber 9",
    eta: "On Site (10m)",
    speed: "Stationary",
    vanInventory: ["Poly-V Drive Belts", "Drum Support Rollers", "Thermal Overload Cutout"]
  },
  "Zulqarnain Ismail": {
    img: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=300&q=80",
    role: "Gas Hob & Range Cooker Master • TCH-012",
    status: "In Transit - Job #5010",
    statusClass: "dispatched",
    certs: ["Gas Leak Safety", "Thermocouples", "Flame Failure Valves"],
    fixRate: "99%",
    rating: "5.0 / 5.0",
    mapQuery: "Rawang, Selangor, Malaysia",
    area: "Rawang Central",
    eta: "22 mins",
    speed: "55 km/h",
    vanInventory: ["Universal Thermocouples", "Pulse Ignition Modules", "Gas Leak Sniffer Gauge"]
  },
  "Brandon Teoh": {
    img: "https://images.unsplash.com/photo-1522529599102-193c0d76b5b6?auto=format&fit=crop&w=300&q=80",
    role: "Compressor & Brazing Expert • TCH-025",
    status: "Available - On Standby",
    statusClass: "pending",
    certs: ["Oxygen Brazing", "Compressor Swaps", "Vacuum Hold"],
    fixRate: "95%",
    rating: "4.8 / 5.0",
    mapQuery: "Klang, Selangor, Malaysia",
    area: "Klang South",
    eta: "Ready",
    speed: "0 km/h (Standby)",
    vanInventory: ["Silver Solder Rods", "Schrader Service Valves", "Universal PTC Relays"]
  },
  "Ananya Patel": {
    img: "https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?auto=format&fit=crop&w=300&q=80",
    role: "Firmware & Logic Diagnostic • TCH-055",
    status: "Available - Ready for Dispatch",
    statusClass: "pending",
    certs: ["EEPROM Flashing", "Inverter Logic", "Sensor Multiplexing"],
    fixRate: "97%",
    rating: "4.9 / 5.0",
    mapQuery: "Mont Kiara, Kuala Lumpur, Malaysia",
    area: "Solaris Mont Kiara",
    eta: "Ready",
    speed: "0 km/h (Standby)",
    vanInventory: ["Diagnostic Flasher Tool", "Multi-brand Test Harness", "Step-Down Power Module"]
  },
  "Daniel O'Connor": {
    img: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=300&q=80",
    role: "Commercial Kitchen & Exhaust • TCH-060",
    status: "On Site - Job #5020",
    statusClass: "on-site",
    certs: ["Exhaust Hood Motors", "Commercial Steamers", "Fire Dampers"],
    fixRate: "93%",
    rating: "4.8 / 5.0",
    mapQuery: "Kuala Lumpur Central, Malaysia",
    area: "KL Sentral Hub",
    eta: "On Site (50m)",
    speed: "Stationary",
    vanInventory: ["Centrifugal Blower Belts", "High-Temperature Motor Bearings", "Relay Contactors"]
  },
  "Hafizuddin Bakar": {
    img: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=300&q=80",
    role: "Inverter Multi-Split AC Spec. • TCH-018",
    status: "In Transit - Job #5022",
    statusClass: "dispatched",
    certs: ["Multi-Split Piping", "Condensate Drainage", "Flare Joints"],
    fixRate: "96%",
    rating: "4.9 / 5.0",
    mapQuery: "Puchong, Selangor, Malaysia",
    area: "Bandar Kinrara",
    eta: "15 mins",
    speed: "45 km/h",
    vanInventory: ["Electronic Flare Tool", "Silent Mini Condensate Pump", "R410A Safety Adapters"]
  },
  "Rachel Tan": {
    img: "https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=300&q=80",
    role: "Washer Dampening & Tub Spec. • TCH-031",
    status: "On Site - Job #5024",
    statusClass: "on-site",
    certs: ["DirectDrive Stators", "Shock Dampeners", "Tub Gaskets"],
    fixRate: "94%",
    rating: "4.8 / 5.0",
    mapQuery: "Petaling Jaya, Selangor, Malaysia",
    area: "PJ Old Town",
    eta: "On Site (30m)",
    speed: "Stationary",
    vanInventory: ["Heavy Friction Dampers (x4)", "Hall Effect Rotor Sensors", "Door Bellow Rubber"]
  },
  "Raymond Wong": {
    img: "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=300&q=80",
    role: "Pyrolytic Oven & Grill Tech • TCH-044",
    status: "In Transit - Job #5014",
    statusClass: "dispatched",
    certs: ["High-Temp Seals", "Cooling Fans", "Relay Boards"],
    fixRate: "92%",
    rating: "4.7 / 5.0",
    mapQuery: "Kota Damansara, Selangor, Malaysia",
    area: "Sunway Nexis",
    eta: "16 mins",
    speed: "44 km/h",
    vanInventory: ["High-Temp Silicone Gaskets", "Tangential Blower", "Oven Safety Thermostats"]
  },
  "Nurul Huda": {
    img: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=300&q=80",
    role: "Water Heaters & Ultrasonic Sensors • TCH-029",
    status: "Available - Ready for Dispatch",
    statusClass: "pending",
    certs: ["ELCB Safety Breakers", "Copper Heat Exchangers", "Flow Turbines"],
    fixRate: "98%",
    rating: "5.0 / 5.0",
    mapQuery: "Sri Petaling, Kuala Lumpur, Malaysia",
    area: "Sri Petaling Commercial",
    eta: "Ready",
    speed: "0 km/h (Standby)",
    vanInventory: ["10mA RCD Safety Breaker", "Incoloy Heating Elements", "Magnetic Flow Sensor"]
  },
  "Steven Nair": {
    img: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=300&q=80",
    role: "Steamers & Sanitizers • TCH-062",
    status: "Available - On Standby",
    statusClass: "pending",
    certs: ["Steam Boilers", "Pressure Relief Valves", "Scale Mitigation"],
    fixRate: "91%",
    rating: "4.6 / 5.0",
    mapQuery: "Setapak, Kuala Lumpur, Malaysia",
    area: "Setapak Central",
    eta: "Ready",
    speed: "0 km/h (Standby)",
    vanInventory: ["Pressure Safety Valves", "Food-Safe Descaling Packets", "High-Temp Silicone Tubing"]
  }
};

// Open right panel and inject data with live Google Maps tracking & Truck Inventory
function loadTechProfile(techName) {
  const data = techData[techName];
  if(!data) return;

  document.getElementById('panelName').innerText = techName;
  document.getElementById('panelRole').innerText = data.role;
  document.getElementById('panelImg').src = data.img;
  
  const statusEl = document.getElementById('panelStatus');
  statusEl.innerText = data.status;
  statusEl.className = `status-pill ${data.statusClass}`;
  
  document.getElementById('panelFixRate').innerText = data.fixRate;
  document.getElementById('panelRating').innerText = data.rating;

  // Render certs
  const certsContainer = document.getElementById('panelCerts');
  certsContainer.innerHTML = '';
  data.certs.forEach(c => {
    certsContainer.innerHTML += `<span class="cert-tag">${c}</span>`;
  });

  // Render Truck Spare Parts Inventory
  const vanContainer = document.getElementById('panelVanItems');
  if (vanContainer && data.vanInventory) {
    vanContainer.innerHTML = '';
    data.vanInventory.forEach(item => {
      vanContainer.innerHTML += `<span class="van-part-chip"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#2ed573" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg> ${item}</span>`;
    });
  }

  // Update Google Maps Live Tracking iframe & telemetry
  const mapFrame = document.getElementById('techMapFrame');
  if (mapFrame && data.mapQuery) {
    mapFrame.src = `https://maps.google.com/maps?q=${encodeURIComponent(data.mapQuery)}&t=&z=14&ie=UTF8&iwloc=&output=embed`;
  }
  const areaEl = document.getElementById('techLiveArea');
  if (areaEl) areaEl.innerText = data.area || 'Klang Valley';
  const etaEl = document.getElementById('techLiveEta');
  if (etaEl) etaEl.innerText = data.eta || '15 mins';
  const speedEl = document.getElementById('techLiveSpeed');
  if (speedEl) speedEl.innerText = data.speed || '35 km/h';

  document.getElementById('techProfilePanel').classList.add('show');
}

function closeTechProfile() {
  document.getElementById('techProfilePanel').classList.remove('show');
}

function contactTechAlert() {
  const name = document.getElementById('panelName').innerText;
  alert(`Connecting directly to ${name}'s field terminal via secure dispatch VOIP link...`);
}

// Search filter logic
document.getElementById('techSearch').addEventListener('keyup', function () {
  let val = this.value.toLowerCase();
  let rows = document.querySelectorAll('#techTable tbody tr');
  rows.forEach(row => {
    let text = row.innerText.toLowerCase();
    row.style.display = text.includes(val) ? '' : 'none';
  });
});

// Filter Tabs (All, HVAC, PCB, Washers, Refrigeration, Kitchen)
document.querySelectorAll('.filter-tab').forEach(tab => {
  tab.addEventListener('click', function () {
    document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
    this.classList.add('active');

    const filter = this.getAttribute('data-filter');
    const rows = document.querySelectorAll('#techTable tbody tr');
    rows.forEach(row => {
      let text = row.innerText.toLowerCase();
      if (filter === 'all') {
        row.style.display = '';
      } else if (filter === 'hvac') {
        row.style.display = (text.includes('hvac') || text.includes('air conditioner') || text.includes('vrv')) ? '' : 'none';
      } else if (filter === 'pcb') {
        row.style.display = (text.includes('pcb') || text.includes('electronic') || text.includes('firmware') || text.includes('logic')) ? '' : 'none';
      } else if (filter === 'washers') {
        row.style.display = (text.includes('washer') || text.includes('dryer') || text.includes('white goods')) ? '' : 'none';
      } else if (filter === 'refrigeration') {
        row.style.display = (text.includes('refrigeration') || text.includes('fridge') || text.includes('compressor') || text.includes('coolant')) ? '' : 'none';
      } else if (filter === 'kitchen') {
        row.style.display = (text.includes('oven') || text.includes('hob') || text.includes('microwave') || text.includes('dishwasher') || text.includes('cooker')) ? '' : 'none';
      }
    });
  });
});