// Calculate final price automatically when cost or markup changes
document.querySelectorAll('#partsTable tbody tr').forEach(row => {
  const costInput = row.querySelector('.cost-input');
  const markupInput = row.querySelector('.markup-input');
  const finalPriceDisplay = row.querySelector('.final-price');

  function calculateFinalPrice() {
    const cost = parseFloat(costInput.value) || 0;
    const markupPercentage = parseFloat(markupInput.value) || 0;
    
    // Final Price = Cost + (Cost * (Markup / 100))
    const finalPrice = cost + (cost * (markupPercentage / 100));
    
    finalPriceDisplay.innerText = finalPrice.toFixed(2);
  }

  // Attach event listeners for real-time calculation
  costInput.addEventListener('input', calculateFinalPrice);
  markupInput.addEventListener('input', calculateFinalPrice);
});

// Mock Save Function
function saveGlobalPrices() {
  const btn = document.querySelector('.main-header-line .btn-dispatch');
  const originalText = btn.innerText;
  
  btn.innerText = "Saving...";
  btn.style.opacity = "0.7";
  
  // Simulate network request
  setTimeout(() => {
    btn.innerText = "Saved Successfully!";
    btn.style.backgroundColor = "#2ed573"; 
    
    setTimeout(() => {
      btn.innerText = originalText;
      btn.style.backgroundColor = "var(--app-logo)";
      btn.style.opacity = "1";
    }, 2000);
  }, 800);
}

// Table Search Logic
document.getElementById('partSearch').addEventListener('keyup', function () {
  let val = this.value.toLowerCase();
  let rows = document.querySelectorAll('#partsTable tbody tr');
  
  rows.forEach(row => {
    let text = row.innerText.toLowerCase();
    row.style.display = text.includes(val) ? '' : 'none';
  });
});

// Category & Subcategory Tab Filters (Connected with DB rows)
const priceFilterSystem = document.querySelector('.ch-category-filter-system');
if (priceFilterSystem) {
  let activeMain = 'all';
  let activeSub = 'all';

  const filterRows = () => {
    const rows = document.querySelectorAll('#partsTable tbody tr');
    rows.forEach(row => {
      const text = row.innerText.toLowerCase();
      let match = true;

      if (activeSub && activeSub !== 'all') {
        if (activeSub === 'refrigeration') match = /refrig|freezer|side-by-side|wine cooler|defrost|chiller|ice|fridge/i.test(text);
        else if (activeSub === 'laundry') match = /wash|dryer|washer-dryer|laundry|drain pump|drum/i.test(text);
        else if (activeSub === 'cooking') match = /oven|stove|cooktop|range|microwave|hob|induction/i.test(text);
        else if (activeSub === 'dishwashers') match = /dish|dishwasher|cooker hood|exhaust|ventilation|hood/i.test(text);
        else if (activeSub === 'hvac') match = /heating|cooling|air conditioning|air-conditioner|ac|hvac|r410a|refrigerant|louver|heater|thermistor/i.test(text);
        else if (activeSub === 'food-prep') match = /kitchen|food prep|toaster|blender|mixer|rice cooker|coffee|food processor|kettle|purifier/i.test(text);
        else if (activeSub === 'climate-aids') match = /fan|pedestal fan|air purifier|humidifier|hepa/i.test(text);
        else if (activeSub === 'cleaning') match = /iron|vacuum|cleaner|garment|sewing|steamer/i.test(text);
        else if (activeSub === 'televisions') match = /tv|television|home theater|smart tv|backlight|oled/i.test(text);
        else if (activeSub === 'audio') match = /audio|soundbar|receiver|dvd|blu-ray|player|speaker/i.test(text);
      } else if (activeMain === 'major') {
        match = /refrig|freezer|wash|dryer|oven|cooktop|microwave|dish|hood|heating|cooling|hvac|heater|ac/i.test(text);
      } else if (activeMain === 'small') {
        match = /toaster|blender|mixer|rice cooker|coffee|kettle|fan|purifier|humidifier|iron|vacuum|sewing/i.test(text);
      } else if (activeMain === 'electronics') {
        match = /tv|television|home theater|audio|soundbar|receiver|dvd|blu-ray/i.test(text);
      }

      row.style.display = match ? '' : 'none';
    });
  };

  priceFilterSystem.querySelectorAll('.main-category-bar .filter-tab').forEach(tab => {
    tab.addEventListener('click', function () {
      priceFilterSystem.querySelectorAll('.main-category-bar .filter-tab').forEach(t => t.classList.remove('active'));
      this.classList.add('active');
      activeMain = this.getAttribute('data-main-cat') || 'all';
      activeSub = 'all';

      // Toggle visible subcategories
      priceFilterSystem.querySelectorAll('.sub-category-bar .tag-chip').forEach(chip => {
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

      filterRows();
    });
  });

  priceFilterSystem.querySelectorAll('.sub-category-bar .tag-chip').forEach(chip => {
    chip.addEventListener('click', function () {
      priceFilterSystem.querySelectorAll('.sub-category-bar .tag-chip').forEach(c => c.classList.remove('active'));
      this.classList.add('active');
      activeSub = this.getAttribute('data-sub-cat') || 'all';
      filterRows();
    });
  });
}

// Mobile responsive drawer handlers
document.querySelector('.open-right-area').addEventListener('click', function () {
  document.querySelector('.app-right').classList.add('show');
});

document.querySelector('.close-right').addEventListener('click', function () {
  document.querySelector('.app-right').classList.remove('show');
});

const menuBtn = document.querySelector('.menu-button');
if(menuBtn) {
  menuBtn.addEventListener('click', function () {
    document.querySelector('.app-left').classList.add('show');
  });
}

document.querySelector('.close-menu').addEventListener('click', function () {
  document.querySelector('.app-left').classList.remove('show');
});