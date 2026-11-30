import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  getGlobalPricing,
  updateGlobalPricing as apiUpdateGlobalPricing,
  getSpareParts,
  createSparePart as apiCreateSparePart,
  updateSparePart as apiUpdateSparePart,
  deleteSparePart as apiDeleteSparePart,
  getTechnicians,
  createTechnician as apiCreateTechnician,
  updateTechnician as apiUpdateTechnician,
  deleteTechnician as apiDeleteTechnician,
  getOrders,
  createOrder as apiCreateOrder,
  updateOrder as apiUpdateOrder,
  deleteOrder as apiDeleteOrder,
  assignDispatch,
  listAdminUsers,
  inviteStaffUser,
  updateAdminUser,
  deleteAdminUser,
  listCustomers,
  createCustomer as apiCreateCustomer,
  updateCustomer as apiUpdateCustomer,
  deleteCustomer as apiDeleteCustomer,
  listAuditLogs,
  undoAuditLogAction,
  redoAuditLogAction,
  recordAuditEvent,
} from '../lib/api';
import { useAuthStore } from './useAuthStore';
import { formatUnifiedPhone } from '../lib/phoneUtils';
import { resolveServiceZone } from '../lib/locationZones';
import { generateGoogleStrongPassword } from './initialDbData';

function withoutPassword(record) {
  const copy = { ...record };
  delete copy.password;
  return copy;
}

const omitStoredPassword = (key, value) => key.toLowerCase() === 'password' ? undefined : value;

const createAuditEntry = (action, target, details, revertData = null) => {
  let actorName = '';
  let actorEmail = '';
  let actorRole = '';
  let actorId = '';

  try {
    const authState = useAuthStore?.getState ? useAuthStore.getState() : null;
    if (authState) {
      const profile = authState.profile;
      const user = authState.user;
      if (profile?.full_name || user?.user_metadata?.full_name) {
        actorName = profile?.full_name || user?.user_metadata?.full_name;
      } else if (profile?.email || user?.email) {
        actorName = profile?.email || user?.email;
      }
      if (profile?.email || user?.email) {
        actorEmail = profile?.email || user?.email;
      }
      if (profile?.roles?.[0]) {
        actorRole = profile?.roles[0];
      } else if (profile?.is_super_admin) {
        actorRole = 'super_admin';
      }
      if (user?.id || profile?.id) {
        actorId = user?.id || profile?.id;
      }
    }
  } catch {
    // defaults
  }

  const now = new Date();
  const timeStr = now.toISOString().slice(0, 19).replace('T', ' ');
  const id = `LOG-${Date.now().toString().slice(-6)}`;

  return {
    id,
    time: timeStr,
    actorName,
    actorEmail,
    actorRole,
    actorId,
    action,
    actionLabel: action.replace(/\./g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    target: String(target || 'System Record'),
    details: typeof details === 'string' ? details : JSON.stringify(details),
    status: 'applied',
    reversible: Boolean(revertData),
    revertData: revertData?.previousData
      ? { ...revertData, previousData: withoutPassword(revertData.previousData) }
      : revertData,
    revertedAt: null,
    revertedBy: null,
    isCurrentUser: true,
  };
};

const emitAudit = (log) => {
  Promise.resolve(
    recordAuditEvent(log.action, {
      target: log.target,
      details: log.details,
      actor_role: log.actorRole || 'super_admin',
      actor_name: log.actorName || 'Super Admin',
      reversible: Boolean(log.revertData),
      revert_data: log.revertData || null,
    })
  )
    .then((res) => {
      if (res?.id) {
        useDashboardStore.setState((state) => ({
          auditLogs: (state.auditLogs || []).map((item) =>
            item.id === log.id ? { ...item, id: res.id } : item
          ),
        }));
      }
    })
    .catch(() => {});
};

const normalizeCerts = (rawCertifications, rawCerts) => {
  let certString = '';
  if (typeof rawCertifications === 'string' && rawCertifications.trim()) {
    certString = rawCertifications.trim();
  } else if (Array.isArray(rawCertifications) && rawCertifications.length > 0) {
    certString = rawCertifications
      .map((c) => (typeof c === 'string' ? c : c.title || c.name || ''))
      .filter(Boolean)
      .join(', ');
  } else if (typeof rawCerts === 'string' && rawCerts.trim()) {
    certString = rawCerts.trim();
  }

  const certArray = certString
    ? certString
        .split(/[,•|]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((title) => ({
          title,
          status: 'unverified',
        }))
    : [];

  return { certs: certString, certifications: Array.isArray(rawCertifications) && rawCertifications.length ? rawCertifications : certArray };
};

function orderPayload(order) {
  const { customer, customer_id, appliance, issue, location, urgency, priority, status, cost,
    aiEstimate, assignedTech, matchedTech, matchedTechCode, matchedTechZone, partsStock,
    routeMode, dispatchNotes, reserveVanParts, cancellationReason } = order;
  return { customer, customer_id, appliance, issue, location, urgency, priority, status, cost,
    aiEstimate, assignedTech, matchedTech, matchedTechCode, matchedTechZone, partsStock,
    routeMode, dispatchNotes, reserveVanParts, cancellationReason };
}

const emptyRecords = () => ({
  globalPricing: {}, spareParts: [], orders: [], technicians: [], customers: [], admins: [],
  auditLogs: [], loadErrors: {}, diagnosticsLogs: [], selectedRecord: null,
});
let generation = 0;
let pricingWrite = Promise.resolve();

export const useDashboardStore = create(
  persist(
    (set, get) => ({
      userProfile: {},
      ...emptyRecords(),
      resetOperationalData: () => { generation += 1; set(emptyRecords()); },
      setSelectedRecord: (record) => set({ selectedRecord: record }),
      clearSelectedRecord: () => set({ selectedRecord: null }),

      // Safe API fetcher that retrieves data through typed FastAPI backend endpoints
      fetchSupabaseData: async () => {
        const current = generation;
        const commit = (changes) => { if (generation === current) set(changes); };
        const errors = {};
        const failed = (key) => { errors[key] = true; };
        try {
          // 1. Fetch Global Pricing Settings
          const previousPricing = get().globalPricing;
          let globalSet = null;
          try {
            globalSet = await getGlobalPricing();
          } catch {
            failed('globalPricing');
          }
          if (globalSet && previousPricing === get().globalPricing) {
            commit((state) => ({
              globalPricing: {
                diagnosticFee: Number(globalSet.diagnostic_fee ?? state.globalPricing.diagnosticFee),
                laborRate: Number(globalSet.standard_labor_rate ?? state.globalPricing.laborRate),
                emergencyMultiplier: Number(globalSet.emergency_multiplier ?? state.globalPricing.emergencyMultiplier),
              },
            }));
          }

          // 2. Fetch Spare Parts Catalog
          const previousParts = get().spareParts;
          let parts = null;
          try {
            parts = await getSpareParts();
          } catch {
            failed('spareParts');
          }
          if (Array.isArray(parts) && get().spareParts === previousParts) {
            commit({
              spareParts: parts.map((p) => {
                const cost = Number(p.supplier_cost ?? p.cost ?? 0);
                const markup = Number(p.markup_percentage ?? p.markup ?? 0);
                return {
                  sku: p.sku || p.part_sku || '',
                  name: p.name || p.part_name || 'Component',
                  category: p.category || 'General',
                  cost,
                  markup,
                  finalPrice: Number(p.final_price ?? (cost * (1 + markup / 100))),
                  active: p.is_active ?? p.active ?? true,
                  time: (p.created_at || p.time || '').slice(0, 16).replace('T', ' ') || '',
                };
              }),
            });
          }

          // 3. Fetch Repair Requests (Orders)
          const previousReqs = get().orders;
          let reqs = null;
          try {
            reqs = await getOrders();
          } catch {
            failed('orders');
          }

          if (Array.isArray(reqs) && get().orders === previousReqs) {
            commit({
              orders: reqs.map((r) => {
                const applianceStr = r.appliance || (r.appliances
                  ? `${r.appliances.brand || ''} ${r.appliances.model || r.appliances.category || 'Appliance'}`.trim()
                  : (r.appliance_name || 'Home Appliance'));
                const bookingCode = (r.booking_number || r.id || '').replace(/^CH-/, 'ORD-');

                const urgencyVal = (r.urgency || 'NORMAL').toUpperCase();
                const priorityVal = r.priority || (urgencyVal === 'CRITICAL' ? 'Critical' : urgencyVal === 'URGENT' ? 'High' : 'Normal');
                const partsStockVal = r.partsStock || r.parts_stock || '';

                const dateStr = r.created_at || r.time || '';
                let dateCat = '';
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
                  raw_id: r.raw_id || r.id,
                  customer_id: r.customer_id,
                  quotations: r.quotations || [],
                  cost: r.cost,
                  routeMode: r.routeMode,
                  dispatchNotes: r.dispatchNotes,
                  reserveVanParts: r.reserveVanParts,
                  cancellationReason: r.cancellationReason,
                  customer: r.customer || r.profiles?.full_name || r.customer_name || '',
                  appliance: applianceStr || 'Home Appliance',
                  issue: r.issue || r.issue_title || r.issue_description || 'Service Request',
                  location: r.location || r.city_zone || '',
                  urgency: urgencyVal,
                  priority: priorityVal,
                  partsStock: partsStockVal,
                  matchedTech: r.matchedTech || r.matched_tech || '',
                  matchedTechCode: r.matchedTechCode || r.matched_tech_code || '',
                  matchedTechZone: r.matchedTechZone || r.matched_tech_zone || '',
                  dateCategory: dateCat,
                  aiEstimate: r.aiEstimate ?? r.ai_estimate ?? null,
                  status: (r.status || 'PENDING').toUpperCase(),
                  assignedTech: r.assignedTech || r.assigned_tech_code || '',
                  time: (r.created_at || r.time || '').slice(0, 16).replace('T', ' ') || '',
                };
              }),
            });
          }

          // 4. Fetch Technicians Roster
          const previousTechs = get().technicians;
          let techs = null;
          try {
            techs = await getTechnicians();
          } catch {
            failed('technicians');
          }

          if (generation === current && Array.isArray(techs) && get().technicians === previousTechs) {
            get().setTechnicians(techs);
          }

          // 5. Fetch Customers (strictly from Database)
          try {
            const before = get().customers;
            const custs = await listCustomers();
            if (Array.isArray(custs) && before === get().customers) {
              commit((state) => ({
                customers: custs.map((c) => {
                  const totalOrders = Number(c.total_orders ?? c.totalOrders ?? 0);
                  const totalSpend = Number(c.total_spend ?? c.totalSpend ?? 0);
                  const computedSegment =
                    totalSpend >= 1500
                      ? 'HIGH_VALUE'
                      : totalSpend >= 500 || totalOrders > 1
                      ? 'RETURNING'
                      : totalSpend > 0
                      ? 'STANDARD'
                      : (c.value_segment || c.segment || 'STANDARD');
                  const rawSeg = String(c.value_segment || c.segment || '').toLowerCase();
                  const resolvedTier = (
                    c.membership_tier ||
                    c.membershipTier ||
                    (['member', 'essential', 'plus', 'premier'].includes(rawSeg) ? rawSeg : 'member')
                  ).toLowerCase();
                  return {
                    id: c.id,
                    raw_id: c.raw_id || c.user_id,
                    name: c.full_name || c.name || 'Valued Customer',
                    email: c.email || '',
                    phone: c.phone || '',
                    city: resolveServiceZone(c.city || ''),
                    address: c.address ?? '',
                    totalOrders,
                    totalSpend,
                    segment: computedSegment,
                    membershipTier: resolvedTier,
                    membershipStatus: c.membership_status || c.membershipStatus || 'active',
                    billingCycle: c.billing_cycle || c.billingCycle || 'monthly',
                    autoRenew: Boolean(c.auto_renew ?? c.autoRenew ?? true),
                    intakeNotes: c.intake_notes || c.intakeNotes || '',
                    riskEvaluation: c.risk_evaluation || c.riskEvaluation || 'LOW_RISK_LEGITIMATE',
                    status: c.account_status || c.status || 'active',
                    lastActive: c.last_active || c.lastActive || '',
                    createdAt: c.created_at || c.createdAt || '',
                  };
                }),
              }));
            }
          } catch {
            failed('customers');
          }

          // 6. Fetch Admin Users (strictly from Database)
          try {
            const before = get().admins;
            const adminsList = await listAdminUsers();
            if (Array.isArray(adminsList) && before === get().admins) {
              const mapped = adminsList.map((a, idx) => {
                const adminName = a.full_name || a.name || 'Staff User';
                const rawCode = a.staff_code || a.code;
                const adminCode = rawCode
                  ? String(rawCode).replace(/^ADM-/i, 'A-')
                  : `A-${String(idx + 1).padStart(3, '0')}`;

                return {
                  id: a.id,
                  code: adminCode,
                  name: adminName,
                  email: a.email || '',
                  role: a.role || 'admin',
                  branchId: a.branch_id || a.branchId,
                  branchName: a.branch_name || a.branchName || 'All branches',
                  status: a.account_status || a.status || 'active',
                  mfa: a.mfa_enabled ? 'AAL2 (Enforced)' : 'AAL1 (Standard)',
                  mfaEnabled: Boolean(a.mfa_enabled ?? a.mfaEnabled),
                  lastLogin: (a.last_login_at || a.lastLogin || '').slice(0, 16).replace('T', ' ') || '',
                  createdAt: (a.created_at || a.createdAt || '').slice(0, 10) || '',
                };
              });

              commit({ admins: mapped });
            }
          } catch (err) {
            failed('admins');
          }

          // 7. Fetch Audit Logs (strictly from Database)
          try {
            const logs = await listAuditLogs({ limit: 50 });
            if (Array.isArray(logs)) {
              const revertedIds = new Set(
                logs.map((l) => l.details?.reverted_log_id).filter(Boolean)
              );
              const mappedServer = logs.map((l) => {
                const evt = l.event_type || l.action || 'action';
                const isUndo = evt.endsWith('.undo') || evt === 'audit.undo';
                const isReverted = revertedIds.has(l.id) || l.status === 'undone';
                return {
                  id: l.id,
                  time: (l.created_at || l.time || '').slice(0, 19).replace('T', ' '),
                  action: evt,
                  actionLabel: evt.replace(/[._]/g, ' ').toUpperCase(),
                  actorName: l.actor_name || l.actorName || l.details?.actor_name || l.actor_id || 'System',
                  actorRole: l.actor_role || l.details?.actor_role || (l.actor_id ? 'unreported' : 'system'),
                  actorId: l.actor_id,
                  target: l.target || l.details?.target || '',
                  details: l.description || (typeof l.details === 'object' ? (l.details?.details || JSON.stringify(l.details)) : l.details) || '',
                  status: isReverted ? 'undone' : (l.status || 'applied'),
                  reversible: !isUndo && !isReverted && Boolean(l.details?.reversible ?? l.details?.revert_data ?? l.details?.copilot_change_id),
                  revertData: l.details?.revert_data || l.details || l.revertData || null,
                  revertedAt: l.reverted_at || l.revertedAt || null,
                  revertedBy: l.reverted_by || l.revertedBy || null,
                };
              });
              commit((state) => {
                const existing = state.auditLogs || [];
                if (mappedServer.length === 0 && existing.length > 0) {
                  return { auditLogs: existing };
                }
                const serverIds = new Set(mappedServer.map((item) => item.id));
                const serverKeys = new Set(mappedServer.map((item) => `${item.action}|${item.target}`));
                const localUnsynced = existing.filter(
                  (item) =>
                    !serverIds.has(item.id) &&
                    (String(item.id || '').startsWith('log-') || !serverKeys.has(`${item.action}|${item.target}`))
                );
                return { auditLogs: [...localUnsynced, ...mappedServer] };
              });
            }
          } catch {
            failed('auditLogs');
          }
        } catch (err) {
          console.warn('Dashboard data fetch sync notice:', err);
        } finally {
          commit({ loadErrors: errors });
        }
      },

      updateUserProfile: (updates) =>
        set((state) => ({ userProfile: { ...state.userProfile, ...updates } })),

      updateGlobalPricing: async (newRates) => {
        const write = pricingWrite.then(async () => {
          const prev = get().globalPricing || {};
          const merged = { ...prev, ...newRates };
          await apiUpdateGlobalPricing({
            diagnostic_fee: Number(merged.diagnosticFee),
            standard_labor_rate: Number(merged.laborRate),
            emergency_multiplier: Number(merged.emergencyMultiplier),
          });
          const log = createAuditEntry(
            'global_settings.pricing_update',
            'Global Pricing Matrix',
            `Updated pricing rates: ${Object.entries(newRates).map(([k, v]) => `${k}=${v}`).join(', ')}`,
            { type: 'globalPricing', key: newRates.diagnosticFee !== undefined ? 'diagnosticFee' : 'laborRate', previousValue: prev.diagnosticFee }
          );
          set((state) => ({
            globalPricing: { ...state.globalPricing, ...newRates },
            auditLogs: [log, ...(state.auditLogs || [])],
          }));
          emitAudit(log);
        });
        pricingWrite = write.catch(() => {});
        return write;
      },

      updateSparePart: async (sku, updates) => {
        const existing = (get().spareParts || []).find((p) => p.sku.toUpperCase() === sku.toUpperCase());
        await apiUpdateSparePart(sku, {
          name: updates.name,
          category: updates.category,
          supplier_cost: updates.cost ?? updates.supplier_cost,
          markup_percentage: updates.markup ?? updates.markup_percentage,
          is_active: updates.active ?? updates.is_active,
        });
        const log = createAuditEntry(
          'spare_parts.markup_update',
          `${existing?.name || sku} (${sku})`,
          `Updated spare part pricing/details (${Object.keys(updates).join(', ')})`,
          existing ? { type: 'sparePart', sku, previousMarkup: existing.markup } : null
        );
        set((state) => ({
          spareParts: state.spareParts.map((part) => {
            if (part.sku.toUpperCase() === sku.toUpperCase()) {
              const cost = Number(updates.cost ?? updates.supplier_cost ?? part.cost ?? 0);
              const markup = Number(updates.markup ?? updates.markup_percentage ?? part.markup ?? 0);
              const active = updates.active ?? updates.is_active ?? part.active;
              const finalPrice = cost * (1 + markup / 100);
              return { ...part, ...updates, cost, markup, active, finalPrice,
                supplier_cost: cost, markup_percentage: markup, is_active: active, final_price: finalPrice };
            }
            return part;
          }),
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      addSparePart: async (newPart) => {
        const cost = Number(newPart.cost || 0);
        const markup = Number(newPart.markup || 0);
        const finalPrice = cost * (1 + markup / 100);
        const prepared = { ...newPart, cost, markup, finalPrice };
        const saved = await apiCreateSparePart({
          sku: prepared.sku,
          name: prepared.name,
          category: prepared.category,
          supplier_cost: cost,
          markup_percentage: markup,
          is_active: prepared.active ?? true,
        });
        prepared.sku = saved.sku;
        const log = createAuditEntry(
          'spare_parts.create',
          `${prepared.name} (${prepared.sku})`,
          `Added new spare part ${prepared.name} (Cost: RM ${cost}, Markup: ${markup}%, Price: RM ${finalPrice.toFixed(2)})`,
          { type: 'sparePartCreate', sku: prepared.sku }
        );
        set((state) => ({
          spareParts: [prepared, ...state.spareParts],
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      setSpareParts: (spareParts) => set({ spareParts }),
      setTechnicians: (newTechnicians) =>
        set((state) => ({
          technicians: (newTechnicians || []).map((t) => {
            const code = t.code || t.employee_code;
            const existing = state.technicians?.find(
              (ex) => (ex.code || '').toUpperCase() === (code || '').toUpperCase()
            );
            const { certs: safeCerts, certifications: safeCertArray } = normalizeCerts(
              t.certifications,
              t.certs ?? (t.certifications === undefined ? existing?.certs : '')
            );
            return {
              ...withoutPassword(t),
              code,
              name: t.name || t.full_name || code,
              full_name: t.full_name || t.name || code,
              avatar_url: t.avatar_url || t.avatar || '/logo1.png',
              status: (t.status || t.availability_status || 'AVAILABLE').toUpperCase(),
              phone: formatUnifiedPhone(t.phone || t.phoneNumber || t.phone_number),
              email: (t.email || existing?.email || '').toLowerCase(),
              phoneNumber: String(t.phoneNumber || t.phone_number || existing?.phoneNumber || '').replace(/[\s-]+/g, ''),
              certs: safeCerts,
              certifications: safeCertArray,
            };
          }),
        })),

      addOrder: async (newOrder) => {
        const prepared = { ...newOrder };
        const result = await apiCreateOrder({ booking_number: newOrder.id || undefined, ...orderPayload(prepared) });
        prepared.raw_id = result.data.raw_id || result.data.id;
        const orderId = result.data.booking_number?.replace(/^CH-/, 'ORD-') || result.data.id;
        prepared.id = orderId;
        const log = createAuditEntry(
          'order.create',
          `Order ${orderId}`,
          `Created repair booking for ${prepared.appliance || 'Appliance'} (${prepared.issue || 'Service'})`,
          { type: 'orderCreate', orderId }
        );
        set((state) => ({
          orders: [prepared, ...state.orders],
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      addTechnician: async (newTech) => {
        const defaultAvatar = '/logo1.png';
        const usedNums = new Set(
          (get().technicians || [])
            .map((t) => {
              const m = String(t.code || t.employee_code || '').match(/(\d+)/);
              return m ? parseInt(m[1], 10) : null;
            })
            .filter((n) => n !== null && n > 0)
        );
        let nextN = 1;
        while (usedNums.has(nextN)) nextN += 1;
        const techCode = (newTech.code || `T-${String(nextN).padStart(3, '0')}`).trim().toUpperCase();
        const techEmail = (newTech.email?.trim() || `${techCode.toLowerCase()}@cyberhub.com`).toLowerCase();
        const techPassword = newTech.password?.trim() || generateGoogleStrongPassword();
        const rawPhone = String(newTech.phoneNumber || newTech.phone_number || '');
        const unspacedPhone = rawPhone.replace(/[\s-]+/g, '');
        const techPhone = formatUnifiedPhone(rawPhone);
        const { certs: safeCerts, certifications: safeCertArray } = normalizeCerts(newTech.certifications, newTech.certs);
        const prepared = {
          ...withoutPassword(newTech),
          name: (newTech.full_name || newTech.name || '').trim(),
          full_name: (newTech.full_name || newTech.name || '').trim(),
          code: techCode,
          email: techEmail,
          phoneNumber: unspacedPhone,
          phone: techPhone,
          avatar: newTech.avatar_url || newTech.avatar || defaultAvatar,
          certs: safeCerts,
          certifications: safeCertArray,
        };
        const result = await apiCreateTechnician({
          code: techCode, name: prepared.name, full_name: prepared.name, email: techEmail,
          password: techPassword, specialty: prepared.specialty, zone: prepared.zone,
          phoneNumber: techPhone, phone: techPhone, certs: prepared.certs, bio: prepared.bio,
          customerComment: prepared.customerComment, customerCommentAuthor: prepared.customerCommentAuthor,
          customerCommentRating: prepared.customerCommentRating, rating: prepared.rating,
          completedJobs: prepared.completedJobs, status: prepared.status, avatar: prepared.avatar,
          planTiersServed: prepared.planTiersServed,
          skillGrade: prepared.skillGrade,
          applianceCategoriesCertified: prepared.applianceCategoriesCertified,
          gasElectricalClearance: prepared.gasElectricalClearance,
          preventiveMaintenanceQualified: prepared.preventiveMaintenanceQualified,
          afterHoursOnCall: prepared.afterHoursOnCall,
          onCallRosterSlot: prepared.onCallRosterSlot,
          maxConcurrentJobs: prepared.maxConcurrentJobs,
          serviceRadiusKm: prepared.serviceRadiusKm,
          vehicleVanStock: prepared.vehicleVanStock,
          idBackgroundStatus: prepared.idBackgroundStatus,
          languagesSpoken: prepared.languagesSpoken,
          employmentType: prepared.employmentType,
        });
        prepared.id = result.data.id;
        prepared.code = result.data.employee_code || techCode;
        prepared.user_id = result.data.user_id;
        const log = createAuditEntry(
          'technician.create',
          `${prepared.name} (${techCode})`,
          `Registered technician ${prepared.name} (${techCode}) in ${prepared.zone || ''}`,
          { type: 'technicianCreate', techCode }
        );
        set((state) => ({
          technicians: [prepared, ...state.technicians],
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      dispatchTechnician: async (orderId, techCode) => {
        const order = get().orders.find((item) => item.id === orderId);
        await assignDispatch(order?.raw_id || orderId, techCode);
        const log = createAuditEntry(
          'order.dispatch',
          `Order ${orderId} -> ${techCode}`,
          `Dispatched technician ${techCode} to order ${orderId}`,
          order ? { type: 'orderUpdate', orderId, previousData: { ...order } } : null
        );
        set((state) => ({ auditLogs: [log, ...(state.auditLogs || [])] }));
        emitAudit(log);
        await get().fetchSupabaseData();
      },

      addDiagnosticLog: async (log) => {
        // Deprecated: AI assessments are managed via FastAPI backend /api/admin/diagnostics
        set((state) => ({ diagnosticsLogs: [log, ...state.diagnosticsLogs] }));
      },

      deleteOrder: async (id) => {
        const existing = (get().orders || []).find((o) => o.id === id);
        await apiDeleteOrder(existing?.raw_id || id);
        const log = createAuditEntry(
          'order.delete',
          `Order ${id}`,
          `Cancelled / deleted repair order ${id}`,
          existing ? { type: 'orderDelete', previousData: { ...existing } } : null
        );
        set((state) => ({
          orders: state.orders.filter((o) => o.id !== id),
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      updateOrder: async (id, updates) => {
        const existing = (get().orders || []).find((o) => o.id === id);
        await apiUpdateOrder(existing?.raw_id || id, orderPayload(updates));
        const log = createAuditEntry(
          'order.update',
          `Order ${id}`,
          `Updated order details: ${Object.keys(updates).join(', ')}`,
          existing ? { type: 'orderUpdate', orderId: id, previousData: { ...existing } } : null
        );
        set((state) => ({
          orders: state.orders.map((o) => (o.id === id ? { ...o, ...updates } : o)),
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      deleteTechnician: async (code) => {
        const cleanCode = (code || '').trim().toUpperCase();
        const existing = (get().technicians || []).find((t) => (t.code || '').toUpperCase() === cleanCode);
        await apiDeleteTechnician(code);
        const log = createAuditEntry(
          'technician.delete',
          `${existing?.name || code} (${cleanCode})`,
          `Removed technician ${existing?.name || code} from roster`,
          existing ? { type: 'technicianDelete', previousData: { ...existing } } : null
        );
        set((state) => ({
          technicians: state.technicians.filter((t) => (t.code || '').toUpperCase() !== cleanCode),
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      updateTechnician: async (code, updates) => {
        const cleanCode = (code || '').trim().toUpperCase();
        const existing = (get().technicians || []).find((t) => (t.code || '').toUpperCase() === cleanCode);
        const cleanUpdates = { ...updates };
        if (cleanUpdates.phoneNumber || cleanUpdates.phone_number || cleanUpdates.phone) {
          const rawP = cleanUpdates.phoneNumber || cleanUpdates.phone_number || cleanUpdates.phone;
          const unspacedP = String(rawP).replace(/[\s-]+/g, '');
          const formattedP = formatUnifiedPhone(rawP);
          cleanUpdates.phoneNumber = unspacedP;
          cleanUpdates.phone = formattedP;
        }
        if (cleanUpdates.name || cleanUpdates.full_name) {
          const tName = (cleanUpdates.full_name || cleanUpdates.name).trim();
          cleanUpdates.name = tName;
          cleanUpdates.full_name = tName;
        }
        if (cleanUpdates.certifications !== undefined || cleanUpdates.certs !== undefined) {
          const { certs: safeCerts, certifications: safeCertArray } = normalizeCerts(
            cleanUpdates.certifications,
            cleanUpdates.certs
          );
          cleanUpdates.certs = safeCerts;
          cleanUpdates.certifications = safeCertArray;
        }
        await apiUpdateTechnician(code, {
          name: cleanUpdates.name, full_name: cleanUpdates.full_name, email: cleanUpdates.email,
          password: cleanUpdates.password, specialty: cleanUpdates.specialty, zone: cleanUpdates.zone,
          phoneNumber: cleanUpdates.phoneNumber, phone: cleanUpdates.phone, bio: cleanUpdates.bio,
          avatar: cleanUpdates.avatar_url ?? cleanUpdates.avatar, certs: cleanUpdates.certs,
          status: cleanUpdates.status, rating: cleanUpdates.rating, completedJobs: cleanUpdates.completedJobs,
          customerComment: cleanUpdates.customerComment, customerCommentAuthor: cleanUpdates.customerCommentAuthor,
          customerCommentRating: cleanUpdates.customerCommentRating,
          planTiersServed: cleanUpdates.planTiersServed,
          skillGrade: cleanUpdates.skillGrade,
          applianceCategoriesCertified: cleanUpdates.applianceCategoriesCertified,
          gasElectricalClearance: cleanUpdates.gasElectricalClearance,
          preventiveMaintenanceQualified: cleanUpdates.preventiveMaintenanceQualified,
          afterHoursOnCall: cleanUpdates.afterHoursOnCall,
          onCallRosterSlot: cleanUpdates.onCallRosterSlot,
          maxConcurrentJobs: cleanUpdates.maxConcurrentJobs,
          serviceRadiusKm: cleanUpdates.serviceRadiusKm,
          vehicleVanStock: cleanUpdates.vehicleVanStock,
          idBackgroundStatus: cleanUpdates.idBackgroundStatus,
          languagesSpoken: cleanUpdates.languagesSpoken,
          employmentType: cleanUpdates.employmentType,
        });
        const log = createAuditEntry(
          'technician.update',
          `${cleanUpdates.name || existing?.name || code} (${cleanCode})`,
          `Updated technician details: ${Object.keys(cleanUpdates).join(', ')}`,
          existing ? { type: 'technicianUpdate', techCode: cleanCode, previousData: { ...existing } } : null
        );
        set((state) => ({
          technicians: state.technicians.map((t) => ((t.code || '').toUpperCase() === cleanCode ? withoutPassword({ ...t, ...cleanUpdates }) : t)),
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      deleteSparePart: async (sku) => {
        const existing = (get().spareParts || []).find((p) => p.sku === sku);
        await apiDeleteSparePart(sku);
        const log = createAuditEntry(
          'spare_parts.delete',
          `${existing?.name || sku} (${sku})`,
          `Deleted catalog spare part ${existing?.name || sku}`,
          existing ? { type: 'sparePartDelete', previousData: { ...existing } } : null
        );
        set((state) => ({
          spareParts: state.spareParts.filter((p) => p.sku !== sku),
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      deleteDiagnosticLog: async (id) => {
        // Deprecated: AI assessments are managed via FastAPI backend /api/admin/diagnostics
        set((state) => ({ diagnosticsLogs: state.diagnosticsLogs.filter((d) => d.id !== id) }));
      },

      updateDiagnosticLog: async (id, updates) => {
        // Deprecated: AI assessments are managed via FastAPI backend /api/admin/diagnostics
        set((state) => ({
          diagnosticsLogs: state.diagnosticsLogs.map((d) => (d.id === id ? { ...d, ...updates } : d)),
        }));
      },

      // Customers Management Actions
      addCustomer: async (customer) => {
        const customerPhone = formatUnifiedPhone(customer.phone || customer.phone_number || '');
        const newRecord = {
          name: customer.name || customer.full_name || 'Valued Customer',
          email: customer.email || '',
          phone: customerPhone,
          city: customer.city || '',
          address: customer.address ?? '',
          totalOrders: Number(customer.totalOrders || 0),
          totalSpend: Number(customer.totalSpend || 0.0),
          segment: customer.segment || 'STANDARD',
          riskEvaluation: customer.riskEvaluation || 'LOW_RISK_LEGITIMATE',
          status: customer.status || 'active',
          lastActive: 'Just now',
          createdAt: new Date().toISOString().slice(0, 10),
        };
        const result = await apiCreateCustomer({
          full_name: newRecord.name, email: newRecord.email, password: customer.password || generateGoogleStrongPassword(),
          phone: newRecord.phone, city: newRecord.city, address: newRecord.address,
          value_segment: newRecord.segment, risk_evaluation: newRecord.riskEvaluation,
          account_status: newRecord.status,
        });
        newRecord.id = result.customer.id;
        newRecord.raw_id = result.customer.raw_id || result.customer.user_id;
        const log = createAuditEntry(
          'customer.create',
          `${newRecord.name} (${newRecord.id})`,
          `Created customer profile for ${newRecord.name} (${newRecord.email || newRecord.phone})`,
          { type: 'customerCreate', customerId: newRecord.id }
        );
        set((state) => ({
          customers: [newRecord, ...(state.customers || [])],
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      updateCustomer: async (id, updates) => {
        const existing = (get().customers || []).find((c) => c.id === id);
        const cleanUpdates = { ...updates };
        if (cleanUpdates.phone || cleanUpdates.phoneNumber || cleanUpdates.phone_number) {
          cleanUpdates.phone = formatUnifiedPhone(cleanUpdates.phone || cleanUpdates.phoneNumber || cleanUpdates.phone_number);
        }
        await apiUpdateCustomer(id, {
          full_name: cleanUpdates.name, email: cleanUpdates.email, password: cleanUpdates.password,
          phone: cleanUpdates.phone, city: cleanUpdates.city, address: cleanUpdates.address,
          value_segment: cleanUpdates.segment, risk_evaluation: cleanUpdates.riskEvaluation,
          account_status: cleanUpdates.status,
        });
        const log = createAuditEntry(
          'customer.update',
          `${cleanUpdates.name || existing?.name || id} (${id})`,
          `Updated customer details: ${Object.keys(cleanUpdates).join(', ')}`,
          existing ? { type: 'customerUpdate', customerId: id, previousData: { ...existing } } : null
        );
        set((state) => ({
          customers: (state.customers || []).map((c) =>
            c.id === id ? withoutPassword({ ...c, ...cleanUpdates }) : c
          ),
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      deleteCustomer: async (id) => {
        const existing = (get().customers || []).find((c) => c.id === id);
        await apiDeleteCustomer(id);
        const log = createAuditEntry(
          'customer.delete',
          `${existing?.name || id} (${id})`,
          `Deleted customer record ${existing?.name || id}`,
          existing ? { type: 'customerDelete', previousData: { ...existing } } : null
        );
        set((state) => ({
          customers: (state.customers || []).filter((c) => c.id !== id),
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      // Admins Management Actions
      addAdmin: async (admin) => {
        const state = get();
        const existing = (state.admins || []).find(
          (a) =>
            (admin.email && a.email?.toLowerCase() === admin.email.toLowerCase()) ||
            (admin.id && a.id === admin.id) ||
            (admin.name && a.name?.toLowerCase() === admin.name.toLowerCase())
        );
        if (existing) {
          throw new Error('An account already exists for this staff member.');
        }

        const adminName = (admin.name || admin.full_name || 'Staff User').trim();
        const cleanEmail =
          admin.email ||
          `${adminName.toLowerCase().trim().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '')}@cyberhub.com`;

        const newAdmin = {
          name: adminName,
          email: cleanEmail,
          role: admin.role || 'admin',
          branchId: admin.branchId || null,
          branchName: admin.branchName || 'Central Branch',
          status: admin.status || 'active',
          mfa: admin.mfa || 'AAL1 (Standard)',
          mfaEnabled: Boolean(admin.mfaEnabled),
          lastLogin: 'Never',
          createdAt: new Date().toISOString().slice(0, 10),
        };
        const result = await inviteStaffUser({
          email: newAdmin.email, full_name: newAdmin.name, role: newAdmin.role,
          branch_id: newAdmin.branchId, password: admin.password || generateGoogleStrongPassword(), account_status: newAdmin.status,
        });
        newAdmin.id = result.user_id;
        const log = createAuditEntry(
          'admin.create',
          `${newAdmin.name} (${newAdmin.id})`,
          `Invited staff user ${newAdmin.name} (${newAdmin.email}) with role ${newAdmin.role}`,
          { type: 'adminCreate', adminId: newAdmin.id }
        );
        set((s) => ({
          admins: [newAdmin, ...(s.admins || [])],
          auditLogs: [log, ...(s.auditLogs || [])],
        }));
        emitAudit(log);
        return newAdmin;
      },

      updateAdmin: async (id, updates) => {
        const existing = (get().admins || []).find((a) => a.id === id);
        await updateAdminUser(id, {
          role: updates.role, branch_id: updates.branchId, account_status: updates.status,
          full_name: updates.name, password: updates.password,
        });
        const log = createAuditEntry(
          'admin.update',
          `${updates.name || existing?.name || id} (${id})`,
          `Updated staff credentials for ${updates.name || existing?.name || id} (${Object.keys(updates).join(', ')})`,
          existing ? { type: 'adminUpdate', adminId: id, previousData: { ...existing } } : null
        );
        set((state) => ({
          admins: (state.admins || []).map((a) =>
            a.id === id ? withoutPassword({ ...a, ...updates }) : a
          ),
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      deleteAdmin: async (id) => {
        const existing = (get().admins || []).find((a) => a.id === id);
        await deleteAdminUser(id);
        const log = createAuditEntry(
          'admin.delete',
          `${existing?.name || id} (${id})`,
          `Deleted staff account ${existing?.name || id}`,
          existing ? { type: 'adminDelete', previousData: { ...existing } } : null
        );
        set((state) => ({
          admins: (state.admins || []).filter((a) => a.id !== id),
          auditLogs: [log, ...(state.auditLogs || [])],
        }));
        emitAudit(log);
      },

      addAuditLog: (entry) => {
        const formatted = {
          ...entry,
          id: entry.id || `LOG-${Date.now().toString().slice(-6)}`,
          time: entry.time || new Date().toISOString().slice(0, 19).replace('T', ' '),
          status: entry.status || 'applied',
          isCurrentUser: entry.isCurrentUser ?? true,
        };
        set((s) => ({ auditLogs: [formatted, ...(s.auditLogs || [])] }));
      },

      // Audit Logs & One-Click Undo / Redo Actions
      undoLogAction: async (logId) => {
        const targetLog = (get().auditLogs || []).find((l) => l.id === logId);
        const isLocalId = /^log-/i.test(String(logId || ''));
        let res = null;
        if (!isLocalId) {
          try {
            res = await undoAuditLogAction(logId);
          } catch (err) {
            const msg = String(err?.message || '').toLowerCase();
            if (!targetLog || (!msg.includes('not found') && err?.status !== 404)) {
              throw err;
            }
          }
        }
        // Fallback local revert when the log entry was local-only or not yet in DB
        if (!res && targetLog?.revertData) {
          const rd = targetLog.revertData;
          const prev = rd.previousData || {};
          if (rd.type === 'globalPricing' && rd.key && rd.previousValue !== undefined) {
            await apiUpdateGlobalPricing({ [rd.key]: rd.previousValue }).catch(() => {});
          } else if (rd.type === 'sparePart' && rd.sku && rd.previousMarkup !== undefined) {
            await apiUpdateSparePart(rd.sku, { markup: rd.previousMarkup }).catch(() => {});
          } else if (rd.type === 'technicianUpdate' && rd.techCode && prev) {
            await apiUpdateTechnician(rd.techCode, {
              name: prev.name, specialty: prev.specialty, zone: prev.zone, status: prev.status,
            }).catch(() => {});
          } else if ((rd.type === 'customerUpdate' || rd.type === 'customerStatus') && rd.customerId) {
            await apiUpdateCustomer(rd.customerId, {
              ...(prev.name ? { full_name: prev.name } : {}),
              ...(prev.city ? { city: prev.city } : {}),
              ...(prev.segment || rd.previousSegment ? { value_segment: rd.previousSegment || prev.segment } : {}),
              ...(prev.status || rd.previousStatus ? { account_status: rd.previousStatus || prev.status } : {}),
            }).catch(() => {});
          } else if (rd.type === 'orderUpdate' && prev.raw_id && prev.status) {
            await apiUpdateOrder(prev.raw_id, { status: prev.status }).catch(() => {});
          }
        }
        const undoEntry = createAuditEntry(
          'audit.undo',
          targetLog?.target || String(logId),
          `Undid ${targetLog?.action || 'action'} (${logId})`,
          targetLog?.revertData ? { ...targetLog.revertData, revertedLogId: logId } : null
        );
        if (res?.undo_log_id) {
          undoEntry.id = res.undo_log_id;
        } else {
          emitAudit(undoEntry);
        }
        set((state) => ({
          auditLogs: [
            undoEntry,
            ...(state.auditLogs || []).map((l) =>
              l.id === logId ? { ...l, status: 'undone', reversible: false } : l
            ),
          ],
        }));
        if (res) {
          await get().fetchSupabaseData?.();
        }
        return true;
      },

      redoLogAction: async (logId) => {
        const targetLog = (get().auditLogs || []).find((l) => l.id === logId);
        const isLocalId = /^log-/i.test(String(logId || ''));
        let res = null;
        if (!isLocalId) {
          try {
            res = await redoAuditLogAction(logId);
          } catch (err) {
            const msg = String(err?.message || '').toLowerCase();
            if (!targetLog || (!msg.includes('not found') && err?.status !== 404)) {
              throw err;
            }
          }
        }
        const redoEntry = createAuditEntry(
          'audit.redo',
          targetLog?.target || String(logId),
          `Redid ${targetLog?.action || 'action'} (${logId})`
        );
        if (res?.redo_log_id) {
          redoEntry.id = res.redo_log_id;
        } else {
          emitAudit(redoEntry);
        }
        set((state) => ({
          auditLogs: [
            redoEntry,
            ...(state.auditLogs || []).map((l) =>
              l.id === logId ? { ...l, status: 'redone' } : l
            ),
          ],
        }));
        if (res) {
          await get().fetchSupabaseData?.();
        }
        return true;
      },
    }),
    {
      name: 'cyberhub-dashboard-state-v16',
      storage: createJSONStorage(() => localStorage, { replacer: omitStoredPassword, reviver: omitStoredPassword }),
      version: 2,
      partialize: (state) => ({
        userProfile: { avatarFrame: state.userProfile?.avatarFrame },
        auditLogs: (state.auditLogs || []).slice(0, 100),
      }),
      migrate: (state) => ({
        userProfile: { avatarFrame: state?.userProfile?.avatarFrame },
        auditLogs: Array.isArray(state?.auditLogs) ? state.auditLogs.slice(0, 100) : [],
      }),
    }
  )
);
