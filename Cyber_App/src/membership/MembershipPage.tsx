import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from '../appearance/primitives'
import { GlassCard } from '../shared/Glass'
import { Button, Message, Page } from '../shared/ui'
import { supabase } from '../../lib/supabase'

type TierItem = {
  id: string
  name: string
  monthly_rm: number
  annual_rm: number
  monthly_total_rm?: number
  annual_total_rm?: number
  appliances_covered: number
  included_visits_per_year: number
  diagnostic_fee: string
  labour: string
  parts: string
  sla_response: string
  repair_warranty: string
  waiting_period_days: number
}

const FALLBACK_TIERS: TierItem[] = [
  { id: 'member', name: 'Member', monthly_rm: 0, annual_rm: 0, monthly_total_rm: 0, annual_total_rm: 0, appliances_covered: 0, included_visits_per_year: 0, diagnostic_fee: 'Standard', labour: 'Standard', parts: 'Retail', sla_response: 'Standard queue', repair_warranty: '30 days', waiting_period_days: 0 },
  { id: 'essential', name: 'Essential', monthly_rm: 25, annual_rm: 249, monthly_total_rm: 27, annual_total_rm: 268.92, appliances_covered: 2, included_visits_per_year: 2, diagnostic_fee: 'Waived', labour: 'Included on covered visits', parts: '10% off', sla_response: '48h', repair_warranty: '90 days', waiting_period_days: 14 },
  { id: 'plus', name: 'Plus', monthly_rm: 59, annual_rm: 599, monthly_total_rm: 63.72, annual_total_rm: 646.92, appliances_covered: 5, included_visits_per_year: 4, diagnostic_fee: 'Waived', labour: 'Included on covered visits', parts: '15% off', sla_response: '24h priority', repair_warranty: '6 months', waiting_period_days: 21 },
  { id: 'premier', name: 'Premier', monthly_rm: 119, annual_rm: 1199, monthly_total_rm: 128.52, annual_total_rm: 1294.92, appliances_covered: 10, included_visits_per_year: 8, diagnostic_fee: 'Waived', labour: 'Included on covered visits', parts: '20% off + RM 800 cap/yr', sla_response: '12h priority', repair_warranty: '12 months', waiting_period_days: 30 },
]

const PLAN_RULES = [
  'Waiting period: 14 to 30 days before claims to prevent sign-up-then-claim abuse.',
  'Pre-existing faults: excluded; intake photos and appliance notes required at enrolment.',
  'Exclusions: cosmetic damage, misuse, unauthorised repair, and force majeure.',
  'Fair use: visit quota with annual rollover policy.',
  'Billing: auto-renewal with clear cancellation and pro-rata refund.',
  'Tax: 8% Malaysian SST applies to subscription invoices.',
]

export default function MembershipPage({
  onBack,
  onSubscribed,
}: {
  onBack: () => void
  onSubscribed?: (tierId: string) => void
}) {
  const [tiers, setTiers] = useState<TierItem[]>(FALLBACK_TIERS)
  const [currentTierId, setCurrentTierId] = useState('member')
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly')
  const [visitsRemaining, setVisitsRemaining] = useState(0)
  const [claimsEligibleAt, setClaimsEligibleAt] = useState<string | null>(null)
  const [savingTier, setSavingTier] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    const apiBase = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '')
    if (!apiBase) return
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession()
        const token = data.session?.access_token
        if (!token) return
        const [plansRes, meRes] = await Promise.all([
          fetch(`${apiBase}/api/membership/plans`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${apiBase}/api/membership/me`, { headers: { Authorization: `Bearer ${token}` } }),
        ])
        if (plansRes.ok) {
          const plansJson = await plansRes.json()
          if (Array.isArray(plansJson.tiers) && plansJson.tiers.length) {
            setTiers(plansJson.tiers)
          }
        }
        if (meRes.ok) {
          const meJson = await meRes.json()
          if (meJson?.tier?.id) setCurrentTierId(meJson.tier.id)
          if (meJson?.billing_cycle === 'annual' || meJson?.billing_cycle === 'monthly') {
            setBillingCycle(meJson.billing_cycle)
          }
          if (typeof meJson?.visits_remaining === 'number') setVisitsRemaining(meJson.visits_remaining)
          if (meJson?.claims_eligible_at) setClaimsEligibleAt(meJson.claims_eligible_at)
        }
      } catch {
        // Fallback tiers remain available offline
      }
    })()
  }, [])

  const handleSubscribe = async (tierId: string) => {
    setSavingTier(tierId)
    setNotice(null)
    try {
      const apiBase = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '')
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (apiBase && token) {
        const res = await fetch(`${apiBase}/api/membership/subscribe`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ tier_id: tierId, billing_cycle: billingCycle, auto_renew: true }),
        })
        if (res.ok) {
          const json = await res.json()
          setCurrentTierId(tierId)
          setVisitsRemaining(json.visits_remaining ?? 0)
          setClaimsEligibleAt(json.claims_eligible_at ?? null)
          onSubscribed?.(tierId)
          setNotice({
            kind: 'success',
            text: `Subscribed to ${json.tier?.name || tierId} (${billingCycle}). Total RM ${Number(json.invoice?.total_rm || 0).toFixed(2)} incl. 8% SST.`,
          })
          return
        }
      }
      setCurrentTierId(tierId)
      onSubscribed?.(tierId)
      setNotice({ kind: 'success', text: `Plan updated to ${tierId.toUpperCase()} (${billingCycle}).` })
    } catch {
      setNotice({ kind: 'error', text: 'Could not update subscription right now. Please try again.' })
    } finally {
      setSavingTier(null)
    }
  }

  const activeTier = tiers.find((t) => t.id === currentTierId) || tiers[0]

  return (
    <Page title="Membership & Plans" onBack={onBack}>
      <GlassCard style={s.summaryCard}>
        <Text style={s.kicker}>ACTIVE MEMBERSHIP</Text>
        <View style={s.summaryTop}>
          <Text style={s.summaryTier}>{activeTier.name}</Text>
          <Text style={s.summaryBadge}>{billingCycle.toUpperCase()}</Text>
        </View>
        <Text style={s.summaryMeta}>
          Covered appliances: {activeTier.appliances_covered} • Visits remaining: {visitsRemaining || activeTier.included_visits_per_year}/yr
        </Text>
        {claimsEligibleAt && (
          <Text style={s.waitText}>Claims eligible from: {claimsEligibleAt.slice(0, 10)}</Text>
        )}
      </GlassCard>

      <View style={s.cycleRow}>
        {(['monthly', 'annual'] as const).map((item) => {
          const active = billingCycle === item
          return (
            <Pressable key={item} onPress={() => setBillingCycle(item)} style={[s.cycleBtn, active && s.cycleBtnActive]}>
              <Text style={[s.cycleText, active && s.cycleTextActive]}>
                {item === 'monthly' ? 'Monthly Billing' : 'Annual (Save more)'}
              </Text>
            </Pressable>
          )
        })}
      </View>

      <Text style={s.disclaimer}>
        Illustrative starting prices. 8% Malaysian SST applies to subscription invoices.
      </Text>

      {notice && <Message text={notice.text} error={notice.kind === 'error'} />}

      {tiers.map((t) => {
        const isCurrent = t.id === currentTierId
        const basePrice = billingCycle === 'annual' ? t.annual_rm : t.monthly_rm
        const totalPrice = billingCycle === 'annual'
          ? (t.annual_total_rm ?? Number((basePrice * 1.08).toFixed(2)))
          : (t.monthly_total_rm ?? Number((basePrice * 1.08).toFixed(2)))
        return (
          <GlassCard key={t.id} style={[s.tierCard, isCurrent && s.tierCardActive]}>
            <View style={s.tierTop}>
              <View style={s.tierTitleRow}>
                <Text style={s.tierName}>{t.name}</Text>
                {isCurrent && <Text style={s.currentBadge}>CURRENT</Text>}
              </View>
              <Text style={s.tierPrice}>
                {basePrice === 0 ? 'Free' : `RM ${basePrice}/${billingCycle === 'annual' ? 'yr' : 'mo'}`}
              </Text>
            </View>
            {basePrice > 0 && (
              <Text style={s.tierTax}>RM {Number(totalPrice).toFixed(2)} incl. 8% SST</Text>
            )}
            <Text style={s.tierMeta}>
              {t.appliances_covered} appliances • {t.included_visits_per_year} visits/yr • SLA {t.sla_response}
            </Text>
            <Text style={s.tierMeta}>
              Diagnostic: {t.diagnostic_fee} • Parts: {t.parts} • Warranty: {t.repair_warranty}
            </Text>
            {t.waiting_period_days > 0 && (
              <Text style={s.waitText}>Waiting period: {t.waiting_period_days} days</Text>
            )}
            <View style={{ marginTop: 10 }}>
              <Button
                title={isCurrent ? 'Current Plan' : savingTier === t.id ? 'Subscribing…' : `Subscribe to ${t.name}`}
                disabled={isCurrent || savingTier !== null}
                onPress={() => void handleSubscribe(t.id)}
              />
            </View>
          </GlassCard>
        )
      })}

      <GlassCard style={s.rulesBox}>
        <Text style={s.rulesTitle}>Plan Rules & Terms</Text>
        {PLAN_RULES.map((rule) => (
          <Text key={rule} style={s.ruleLine}>• {rule}</Text>
        ))}
      </GlassCard>
    </Page>
  )
}

const s = StyleSheet.create({
  summaryCard: { padding: 16, borderRadius: 20, marginBottom: 14, borderWidth: 1, borderColor: '#F59E0B55' },
  kicker: { fontSize: 10, fontWeight: '700', color: '#F59E0B', letterSpacing: 1.4 },
  summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  summaryTier: { fontSize: 22, fontWeight: '700', color: '#F8FAFC' },
  summaryBadge: { fontSize: 10, fontWeight: '700', color: '#7DD3FC', backgroundColor: '#38BDF822', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  summaryMeta: { fontSize: 12, color: '#CBD5E1', marginTop: 6 },
  cycleRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  cycleBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: '#94A3B833', alignItems: 'center' },
  cycleBtnActive: { borderColor: '#38BDF8', backgroundColor: '#38BDF822' },
  cycleText: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  cycleTextActive: { color: '#7DD3FC' },
  disclaimer: { fontSize: 11, color: '#94A3B8', marginBottom: 10 },
  tierCard: { padding: 14, borderRadius: 18, borderWidth: 1, borderColor: '#94A3B82A', marginBottom: 10 },
  tierCardActive: { borderColor: '#10B981' },
  tierTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tierTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tierName: { fontSize: 16, fontWeight: '700', color: '#F8FAFC' },
  currentBadge: { fontSize: 9, fontWeight: '700', color: '#6EE7B7', backgroundColor: '#10B98126', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  tierPrice: { fontSize: 15, fontWeight: '700', color: '#FBBF24' },
  tierTax: { fontSize: 11, color: '#38BDF8', marginTop: 2 },
  tierMeta: { fontSize: 11.5, color: '#CBD5E1', marginTop: 4 },
  waitText: { fontSize: 11, color: '#FCD34D', marginTop: 4 },
  rulesBox: { padding: 14, borderRadius: 16, marginTop: 4, marginBottom: 20 },
  rulesTitle: { fontSize: 12, fontWeight: '700', color: '#E2E8F0', marginBottom: 6 },
  ruleLine: { fontSize: 11, color: '#94A3B8', lineHeight: 16, marginBottom: 3 },
})
