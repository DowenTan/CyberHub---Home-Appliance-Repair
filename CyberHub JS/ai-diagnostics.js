// Mock AI Diagnostic Data with high-res appliance and refrigerator imagery
const aiData = {
  "REQ-8021": {
    img: "https://images.unsplash.com/photo-1584622650111-993a426fbf0a?auto=format&fit=crop&w=800&q=80",
    bboxTop: "55%", bboxLeft: "32%", bboxWidth: "36%", bboxHeight: "30%",
    bboxLabel: "Door Seal Tear (94%)",
    userText: '"Water leaking from the bottom door during spin cycle."',
    faultTitle: "Door Gasket Seal Failure",
    partCost: "RM 70.00",
    laborCost: "RM 50.00",
    totalCost: "RM 120.00"
  },
  "REQ-8020": {
    img: "https://images.unsplash.com/photo-1584992236310-6edddc08acff?auto=format&fit=crop&w=800&q=80",
    bboxTop: "24%", bboxLeft: "28%", bboxWidth: "44%", bboxHeight: "36%",
    bboxLabel: "Fan Motor Frost Choke (72%)",
    userText: '"Loud rattling from rear compartment, upper cooling warm."',
    faultTitle: "Evaporator Fan Motor & Ice Choke",
    partCost: "RM 135.00",
    laborCost: "RM 50.00",
    totalCost: "RM 185.00"
  },
  "REQ-8019": {
    img: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?auto=format&fit=crop&w=800&q=80",
    bboxTop: "15%", bboxLeft: "65%", bboxWidth: "22%", bboxHeight: "25%",
    bboxLabel: "PCB Inverter Gate Error (89%)",
    userText: '"Blinking timer light, completely stops blowing cold air."',
    faultTitle: "PCB / Thermistor Failure",
    partCost: "RM 150.00",
    laborCost: "RM 90.00",
    totalCost: "RM 240.00"
  },
  "REQ-8018": {
    img: "https://images.unsplash.com/photo-1571175443880-49e1d25b2bc5?auto=format&fit=crop&w=800&q=80",
    bboxTop: "40%", bboxLeft: "35%", bboxWidth: "35%", bboxHeight: "32%",
    bboxLabel: "Defrost Sensor Open (91%)",
    userText: '"Excessive frost buildup on back wall, food defrosting."',
    faultTitle: "Defrost Thermostat & Bi-Metal Sensor",
    partCost: "RM 105.00",
    laborCost: "RM 60.00",
    totalCost: "RM 165.00"
  },
  "REQ-8017": {
    img: "https://images.unsplash.com/photo-1585659722983-3a675dabf23d?auto=format&fit=crop&w=800&q=80",
    bboxTop: "50%", bboxLeft: "25%", bboxWidth: "45%", bboxHeight: "35%",
    bboxLabel: "Heating Resistance Dead (88%)",
    userText: '"E09 Heating Error: Dishes remain cold and wet after cycle."',
    faultTitle: "Heating Element & Flow Sensor",
    partCost: "RM 135.00",
    laborCost: "RM 60.00",
    totalCost: "RM 195.00"
  },
  "REQ-8016": {
    img: "https://images.unsplash.com/photo-1574269909862-7e1d70bb8078?auto=format&fit=crop&w=800&q=80",
    bboxTop: "35%", bboxLeft: "45%", bboxWidth: "30%", bboxHeight: "30%",
    bboxLabel: "Magnetron Arcing (68%)",
    userText: '"Sparking and buzzing near the wave guide cover."',
    faultTitle: "Mica Sheet & Magnetron Diode",
    partCost: "RM 90.00",
    laborCost: "RM 50.00",
    totalCost: "RM 140.00"
  },
  "REQ-8015": {
    img: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?auto=format&fit=crop&w=800&q=80",
    bboxTop: "30%", bboxLeft: "20%", bboxWidth: "40%", bboxHeight: "35%",
    bboxLabel: "Valve Leak Detected (95%)",
    userText: '"Icing on external brass valves, indoor unit hiss."',
    faultTitle: "Expansion Valve Leak & Gas Top-Up",
    partCost: "RM 140.00",
    laborCost: "RM 80.00",
    totalCost: "RM 220.00"
  },
  "REQ-8014": {
    img: "https://images.unsplash.com/photo-1626806787461-102c1bfaaea1?auto=format&fit=crop&w=800&q=80",
    bboxTop: "45%", bboxLeft: "30%", bboxWidth: "40%", bboxHeight: "35%",
    bboxLabel: "Spline Slippage (85%)",
    userText: '"Agitator turns weakly when clothes loaded."',
    faultTitle: "Pulsator Spline Stripped",
    partCost: "RM 80.00",
    laborCost: "RM 50.00",
    totalCost: "RM 130.00"
  },
  "REQ-8013": {
    img: "https://images.unsplash.com/photo-1571175443880-49e1d25b2bc5?auto=format&fit=crop&w=800&q=80",
    bboxTop: "40%", bboxLeft: "25%", bboxWidth: "45%", bboxHeight: "35%",
    bboxLabel: "Compressor Piston Fault (96%)",
    userText: '"Lower freezer freezing solid, but upper fresh compartment at room temperature. Compressor buzzing intermittently."',
    faultTitle: "Linear Inverter Compressor Valve Breakdown",
    partCost: "RM 260.00",
    laborCost: "RM 120.00",
    totalCost: "RM 380.00"
  },
  "REQ-8012": {
    img: "https://images.unsplash.com/photo-1626806787461-102c1bfaaea1?auto=format&fit=crop&w=800&q=80",
    bboxTop: "58%", bboxLeft: "35%", bboxWidth: "30%", bboxHeight: "28%",
    bboxLabel: "Brush Wear Limit (92%)",
    userText: '"Drum will not rotate during wash cycle, making faint clicking sound from motor housing."',
    faultTitle: "Motor Carbon Brushes Worn to Lead",
    partCost: "RM 55.00",
    laborCost: "RM 60.00",
    totalCost: "RM 115.00"
  },
  "REQ-8011": {
    img: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?auto=format&fit=crop&w=800&q=80",
    bboxTop: "20%", bboxLeft: "50%", bboxWidth: "35%", bboxHeight: "30%",
    bboxLabel: "IPM Gate Open (87%)",
    userText: '"Error code H11 blinking, indoor fan running but outdoor condenser shuts off after 3 minutes."',
    faultTitle: "Outdoor IPM Inverter Power Module Failure",
    partCost: "RM 175.00",
    laborCost: "RM 90.00",
    totalCost: "RM 265.00"
  },
  "REQ-8010": {
    img: "https://images.unsplash.com/photo-1556911220-e15b29be8c8f?auto=format&fit=crop&w=800&q=80",
    bboxTop: "62%", bboxLeft: "20%", bboxWidth: "60%", bboxHeight: "25%",
    bboxLabel: "Heating Sheath Puncture (94%)",
    userText: '"Bake function trips household ELCB fuse whenever target temperature reaches 180°C."',
    faultTitle: "Lower Bake Element Insulation Ground Leak",
    partCost: "RM 115.00",
    laborCost: "RM 60.00",
    totalCost: "RM 175.00"
  },
  "REQ-8009": {
    img: "https://images.unsplash.com/photo-1582735689369-4fe89db7114c?auto=format&fit=crop&w=800&q=80",
    bboxTop: "48%", bboxLeft: "30%", bboxWidth: "40%", bboxHeight: "32%",
    bboxLabel: "Thermal Cutoff Triggered (90%)",
    userText: '"E50 motor error, clothes hot to the touch but completely saturated with moisture."',
    faultTitle: "Lint Condenser Choke & NTC Sensor Trip",
    partCost: "RM 80.00",
    laborCost: "RM 70.00",
    totalCost: "RM 150.00"
  },
  "REQ-8008": {
    img: "https://images.unsplash.com/photo-1584992236310-6edddc08acff?auto=format&fit=crop&w=800&q=80",
    bboxTop: "65%", bboxLeft: "38%", bboxWidth: "24%", bboxHeight: "26%",
    bboxLabel: "Drain Choke Detected (93%)",
    userText: '"Water pooling under bottom vegetable crisper drawers every 48 hours."',
    faultTitle: "Defrost Drain Tube Iced Blockage & Duckbill Valve",
    partCost: "RM 40.00",
    laborCost: "RM 70.00",
    totalCost: "RM 110.00"
  },
  "REQ-8007": {
    img: "https://images.unsplash.com/photo-1556909114-f6e7ad7d3136?auto=format&fit=crop&w=800&q=80",
    bboxTop: "42%", bboxLeft: "32%", bboxWidth: "36%", bboxHeight: "28%",
    bboxLabel: "Millivolt Drop (74%)",
    userText: '"Left wok burner ignites but flame extinguishes as soon as knob is released."',
    faultTitle: "Thermocouple Flame Sensor Carbon Soot Coating",
    partCost: "RM 35.00",
    laborCost: "RM 50.00",
    totalCost: "RM 85.00"
  },
  "REQ-8006": {
    img: "https://images.unsplash.com/photo-1585659722983-3a675dabf23d?auto=format&fit=crop&w=800&q=80",
    bboxTop: "22%", bboxLeft: "45%", bboxWidth: "35%", bboxHeight: "32%",
    bboxLabel: "Relay Pin Resistance High (95%)",
    userText: '"F24 error code displayed, wash cycle stops after 2 minutes of pre-rinse."',
    faultTitle: "Heater Relay Contact Weld on Main PCB",
    partCost: "RM 130.00",
    laborCost: "RM 80.00",
    totalCost: "RM 210.00"
  }
};

// Open right panel and inject AI analysis data
function loadAiProfile(reqId) {
  const data = aiData[reqId];
  if(!data) return;

  document.getElementById('panelReqId').innerText = "#" + reqId;
  document.getElementById('panelImage').src = data.img;
  
  // Set bounding box coordinates
  const bbox = document.getElementById('panelBoundingBox');
  if (bbox) {
    bbox.style.top = data.bboxTop;
    bbox.style.left = data.bboxLeft;
    bbox.style.width = data.bboxWidth;
    bbox.style.height = data.bboxHeight;
  }
  const labelEl = document.getElementById('panelBboxLabel');
  if (labelEl) labelEl.innerText = data.bboxLabel;

  document.getElementById('panelUserText').innerText = data.userText;
  document.getElementById('panelFaultTitle').innerText = data.faultTitle;
  document.getElementById('panelPartCost').innerText = data.partCost;
  document.getElementById('panelLaborCost').innerText = data.laborCost;
  document.getElementById('panelTotalCost').innerText = data.totalCost;

  document.getElementById('aiProfilePanel').classList.add('show');
}

function closeAiProfile() {
  document.getElementById('aiProfilePanel').classList.remove('show');
}

// Search Filter Logic
document.getElementById('aiSearch').addEventListener('keyup', function () {
  let val = this.value.toLowerCase();
  let rows = document.querySelectorAll('#aiTable tbody tr');
  rows.forEach(row => {
    let text = row.innerText.toLowerCase();
    row.style.display = text.includes(val) ? '' : 'none';
  });
});

// Tab Filters
document.querySelectorAll('.filter-tab').forEach(tab => {
  tab.addEventListener('click', function () {
    document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
    this.classList.add('active');

    const filter = this.getAttribute('data-filter');
    const rows = document.querySelectorAll('#aiTable tbody tr');
    rows.forEach(row => {
      if (filter === 'all') {
        row.style.display = '';
      } else if (filter === 'review') {
        row.style.display = row.innerText.toLowerCase().includes('review') ? '' : 'none';
      } else if (filter === 'training') {
        row.style.display = row.innerText.toLowerCase().includes('training') ? '' : 'none';
      }
    });
  });
});