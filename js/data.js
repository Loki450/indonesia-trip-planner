// Fixed presets and a fresh, editable six-day demonstration trip.
export const modes = {
  Car:    { icon: 'car-front', color: '#00786e', speed: 36, factor: 1.32, cost: '$$' },
  Train:  { icon: 'train-front', color: '#7546ba', speed: 65, factor: 1.2, cost: '$$', wait: 20 },
  Bus:    { icon: 'bus-front', color: '#c05316', speed: 25, factor: 1.4, cost: '$', wait: 12 },
  Ferry:  { icon: 'water', color: '#1769c4', speed: 30, factor: 1.12, cost: '$', wait: 35 },
  Flight: { icon: 'airplane', color: '#b73377', speed: 600, factor: 1.05, cost: '$$$', wait: 120 }
}
export const categories = {
  Hotel: 'buildings', Attraction: 'camera', Airport: 'airplane', Port: 'life-preserver', Food: 'cup-hot'
}
export const regions = ['Auto', 'Bali', 'Nusa Penida', 'Java', 'Lombok', 'Sumbawa',
  'Flores', 'Komodo', 'Sumatra', 'Kalimantan', 'Sulawesi', 'Papua', 'Other']

export function sample() {
  const stop = (name, category, lat, lng, region, notes, mode = 'Auto') =>
    ({ name, category, lat, lng, region, notes, mode })
  return { version: 1, land: 'Car', days: [
    [
      stop('Sanur Beach', 'Attraction', -8.692, 115.265, 'Bali', 'Start with a sunrise walk.'),
      stop('Sukawati Art Market', 'Attraction', -8.608, 115.282, 'Bali', 'Look for local crafts.'),
      stop('Ubud', 'Food', -8.507, 115.262, 'Bali', 'Lunch near the palace.'),
      stop('Tegallalang Rice Terraces', 'Attraction', -8.431, 115.279, 'Bali', 'Afternoon walk through the terraces.')
    ], [
      stop('Sanur Harbour', 'Port', -8.674, 115.263, 'Bali', 'Check boat times.'),
      stop('Nusa Penida', 'Port', -8.673, 115.49, 'Nusa Penida', 'Arrive near Banjar Nyuh.'),
      stop('Kelingking Beach', 'Attraction', -8.751, 115.474, 'Nusa Penida', 'Visit the viewpoint.')
    ], [
      stop('Banjar Nyuh', 'Port', -8.673, 115.49, 'Nusa Penida', 'Return boat.'),
      stop('Sanur', 'Port', -8.674, 115.263, 'Bali', 'Transfer to the airport.'),
      stop('Denpasar Airport', 'Airport', -8.748, 115.167, 'Bali', ''),
      stop('Juanda Airport', 'Airport', -7.38, 112.787, 'Java', 'Arrange onward transport.', 'Flight'),
      stop('Cemoro Lawang', 'Hotel', -7.921, 112.964, 'Java', 'Stay near Bromo.')
    ], [
      stop('Mount Bromo', 'Attraction', -7.942, 112.953, 'Java', 'Confirm local access and jeep arrangements.'),
      stop('Surabaya', 'Hotel', -7.258, 112.75, 'Java', 'Overnight in town.')
    ], [
      stop('Juanda Airport', 'Airport', -7.38, 112.787, 'Java', ''),
      stop('Labuan Bajo', 'Airport', -8.486, 119.889, 'Flores', 'Check flights and connections.', 'Flight'),
      stop('Labuan Bajo Harbour', 'Port', -8.492, 119.876, 'Flores', 'Confirm boat tour.')
    ], [
      stop('Komodo Island', 'Attraction', -8.571, 119.501, 'Komodo', 'Arrange a guided visit.'),
      stop('Labuan Bajo waterfront', 'Food', -8.493, 119.876, 'Flores', 'Sunset dinner.')
    ]
  ] }
}
