// Planner state, map, itinerary interactions, backups and printing.
import { sample, modes, categories, regions } from './data.js'
import { createRouter, preferred, crosses, island } from './routingService.js'

const $ = id => document.getElementById(id)
const router = createRouter()
const key = 'nusa.indonesia.v1'
const land = ['Car', 'Train', 'Bus']
const names = Object.keys(modes)
const choices = ['Auto', ...names]
const icon = name => `<i class="bi bi-${name}" aria-hidden="true"></i>`
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const badge = mode => `<span class="badge" style="--mode:${modes[mode].color}">${icon(modes[mode].icon)}${mode}</span>`
const duration = n => n < 60 ? n + ' min' : Math.floor(n / 60) + ' h ' + (n % 60 ? n % 60 + ' min' : '')
const stats = r => r.error ? escape(r.error) : `${r.km.toFixed(1)} km · ${duration(Math.ceil(r.minutes))}`
let timer
function toast(message) {
  clearTimeout(timer)
  $('toast').textContent = message
  $('toast').hidden = false
  timer = setTimeout(() => $('toast').hidden = true, 3500)
}

function validate(data) {
  const check = ok => { if (!ok) throw Error('Invalid trip') }
  check(data?.version === 1 && land.includes(data.land) && Array.isArray(data.days) && data.days.length)
  data.days.forEach(day => {
    check(Array.isArray(day))
    day.forEach(s => {
      check(typeof s?.name === 'string' && s.name.trim() && s.name.length <= 100)
      check(typeof s.notes === 'string' && s.notes.length <= 2000)
      check(Number.isFinite(s.lat) && Math.abs(s.lat) <= 90 && Number.isFinite(s.lng) && Math.abs(s.lng) <= 180)
      check(Object.keys(categories).includes(s.category) && regions.includes(s.region) && choices.includes(s.mode))
    })
  })
  return data
}

let trip = sample(), day = 0, stops = [], legs = [], generation = 0
try {
  const raw = localStorage.getItem(key)
  if (raw) trip = validate(JSON.parse(raw))
  $('saved').textContent = raw ? '✓ Saved locally' : 'Sample trip'
} catch {
  toast('Could not restore local data. Showing sample.')
}

let map, layers, pins, markers = new Map()
function initMap() {
  if (!window.L) { $('warning').hidden = false; return }
  map = L.map('map', { zoomControl: false, worldCopyJump: true }).setView([-8.3, 116.1], 7)
  L.control.zoom({ position: 'bottomright' }).addTo(map)
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map)
  let hasTile = false
  tiles.on('tileload', () => { hasTile = true; $('warning').hidden = true })
  tiles.on('tileerror', () => { if (!hasTile) $('warning').hidden = false })
  layers = L.layerGroup().addTo(map)
  pins = L.layerGroup().addTo(map)
  map.on('zoomend', drawPins)
  map.on('resize', () => fit())
  map.on('click', e => edit(null, e.latlng.wrap()))
}

const coords = s => [s.lat, s.lng]
function fit(all = false) {
  if (!map) return
  const group = all ? stops : trip.days[day]
  const points = group.map(coords)
  if (!all && group.length) {
    const prev = stops[stops.indexOf(group[0]) - 1]
    if (prev) points.push(coords(prev))
  }
  if (points.length) map.fitBounds(points, { paddingTopLeft: [42, 90], paddingBottomRight: [45, 50], maxZoom: 14, animate: false })
  else map.setView([-8.3, 116.1], 7)
}
function draw() {
  if (!map) return
  layers.clearLayers()
  markers.clear()
  const current = trip.days[day]
  legs.forEach((r, i) => {
    if (!r) return
    const active = current.includes(stops[i])
    const path = r.path || [coords(stops[i - 1]), coords(stops[i])]
    const line = L.polyline(path, {
      color: r.error ? '#626c75' : modes[r.mode].color,
      weight: active ? 5 : 3, opacity: active ? 1 : 0.55,
      dashArray: r.error || ['Flight', 'Ferry'].includes(r.mode) ? '8 9' : null
    }).addTo(layers)
    line.bindTooltip(badge(r.mode) + ' ' + stats(r))
    line.on('click', e => { L.DomEvent.stopPropagation(e.originalEvent); compare(i - 1, i) })
    line.options.bubblingMouseEvents = false
  })
  drawPins()
}

// Keep nearby stops legible in the regional overview.
function drawPins() {
  pins.clearLayers()
  markers.clear()
  const groups = []
  trip.days.forEach((group, d) => group.forEach((s, i) => {
    const point = map.project(coords(s))
    const nearby = map.getZoom() < 14 && groups.find(g => g.point.distanceTo(point) < 38)
    if (nearby) nearby.items.push({ s, d, i })
    else groups.push({ point, items: [{ s, d, i }] })
  }))
  for (const { items } of groups) {
    const { s, d, i } = items.find(item => item.d === day) || items[0]
    const active = d === day
    const cluster = items.length > 1
    const label = cluster ? items.length : active ? i + 1 : 'D' + (d + 1)
    const marker = L.marker(coords(s), {
      title: cluster ? items.length + ' stops · Zoom in' : s.name,
      zIndexOffset: active ? 1000 : 0,
      icon: L.divIcon({ className: '', iconSize: [36, 36],
        html: `<div class="pin ${active ? '' : 'other'} ${cluster ? 'cluster' : ''}">${label}</div>` })
    }).addTo(pins)
    marker.bindTooltip(items.map(t => 'Day ' + (t.d + 1) + ' · ' + escape(t.s.name)).join('<br>'))
    marker.on('click', () => {
      if (cluster) map.setView(coords(s), Math.min(14, map.getZoom() + 3))
      else edit(s)
    })
    items.forEach(item => markers.set(item.s, marker))
  }
}
function totals(group) {
  const routes = group.map(s => legs[stops.indexOf(s)]).filter(Boolean)
  const sum = field => routes.reduce((v, r) => v + (r[field] || 0), 0)
  const missing = routes.filter(r => r.error).length
  return `<span>${icon('geo-alt')}${group.length} stop${group.length === 1 ? '' : 's'}</span>
    <span>${icon('signpost-split')}${sum('km').toFixed(1)} km</span>
    <span>${icon('clock')}~${duration(Math.ceil(sum('minutes')))}</span>
    ${missing ? '<span>Partial · ' + missing + ' unavailable</span>' : ''}`
}
function switchers(ids, selected) {
  return ids.map(m => `<button style="--mode:${modes[m].color}" aria-pressed="${m === selected}" data-mode="${m}">${icon(modes[m].icon)}${m}</button>`).join('')
}
async function render(view = 'day') {
  const token = ++generation
  stops = trip.days.flat()
  const routes = await Promise.all(stops.map((s, i) => i ?
    router.route(stops[i - 1], s, preferred(stops[i - 1], s, trip.land)) : null))
  if (token !== generation) return
  legs = routes
  showBar()
  $('length').textContent = trip.days.length + (trip.days.length === 1 ? ' day' : ' days')
  $('days').innerHTML = trip.days.map((_, d) =>
    `<button data-day="${d}" aria-pressed="${d === day}">${localDateLabel(d)||'Day '+(d+1)}</button>`).join('')
  const active = $('days').children[day]
  $('days').scrollLeft = active.offsetLeft - $('days').firstElementChild.offsetLeft - 75
  $('modes').innerHTML = switchers(land, trip.land)
  $('compare').disabled = stops.length < 2
  const group = trip.days[day]
  $('list').innerHTML = group.map((s, i) => {
    const k = stops.indexOf(s), r = legs[k]
    const leg = r ? `<button class="leg" data-leg="${k}">${badge(r.mode)}
      <span>${i ? '' : 'From ' + escape(stops[k - 1].name) + ' · '}${stats(r)}
      ${r.note ? '<br>' + escape(r.note) : ''}</span>${icon('chevron-right')}</button>` : ''
    return `${leg}<div class="row" draggable="true" data-index="${i}">
      <i class="bi bi-grip-vertical grip" title="Drag to reorder"></i>
      <button class="num" data-action="show" title="Locate on map">${i + 1}</button>
      <div class="body"><span class="tag ${s.category}">${icon(categories[s.category])}${s.category}</span>
      <strong>${escape(s.name)}</strong><p style="display:block;white-space:normal;overflow:visible;max-height:none">${linkedNotes(s.notes)}</p></div>
      <div class="controls">
      <button data-action="up" aria-label="Move up" ${i ? '' : 'disabled'}>${icon('chevron-up')}</button>
      <button data-action="edit" aria-label="Edit or delete stop">${icon('pencil')}</button>
      <button data-action="down" aria-label="Move down" ${i === group.length - 1 ? 'disabled' : ''}>${icon('chevron-down')}</button>
      </div></div>`
  }).join('') || '<p class="empty">No stops yet. Pick a location on the map or add a destination below.</p>'
  $('totals').innerHTML = totals(group)
  draw()
  if (view !== 'keep') fit(view === 'all')
}
function save(message, view) {
  if(trip.dayDetails && /^(Day added|Default changed|Stop moved|Saved to Day|Stop deleted|Transport updated)/.test(message)) trip.reviewGuide=true
  try {
    localStorage.setItem(key, JSON.stringify(trip))
    $('saved').textContent = '✓ Saved locally'
  } catch {
    $('saved').textContent = 'Unsaved'
    message = 'Storage unavailable. Export JSON to keep changes.'
  }
  render(view)
  if (message) toast(message)
}

$('days').onclick = e => {
  if (!e.target.hasAttribute('data-day')) return
  day = Number(e.target.dataset.day)
  $('list').scrollTop = 0
  render()
}
$('newDay').onclick = () => {
  day = trip.days.push([]) - 1
  save('Day added', 'keep')
}
$('fit').onclick = () => fit(true)
$('modes').onclick = e => {
  const m = e.target.closest('button')?.dataset.mode
  if (!m) return
  trip.land = m
  save('Default changed. Custom legs stay selected.', 'keep')
}
function move(i, j) {
  const group = trip.days[day]
  if (!group[i] || !group[j] || i === j) return
  group.splice(j, 0, group.splice(i, 1)[0])
  save('Stop moved', 'keep')
}
const list = $('list')
let dragging
list.ondragstart = e => {
  dragging = Number(e.target.closest('.row')?.dataset.index)
  e.dataTransfer.setData('text/plain', String(dragging))
}
list.ondragover = e => {
  e.preventDefault()
  list.querySelector('.over')?.classList.remove('over')
  e.target.closest('.row')?.classList.add('over')
}
list.ondragend = () => {
  dragging = undefined
  list.querySelector('.over')?.classList.remove('over')
}
list.ondrop = e => {
  e.preventDefault()
  move(dragging, Number(e.target.closest('.row')?.dataset.index))
}
list.onclick = e => {
  const button = e.target.closest('button')
  if (!button) return
  const k = Number(button.dataset.leg)
  if (k) return compare(k - 1, k)
  const i = Number(button.closest('.row').dataset.index)
  const s = trip.days[day][i]
  switch (button.dataset.action) {
    case 'show':
      if (map) {
        map.setView(coords(s), 14, { animate: false })
        markers.get(s).openTooltip()
        if (innerWidth <= 850) $('map').scrollIntoView()
      }
      break
    case 'edit': edit(s); break
    case 'up': move(i, i - 1); break
    case 'down': move(i, i + 1); break
  }
}

const form = $('destination'), fields = form.elements
let editing
function options(select, items) {
  select.replaceChildren(...items.map(t => new Option(t, t)))
}
options(fields.category, Object.keys(categories))
options(fields.region, regions)
options(fields.mode, choices)
function edit(s, point) {
  editing = s
  form.reset()
  fields.day.replaceChildren(...trip.days.map((_, d) => new Option('Day ' + (d + 1), d)))
  fields.day.value = s ? trip.days.findIndex(g => g.includes(s)) : day
  fields.place.value = s?.name || ''
  fields.category.value = s?.category || 'Attraction'
  for (const field of ['region', 'mode', 'notes', 'lat', 'lng']) {
    fields[field].value = s?.[field] ?? point?.[field]?.toFixed(6) ?? fields[field].value
  }
  $('title').textContent = s ? 'Edit destination' : 'Add Destination'
  $('remove').hidden = !s
  $('editor').showModal()
  fields.place.focus()
}
$('add').onclick = () => edit(null)
function detach() {
  const old = trip.days.find(g => g.includes(editing))
  old.splice(old.indexOf(editing), 1)
}
form.onsubmit = e => {
  e.preventDefault()
  const { place, category, lat, lng, region, mode, notes } = fields
  const stop = { name: place.value.trim(), category: category.value, lat: +lat.value, lng: +lng.value,
    region: region.value, mode: mode.value, notes: notes.value }
  day = Number(fields.day.value)
  const group = trip.days[day]
  if (group.includes(editing)) Object.assign(editing, stop)
  else {
    if (editing) detach()
    group.push(stop)
  }
  $('editor').close()
  save('Saved to Day ' + (day + 1) + ' · ' + island(stop))
}
$('remove').onclick = () => {
  if (!confirm('Delete this stop?')) return
  detach()
  $('editor').close()
  save('Stop deleted')
}
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close())

let selected, comparisonVersion = 0
function compare(i, j) {
  for (const id of ['from', 'to']) {
    let index = 0
    $(id).replaceChildren(...trip.days.flatMap((g, d) =>
      g.map(s => new Option('Day ' + (d + 1) + ' · ' + s.name, index++))))
  }
  $('from').value = i
  $('to').value = j
  updateComparison()
  $('comparison').showModal()
}
$('compare').onclick = () => {
  const i = Math.max(0, Math.min(stops.indexOf(trip.days[day][0]), stops.length - 2))
  compare(i, i + 1)
}
async function updateComparison(choice) {
  const token = ++comparisonVersion
  const i = +$('from').value, j = +$('to').value
  const a = stops[i], b = stops[j]
  $('apply').hidden = j !== i + 1
  $('apply').disabled = true
  $('results').textContent = i === j ? 'Choose two different stops.' : 'Calculating…'
  $('crossing').innerHTML = ''
  if (i === j) return
  selected = choice || (j === i + 1 ? preferred(a, b, trip.land) : crosses(a, b) ? 'Ferry' : trip.land)
  const rows = await Promise.all(names.map(m => router.route(a, b, m)))
  if (token !== comparisonVersion) return
  $('crossing').innerHTML = switchers(['Ferry', 'Flight'], selected)
  $('results').innerHTML = rows.map(r =>
    `<button class="result" data-mode="${r.mode}" style="--mode:${modes[r.mode].color}"
      aria-pressed="${selected === r.mode}" ${r.error ? 'disabled' : ''}>${badge(r.mode)}
      <span>${stats(r)} ${r.error ? '' : ' · ' + escape(r.cost)}<em>${escape(r.note || '')}</em></span></button>`
  ).join('')
  $('apply').disabled = !!rows.find(r => r.mode === selected).error
}
$('from').onchange = $('to').onchange = () => updateComparison()
$('results').onclick = $('crossing').onclick = e => {
  const mode = e.target.closest('button')?.dataset.mode
  if (mode) updateComparison(mode)
}
$('apply').onclick = () => {
  stops[+$('to').value].mode = selected
  $('comparison').close()
  save('Transport updated', 'keep')
}

document.addEventListener('click', e => {
  if (!e.target.closest('summary')) document.querySelector('details').open = false
})
$('export').onclick = () => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(trip, null, 2)], { type: 'application/json' }))
  link.download = 'indonesia-trip.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  toast('JSON export started')
}
$('import').onclick = () => $('file').click()
$('file').onchange = async e => {
  const file = e.target.files[0]
  if (!file) return
  e.target.value = ''
  try {
    const next = validate(JSON.parse(await file.text()))
    if (!confirm('Replace the current trip with this backup?')) return
    trip = next
    day = 0
    save('Trip imported', 'all')
  } catch { toast('Invalid backup. Current trip unchanged.') }
}
$('reset').onclick = () => {
  if (!confirm('Replace your itinerary with the sample trip?')) return
  trip = sample()
  day = 0
  save('Sample restored', 'all')
}
function printSummary() {
  $('paper').innerHTML = '<h1>Indonesia itinerary</h1><p>Estimated travel only. Transfers count on arrival day.</p>' +
    trip.days.map((group, d) => `<h2>Day ${d + 1} ${localDateLabel(d)}</h2><div>${totals(group)}</div>` +
      group.map((s, i) => {
        const r = legs[stops.indexOf(s)]
        return `<p>${r ? escape(r.mode) + ' · ' + stats(r) + ' ' + escape(r.note || '') + '<br>' : ''}
<strong>${i + 1}. ${escape(s.name)}</strong> · ${s.category} · ${island(s)} (${s.lat}, ${s.lng})
${linkedNotes(s.notes)}</p>`
      }).join('')).join('')
}
window.onbeforeprint = printSummary
$('print').onclick = () => window.print()
initMap()
render('all')

// Public route templates. Existing trip details and backups stay on the device.
function linkedNotes(value) {
  return value.split(/(https:\/\/[^\s<>"']+)/gi).map(t => {
    if (!/^https:\/\//i.test(t)) return escape(t)
    try {
      const url = new URL(t)
      return '<a style="color:#00665f;text-decoration:underline" target="_blank" rel="noopener noreferrer" href="' + escape(url.href).replaceAll('"','&quot;') + '">' + escape(url.hostname.replace(/^www\./,'')) + ' ↗</a>'
    } catch { return escape(t) }
  }).join('')
}
function islands(hike) {
  const coast='https://giligetaway.com/routes/'
  const dock='https://www.gilibookings.com/gili-getaway'
  const sanur='https://www.telagawajaadventures.com/tours/maruti-express-sanur-nusa-penida-banjar-nyuh-fast-boat/'
  const park='https://www.rinjaninationalpark.id/'
  const tour='https://sipkomodo.com/package-tour/'
  const video=id=>' https://www.youtube.com/watch?v='+id
  const at=region=>(name,lat,lng,notes='',category='Attraction',mode='Car')=>({region,name,lat,lng,notes,category,mode})
  const b=at('Bali'),n=at('Nusa Penida'),l=at('Lombok'),f=at('Flores'),k=at('Komodo')
  const base=f('Labuan Bajo',-8.493,119.877,'Stay near the waterfront. Confirm pickup and park entry with your operator. '+tour,'Hotel')
  const hotel=trip.days.flat().find(s=>s.category==='Hotel' && island(s)==='Nusa Penida' || (s===trip.days[0].at(-1) && island(s)==='Nusa Penida' && s.category==='Attraction' && /suite|hotel|villa|stay|resort/i.test(s.name)))
  const stay=hotel?{...hotel,category:'Hotel',mode:'Car',region:'Nusa Penida'}:n('North coast stay',-8.675,115.516,'Two nights in one base. Replace with your hotel.','Hotel')
  const village=l('Sembalun',-8.363,116.533,'Allow 1½–2 h from Tetebatu. Check park notices before visiting. '+park,'Hotel')
  const air=[
    l('Lombok Airport · LOP',-8.757,116.277,'From Sembalun allow 2½–3 h driving plus 2 h at the airport. Check direct service first. https://www.flightsfrom.com/LOP-LBJ','Airport'),
    f('Komodo Airport · LBJ',-8.486,119.89,'Direct flight about 75 min. Allow 15–30 min to town.','Airport','Flight'),base]
  const days=[
    [b('Bali Airport · DPS',-8.748,115.167,'Allow time for immigration, bags and 45–90 min to Sanur. If late, sleep in Bali and shift the trip a day.','Airport'),
    b('Sanur Harbour',-8.674,115.263,'Arrive 60 min early. Check last departure. '+sanur,'Port'),
    n('Banjar Nyuh · arrivals',-8.673,115.49,'Maruti crossing about 45 min. If early, move west coast stops here.'+video('0BEjFXTbJXo'),'Port','Ferry'),stay],
    [n('Angel’s Billabong',-8.733,115.449,'Start early. View from above.'),
    n('Broken Beach',-8.732,115.451,'Walk from Angel’s Billabong.'),
    n('Kelingking viewpoint',-8.751,115.474,'Viewpoint only. Allow 1–1½ h to the east.'),
    n('Diamond Beach',-8.775,115.62,'East coast viewpoint. Skip if delayed or move here on a separate day.'),{...stay}],
    [n('Buyuk Harbour · departures',-8.674,115.542,'Confirm check-in pin on ticket. Arrive by 08:15 for the listed 09:15 sailing. '+dock+' '+coast,'Port'),
    l('Senggigi jetty',-8.498,116.045,'Gili Getaway lists 11:00 arrival via Gili Gede. Allow 2–2½ h to the south. '+coast,'Port','Ferry'),
    l('Selong Belanak',-8.87,116.161,'Choose one beach if delayed.'+video('4rZLj5vwkhE')),
    l('Mawun Beach',-8.899,116.229,'Optional before Kuta.'),
    l('Kuta Lombok',-8.892,116.28,'First Lombok night. Secret Gilis need an extra day.','Hotel')],
    [l('Tetebatu',-8.553,116.42,'Allow 1½–2 h from Kuta. Choose a rice walk or local waterfall if open.'),
    l('Bukit Selong',-8.367,116.541,'Check local access. Skip if closed or short on daylight. https://lomboktravel.com/destinations/sembalun/getting-there/'),village],
    ...(hike?[[{...village,name:'Rinjani · guided ascent from Sembalun',category:'Attraction',notes:'Trailhead pin only. Full day on foot to rim camp. Confirm opening, guide, permits, fitness and age rules. '+park+' https://rinjanitrekking.id/2-days-1-nights-rinjani-trekking-summit/'+video('YSy8kbiUTeY')}],
    [{...village,name:'Summit attempt · return to Sembalun',notes:'Pre-dawn start and long descent on foot. Sleep here. No flight today.'}]]:[]),
    air,
    [f('Labuan Bajo harbour',-8.49,119.875,'Full-day speedboat, allow 9–11 h. Confirm exact pier, weather, ranger and fees. '+tour+video('t0Lt8sXBYsA'),'Port'),
    k('Padar Island',-8.648,119.574,'Guided tour stops are approximate. Operator sets sequence.','Attraction','Ferry'),
    k('Long Pink Beach · Padar',-8.633,119.558,'Confirm which beach is included.','Attraction','Ferry'),
    k('Loh Liang · Komodo Island',-8.59,119.5,'Ranger walk. Confirm Komodo Island specifically.','Attraction','Ferry'),
    f('Labuan Bajo · tour return',-8.49,119.875,'Additional snorkel stops depend on conditions.','Port','Ferry')],
    [{...base,name:'Labuan Bajo · weather buffer',notes:'Keep free for a delayed boat. Alternative to flying from Lombok: 4 days sailing via Sumbawa, seasonal only. https://www.komodoluxury.com/tour-packages/lombok-tour-packages/lombok-to-komodo/'+video('b2Ys-JhGE9I')}]
  ]
  while(days.length<10) days.push([])
  return validate({version:1,land:trip.land,days:days.concat(trip.days.slice(10))})
}
const previousKey=key+'.beforeIslands'
const panel=document.createElement('dialog')
panel.innerHTML='<h2>Penida to Komodo</h2><p>Two nights on Penida, then Kuta and Sembalun. Fly to Flores for a guided Komodo day trip. Use the times in the notes for boats and hikes. Map times are rough estimates.</p><p>Replace days 1–10 and keep later days. The first original plan stays backed up on this browser. Export any later edits before switching.</p><div style="display:grid;gap:10px"><button class="primary">Coast route · 7 days + 3 free</button><button>Rinjani route · 9 days + 1 free</button><button>Restore original trip</button><button>Cancel</button></div>'
document.body.append(panel)
const opener=document.createElement('button')
opener.textContent='Penida to Komodo'
document.querySelector('.menu').prepend(opener)
const [fast,trek,undo,cancel]=panel.querySelectorAll('button')
opener.onclick=()=>{undo.disabled=!localStorage.getItem(previousKey);panel.showModal()}
cancel.onclick=()=>panel.close()
function switchPlan(variant) {
  try {
    const next=variant==='undo'?validate(JSON.parse(localStorage.getItem(previousKey))):islands(variant==='trek')
    if(!localStorage.getItem(previousKey))localStorage.setItem(previousKey,JSON.stringify(trip))
    localStorage.setItem(key,JSON.stringify(next))
    trip=next
    day=0
    panel.close()
    save('Itinerary saved locally','all')
  } catch { toast('Could not switch trips. Check browser storage.') }
}
fast.onclick=()=>switchPlan('coast')
trek.onclick=()=>switchPlan('trek')
undo.onclick=()=>switchPlan('undo')

function localDateLabel(d) {
  if(typeof trip.startDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(trip.startDate)) return ''
  const date=new Date(trip.startDate+'T12:00:00Z')
  if(!Number.isFinite(+date)) return ''
  date.setUTCDate(date.getUTCDate()+d)
  return date.toLocaleDateString('en-AU',{day:'numeric',month:'short',timeZone:'UTC'})
}
function roundTrip(startDate,arrival,count) {
  const [inbound,west,south,east,flight,boat,buffer]=islands(false).days
  const stay=west.pop(),diamond=west.pop(),village=east.pop(),hill=east.pop()
  const bali=(name,lat,lng,notes,category='Attraction',mode='Car')=>({name,lat,lng,notes,category,mode,region:'Bali'})
  const ferry='https://www.ticketboat.id/fastboat.php?id=4&lang=en'
  inbound[0].notes='Scheduled arrival '+arrival+' · '+count+' travellers. Allow 1–2 h for bags and border checks, then 45–90 min by spacious van to Sanur.'
  inbound[1].notes='Target 16:00 check-in for the listed 17:00 Angel Billabong boat. Verify before booking. If delayed, sleep in Sanur and combine Penida sights the next day. '+ferry
  inbound[2].notes='Scheduled arrival 17:45. Arrange hotel pickup. '+ferry
  stay.notes='Three nights on Penida. '+stay.notes
  west[2].notes='Viewpoint only. Allow time for the return drive.'
  diamond.notes='Head east early. Allow 60–90 min each way from the west.'
  const kuta=south.at(-1)
  kuta.notes='Two nights in Kuta. Confirm luggage space for the whole group.'
  const tet=east[0]
  tet.notes='Allow 1½–2 h from Kuta. Rice walks and overnight stay. Check trail access locally.'
  village.notes='Allow 1½–2 h from Tetebatu. Stay in the valley. Check park access. https://www.rinjaninationalpark.id/'
  flight[0].notes='Leave Sembalun by 08:30 for a 14:30 flight if offered. Allow 3 h driving plus check-in. https://www.flightsfrom.com/LOP-LBJ'
  const ubud=bali('Ubud',-8.507,115.262,'Allow 1½–2½ h from DPS. Suggested base for two nights.','Hotel')
  const sanur=bali('Sanur',-8.69,115.263,'Suggested south Bali base. Keep final days flexible.','Hotel')
  const days=[inbound,[...west,{...diamond,name:'Crystal Bay',lat:-8.715,lng:115.46,notes:'Optional sunset stop.'},stay],
    [diamond,{...diamond,name:'Atuh Beach viewpoint',lat:-8.773,lng:115.621,notes:'Optional in good weather.'},{...stay}],south,
    [{...kuta,name:'Tawun harbour · Secret Gilis',lat:-8.747,lng:116.017,category:'Port',notes:'Allow about 2 h each way from Kuta. Arrange a return snorkel boat with a local operator if conditions permit. Confirm pickup pier.'},{...kuta}],
    [tet],[hill,village],flight,boat,buffer,
    [{...flight[1],mode:'Car',notes:'Allow 2 h to check in. Confirm direct Bali service. https://www.flightsfrom.com/LBJ-DPS'},bali('Bali Airport · DPS',-8.748,115.167,'About 70–90 min from Labuan Bajo.','Airport','Flight'),ubud],
    [bali('Tegallalang rice terraces',-8.433,115.279,'Optional morning visit.'),{...ubud}],
    [sanur],[{...sanur,name:'South Bali · free day',notes:'Flexible beach or shopping day.'}],[{...sanur,name:'Sanur · final night',notes:'Confirm flight time and airport transfer.'}],
    [{...inbound[0],mode:'Car',notes:'Departure time to confirm. For international flights plan to reach DPS 3 h early, plus road time.'}]]
  return validate({version:1,land:trip.land,startDate,days:days.concat(trip.days.slice(16))})
}
const setup=document.createElement('dialog')
setup.innerHTML='<form><h2>Bali return · 16 days</h2><label>Start date<input type="date" required name="start"></label><label>Arrival time in Bali<input type="time" required name="arrival"></label><label>Travellers<input type="number" name="people" min="1" max="99" required></label><p>Replaces days 1–16. The previous itinerary is saved in this browser.</p><div class="actions"><button type="button">Cancel</button><button class="primary">Save 16 days</button></div></form>'
document.body.append(setup)
const startRound=document.createElement('button')
startRound.textContent='Bali return · 16 days'
document.querySelector('.menu').prepend(startRound)
const oldRound=key+'.beforeRound'
const restoreRound=document.createElement('button')
restoreRound.textContent='Restore pre-return itinerary'
document.querySelector('.menu').append(restoreRound)
restoreRound.hidden=!localStorage.getItem(oldRound)
restoreRound.style.display=restoreRound.hidden?'none':''
restoreRound.onclick=()=>{
  if(!confirm('Replace this itinerary with the previous local trip?'))return
  trip=validate(JSON.parse(localStorage.getItem(oldRound)));day=0;save('Previous itinerary restored','all')
}
startRound.onclick=()=>setup.showModal()
setup.querySelector('button').onclick=()=>setup.close()
setup.querySelector('form').onsubmit=e=>{
  e.preventDefault()
  const v=e.target.elements
  const next=roundTrip(v.start.value,v.arrival.value,v.people.value)
  localStorage.setItem(oldRound,JSON.stringify(trip))
  localStorage.setItem(key,JSON.stringify(next))
  restoreRound.hidden=false;restoreRound.style.display=''
  trip=next;day=0;setup.close();save('Return trip saved','all')
}

const planBar=document.createElement('div')
document.querySelector('.intro').append(planBar)
const planDialog=document.createElement('dialog')
planDialog.id='tripGuide'
document.body.append(planDialog)
const planStyle=document.createElement('style')
planStyle.textContent=`
#tripGuide{width:min(600px,94vw);max-height:86dvh;line-height:1.5;overflow:auto}
#tripGuide h2{margin:0;font-size:21px}#tripGuide h3{font-size:16px;margin:18px 0 6px}
#tripGuide p{margin:5px 0 10px;font-size:14px;color:#395452}
#tripGuide a{display:block;color:#006b60;font-size:14px;margin:10px 0;overflow-wrap:anywhere}
#tripGuide table{width:100%;font-size:13px;font-variant-numeric:tabular-nums;border-collapse:collapse}
#tripGuide td,#tripGuide th{text-align:right;padding:7px 2px;border-bottom:1px solid #dde9e5}
#tripGuide :is(td,th):first-child{text-align:left}
#tripGuide .summary{padding:12px;background:#eaf6f0;border-radius:12px;margin-top:12px}
#tripGuide textarea{width:100%;height:140px}
#tripGuide .closeGuide{float:right;position:sticky;top:0;background:white}
.guideBar{display:flex;gap:5px;margin-top:8px}
.guideBar button{flex:1;padding:7px 3px;color:#006459;background:#edf7f3;font-size:13px}
`
document.head.append(planStyle)
const selectedGuide=()=>trip.dayDetails?.[day]
function showBar(){
 const d=selectedGuide()
 planBar.className=d?'guideBar':''
 planBar.innerHTML=d?'<button>Day guide</button><button>Food &amp; links</button><button>Budget</button>':''
 Array.from(planBar.children).forEach((el,i)=>el.onclick=()=>guide(i))
}
function modal(title,body){
 planDialog.innerHTML='<button class="closeGuide">Close</button><h2>'+escape(title)+'</h2>'+body
 planDialog.querySelector('button').onclick=()=>planDialog.close()
 planDialog.showModal();planDialog.scrollTop=0
}
function guide(i){
 const d=selectedGuide(),f=d.food||{},p=x=>'<p>'+escape(x??'')+'</p>'
 const item=(label,x)=>x?'<h3>'+label+'</h3>'+p(x):''
 const date=localDateLabel(day)||'Day '+(day+1)
 const warn=trip.reviewGuide?'<p>Route edited. Recheck guide times and budget against your stops.</p>':''
 if(i===0)return modal(date+' · Day guide',warn+'<div class="summary">'+escape(d.start)+' → '+escape(d.end)+'</div>'+item('Timing',d.plan)+item('If delayed',d.bufferNotes)+item('Overnight',d.overnight)+p(d.hotelRationale)+p('Map travel times are estimates. Confirm departures and pickup pins.'))
 if(i===1){
 let links=''
 for(const id of Array.isArray(d.verifiedSources)?d.verifiedSources:[]){
 const source=trip.verifiedSources?.[id]
 if(!source||!/^https:\/\//i.test(source.url))continue
 const a=document.createElement('a')
 a.href=source.url;a.target='_blank';a.rel='noopener noreferrer'
 a.textContent=(source.creator?source.creator+' · ':'')+source.title+' ↗'
 links+=a.outerHTML
 }
 return modal(date+' · Food & links',item('Today',f.override)+item('Breakfast and coffee',f.breakfast)+item('Lunch options',f.lunch)+item('Dinner options',f.dinner)+item('For the group',f.dietary)+'<h3>Hotels, guides and transport</h3>'+links)
 }
 function prices(m){
 if(!m?.groupIDR)return ''
 const fmt=n=>Number(n).toLocaleString('en-AU')
 return '<table><thead><tr><th>IDR</th><th>Group</th><th>Each</th></tr></thead><tbody>'+Object.entries(m.groupIDR).map(([k,n])=>'<tr><td>'+escape(k)+'</td><td>'+fmt(n)+'</td><td>'+fmt(m.perPersonIDR?.[k])+'</td></tr>').join('')+'</tbody></table><div class="summary">A$'+fmt(m.groupAUD)+' group · A$'+fmt(m.perPersonAUD)+' each</div>'
 }
 modal(date+' · Budget',warn+prices(d.estimatedCost)+'<h3>Whole trip</h3>'+prices(trip.budget)+(Array.isArray(trip.assumptions)?trip.assumptions.map(p).join(''):''))
}
const priorKey=key+'.beforePaste'
function action(label,fn){
 const el=document.createElement('button');el.textContent=label;el.onclick=fn
 document.querySelector('.menu').prepend(el);return el
}
const restorePaste=action('Restore before paste',()=>{
 if(!confirm('Restore the trip saved before your last paste?'))return
 trip=validate(JSON.parse(localStorage.getItem(priorKey)));day=0;save('Trip restored','all')
})
restorePaste.style.display=localStorage.getItem(priorKey)?'block':'none'
action('Paste itinerary',()=>{
 modal('Paste itinerary','<label>Trip JSON<textarea spellcheck="false"></textarea></label><p>Replace this itinerary and keep a backup in this browser.</p><button class="primary">Apply itinerary</button><p role="alert"></p>')
 planDialog.querySelector('.primary').onclick=()=>{
 try{
 const next=validate(JSON.parse(planDialog.querySelector('textarea').value))
 localStorage.setItem(priorKey,JSON.stringify(trip))
 localStorage.setItem(key,JSON.stringify(next))
 trip=next;day=0;restorePaste.style.display='block';planDialog.close();planDialog.replaceChildren();save('Itinerary saved','all')
 }catch{planDialog.querySelector('[role=alert]').textContent='Check your JSON and browser storage.'}
 }
})

action('Preview saved trips',()=>{
 modal('Saved trips','<label>Itinerary<select id="tripVersions"></select></label><p>Read-only preview. Use Paste itinerary to load a copy.</p><label>Itinerary JSON<textarea readonly style="height:46vh;font:13px monospace"></textarea></label>')
 const select=$('tripVersions'),area=planDialog.querySelector('textarea')
 const versions=[['Current',trip]]
 for(const [label,id] of [['Original',previousKey],['Before return',oldRound],['Before paste',priorKey]]){
   try{const raw=localStorage.getItem(id);if(raw)versions.push([label,validate(JSON.parse(raw))])}catch{}
 }
 versions.forEach(([label],i)=>select.add(new Option(label,i)))
 select.onchange=()=>{area.value=JSON.stringify(versions[select.selectedIndex][1],null,2);area.scrollTop=0}
 select.onchange()
})


// Local, opt-in revision for the two-night Penida route. Never uploads a saved trip.
const penidaBackupKey = key+'.beforePenidaVilla'
const villaListing = 'https://www.booking.com/hotel/id/villa-ananda-paradise.html'
const villaMap = 'https://www.google.com/maps/search/?api=1&query=Villa+Ananda+Paradise+Nusa+Penida&query_place_id=ChIJ9UknBABx0i0RxBM6HfsqYtc'
const penidaBoat = 'https://www.wijayabuyuk.com/schedule/'
function revisePenidaVilla(original, quotedTotal) {
  const next=JSON.parse(JSON.stringify(original))
  const ds=next.days
  if(ds.length<4) throw Error('Open your existing island-hopping itinerary first.')
  const isPlace=(s,r)=>s.region===r
  const isHotel=s=>s.category==='Hotel'
  const oldVilla=s=>isHotel(s)&&isPlace(s,'Nusa Penida')
  const ferryOut=s=>s.category==='Port'&&isPlace(s,'Nusa Penida')
  const ferryIn=s=>s.category==='Port'&&isPlace(s,'Lombok')&&/senggigi|bangsal/i.test(s.name)
  const lodge=ds[3].find(s=>isHotel(s)&&isPlace(s,'Lombok')&&/rinjani|senaru/i.test(s.name))
  if(!ds[0].some(oldVilla)||!ds[1].some(oldVilla)||!ds[2].some(oldVilla)||!ds[3].some(ferryOut)||!ds[3].some(ferryIn)||!lodge)
    throw Error('This update needs the current three-night Penida itinerary followed by your Senaru hotel on Day 4. No changes made.')
  if(ds[0].concat(ds[1],ds[2]).filter(oldVilla).some(s=>s.name==='Villa Ananda Paradise'))
    throw Error('Villa Ananda Paradise is already in this itinerary. Restore the backup before reapplying.')
  const villa={name:'Villa Ananda Paradise',region:'Nusa Penida',category:'Hotel',mode:'Car',lat:-8.7295692,lng:115.5169456,notes:'Two-night stay in Klumpu. Four bedrooms and bathrooms, private pool. Book for the group; confirm price, cancellation, breakfast and late pickup. About 25 min to Kelingking per host. '+villaListing+' '+villaMap}
  const departure={name:'Buyuk Harbour',region:'Nusa Penida',category:'Port',mode:'Car',lat:-8.674,lng:115.544,notes:'Target 12:30 check-in for 13:30 Wijaya Buyuk to Bangsal (listed 15:45 arrival). Rp375,000 per passenger on published schedule; confirm dated tickets, exact pier and weather. '+penidaBoat}
  const arrival={name:'Bangsal Harbour',region:'Lombok',category:'Port',mode:'Ferry',lat:-8.393,lng:116.100,notes:'Listed arrival 15:45; allow time to unload and meet your driver. Prearrange a spacious private van to Senaru (about 1.5–2 hours).'}
  const east=s=>/diamond|atuh|thousand island|rumah pohon|tree house/i.test(s.name)
  const westPriority=s=>/kelingking/i.test(s.name)?0:/broken/i.test(s.name)?1:/billabong/i.test(s.name)?2:/crystal bay/i.test(s.name)?3:4
  const west=ds[1].filter(s=>!oldVilla(s)&&!east(s))
  const moved=ds[1].filter(s=>!oldVilla(s)&&east(s))
  // Keep any custom/unknown stops, only moving explicitly east-side entries.
  const eastStops=ds[2].filter(s=>!oldVilla(s)).concat(moved)
  if(!eastStops.some(east)) throw Error('No east Penida sights found. No changes made.')
  const uniqueEast=eastStops.filter((s,i,a)=>a.findIndex(t=>t.name===s.name&&t.lat===s.lat&&t.lng===s.lng)===i)
  const eastPriority=s=>/diamond/i.test(s.name)?0:/atuh/i.test(s.name)?1:2
  const senaru={...lodge,mode:'Car',notes:'Two nights near Rinjani. Arrival tonight after Bangsal transfer; tomorrow waterfalls if conditions permit. '+String(lodge.notes||'').slice(0,1000)}
  ds[0]=ds[0].filter(s=>!oldVilla(s)).concat({...villa})
  ds[1]=west.sort((a,b)=>westPriority(a)-westPriority(b)).concat({...villa})
  ds[2]=uniqueEast.sort((a,b)=>eastPriority(a)-eastPriority(b)).concat(departure,arrival,{...senaru})
  // Transfer is now on Day 3. Retain every other existing Day 4 stop and finish at the same lodge.
  ds[3]=ds[3].filter(s=>!ferryOut(s)&&!ferryIn(s)&&s!==lodge).concat({...senaru})
  // Replace stale timing in existing first-stop notes without losing saved point names or coordinates.
  const plans=[
    'Arrival day: DPS → Sanur → Banjar Nyuh. Allow immigration and traffic; aim to check in by 16:00 for the listed 17:00 boat. Allow 30–45 min for the inland villa pickup; arrange late check-in.',
    'West coast loop: start 07:00, Kelingking viewpoint first, then Broken Beach and Angel’s Billabong (walk between them). Optional Crystal Bay if already in your saved plan and conditions allow; return to the villa.',
    'Check out by 06:30 with luggage in your driver’s vehicle. Diamond and Atuh viewpoints only; leave the east coast by 10:30 at the latest and reach Buyuk by 12:30. Ferry 13:30–15:45 listed; private van to Senaru, dinner and check-in.',
    'Senaru waterfall day and recovery. Visit saved waterfalls only if trails are open and safe. Return to the same lodge. Keep the following days unchanged.'
  ]
  const buffers=[
    'If the last ferry is missed or cancelled, sleep in Sanur and take the first safe boat next morning.',
    'Skip extra viewpoints in heavy rain; do not descend exposed cliffs or enter rough water.',
    'Prioritise ferry check-in. If late or roads are unsafe, skip east sights. If the crossing is cancelled, stay Penida and use Day 4 as transfer buffer.',
    'If the boat was cancelled yesterday, use today for the transfer and skip waterfalls if necessary; avoid driving mountain roads after dark.'
  ]
  ds.slice(0,4).forEach((group,i)=>{
    if(group.length) group[0]={...group[0],notes:plans[i]+'\nFallback: '+buffers[i]+(i===2?'\n'+penidaBoat:'')+(i===0&&/\b\d{1,2}:\d{2}\s*(?:DPS|arrival)/i.test(group[0].notes)?'\nOriginal scheduled arrival: '+group[0].notes.match(/\b\d{1,2}:\d{2}\s*(?:DPS|arrival)/i)[0]:'')}
  })
  if(Array.isArray(next.dayDetails)&&next.dayDetails.slice(0,4).length===4&&next.dayDetails.slice(0,4).every(Boolean)){
    const details=next.dayDetails
    next.verifiedSources=next.verifiedSources||{}
    const refs=next.verifiedSources
    const addSource=(title,url)=>{
      const id=String(Math.max(-1,...Object.keys(refs).map(Number).filter(Number.isFinite))+1)
      refs[id]={title,url}; return id
    }
    const roomRef=addSource('Villa Ananda Paradise · Booking.com',villaListing)
    const boatRef=addSource('Wijaya Buyuk official ferry schedule',penidaBoat)
    const mapRef=addSource('Villa Ananda Paradise location',villaMap)
    const startNames=[ds[0][0].name,villa.name,villa.name,lodge.name]
    const ends=[villa.name,villa.name,lodge.name,lodge.name]
    for(let i=0;i<4;i++){
      const prior=details[i]
      const keepRefs=(prior.verifiedSources||[]).filter(id=>!(/dewi premier|green coco|gili getaway|ped neighbourhood/i.test(refs[id]?.title||'')||/thedewipremier|giligetaway/i.test(refs[id]?.url||'')))
      details[i]={...prior,start:startNames[i],end:ends[i],overnight:ends[i],
        hotelRationale:i<2?'Central Klumpu villa with four bedrooms, pool and easy west-coast access. Two nights.':'Two consecutive nights near Senaru waterfalls, reducing backtracking.',
        plan:plans[i],bufferNotes:buffers[i],
        food:{...prior.food,breakfast:i===0?'Airport or on the road':i===2?'Arrange an early breakfast box':'Confirm villa/lodge breakfast',lunch:i===2?'Packed lunch or harbour café':'Local meal near today’s sights',dinner:i<2?'Prearrange dinner at or near the villa':'Rinjani Lodge or nearby restaurant',override:i===2?'Pack breakfast, lunch and water; dinner after reaching Senaru.':'Choose meals convenient to the route.'},
        verifiedSources:[...new Set([...keepRefs,...(i<=2?[roomRef,mapRef]:[]),...(i===2?[boatRef]:[])])]
      }
    }
    const groupKeys=['transport','rooms','activities','food']
    const validCosts=d=>d?.estimatedCost?.groupIDR&&groupKeys.every(k=>Number.isFinite(d.estimatedCost.groupIDR[k]))
    const count=Number(next.travellers)||1
    const assumed=next.budget?.groupIDR?.total/next.budget?.groupAUD
    const rate=Number.isFinite(assumed)&&assumed>1000?Math.round(assumed):11000
    const round=n=>Math.round(n*100)/100
    const oldCosts=details.slice(0,4).map(d=>d.estimatedCost?.groupIDR)
    const canBudget=details.every(validCosts)&&count>0
    if(canBudget){
      const villaTotal=Number.isFinite(quotedTotal)&&quotedTotal>0?quotedTotal:oldCosts[0].rooms+oldCosts[1].rooms
      const lodgeRate=oldCosts[3].rooms
      const makeCost=g=>{
        const subtotal=groupKeys.reduce((a,k)=>a+g[k],0)
        const reserve=Math.round(subtotal*.15)
        const groupIDR={...g,reserve,total:subtotal+reserve}
        return {groupIDR,perPersonIDR:Object.fromEntries(Object.entries(groupIDR).map(([k,v])=>[k,round(v/count)])),groupAUD:round(groupIDR.total/rate),perPersonAUD:round(groupIDR.total/rate/count)}
      }
      const amounts=oldCosts.map((g,i)=>Object.fromEntries(groupKeys.map(k=>[k,g[k]])))
      amounts[0].rooms=Math.floor(villaTotal/2);amounts[1].rooms=villaTotal-amounts[0].rooms
      amounts[2].rooms=lodgeRate
      amounts[2].transport=oldCosts[2].transport+375000*count+900000
      amounts[3].transport=350000
      for(let i=0;i<4;i++) details[i].estimatedCost=makeCost(amounts[i])
      const total={}
      for(const k of [...groupKeys,'reserve','total'])total[k]=details.reduce((sum,d)=>sum+(d.estimatedCost.groupIDR[k]||0),0)
      next.budget={...next.budget,groupIDR:total,perPersonIDR:Object.fromEntries(Object.entries(total).map(([k,v])=>[k,round(v/count)])),groupAUD:round(total.total/rate),perPersonAUD:round(total.total/rate/count)}
      next.assumptions=[...(next.assumptions||[]),'Penida villa: '+(quotedTotal>0?'entered quote':'previous two-night hotel allowance')+' Rp'+villaTotal.toLocaleString('en-AU')+' total; ferry Rp375,000 per person, Bangsal van Rp900,000, Senaru local transport Rp350,000 planning allowances. Extra Senaru night uses existing lodge allowance. Confirm availability, taxes and fares; no bookings.']
    }
    next.reviewGuide=true
  }
  next.changeLog=[...(next.changeLog||[]),'Two Penida nights at Villa Ananda Paradise; east viewpoints and Buyuk–Bangsal ferry on Day 3; two Senaru nights. Days 5 onward retained.']
  return validate(next)
}
function openPenidaVilla(){
  modal('Update Penida · two nights','<p>Replace the first three Penida nights with a two-night stay at Villa Ananda Paradise. Move the Lombok ferry to Day 3, arrive at Bangsal, and stay two nights near Senaru. Keep all other saved sights and Days 5 onward intact.</p><label>Villa total for both nights (IDR, optional)<input type="number" min="1" step="1" id="villaQuote" placeholder="Enter your booking quote"></label><p>If blank, retain your previous two-night accommodation allowance. Transport and lodging amounts are estimates. Your current itinerary will be backed up in this browser.</p><button class="primary">Apply Penida update</button><p role="alert"></p>')
  const hash=location.hash.match(/^#penida-villa(?:=(\d+))?$/)
  if(hash?.[1]) $('villaQuote').value=hash[1]
  planDialog.querySelector('.primary').onclick=()=>{
    try{
      const raw=$('villaQuote').value
      const quote=raw===''?0:Number(raw)
      if(!Number.isFinite(quote)||quote<0)throw Error('Enter a valid rupiah total.')
      const next=revisePenidaVilla(trip,quote)
      localStorage.setItem(penidaBackupKey,JSON.stringify(trip))
      localStorage.setItem(key,JSON.stringify(next))
      trip=next;day=0;restoreVilla.style.display='';planDialog.close()
      if(location.hash.startsWith('#penida-villa'))history.replaceState(null,'',location.pathname+location.search)
      save('Penida villa and route updated','all')
    }catch(e){planDialog.querySelector('[role=alert]').textContent=e.message||'Could not save changes.'}
  }
}
const restoreVilla=action('Restore before Penida villa update',()=>{
  if(!confirm('Restore the itinerary saved before the Penida villa update?'))return
  try{trip=validate(JSON.parse(localStorage.getItem(penidaBackupKey)));day=0;save('Previous itinerary restored','all')}catch{toast('Could not restore the backup.')}
})
restoreVilla.style.display=localStorage.getItem(penidaBackupKey)?'':'none'
action('Penida villa · two nights',openPenidaVilla)
if(/^#penida-villa(?:=\d+)?$/.test(location.hash))openPenidaVilla()
