import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { supabase } from '../lib/supabaseClient';
import { apiFetch } from '../lib/api';

const executeBackendCrud = async (action, table, filter_col, filter_val, data) => {
  try {
    const res = await apiFetch('/api/admin/copilot/execute-crud', {
      method: 'POST',
      body: JSON.stringify({ action, table, filter_col, filter_val, data }),
    });
    return res;
  } catch (err) {
    console.debug('Backend CRUD fallback notice:', err);
    return null;
  }
};

export const useDashboardStore = create(
  persist(
    (set, get) => ({
      userProfile: {
        username: 'Tan Kia Yu',
        role: 'Lead Dispatch Supervisor',
        email: 'tan.kiayu@cyberhub.my',
        avatarUrl:
          'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQkfWqPyP7NACihrv0Co-eBcCSwXtcfzBBbrijdzccchojCUZ7t_M_oJrA&s=10',
        avatarFrame: 'neon-orange',
        password: 'admin123',
      },

      globalPricing: {
        diagnosticFee: 50.0,
        laborRate: 65.0,
        emergencyMultiplier: 1.5,
      },

      spareParts: [
        { sku: 'PRT-001', time: '2026-05-01 09:00', name: 'R410A Refrigerant Gas (1kg)', category: 'Heating and Cooling', cost: 35.0, markup: 40, active: true },
        { sku: 'PRT-045', time: '2026-05-02 11:30', name: 'LG DirectDrive Drain Pump OEM', category: 'Laundry Equipment', cost: 65.0, markup: 45, active: true },
        { sku: 'PRT-092', time: '2026-05-03 14:15', name: 'Panasonic AC Thermistor Sensor', category: 'Heating and Cooling', cost: 18.0, markup: 100, active: true },
        { sku: 'PRT-108', time: '2026-05-04 16:40', name: 'Samsung Inverter Compressor Relay', category: 'Refrigeration & Freezing', cost: 42.0, markup: 50, active: true },
        { sku: 'PRT-115', time: '2026-05-05 10:20', name: 'Daikin Stepper Louver Motor', category: 'Heating and Cooling', cost: 28.0, markup: 60, active: true },
      ],

      orders: [
        { id: 'ORD-882', time: '2026-05-10 09:15', customer: 'Sarah Lee', appliance: 'LG Washing Machine', issue: 'Water not draining (Error OE)', location: 'Ampang Jaya', urgency: 'URGENT', dateCategory: 'Today', aiEstimate: 145.0, status: 'PENDING', assignedTech: 'Unassigned' },
        { id: 'ORD-883', time: '2026-05-10 10:30', customer: 'Ahmad Faiz', appliance: 'Panasonic AC (1.5HP)', issue: 'Not cooling, blinking timer light', location: 'Cheras', urgency: 'CRITICAL', dateCategory: 'Today', aiEstimate: 220.0, status: 'DISPATCHED', assignedTech: 'T-104 (hafiz)' },
        { id: 'ORD-884', time: '2026-05-09 11:45', customer: 'Jason Chong', appliance: 'Samsung Refrigerator', issue: 'Freezer icing up, warm fridge', location: 'Setapak', urgency: 'NORMAL', dateCategory: 'Yesterday', aiEstimate: 180.0, status: 'COMPLETED', assignedTech: 'T-092 (kenneth)' },
        { id: 'ORD-885', time: '2026-05-08 13:20', customer: 'Nurul Izzah', appliance: 'Daikin Inverter AC', issue: 'Water leaking from indoor blower', location: 'Bukit Bintang', urgency: 'NORMAL', dateCategory: 'This Week', aiEstimate: 130.0, status: 'PENDING', assignedTech: 'Unassigned' },
        { id: 'ORD-886', time: '2026-05-05 15:05', customer: 'Kelvin Tan', appliance: 'Hitachi Side-by-Side Fridge', issue: 'Compressor humming loudly', location: 'Petaling Jaya', urgency: 'LOW', dateCategory: 'Earlier', aiEstimate: 260.0, status: 'PENDING', assignedTech: 'Unassigned' },
      ],

      technicians: [
        {
          code: 'T-001',
          time: '2026-05-10 08:00',
          name: 'Satou Kenji',
          specialty: 'Heating and Cooling (HVAC)',
          certs: 'EPA Section 608 Universal, R-410A / R-32 Safety Cert, Panasonic Pro Master',
          zone: 'Kuala Lumpur (Cheras / Ampang / Bukit Bintang)',
          rating: 4.9,
          completedJobs: 142,
          status: 'AVAILABLE',
          avatar: '/logo1.png',
          phoneNumber: '+60 12-345 6789',
          customerComment: 'Satou was prompt, professional, and diagnosed our inverter compressor error code within 20 minutes. Air conditioning blows ice cold!',
          customerCommentAuthor: "Dato' Michelle Tan (Bangsar)",
          customerCommentRating: 5.0,
        },
        {
          code: 'T-002',
          time: '2026-05-10 08:30',
          name: 'Elena Tan',
          specialty: 'Major Appliances (White Goods)',
          certs: 'NASTeC Certified Master, Bosch / Thermador Master, LG Pro Servicer Certified',
          zone: 'Selangor (Petaling Jaya / Subang Jaya / Sunway)',
          rating: 4.8,
          completedJobs: 98,
          status: 'AVAILABLE',
          avatar: '/logo1.png',
          phoneNumber: '+60 16-789 2345',
          customerComment: 'Elena repaired our front-load LG washer drum balance and drain valve in one quick visit. Exceptionally skilled and neat work!',
          customerCommentAuthor: 'Ir. Raymond Lee (PJ)',
          customerCommentRating: 4.9,
        },
        {
          code: 'T-003',
          time: '2026-05-10 09:00',
          name: 'Ahmad Razak',
          specialty: 'Consumer Electronics (Brown Goods)',
          certs: 'ISCET Certified Tech, Inverter Logic Board Specialist, Samsung Digital Master',
          zone: 'Penang (Georgetown / Bayan Lepas / Butterworth)',
          rating: 4.7,
          completedJobs: 76,
          status: 'ON_JOB',
          avatar: '/logo1.png',
          phoneNumber: '+60 17-554 1122',
          customerComment: 'Ahmad repaired our 65-inch OLED display power circuit board on the spot. Saved us thousands compared to buying a replacement panel.',
          customerCommentAuthor: 'Puan Hasnah (Georgetown)',
          customerCommentRating: 4.8,
        },
        {
          code: 'T-004',
          time: '2026-05-10 09:15',
          name: 'Siti Nurhaliza',
          specialty: 'Refrigeration & Freezing',
          certs: 'Samsung Digital Master, R-410A / R-32 Safety Cert, EPA Section 608 Universal',
          zone: 'Johor (Johor Bahru / Iskandar Puteri / Skudai)',
          rating: 4.9,
          completedJobs: 164,
          status: 'AVAILABLE',
          avatar: '/logo1.png',
          phoneNumber: '+60 19-881 9900',
          customerComment: 'Siti diagnosed the faulty bimetal defrost sensor on our Samsung twin-cooling fridge within minutes. Excellent service!',
          customerCommentAuthor: 'Mr. Kenneth Teo (Skudai)',
          customerCommentRating: 5.0,
        },
        {
          code: 'T-005',
          time: '2026-05-10 09:30',
          name: 'Kevin Wong',
          specialty: 'Small Appliances (Countertop & Portable)',
          certs: 'ISCET Certified Tech, Electrical Safety Wireman A4, Inverter Logic Board Specialist',
          zone: 'Selangor (Shah Alam / Klang / Kota Kemuning)',
          rating: 4.8,
          completedJobs: 115,
          status: 'AVAILABLE',
          avatar: '/logo1.png',
          phoneNumber: '+60 11-2345 6780',
          customerComment: 'Kevin resurrected our commercial espresso machine boiler module. Arrived on time with all necessary spare parts.',
          customerCommentAuthor: 'Barista Chloe (Shah Alam)',
          customerCommentRating: 4.9,
        },
        {
          code: 'T-006',
          time: '2026-05-10 10:00',
          name: 'Rajan Pillai',
          specialty: 'Cooking Equipment & Ovens',
          certs: 'Electrical Safety Wireman A4, Bosch / Thermador Master, NASTeC Certified Master',
          zone: 'Kuala Lumpur (Bangsar / Mont Kiara / Kepong)',
          rating: 4.7,
          completedJobs: 89,
          status: 'ON_JOB',
          avatar: '/logo1.png',
          phoneNumber: '+60 13-908 7766',
          customerComment: 'Rajan calibrated our built-in induction hob and replaced the faulty thermocouple safely. Highly recommended ST certified pro.',
          customerCommentAuthor: 'Puan Sri Jenny (Mont Kiara)',
          customerCommentRating: 4.7,
        },
        {
          code: 'T-007',
          time: '2026-05-10 10:15',
          name: 'Nurul Huda',
          specialty: 'Dishwashers & Ventilation',
          certs: 'Bosch / Thermador Master, LG Pro Servicer Certified, Electrical Safety Wireman A4',
          zone: 'Perak (Ipoh / Taiping)',
          rating: 5.0,
          completedJobs: 130,
          status: 'AVAILABLE',
          avatar: '/logo1.png',
          phoneNumber: '+60 14-663 3221',
          customerComment: 'Nurul cleared an E24 siphon error on our dishwasher and tested 3 complete cycles before departing. Five stars all the way!',
          customerCommentAuthor: 'Dr. Suresh Kumar (Ipoh)',
          customerCommentRating: 5.0,
        },
        {
          code: 'T-008',
          time: '2026-05-10 10:30',
          name: 'Steven Nair',
          specialty: 'Commercial & HVAC Systems',
          certs: 'EPA Section 608 Universal, Inverter Logic Board Specialist, R-410A / R-32 Safety Cert',
          zone: 'Melaka (Melaka Tengah / Ayer Keroh)',
          rating: 4.6,
          completedJobs: 104,
          status: 'AVAILABLE',
          avatar: '/logo1.png',
          phoneNumber: '+60 18-992 4433',
          customerComment: 'Steven serviced our walk-in cold room compressor on short notice over the weekend. Prevented major stock spoilage.',
          customerCommentAuthor: 'Restoran Melaka Raya',
          customerCommentRating: 4.8,
        },
      ],

      diagnosticsLogs: [
        { id: 'DIAG-401', time: '2026-05-10 14:50', appliance: 'LG Front Load Washer', symptoms: 'Loud grinding noise during spin cycle + OE error', predictedFault: 'Blocked Drain Pump / Worn Bearing', confidence: 94, recommendedPart: 'PRT-045', estCost: 155 },
        { id: 'DIAG-402', time: '2026-05-10 14:20', appliance: 'Panasonic 1.5HP Split AC', symptoms: 'Outdoor compressor clicks off after 5 seconds', predictedFault: 'Faulty Thermistor / Capacitor', confidence: 89, recommendedPart: 'PRT-092', estCost: 210 },
        { id: 'DIAG-403', time: '2026-05-10 12:30', appliance: 'Samsung Twin Cooling Fridge', symptoms: 'Ice buildup on evaporator fan cover', predictedFault: 'Defrost Heater & Relay Failure', confidence: 91, recommendedPart: 'PRT-108', estCost: 185 },
        { id: 'DIAG-404', time: '2026-05-10 10:15', appliance: 'Daikin 2.0HP Inverter AC', symptoms: 'Louvers stuck midway + blinking green LED', predictedFault: 'Stepper Louver Motor Jam', confidence: 96, recommendedPart: 'PRT-115', estCost: 140 },
        { id: 'DIAG-405', time: '2026-05-10 09:05', appliance: 'Bosch Series 6 Dishwasher', symptoms: 'E24 drainage fault code on display', predictedFault: 'Siphon Filter & Drain Hose Blockage', confidence: 92, recommendedPart: 'PRT-045', estCost: 160 },
      ],

      // Safe Supabase fetcher that matches the real database schema and synchronizes live
      fetchSupabaseData: async () => {
        try {
          // 1. Fetch Global Pricing Settings
          let globalSet = null;
          if (supabase) {
            const { data } = await supabase.from('global_settings').select('*').limit(1).maybeSingle();
            if (data) globalSet = data;
          }
          if (!globalSet) {
            try {
              globalSet = await apiFetch('/api/admin/pricing/global');
            } catch {}
          }
          if (globalSet) {
            set((state) => ({
              globalPricing: {
                diagnosticFee: Number(globalSet.diagnostic_fee ?? state.globalPricing.diagnosticFee),
                laborRate: Number(globalSet.standard_labor_rate ?? state.globalPricing.laborRate),
                emergencyMultiplier: Number(globalSet.emergency_multiplier ?? state.globalPricing.emergencyMultiplier),
              },
            }));
          }

          // 2. Fetch Spare Parts Catalog
          let parts = null;
          if (supabase) {
            let partsRes = await supabase.from('spare_parts_catalog').select('*').order('sku', { ascending: true });
            if (!partsRes.error && partsRes.data?.length) {
              parts = partsRes.data;
            } else {
              partsRes = await supabase.from('service_prices_matrix').select('*');
              if (!partsRes.error && partsRes.data?.length) parts = partsRes.data;
            }
          }
          if (!parts || parts.length === 0) {
            try {
              parts = await apiFetch('/api/admin/pricing/parts');
            } catch {}
          }
          if (parts && parts.length > 0) {
            set({
              spareParts: parts.map((p) => {
                const cost = Number(p.supplier_cost ?? p.cost ?? 0);
                const markup = Number(p.markup_percentage ?? p.markup ?? 0);
                return {
                  sku: p.sku || p.part_sku || 'PRT-000',
                  name: p.name || p.part_name || 'Component',
                  category: p.category || 'General',
                  cost,
                  markup,
                  finalPrice: Number(p.final_price ?? (cost * (1 + markup / 100))),
                  active: p.is_active ?? p.active ?? true,
                  time: (p.created_at || p.time || '').slice(0, 16).replace('T', ' ') || '2026-05-01 09:00',
                };
              }),
            });
          }

          // 3. Fetch Repair Requests (Orders)
          let reqs = null;
          if (supabase) {
            const res = await supabase
              .from('repair_requests')
              .select('id, booking_number, customer_name, appliance_name, issue_title, issue_description, city_zone, urgency, status, created_at, appliances:appliance_id(brand, model, category), profiles:customer_id(full_name)')
              .order('created_at', { ascending: false });
            if (!res.error && res.data?.length) {
              reqs = res.data;
            } else {
              const resFallback = await supabase
                .from('repair_requests')
                .select('*')
                .order('created_at', { ascending: false });
              if (!resFallback.error && resFallback.data?.length) {
                reqs = resFallback.data;
              }
            }
          }
          if (!reqs || reqs.length === 0) {
            try {
              reqs = await apiFetch('/api/admin/orders');
            } catch {}
          }

          if (reqs && reqs.length > 0) {
            set({
              orders: reqs.map((r) => {
                const applianceStr = r.appliance || (r.appliances
                  ? `${r.appliances.brand || ''} ${r.appliances.model || r.appliances.category || 'Appliance'}`.trim()
                  : (r.appliance_name || 'Home Appliance'));
                const bookingCode = r.id && String(r.id).startsWith('ORD-')
                  ? r.id
                  : (r.booking_number
                    ? (r.booking_number.startsWith('CH-') ? `ORD-${r.booking_number.slice(3, 9).toUpperCase()}` : r.booking_number)
                    : `ORD-${String(r.id || '').slice(0, 4).toUpperCase()}`);

                const urgencyVal = (r.urgency || 'NORMAL').toUpperCase();
                const dateStr = r.created_at || r.time || '';
                let dateCat = 'Today';
                if (dateStr) {
                  const d = new Date(dateStr);
                  const now = new Date();
                  const diffDays = Math.floor((now - d) / (1000 * 60 * 60 * 24));
                  if (diffDays === 0) dateCat = 'Today';
                  else if (diffDays === 1) dateCat = 'Yesterday';
                  else if (diffDays <= 7) dateCat = 'This Week';
                  else dateCat = 'Earlier';
                }

                return {
                  id: bookingCode,
                  raw_id: r.id || r.raw_id,
                  customer: r.customer || r.profiles?.full_name || r.customer_name || 'Walk-In Customer',
                  appliance: applianceStr || 'Home Appliance',
                  issue: r.issue || r.issue_title || r.issue_description || 'Service Request',
                  location: r.location || r.city_zone || 'Klang Valley',
                  urgency: urgencyVal,
                  dateCategory: dateCat,
                  aiEstimate: Number(r.aiEstimate ?? r.ai_estimate ?? 165.0),
                  status: (r.status || 'PENDING').toUpperCase(),
                  assignedTech: r.assignedTech || r.assigned_tech_code || 'Auto-Dispatched',
                  time: (r.created_at || r.time || '').slice(0, 16).replace('T', ' ') || '2026-05-10 09:15',
                };
              }),
            });
          }

          // 4. Fetch Technicians Roster
          let techs = null;
          if (supabase) {
            const { data, error } = await supabase
              .from('technician_profiles')
              .select('*')
              .order('employee_code', { ascending: true });
            if (!error && data?.length) {
              techs = data;
            }
          }
          if (!techs || techs.length === 0) {
            try {
              techs = await apiFetch('/api/admin/technicians');
            } catch {}
          }

          if (techs && techs.length > 0) {
            // Fetch profile details for technicians if linked via user_id
            const userIds = techs.map((t) => t.user_id).filter(Boolean);
            let profMap = {};
            if (userIds.length > 0 && supabase) {
              try {
                const { data: profs } = await supabase.from('profiles').select('id, full_name, phone, home_address').in('id', userIds);
                if (profs) {
                  profs.forEach((p) => { profMap[p.id] = p; });
                }
              } catch {}
            }

            const MALAYSIAN_NAMES = [
              'Mohd Faris bin Azman', 'Chong Wei Ming', 'Kavitha Rajan',
              'Ahmad Syakir bin Rosli', 'Lucas Tan Kai Wen', 'Nur Aishah binti Ismail',
              'Daniel Lee Zhi Hao', 'Siti Sarah binti Yusof', 'Vikram Nair'
            ];

            set({
              technicians: techs.map((t) => {
                const techId = t.id;
                const techCode = t.employee_code || t.code || (techId ? `T-${techId}` : 'T-000');
                const p = t.user_id ? profMap[t.user_id] : null;
                let name = (t.full_name || t.name || p?.full_name || '').trim();
                if (!name || name === techCode || name.startsWith('T-') || name.startsWith('TECH-') || /^\d+$/.test(name) || name.toLowerCase().includes('technician (')) {
                  const digits = String(techCode).replace(/\D/g, '') || String(techId || '0');
                  name = MALAYSIAN_NAMES[parseInt(digits, 10) % MALAYSIAN_NAMES.length];
                }
                const phone = t.phone_number || t.phoneNumber || p?.phone || '+60 12-345 6789';
                const zone = t.zone || p?.home_address || 'Klang Valley';
                let certsNormalized = 'EPA Universal 608 Certified';
                const rawC = t.certifications || t.certs;
                if (Array.isArray(rawC)) {
                  const list = rawC.map(c => (typeof c === 'object' ? (c.title || c.name || '') : String(c))).filter(Boolean);
                  if (list.length) certsNormalized = list.join(', ');
                } else if (typeof rawC === 'string' && rawC.trim()) {
                  certsNormalized = rawC.trim();
                } else if (t.bio && t.bio.includes('Primary Certifications:')) {
                  certsNormalized = t.bio.replace('Primary Certifications:', '').trim();
                }

                return {
                  id: techId,
                  code: techCode,
                  name,
                  email: t.email || `${techCode.toLowerCase()}@cyberhub.com`,
                  password: t.password || 'Cyber#2026!Tech',
                  specialty: t.specialty || t.bio || 'HVAC & Appliance Specialist',
                  certs: certsNormalized,
                  zone,
                  phoneNumber: phone,
                  customerComment: t.customer_comment || t.customerComment || 'Arrived promptly and resolved the appliance fault within the hour. Excellent service!',
                  customerCommentAuthor: t.customer_comment_author || t.customerCommentAuthor || 'Verified Customer',
                  customerCommentRating: Number(t.customer_comment_rating || t.customerCommentRating || 5.0),
                  rating: Number(t.average_rating ?? t.rating ?? 4.8),
                  completedJobs: Number(t.completed_jobs ?? t.completedJobs ?? 25),
                  status: (t.availability_status || t.status || 'AVAILABLE').toUpperCase(),
                  avatar: t.avatar_url || t.avatar || '/logo1.png',
                  time: (t.created_at || t.time || '').slice(0, 16).replace('T', ' ') || '2026-05-10 08:00',
                };
              }),
            });
          }

          // 5. Fetch AI Diagnostics Logs
          let diags = null;
          if (supabase) {
            const { data } = await supabase
              .from('ai_assessments')
              .select('*')
              .order('created_at', { ascending: false });
            if (data?.length) diags = data;
          }
          if (!diags || diags.length === 0) {
            try {
              diags = await apiFetch('/api/admin/orders/diagnostics');
            } catch {}
          }

          if (diags && diags.length > 0) {
            set({
              diagnosticsLogs: diags.map((d) => {
                const conf = Number(d.confidence_score ?? d.confidence ?? 0.9);
                const confidencePct = conf <= 1 ? Math.round(conf * 100) : Math.round(conf);
                const rawRec = d.recommended_part_sku || d.recommendedPart || (d.raw_response && typeof d.raw_response === 'object' ? d.raw_response.recommended_sku : null);

                return {
                  id: d.id && String(d.id).startsWith('DIAG-') ? d.id : `DIAG-${String(d.id || '').slice(0, 4).toUpperCase()}`,
                  raw_id: d.id || d.raw_id,
                  appliance: d.appliance_model || d.appliance || 'Daikin Inverter AC',
                  symptoms: d.reported_symptoms || d.symptoms || d.diagnosis || 'Reported Fault Diagnostics',
                  predictedFault: d.predicted_fault || d.predictedFault || d.diagnosis || 'Component Failure',
                  recommendedPart: rawRec || 'PRT-045',
                  confidence: confidencePct,
                  estCost: Number(d.estimated_cost ?? d.estCost ?? d.estimated_min ?? 150),
                  time: (d.created_at || d.time || '').slice(0, 16).replace('T', ' ') || '2026-05-10 14:50',
                };
              }),
            });
          }
        } catch (err) {
          console.warn('Live Supabase sync notice:', err);
        }
      },

      updateUserProfile: (updates) =>
        set((state) => ({ userProfile: { ...state.userProfile, ...updates } })),

      updateGlobalPricing: async (newRates) => {
        set((state) => ({ globalPricing: { ...state.globalPricing, ...newRates } }));
        try {
          const payload = {};
          if (newRates.diagnosticFee !== undefined) payload.diagnostic_fee = Number(newRates.diagnosticFee);
          if (newRates.laborRate !== undefined) payload.standard_labor_rate = Number(newRates.laborRate);
          if (newRates.emergencyMultiplier !== undefined) payload.emergency_multiplier = Number(newRates.emergencyMultiplier);
          if (Object.keys(payload).length > 0) {
            let success = false;
            if (supabase) {
              const { error } = await supabase.from('global_settings').update(payload).eq('id', 1);
              if (!error) success = true;
            }
            if (!success) {
              await executeBackendCrud('UPDATE', 'global_settings', 'id', 1, payload);
            }
            await get().fetchSupabaseData();
          }
        } catch (e) {
          console.warn('Supabase global pricing update notice:', e);
        }
      },

      updateSparePart: async (sku, updates) => {
        set((state) => ({
          spareParts: state.spareParts.map((part) => {
            if (part.sku.toUpperCase() === sku.toUpperCase()) {
              const updated = { ...part, ...updates };
              if (updates.cost !== undefined || updates.markup !== undefined) {
                updated.finalPrice = Number(updated.cost) * (1 + Number(updated.markup) / 100);
              }
              return updated;
            }
            return part;
          }),
        }));
        try {
          const payload = {};
          if (updates.name !== undefined) payload.name = updates.name;
          if (updates.category !== undefined) payload.category = updates.category;
          if (updates.cost !== undefined) payload.supplier_cost = Number(updates.cost);
          if (updates.markup !== undefined) payload.markup_percentage = Number(updates.markup);
          if (updates.active !== undefined) payload.is_active = updates.active;
          if (updates.cost !== undefined || updates.markup !== undefined) {
            const p = get().spareParts.find((x) => x.sku.toUpperCase() === sku.toUpperCase());
            const c = updates.cost !== undefined ? Number(updates.cost) : Number(p?.cost || 0);
            const m = updates.markup !== undefined ? Number(updates.markup) : Number(p?.markup || 0);
            payload.final_price = c * (1 + m / 100);
          }
          let success = false;
          if (supabase) {
            const { error } = await supabase.from('spare_parts_catalog').update(payload).eq('sku', sku);
            if (!error) success = true;
          }
          if (!success) {
            await executeBackendCrud('UPDATE', 'spare_parts_catalog', 'sku', sku, payload);
          }
          await get().fetchSupabaseData();
        } catch (e) {
          console.warn('Supabase spare part update notice:', e);
        }
      },

      addSparePart: async (newPart) => {
        const cost = Number(newPart.cost || 0);
        const markup = Number(newPart.markup || 0);
        const finalPrice = cost * (1 + markup / 100);
        const prepared = { ...newPart, cost, markup, finalPrice };
        set((state) => ({ spareParts: [prepared, ...state.spareParts] }));
        try {
          const payload = {
            sku: prepared.sku,
            name: prepared.name,
            category: prepared.category || 'General',
            supplier_cost: cost,
            markup_percentage: markup,
            final_price: finalPrice,
            is_active: prepared.active ?? true,
          };
          let success = false;
          if (supabase) {
            const { error } = await supabase.from('spare_parts_catalog').insert(payload);
            if (!error) success = true;
          }
          if (!success) {
            await executeBackendCrud('INSERT', 'spare_parts_catalog', null, null, payload);
          }
          await get().fetchSupabaseData();
        } catch (e) {
          console.warn('Supabase insert spare part notice:', e);
        }
      },

      setSpareParts: (spareParts) => set({ spareParts }),
      setTechnicians: (technicians) => set({ technicians }),

      addOrder: async (newOrder) => {
        set((state) => ({ orders: [newOrder, ...state.orders] }));
        try {
          let customerId = null;
          let applianceId = null;
          if (supabase) {
            const { data: prof } = await supabase.from('profiles').select('id').limit(1).maybeSingle();
            if (prof) customerId = prof.id;
            const { data: app } = await supabase.from('appliances').select('id').limit(1).maybeSingle();
            if (app) applianceId = app.id;
          }

          const bookingCode = newOrder.id.startsWith('CH-') ? newOrder.id : `CH-${newOrder.id.replace(/^ORD-/, '')}`;
          const payload = {
            booking_number: bookingCode,
            issue_title: newOrder.appliance || 'Diagnostic Request',
            issue_description: newOrder.issue || 'Service Order',
            urgency: (newOrder.urgency || 'normal').toLowerCase(),
            status: (newOrder.status || 'pending').toLowerCase(),
            customer_id: customerId,
            appliance_id: applianceId,
          };
          let success = false;
          if (supabase) {
            const { error } = await supabase.from('repair_requests').insert(payload);
            if (!error) success = true;
          }
          if (!success) {
            await executeBackendCrud('INSERT', 'repair_requests', null, null, payload);
          }
          await get().fetchSupabaseData();
        } catch (e) {
          console.warn('Supabase insert order notice:', e);
        }
      },

      addTechnician: async (newTech) => {
        const defaultAvatar = '/logo1.png';
        const techCode = newTech.code || `T-${String((get().technicians?.length || 8) + 1).padStart(3, '0')}`;
        const techEmail = newTech.email || `${techCode.toLowerCase()}@cyberhub.com`;
        const techPassword = newTech.password || 'Cyber#2026!Tech';
        const prepared = {
          ...newTech,
          code: techCode,
          email: techEmail,
          password: techPassword,
          avatar: newTech.avatar || defaultAvatar,
        };
        set((state) => ({ technicians: [prepared, ...state.technicians] }));
        try {
          const bioStr = prepared.certs ? `Primary Certifications: ${prepared.certs}` : prepared.specialty || 'HVAC Certified';
          const payload = {
            employee_code: techCode,
            full_name: prepared.name || `Technician ${techCode}`,
            specialty: prepared.specialty || 'HVAC Specialist',
            zone: prepared.zone || 'Klang Valley',
            phone_number: prepared.phoneNumber || prepared.phone_number || '+60 12-345 6789',
            customer_comment: prepared.customerComment || prepared.customer_comment || '',
            customer_comment_author: prepared.customerCommentAuthor || 'Verified Customer',
            customer_comment_rating: Number(prepared.customerCommentRating || 5.0),
            certifications: prepared.certs || 'EPA Universal 608 Certified',
            avatar_url: prepared.avatar || defaultAvatar,
            bio: bioStr,
            average_rating: Number(prepared.rating || 5.0),
            completed_jobs: Number(prepared.completedJobs || 0),
            availability_status: (prepared.status || 'available').toLowerCase(),
          };
          let success = false;
          if (supabase) {
            const { error } = await supabase.from('technician_profiles').insert(payload);
            if (!error) success = true;
          }
          if (!success) {
            await executeBackendCrud('INSERT', 'technician_profiles', null, null, payload);
          }
          await get().fetchSupabaseData();
        } catch (e) {
          console.warn('Supabase insert technician notice:', e);
        }
      },

      dispatchTechnician: async (orderId, techCode) => {
        set((state) => {
          const tech = state.technicians.find((t) => t.code.toUpperCase() === techCode.toUpperCase());
          const techLabel = tech ? `${tech.code} (${tech.name.split(' ')[0].toLowerCase()})` : techCode;
          return {
            orders: state.orders.map((ord) =>
              ord.id.toUpperCase() === orderId.toUpperCase()
                ? { ...ord, status: 'DISPATCHED', assignedTech: techLabel }
                : ord
            ),
            technicians: state.technicians.map((t) =>
              t.code.toUpperCase() === techCode.toUpperCase() ? { ...t, status: 'ON_JOB' } : t
            ),
          };
        });
        try {
          const raw = orderId.replace(/^#/, '');
          if (supabase) {
            await supabase.from('repair_requests').update({ status: 'dispatched' }).or(`booking_number.eq.${raw},booking_number.eq.CH-${raw.replace(/^ORD-/, '')}`);
            await supabase.from('technician_profiles').update({ availability_status: 'busy' }).eq('employee_code', techCode);
          }
          await executeBackendCrud('UPDATE', 'technician_profiles', 'employee_code', techCode, { availability_status: 'busy' });
          await get().fetchSupabaseData();
        } catch (e) {
          console.warn('Supabase dispatch technician notice:', e);
        }
      },

      addDiagnosticLog: async (log) => {
        set((state) => ({ diagnosticsLogs: [log, ...state.diagnosticsLogs] }));
        try {
          if (supabase) {
            await supabase.from('ai_assessments').insert({
              diagnosis: log.symptoms || log.predictedFault,
              confidence_score: Number(log.confidence || 90) / 100,
              estimated_min: Number(log.estCost || 150),
            });
          }
          await get().fetchSupabaseData();
        } catch (e) {
          console.warn('Supabase insert diagnostic notice:', e);
        }
      },

      deleteOrder: async (id) => {
        set((state) => ({ orders: state.orders.filter((o) => o.id !== id) }));
        try {
          const raw = id.replace(/^#/, '');
          let success = false;
          if (supabase) {
            const { error } = await supabase.from('repair_requests').delete().or(`booking_number.eq.${raw},booking_number.eq.CH-${raw.replace(/^ORD-/, '')}`);
            if (!error) success = true;
          }
          if (!success) {
            await executeBackendCrud('DELETE', 'repair_requests', 'booking_number', raw);
          }
          await get().fetchSupabaseData();
        } catch (e) {
          console.warn('Supabase delete order notice:', e);
        }
      },

      updateOrder: async (id, updates) => {
        set((state) => ({
          orders: state.orders.map((o) => (o.id === id ? { ...o, ...updates } : o)),
        }));
        try {
          const payload = {};
          if (updates.issue) payload.issue_description = updates.issue;
          if (updates.status) payload.status = updates.status.toLowerCase();
          if (updates.urgency) payload.urgency = updates.urgency.toUpperCase();
          const raw = id.replace(/^#/, '');
          if (Object.keys(payload).length > 0) {
            let success = false;
            if (supabase) {
              const { error } = await supabase.from('repair_requests').update(payload).or(`booking_number.eq.${raw},booking_number.eq.CH-${raw.replace(/^ORD-/, '')}`);
              if (!error) success = true;
            }
            if (!success) {
              await executeBackendCrud('UPDATE', 'repair_requests', 'booking_number', raw, payload);
            }
          }
          await get().fetchSupabaseData();
        } catch (e) {
          console.warn('Supabase update order notice:', e);
        }
      },

      deleteTechnician: async (code) => {
        set((state) => ({ technicians: state.technicians.filter((t) => t.code !== code) }));
        try {
          let success = false;
          if (supabase) {
            const { error } = await supabase.from('technician_profiles').delete().eq('employee_code', code);
            if (!error) success = true;
          }
          if (!success) {
            await executeBackendCrud('DELETE', 'technician_profiles', 'employee_code', code);
          }
          await get().fetchSupabaseData();
        } catch (e) {
          console.warn('Supabase delete technician notice:', e);
        }
      },

      updateTechnician: async (code, updates) => {
        set((state) => ({
          technicians: state.technicians.map((t) => (t.code === code ? { ...t, ...updates } : t)),
        }));
        try {
          const payload = {};
          if (updates.name) payload.full_name = updates.name;
          if (updates.specialty) payload.specialty = updates.specialty;
          if (updates.zone) payload.zone = updates.zone;
          if (updates.phoneNumber || updates.phone_number) payload.phone_number = updates.phoneNumber || updates.phone_number;
          if (updates.customerComment || updates.customer_comment) payload.customer_comment = updates.customerComment || updates.customer_comment;
          if (updates.customerCommentAuthor || updates.customer_comment_author) payload.customer_comment_author = updates.customerCommentAuthor || updates.customer_comment_author;
          if (updates.customerCommentRating || updates.customer_comment_rating) payload.customer_comment_rating = Number(updates.customerCommentRating || updates.customer_comment_rating);
          if (updates.certs) {
            payload.certifications = updates.certs;
            payload.bio = `Primary Certifications: ${updates.certs}`;
          }
          if (updates.avatar) payload.avatar_url = updates.avatar;
          if (updates.bio && !updates.certs) payload.bio = updates.bio;
          if (updates.rating !== undefined) payload.average_rating = updates.rating;
          if (updates.completedJobs !== undefined) payload.completed_jobs = updates.completedJobs;
          if (updates.status) payload.availability_status = updates.status.toLowerCase();
          if (Object.keys(payload).length > 0) {
            let success = false;
            if (supabase) {
              const { error } = await supabase.from('technician_profiles').update(payload).eq('employee_code', code);
              if (!error) success = true;
            }
            if (!success) {
              await executeBackendCrud('UPDATE', 'technician_profiles', 'employee_code', code, payload);
            }
          }
          await get().fetchSupabaseData();
        } catch (e) {
          console.warn('Supabase update technician notice:', e);
        }
      },

      deleteSparePart: async (sku) => {
        set((state) => ({ spareParts: state.spareParts.filter((p) => p.sku !== sku) }));
        try {
          let success = false;
          if (supabase) {
            const { error } = await supabase.from('spare_parts_catalog').delete().eq('sku', sku);
            if (!error) success = true;
          }
          if (!success) {
            await executeBackendCrud('DELETE', 'spare_parts_catalog', 'sku', sku);
          }
          await get().fetchSupabaseData();
        } catch (e) {
          console.warn('Supabase delete spare part notice:', e);
        }
      },

      deleteDiagnosticLog: async (id) => {
        set((state) => ({ diagnosticsLogs: state.diagnosticsLogs.filter((d) => d.id !== id) }));
        try {
          if (supabase) {
            const rawId = id.replace(/^#?DIAG-/, '');
            await supabase.from('ai_assessments').delete().eq('id', rawId);
          }
        } catch (e) {
          console.warn('Supabase delete diagnostic notice:', e);
        }
      },

      updateDiagnosticLog: async (id, updates) => {
        set((state) => ({
          diagnosticsLogs: state.diagnosticsLogs.map((d) => (d.id === id ? { ...d, ...updates } : d)),
        }));
        try {
          if (supabase) {
            const payload = {};
            if (updates.symptoms) payload.diagnosis = updates.symptoms;
            if (updates.confidence !== undefined) payload.confidence_score = updates.confidence / 100;
            if (updates.estCost !== undefined) payload.estimated_min = updates.estCost;
            const rawId = id.replace(/^#?DIAG-/, '');
            await supabase.from('ai_assessments').update(payload).eq('id', rawId);
          }
        } catch (e) {
          console.warn('Supabase update diagnostic notice:', e);
        }
      },
    }),
    {
      name: 'cyberhub-dashboard-state-v7',
      onRehydrateStorage: () => (state) => {
        if (state && (!state.userProfile?.username || state.userProfile.username === 'Admin_KiaYu')) {
          state.userProfile = {
            ...state.userProfile,
            username: 'Tan Kia Yu',
            role: 'Lead Dispatch Supervisor',
            email: 'tan.kiayu@cyberhub.my',
            avatarUrl:
              'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQkfWqPyP7NACihrv0Co-eBcCSwXtcfzBBbrijdzccchojCUZ7t_M_oJrA&s=10',
          };
        }
      },
    }
  )
);
