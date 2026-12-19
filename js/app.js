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
  $('length').textContent = trip.days.length + (trip.days.length === 1 ? ' day' : ' days')
  $('days').innerHTML = trip.days.map((_, d) =>
    `<button data-day="${d}" aria-pressed="${d === day}">Day ${d + 1}</button>`).join('')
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
      <strong>${escape(s.name)}</strong><p>${escape(s.notes)}</p></div>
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
    trip.days.map((group, d) => `<h2>Day ${d + 1}</h2><div>${totals(group)}</div>` +
      group.map((s, i) => {
        const r = legs[stops.indexOf(s)]
        return `<p>${r ? escape(r.mode) + ' · ' + stats(r) + ' ' + escape(r.note || '') + '<br>' : ''}
<strong>${i + 1}. ${escape(s.name)}</strong> · ${s.category} · ${island(s)} (${s.lat}, ${s.lng})
${escape(s.notes)}</p>`
      }).join('')).join('')
}
window.onbeforeprint = printSummary
$('print').onclick = () => window.print()
initMap()
render('all')
