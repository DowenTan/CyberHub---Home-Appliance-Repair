var chart = document.getElementById('chart').getContext('2d'),
    gradient = chart.createLinearGradient(0, 0, 0, 450);

// CyberHub Orange Gradient Scheme
gradient.addColorStop(0, 'rgba(255, 115, 0, 0.38)');
gradient.addColorStop(0.4, 'rgba(255, 115, 0, 0.12)');
gradient.addColorStop(1, 'rgba(255, 115, 0, 0)');

// Multi-tier Datasets for Completed Repair Services (Hour, Day, Month, Year)
const cmdDatasets = {
  hour: {
    title: 'Hourly Repairs Completed (Today)',
    labels: ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00'],
    data: [4, 7, 12, 9, 14, 11, 5],
    total: '62 Units',
    ewaste: '1.4 Tonnes',
    pace: '+9.4% vs Daily Target'
  },
  day: {
    title: 'Daily Trajectory (Current Week)',
    labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    data: [28, 34, 41, 38, 47, 52, 32],
    total: '272 Units',
    ewaste: '6.2 Tonnes',
    pace: '+14.1% vs Last Week'
  },
  month: {
    title: 'Monthly Trajectory (This Year - 2026)',
    labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    data: [72, 85, 110, 95, 130, 145, 120, 160, 175, 190, 210, 240],
    total: '1,248 Units',
    ewaste: '28.4 Tonnes',
    pace: '+18.2% YoY'
  },
  year: {
    title: 'Multi-Year Growth & Scaling (2023 - 2026)',
    labels: ['2023', '2024', '2025', '2026 (YTD)'],
    data: [820, 1140, 1480, 1740],
    total: '5,180 Units',
    ewaste: '118.6 Tonnes',
    pace: '+26.5% CAGR'
  }
};

// Appliance Breakdown Datasets for Month vs Year
const applianceBreakdownData = {
  month: {
    title: 'This Month',
    fridges: { pct: '44%', count: 138 },
    washers: { pct: '26%', count: 82 },
    hvac: { pct: '18%', count: 56 },
    others: { pct: '12%', count: 38 }
  },
  year: {
    title: 'Year to Date',
    fridges: { pct: '38%', count: 474 },
    washers: { pct: '30%', count: 374 },
    hvac: { pct: '22%', count: 275 },
    others: { pct: '10%', count: 125 }
  }
};

var options = {
  responsive: true,
  maintainAspectRatio: false,
  animation: {
    easing: 'easeInOutQuad',
    duration: 520
  },
  scales: {
    yAxes: [{
      ticks: {
        fontColor: '#8a97b2'
      },
      gridLines: {
        color: 'rgba(255, 255, 255, 0.05)',
        lineWidth: 1
      }
    }],
    xAxes: [{
      ticks: {
        fontColor: '#8a97b2'
      },
      gridLines: {
        display: false
      }
    }]
  },
  elements: {
    line: {
      tension: 0.4
    }
  },
  legend: {
    display: false
  },
  point: {
    backgroundColor: '#ff7300'
  },
  tooltips: {
    titleFontFamily: 'Poppins',
    backgroundColor: 'rgba(1, 8, 31, 0.85)',
    titleFontColor: '#ff7300',
    bodyFontColor: '#fff',
    borderColor: 'rgba(255, 115, 0, 0.3)',
    borderWidth: 1,
    caretSize: 5,
    cornerRadius: 4,
    xPadding: 10,
    yPadding: 10
  }
};

var chartInstance = new Chart(chart, {
  type: 'line',
  data: {
    labels: cmdDatasets.month.labels,
    datasets: [{
      label: 'Appliances Repaired',
      backgroundColor: gradient,
      pointBackgroundColor: '#ff7300',
      borderWidth: 2,
      borderColor: '#ff7300',
      data: cmdDatasets.month.data
    }]
  },
  options: options
});

// Interactive Time Sort for Completed Repair Services
function switchCmdTimeSort(timeScale) {
  const data = cmdDatasets[timeScale];
  if (!data) return;

  // Update button active state
  document.querySelectorAll('.analytics-header-controls .time-sort-btn').forEach(btn => {
    btn.classList.remove('active');
    if (btn.getAttribute('data-time') === timeScale) {
      btn.classList.add('active');
    }
  });

  // Update Chart
  chartInstance.data.labels = data.labels;
  chartInstance.data.datasets[0].data = data.data;
  chartInstance.update();

  // Update summary & headers
  const scopeEl = document.getElementById('cmdChartScope');
  if (scopeEl) scopeEl.innerText = data.title;

  const totalEl = document.getElementById('cmdTotalRepairs');
  if (totalEl) totalEl.innerText = data.total;

  const topTotalEl = document.getElementById('cmdTopTotalRepairs');
  if (topTotalEl) topTotalEl.innerText = data.total.replace(/\s*units/i, '');

  const ewasteEl = document.getElementById('cmdEwasteDiverted');
  if (ewasteEl) ewasteEl.innerText = data.ewaste;

  const paceEl = document.getElementById('cmdPaceTarget');
  if (paceEl) paceEl.innerText = data.pace;

  // Synchronize Appliance Breakdown
  if (timeScale === 'year') {
    switchApplianceBreakdown('year');
  } else {
    switchApplianceBreakdown('month');
  }
}

// Interactive Appliance Breakdown by Month and Year
function switchApplianceBreakdown(scope) {
  const data = applianceBreakdownData[scope];
  if (!data) return;

  const btnMonth = document.getElementById('btnAppMonth');
  const btnYear = document.getElementById('btnAppYear');
  if (btnMonth && btnYear) {
    btnMonth.classList.toggle('active', scope === 'month');
    btnYear.classList.toggle('active', scope === 'year');
  }

  // Update bar progress segments
  const barFridges = document.getElementById('barFridges');
  if (barFridges) barFridges.style.width = data.fridges.pct;

  const barWashers = document.getElementById('barWashers');
  if (barWashers) barWashers.style.width = data.washers.pct;

  const barHvac = document.getElementById('barHvac');
  if (barHvac) barHvac.style.width = data.hvac.pct;

  const barOthers = document.getElementById('barOthers');
  if (barOthers) barOthers.style.width = data.others.pct;

  // Update text percentages & unit counts
  const pctFridges = document.getElementById('pctFridges');
  if (pctFridges) pctFridges.innerText = `${data.fridges.pct} (${data.fridges.count})`;

  const pctWashers = document.getElementById('pctWashers');
  if (pctWashers) pctWashers.innerText = `${data.washers.pct} (${data.washers.count})`;

  const pctHvac = document.getElementById('pctHvac');
  if (pctHvac) pctHvac.innerText = `${data.hvac.pct} (${data.hvac.count})`;

  const pctOthers = document.getElementById('pctOthers');
  if (pctOthers) pctOthers.innerText = `${data.others.pct} (${data.others.count})`;
}

// Calendar Date Picker Change Handler for Command Center
function onCmdDateFilterChange(selectedDate) {
  if (!selectedDate) return;
  const d = new Date(selectedDate);
  const formattedDate = d.toLocaleDateString('en-MY', { year: 'numeric', month: 'short', day: 'numeric' });

  // Switch to Day view and customize header for selected date
  switchCmdTimeSort('day');

  const scopeEl = document.getElementById('cmdChartScope');
  if (scopeEl) scopeEl.innerText = `Daily Trajectory for ${formattedDate}`;
}


// Mobile responsive drawer handlers
document.querySelector('.open-right-area').addEventListener('click', function () {
  document.querySelector('.app-right').classList.add('show');
});

document.querySelector('.close-right').addEventListener('click', function () {
  document.querySelector('.app-right').classList.remove('show');
});

document.querySelector('.menu-button').addEventListener('click', function () {
  document.querySelector('.app-left').classList.add('show');
});

document.querySelector('.close-menu').addEventListener('click', function () {
  document.querySelector('.app-left').classList.remove('show');
});

// Live Fleet Google Maps focus handler
function focusFleetMap(locationQuery, techName, element) {
  const mapIframe = document.getElementById('cmdGoogleMap');
  if (mapIframe) {
    mapIframe.src = `https://maps.google.com/maps?q=${encodeURIComponent(locationQuery)}&t=&z=14&ie=UTF8&iwloc=&output=embed`;
  }
  document.querySelectorAll('.map-fleet-item').forEach(item => item.classList.remove('selected'));
  if (element) {
    element.classList.add('selected');
  }
}

// Expand/Collapse More items in feeds
function toggleFeedMore(feedId, btn) {
  const container = document.getElementById(feedId);
  if (!container) return;

  container.classList.toggle('expanded');
  btn.classList.toggle('active');

  const isExpanded = container.classList.contains('expanded');
  const span = btn.querySelector('span');
  if (span) {
    if (isExpanded) {
      span.innerText = span.innerText.replace('View More', 'Show Less');
    } else {
      span.innerText = span.innerText.replace('Show Less', 'View More');
    }
  }
}

// Operations Manager Log Out action
function handleLogout() {
  const confirmLogout = confirm("Are you sure you want to log out of CyberHub Dispatch Operations?");
  if (confirmLogout) {
    alert("You have been securely logged out of CyberHub Operations. Session terminated.");
    window.location.href = "index.html";
  }
}