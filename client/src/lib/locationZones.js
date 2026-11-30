/**
 * Authorized Malaysian Service Regions & Metro Hubs.
 * Used across Dispatch CommandCenter, Smart Orders, and Technicians Roster.
 */

export const MALAYSIAN_REGIONS = [
  { state: 'Kuala Lumpur', zone: 'Kuala Lumpur (Cheras / Ampang / Bukit Bintang)' },
  { state: 'Kuala Lumpur', zone: 'Kuala Lumpur (Bangsar / Mont Kiara / Kepong)' },
  { state: 'Selangor', zone: 'Selangor (Petaling Jaya / Subang Jaya / Sunway)' },
  { state: 'Selangor', zone: 'Selangor (Shah Alam / Klang / Kota Kemuning)' },
  { state: 'Selangor', zone: 'Selangor (Puchong / Cyberjaya / Putrajaya)' },
  { state: 'Selangor', zone: 'Selangor (Gombak / Rawang / Selayang)' },
  { state: 'Penang', zone: 'Penang (Georgetown / Bayan Lepas / Butterworth)' },
  { state: 'Johor', zone: 'Johor (Johor Bahru / Iskandar Puteri / Skudai)' },
  { state: 'Perak', zone: 'Perak (Ipoh / Taiping)' },
  { state: 'Melaka', zone: 'Melaka (Melaka Tengah / Ayer Keroh)' },
  { state: 'Negeri Sembilan', zone: 'Negeri Sembilan (Seremban / Nilai)' },
  { state: 'Pahang', zone: 'Pahang (Kuantan)' },
  { state: 'Kedah', zone: 'Kedah (Alor Setar / Sungai Petani)' },
  { state: 'Kelantan', zone: 'Kelantan (Kota Bharu)' },
  { state: 'Terengganu', zone: 'Terengganu (Kuala Terengganu)' },
  { state: 'Perlis', zone: 'Perlis (Kangar)' },
  { state: 'Sabah', zone: 'Sabah (Kota Kinabalu / Sandakan)' },
  { state: 'Sarawak', zone: 'Sarawak (Kuching / Miri)' },
  { state: 'Putrajaya', zone: 'Putrajaya (Federal Territory)' },
];

export const VALID_SERVICE_ZONES = [
  ...MALAYSIAN_REGIONS.map((r) => r.zone),
  'Klang Valley',
  'Kuala Lumpur',
  'Selangor',
  'Penang',
  'Johor',
  'Perak',
  'Melaka',
  'Negeri Sembilan',
  'Pahang',
  'Kedah',
  'Kelantan',
  'Terengganu',
  'Perlis',
  'Sabah',
  'Sarawak',
  'Putrajaya',
];

export const COVERAGE_ZONES = VALID_SERVICE_ZONES;

export function isValidServiceZone(zone) {
  if (!zone || typeof zone !== 'string') return false;
  const trimmed = zone.trim().toLowerCase();
  return VALID_SERVICE_ZONES.some((z) => z.toLowerCase() === trimmed);
}

export function getCanonicalServiceZone(zone) {
  if (!zone || typeof zone !== 'string') return null;
  const trimmed = zone.trim().toLowerCase();
  const matched = MALAYSIAN_REGIONS.find((r) => r.zone.toLowerCase() === trimmed);
  return matched ? matched.zone : null;
}

export function resolveServiceZone(zone) {
  if (!zone || typeof zone !== 'string') return '';
  const trimmed = zone.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();

  const exact = MALAYSIAN_REGIONS.find((r) => r.zone.toLowerCase() === lower);
  if (exact) return exact.zone;

  if (lower === 'kl' || lower === 'klang valley') {
    return MALAYSIAN_REGIONS[0].zone;
  }

  const byState = MALAYSIAN_REGIONS.find((r) => r.state.toLowerCase() === lower);
  if (byState) return byState.zone;

  const byToken = MALAYSIAN_REGIONS.find((r) => r.zone.toLowerCase().includes(lower));
  if (byToken) return byToken.zone;

  return trimmed;
}

