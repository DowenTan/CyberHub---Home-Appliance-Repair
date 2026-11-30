import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AdminCopilot from './components/AdminCopilot.jsx';
import { useDashboardStore } from './store/useDashboardStore.js';

// Restored 3-column CyberHub layout with full enhancements on all pages
const CommandCenter = lazy(() => import('./pages/LegacyCommandCenter.jsx'));
const SmartOrders = lazy(() => import('./pages/LegacySmartOrders.jsx'));
const Technicians = lazy(() => import('./pages/LegacyTechnicians.jsx'));
const AiDiagnostics = lazy(() => import('./pages/LegacyAiDiagnostics.jsx'));
const ServiceAnalytics = lazy(() => import('./pages/LegacyServiceAnalytics.jsx'));
const PriceSettings = lazy(() => import('./pages/LegacyPriceSettings.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));

export default function DashboardApp() {
  const fetchSupabaseData = useDashboardStore((state) => state.fetchSupabaseData);

  useEffect(() => {
    if (typeof fetchSupabaseData === 'function') {
      fetchSupabaseData().catch((err) => console.warn('Supabase fetch notice:', err));
    }
  }, [fetchSupabaseData]);

  return (
    <BrowserRouter>
      <Suspense fallback={<div style={{ width: '100vw', height: '100vh', background: '#01081f' }} />}>
        <Routes>
          <Route path="/" element={<CommandCenter />} />
          <Route path="/smart-orders" element={<SmartOrders />} />
          <Route path="/technicians" element={<Technicians />} />
          <Route path="/ai-diagnostics" element={<AiDiagnostics />} />
          <Route path="/service-analytics" element={<ServiceAnalytics />} />
          <Route path="/price-settings" element={<PriceSettings />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <AdminCopilot />
    </BrowserRouter>
  );
}
