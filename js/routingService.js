// Local planning estimates. A provider may replace estimate() with an async adapter.
import { modes } from './data.js'

export function haversine(a, b) {
  const rad = Math.PI / 180
  const half = d => Math.sin(d * rad / 2) ** 2
  const h = half(a.lat - b.lat) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * half(a.lng - b.lng)
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
}

// Coarse hints only. Manual selections take precedence near straits.
export function island({ region, lat, lng }) {
  if (region !== 'Auto') return region
  const boxes = [
    ['Nusa Penida', -8.87, -8.65, 115.42, 115.66],
    ['Bali', -8.88, -8, 114.43, 115.72],
    ['Lombok', -9, -8, 115.82, 116.8],
    ['Sumbawa', -9.2, -8, 116.8, 119.22],
    ['Komodo', -8.85, -8.35, 119.34, 119.61],
    ['Flores', -9, -8, 119.8, 123.1],
    ['Java', -8.8, -5.85, 105.2, 114.46]
  ]
  return boxes.find(([, s, n, w, e]) => lat >= s && lat <= n && lng >= w && lng <= e)?.[0] || 'Other'
}

export function crosses(a, b) {
  return ![island(a), island(b)].includes('Other') && island(a) !== island(b)
}

export function preferred(a, b, land) {
  if (b.mode !== 'Auto') return b.mode
  if (!crosses(a, b)) return land
  return a.category === 'Airport' && b.category === 'Airport' ? 'Flight' : 'Ferry'
}

export function estimate(a, b, mode) {
  const x = island(a), y = island(b)
  const water = crosses(a, b)
  const road = mode === 'Car' || mode === 'Bus'
  if (water && (road || mode === 'Train')) return { mode, error: 'Island crossing required' }
  if (mode === 'Train' && (x !== y || !['Java', 'Sumatra'].includes(x)))
    return { mode, error: 'No rail assumed here' }
  const preset = modes[mode]
  const direct = haversine(a, b)
  // Short urban trips and hill roads use slower car/bus profiles.
  const hills = /bromo|lawang|kelingking/i.test(a.name + ' ' + b.name) || x === 'Nusa Penida'
  const speed = road ? (hills ? 19 : direct < 15 ? 24 : x === 'Java' ? 46 : 36)
    * (mode === 'Bus' ? 0.7 : 1) : preset.speed
  const km = direct * (road && hills ? 1.65 : preset.factor)
  const minutes = km ? Math.ceil(km / speed * 60 + (preset.wait || 0)) : 0
  let note = { Train: 'Possible rail region only · check stations',
    Bus: 'Check bus coverage', Ferry: 'Check ports and boats', Flight: 'Check airports and flights' }[mode] || ''
  if ([x, y].includes('Other')) note = 'Check island and crossing'
  return { mode, km, minutes, note, cost: preset.cost,
    path: [[a.lat, a.lng], [b.lat, b.lng]] }
}

// Inject an object with estimate(a,b,mode) returning a result or Promise.
export function createRouter(provider = { estimate }) {
  return { route: async (a, b, mode) => {
    const local = estimate(a, b, mode)
    if (local.error || provider.estimate === estimate) return local
    try {
      const result = await provider.estimate(a, b, mode)
      if (result?.error) return { mode, error: String(result.error) }
      if (![result?.km, result?.minutes].every(n => Number.isFinite(n) && n >= 0)) throw Error()
      if (result.path && (!Array.isArray(result.path) || result.path.length < 2 ||
        !result.path.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)))) throw Error()
      return { ...local, ...result, mode }
    } catch {
      return { ...local, note: 'Provider unavailable · local estimate' }
    }
  } }
}
