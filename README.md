<!-- Installation, deployment, privacy and routing guide. -->
# Nusa · Indonesia trip planner

A static Leaflet planner for Indonesia. The six-day example visits Bali, Nusa Penida, East Java and the Komodo area. No account, build step or API key is required.

## Preview

From the repository root run `python3 -m http.server 8000` (Windows: `py -m http.server 8000`). Open http://localhost:8000/ in a modern browser. ES modules need HTTP. Internet access loads Leaflet, Bootstrap Icons and OpenStreetMap tiles.

## GitHub Pages

1. Create a GitHub repository and upload the extracted contents. Keep index.html at the repository root alongside README.md, css/ and js/.
2. Commit to main. In Settings → Pages, under Build and deployment, choose Deploy from a branch. Select main and / (root), then Save.
3. Wait for the Pages deployment to finish. Open the published URL shown under Pages. Local references are relative so the repository subpath works.

## Plan a route

- Click the map to prefill coordinates or use Add Destination with decimal latitude and longitude. Select a day and island. Auto uses rough geographic boxes. Correct them near coastlines and for islands outside the sample. Other means unknown.
- Choose a day to zoom in. Full trip shows every day. The numbered button locates a stop. A ringed marker groups nearby stops. Click to zoom in. A pencil or single marker opens editing, deletion and moving to another day. Moves append to the destination day. Drag within a day or use the arrows.
- Car, Train and Bus set the default for the whole trip. Click a leg or Compare to inspect any pair. For consecutive stops, select a mode and use it for that leg. A custom choice belongs to the arrival stop even after reordering. Edit it back to Auto to follow defaults.
- A transfer from the last non-empty day counts on its arrival day. Grey dashed lines indicate unavailable legs, excluded from partial totals. Coloured dashed lines indicate ferry or flight. Print Summary includes all days.

## Estimation limits

Lines connect coordinates directly. Haversine distance is multiplied by a mode-specific detour factor. Road speed varies by short urban distance, region and selected hill locations. Preset speeds are in km/h and waits in minutes. These illustrative assumptions do not model traffic, actual road networks, timetables, port transfers or fares. Cost tiers are relative examples from $ to $$$.

Known island changes suggest a ferry, or a flight between airports. Add actual ports and airports as separate stops. Manually select a crossing for unrecognised islands. Rail is only a possibility within Java or Sumatra. Verify stations, schedules, guides and connections independently.

## Backups and privacy

Changes auto-save in localStorage for this browser and origin. Clearing site data, switching browsers or using a different domain can hide or remove the trip. Other scripts on the same origin may access it. Avoid sensitive notes. Tile and CDN requests share network information with third parties, including the map area with the tile provider.

Use Trip tools → Export JSON before resetting or changing devices. Keep the file private. Choose Import JSON, select the saved file and confirm replacement. Import checks version 1, day arrays, stops, coordinates and transport settings. Reset to Sample Trip also replaces the current trip. Backups contain the itinerary and preferences, excluding calculated routes.

## Live routing adapter

Pass an object implementing async estimate(a, b, mode) to createRouter in js/app.js. Return numeric km and minutes, optionally path as latitude/longitude pairs, note and cost, or an error string in an object for unavailable legs. The local feasibility checks run first. A thrown provider error falls back to labelled local estimates. Providers can delegate unsupported modes to the exported estimate function.

For Google Routes, OSRM or OpenRouteService, translate provider coordinates and units in the adapter. Keep credentials in a separate server's environment and call a restricted, rate-limited endpoint over HTTPS. GitHub Pages serves public static files. Never put secrets in client code, JSON, commits or build output. Verify provider terms and the OpenStreetMap tile usage policy before scaling up.
