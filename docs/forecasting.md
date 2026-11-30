# Demand Forecasting & Inventory Optimization (B7)

> **Seasonal Calendar Integration**: Built for Malaysian climate patterns and public holidays.

---

## 1. Seasonal Demand Multipliers
- **Monsoon Season (Nov - Jan)**: Wet weather increases drying delays and washing machine motor burnouts (+25%).
- **Heatwave Season (May - Jul)**: Extreme ambient temperatures cause compressor lockup and capacitor failures in air conditioning (+35%).
- **Festive Preparation (Pre-CNY & Pre-Raya)**: Surge in domestic cooking and refrigeration maintenance (+20%).

---

## 2. Inventory Safety Stock Formulation
Reorder Point ($ROP$) is computed with a 95% service level ($Z = 1.65$):

$$ROP = (D_{weekly} \times L_{weeks}) + Z \times \sigma_D \times \sqrt{L_{weeks}}$$

---

## 3. Pricing Markup Guardrails
- **Max Delta**: Adjustments are capped at $\pm 10$ percentage points per revision cycle.
- **Cost Floor**: Retail price must strictly exceed supplier procurement cost ($Price \ge Cost$).
