// Initialize Chart.js styling defaults globally for the CyberHub theme
Chart.defaults.global.defaultFontFamily = "'Poppins', sans-serif";
Chart.defaults.global.defaultFontColor = '#b8c4db';

// Multi-tier Datasets for Hour, Day, Month, Year
const analyticsDatasets = {
  hour: {
    title: 'Hourly Real-Time (Today)',
    labels: ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00'],
    revenue: [1850, 2400, 3100, 2900, 3600, 4200, 2100],
    cost: [650, 920, 1150, 980, 1400, 1600, 750],
    faults: [45, 28, 17, 10],
    faultLabels: ['Cooling & HVAC (45%)', 'Washing Machines (28%)', 'Kitchen Appliances (17%)', 'Others (10%)']
  },
  day: {
    title: 'Daily Trajectory (Current Week)',
    labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    revenue: [5400, 6800, 7100, 6500, 8900, 9400, 6100],
    cost: [2100, 2600, 2800, 2400, 3400, 3900, 2300],
    faults: [40, 32, 18, 10],
    faultLabels: ['Cooling & HVAC (40%)', 'Washing Machines (32%)', 'Kitchen Appliances (18%)', 'Others (10%)']
  },
  month: {
    title: 'Monthly Overview (This Month)',
    labels: ['Week 1', 'Week 2', 'Week 3', 'Week 4'],
    revenue: [10200, 11500, 10800, 12710],
    cost: [4100, 4800, 4200, 5100],
    faults: [42, 30, 18, 10],
    faultLabels: ['Cooling & HVAC (42%)', 'Washing Machines (30%)', 'Kitchen Appliances (18%)', 'Others (10%)']
  },
  year: {
    title: 'Multi-Year Growth & Scaling',
    labels: ['2023', '2024', '2025', '2026 (YTD)'],
    revenue: [182000, 245000, 310000, 385000],
    cost: [72000, 94000, 118000, 142000],
    faults: [44, 29, 19, 8],
    faultLabels: ['Cooling & HVAC (44%)', 'Washing Machines (29%)', 'Kitchen Appliances (19%)', 'Others (8%)']
  }
};

// 1. Revenue Line Chart Initialization
var revCanvas = document.getElementById('revenueChart').getContext('2d');

var revGradient = revCanvas.createLinearGradient(0, 0, 0, 300);
revGradient.addColorStop(0, 'rgba(46, 213, 115, 0.35)');
revGradient.addColorStop(1, 'rgba(46, 213, 115, 0)');

var costGradient = revCanvas.createLinearGradient(0, 0, 0, 300);
costGradient.addColorStop(0, 'rgba(255, 115, 0, 0.35)');
costGradient.addColorStop(1, 'rgba(255, 115, 0, 0)');

var revenueChart = new Chart(revCanvas, {
  type: 'line',
  data: {
    labels: analyticsDatasets.month.labels,
    datasets: [
      {
        label: 'Gross Revenue',
        backgroundColor: revGradient,
        borderColor: '#2ed573',
        borderWidth: 2,
        pointBackgroundColor: '#2ed573',
        data: analyticsDatasets.month.revenue
      },
      {
        label: 'Parts Cost',
        backgroundColor: costGradient,
        borderColor: '#ff7300',
        borderWidth: 2,
        pointBackgroundColor: '#ff7300',
        data: analyticsDatasets.month.cost
      }
    ]
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    scales: {
      yAxes: [{
        gridLines: { color: 'rgba(255, 255, 255, 0.06)', lineWidth: 1 },
        ticks: {
          fontColor: '#b8c4db',
          callback: function(value) { return 'RM ' + value.toLocaleString(); }
        }
      }],
      xAxes: [{
        gridLines: { display: false },
        ticks: { fontColor: '#b8c4db' }
      }]
    },
    legend: {
      display: true,
      labels: { fontColor: '#ffffff', usePointStyle: true, boxWidth: 8 }
    },
    tooltips: {
      backgroundColor: 'rgba(1, 8, 31, 0.92)',
      titleFontColor: '#fff',
      bodyFontColor: '#fff',
      borderColor: 'rgba(255, 255, 255, 0.15)',
      borderWidth: 1,
      cornerRadius: 6
    }
  }
});

// 2. Faults Breakdown Doughnut Chart
var faultCanvas = document.getElementById('faultsChart').getContext('2d');

var faultsChart = new Chart(faultCanvas, {
  type: 'doughnut',
  data: {
    labels: ['Cooling & HVAC', 'Washing Machines', 'Kitchen Appliances', 'Others'],
    datasets: [{
      data: analyticsDatasets.month.faults,
      backgroundColor: ['#ff7300', '#2ed573', '#3498db', '#e74c3c'],
      borderWidth: 0,
      hoverBorderWidth: 2,
      hoverBorderColor: '#01081f'
    }]
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    cutoutPercentage: 75,
    legend: { display: false },
    tooltips: {
      backgroundColor: 'rgba(1, 8, 31, 0.95)',
      bodyFontColor: '#fff',
      callbacks: {
        label: function(tooltipItem, data) {
          var dataset = data.datasets[tooltipItem.datasetIndex];
          var val = dataset.data[tooltipItem.index];
          return data.labels[tooltipItem.index] + ': ' + val + '%';
        }
      }
    }
  }
});

// Interactive Time-Sort Switcher (Hour, Day, Month, Year)
function switchTimeSort(timeScale) {
  const data = analyticsDatasets[timeScale];
  if (!data) return;

  // Update active button state
  document.querySelectorAll('.time-sort-btn').forEach(btn => {
    btn.classList.remove('active');
    if (btn.getAttribute('data-time') === timeScale) {
      btn.classList.add('active');
    }
  });

  // Update Line Chart Data
  revenueChart.data.labels = data.labels;
  revenueChart.data.datasets[0].data = data.revenue;
  revenueChart.data.datasets[1].data = data.cost;
  revenueChart.update();

  // Update Doughnut Chart Data
  faultsChart.data.datasets[0].data = data.faults;
  faultsChart.update();

  // Update header text
  const revHeader = document.getElementById('chartTimeScopeRev');
  if (revHeader) revHeader.innerText = data.title;

  const faultsHeader = document.getElementById('chartTimeScopeFaults');
  if (faultsHeader) faultsHeader.innerText = `Distribution (${timeScale.toUpperCase()})`;

  // Update legend labels
  const legCooling = document.getElementById('legCooling');
  const legWashers = document.getElementById('legWashers');
  const legKitchen = document.getElementById('legKitchen');
  const legOthers = document.getElementById('legOthers');

  if (legCooling) legCooling.innerText = data.faultLabels[0];
  if (legWashers) legWashers.innerText = data.faultLabels[1];
  if (legKitchen) legKitchen.innerText = data.faultLabels[2];
  if (legOthers) legOthers.innerText = data.faultLabels[3];
}

// Calendar Date Picker Change Handler
function onDateFilterChange(selectedDate) {
  if (!selectedDate) return;
  const d = new Date(selectedDate);
  const formattedDate = d.toLocaleDateString('en-MY', { year: 'numeric', month: 'short', day: 'numeric' });

  // When date is selected, view day breakdown customized for that date
  switchTimeSort('day');

  const revHeader = document.getElementById('chartTimeScopeRev');
  if (revHeader) revHeader.innerText = `Daily Trajectory for ${formattedDate}`;
}

// Dropdown filter change handler
const analyticsDropdown = document.querySelector('.analytics-dropdown');
if (analyticsDropdown) {
  analyticsDropdown.addEventListener('change', function() {
    const val = this.value;
    if (val === '7d') switchTimeSort('day');
    else if (val === '30d') switchTimeSort('month');
    else if (val === '90d') switchTimeSort('month');
    else if (val === 'ytd') switchTimeSort('year');
  });
}

// Mobile responsive drawer handlers
const openRightBtn = document.querySelector('.open-right-area');
if (openRightBtn) {
  openRightBtn.addEventListener('click', function () {
    document.querySelector('.app-right').classList.add('show');
  });
}

const closeRightBtn = document.querySelector('.close-right');
if (closeRightBtn) {
  closeRightBtn.addEventListener('click', function () {
    document.querySelector('.app-right').classList.remove('show');
  });
}

const menuBtn = document.querySelector('.menu-button');
if(menuBtn) {
  menuBtn.addEventListener('click', function () {
    document.querySelector('.app-left').classList.add('show');
  });
}

const closeMenuBtn = document.querySelector('.close-menu');
if (closeMenuBtn) {
  closeMenuBtn.addEventListener('click', function () {
    document.querySelector('.app-left').classList.remove('show');
  });
}