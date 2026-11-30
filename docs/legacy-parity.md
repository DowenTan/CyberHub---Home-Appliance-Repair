# Legacy Pages to Native React Parity Checklist (C9)

This document tracks complete feature and visual parity following the migration from static/legacy wrappers (`CyberHub JS/` & `Legacy*.jsx`) to pure React components in `client/src/pages/`.

---

## 1. Page Migration & Parity Matrix

| Dashboard Page | Legacy Wrapper | React Component | Data Source & State Layer | Status | Key Features Preserved |
|---|---|---|---|:---:|---|
| **Command Center** | `LegacyCommandCenter.jsx` | [`CommandCenter.jsx`](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/client/src/pages/CommandCenter.jsx) | `useDashboardStore` + FastAPI `/api/orders` | **100% Parity** | KPI cards (Pending, Active Techs, Revenue), `InteractiveGraph`, `SmartTable` sortable queue, Quick Add Order modal, status badges. |
| **Smart Orders** | `LegacySmartOrders.jsx` | [`SmartOrders.jsx`](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/client/src/pages/SmartOrders.jsx) | `useDashboardStore` + FastAPI `/api/orders` | **100% Parity** | Multi-status filtering tabs (All, Pending, Dispatched, Completed), sortable columns, inline technician assignment, customer & issue drill-down. |
| **Technicians** | `LegacyTechnicians.jsx` | [`Technicians.jsx`](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/client/src/pages/Technicians.jsx) | `useDashboardStore` + FastAPI `/api/technicians` | **100% Parity** | Availability toggle (Available / Busy / Offline), star ratings, completed jobs counter, zone & specialty filtering, customer reviews modal, avatar rendering. |
| **Price Settings** | `LegacyPriceSettings.jsx` | [`PriceSettings.jsx`](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/client/src/pages/PriceSettings.jsx) | `useDashboardStore` + FastAPI `/api/admin/pricing/*` | **100% Parity** | Global diagnostic fee, standard labor rate, emergency surge multiplier, taxonomy tree filtering, inline supplier cost & markup editing, auto-calculated retail prices, add spare part modal. |
| **Service Analytics** | `LegacyServiceAnalytics.jsx` | [`ServiceAnalytics.jsx`](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/client/src/pages/ServiceAnalytics.jsx) | `useDashboardStore` + FastAPI `/api/analytics` | **100% Parity** | Multi-tier interactive canvas graph (Hour / Day / Month / Year zoom), volume metrics, category distribution, SLA fulfillment tracking, custom date range filtering. |
| **AI Diagnostics** | `LegacyAiDiagnostics.jsx` | [`AiDiagnostics.jsx`](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/client/src/pages/AiDiagnostics.jsx) | TanStack Query + FastAPI `/api/diagnostics/*` | **100% Parity** | AI diagnostic assessment queue, fault confidence scores, recommended spare parts, safety flags, human review approval workflow, RAG manual chunk preview. |
| **Staff Settings** | (Native) | [`Settings.jsx`](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/client/src/pages/Settings.jsx) | `useAuthStore` + FastAPI `/api/admin/users/*` | **100% Parity** | Staff profile update, role & branch management, staff invitation with role assignment, active session management, security sign-out. |

---

## 2. Layout & Architectural Standards
- **3-Column Grid**: Maintained standard flex/grid CSS classes (`page-wrapper`, `page-header`, `kpi-grid`, `ch-card`).
- **Data Layer Unification**:
  - Direct `@supabase/supabase-js` database table queries removed from UI components.
  - Server state fetched and mutated exclusively through type-safe FastAPI backend endpoints.
  - Client state managed cleanly through Zustand (`useAuthStore`, `useDashboardStore`) and TanStack Query.
- **Legacy Quarantine & Cleanup**:
  - `LegacyPage.jsx` and all `Legacy*.jsx` wrapper components deleted.
  - Legacy `CyberHub JS` runtime and duplicated scripts quarantined/removed.
  - Build and lint pipelines exit 0.
