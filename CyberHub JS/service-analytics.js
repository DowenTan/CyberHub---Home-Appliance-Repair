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
      mode: 'nearest',
      intersect: false,
      backgroundColor: 'rgba(1, 8, 31, 0.95)',
      titleFontColor: '#ff7300',
      bodyFontColor: '#fff',
      borderColor: 'rgba(255, 255, 255, 0.2)',
      borderWidth: 1,
      cornerRadius: 6,
      callbacks: {
        title: function(tooltipItems, data) {
          if (!tooltipItems || !tooltipItems.length) return '';
          var item = tooltipItems[0];
          var ds = data.datasets[item.datasetIndex];
          var isRev = (ds.label || '').toLowerCase().includes('revenue');
          var typePrefix = isRev ? 'Type: Gross Revenue' : 'Type: Parts Cost';
          var dateLabel = item.xLabel || '';
          return typePrefix + '\nDate: ' + dateLabel;
        },
        label: function(tooltipItem, data) {
          var ds = data.datasets[tooltipItem.datasetIndex];
          var label = ds.label || '';
          return ' ' + label + ': RM ' + Number(tooltipItem.yLabel).toLocaleString();
        }
      }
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
      backgroundColor: 'rgba(1, 8, 31, 0.96)',
      titleFontColor: '#ff7300',
      bodyFontColor: '#fff',
      borderColor: 'rgba(255, 115, 0, 0.35)',
      borderWidth: 1,
      cornerRadius: 6,
      callbacks: {
        title: function(tooltipItems, data) {
          if (!tooltipItems || !tooltipItems.length) return '';
          var item = tooltipItems[0];
          return data.labels[item.index] || 'Category';
        },
        label: function(tooltipItem, data) {
          var dataset = data.datasets[tooltipItem.datasetIndex];
          var pct = dataset.data[tooltipItem.index];
          var label = data.labels[tooltipItem.index] || '';
          var totalCases = 358;
          var count = Math.round((pct / 100) * totalCases);
          return [
            'Category: ' + label,
            'Percentage: ' + pct + '%',
            'Requests: ' + count + ' repairs'
          ];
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

// Category & Subcategory Tab Filters for Regional Performance Table
const analyticsFilterSystem = document.querySelector('.ch-category-filter-system');
if (analyticsFilterSystem) {
  let activeMain = 'all';
  let activeSub = 'all';

  const filterAnalyticsRows = () => {
    const rows = document.querySelectorAll('.orders-table tbody tr');
    rows.forEach(row => {
      const text = row.innerText.toLowerCase();
      let match = true;

      if (activeSub && activeSub !== 'all') {
        if (activeSub === 'refrigeration') match = /refrig|freezer|side-by-side|cooler|defrost|chiller|ice/i.test(text);
        else if (activeSub === 'laundry') match = /wash|dryer|washer-dryer|laundry|pump/i.test(text);
        else if (activeSub === 'cooking') match = /oven|stove|cooktop|range|microwave|hob|induction/i.test(text);
        else if (activeSub === 'dishwashers') match = /dish|dishwasher|cooker hood|exhaust|ventilation|hood/i.test(text);
        else if (activeSub === 'hvac') match = /cooling|air conditioning|ac|hvac|vrv|heater|water heater/i.test(text);
        else if (activeSub === 'food-prep') match = /kitchen|food prep|blender|toaster|mixer|coffee/i.test(text);
        else if (activeSub === 'climate-aids') match = /fan|purifier|hepa|humidifier/i.test(text);
        else if (activeSub === 'cleaning') match = /vacuum|cleaner|garment|iron|sewing/i.test(text);
        else if (activeSub === 'televisions') match = /tv|television|4k|oled|screen/i.test(text);
        else if (activeSub === 'audio') match = /home theater|audio|soundbar|receiver|speaker/i.test(text);
      } else if (activeMain === 'major') {
        match = /refrig|freezer|cooler|wash|dryer|oven|cooktop|dish|hood|cooling|ac|hvac|vrv|heater/i.test(text);
      } else if (activeMain === 'small') {
        match = /kitchen|blender|toaster|fan|purifier|hepa|vacuum|cleaner/i.test(text);
      } else if (activeMain === 'electronics') {
        match = /tv|television|home theater|audio|receiver/i.test(text);
      }-

      row.style.display = match ? '' : 'none';
    });
  };

  analyticsFilterSystem.querySelectorAll('.main-category-bar .filter-tab').forEach(tab => {
    tab.addEventListener('click', function () {
      analyticsFilterSystem.querySelectorAll('.main-category-bar .filter-tab').forEach(t => t.classList.remove('active'));
      this.classList.add('active');
      activeMain = this.getAttribute('data-main-cat') || 'all';
      activeSub = 'all';

      // Toggle visible subcategories
      analyticsFilterSystem.querySelectorAll('.sub-category-bar .tag-chip').forEach(chip => {
        const parent = chip.getAttribute('data-parent-cat');
        const sub = chip.getAttribute('data-sub-cat');
        if (sub === 'all') {
          chip.classList.add('active');
          chip.style.display = '';
        } else {
          chip.classList.remove('active');
          chip.style.display = (activeMain === 'all' || parent === activeMain) ? '' : 'none';
        }
      });

      filterAnalyticsRows();
    });
  });

  analyticsFilterSystem.querySelectorAll('.sub-category-bar .tag-chip').forEach(chip => {
    chip.addEventListener('click', function () {
      analyticsFilterSystem.querySelectorAll('.sub-category-bar .tag-chip').forEach(c => c.classList.remove('active'));
      this.classList.add('active');
      activeSub = this.getAttribute('data-sub-cat') || 'all';
      filterAnalyticsRows();
    });
  });
}


