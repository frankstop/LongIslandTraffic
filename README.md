# Long Island Traffic Map

Mike,

This repo applies the BBN traffic logic to a visual Long Island map. It is more product-like than the sandbox, but it is still experimental and should be treated as a prototype.

## What The App Does

The app shows traffic risk across selected Long Island road segments. It combines map geometry, baseline commute assumptions, weather, county alerts, and Bayesian prediction logic to color each segment and explain the current risk calculation.

Live demo: https://frankstop.github.io/LongIslandTraffic/

## Why I Made It

I wanted to see whether the transparent BBN logic becomes easier to understand when it is attached to geography. A map makes weak assumptions easier to notice because the model has to explain specific roads instead of abstract traffic states.

## How It Works

Leaflet powers the map. `segments-data.js` defines the road segments, route endpoints, and baseline demand assumptions. The app asks OSRM for route geometry, uses Open-Meteo for current weather near Melville, checks National Weather Service alerts for local context, and runs BBN predictions for each segment.

The app can still draw fallback straight-line segments if OSRM is unreachable, but the better route shapes depend on the public OSRM service.

## Important Files

- `index.html` contains the map shell, controls, inspector, and explanation panels.
- `index.css` styles the dark map interface and glowing route overlays.
- `app.js` initializes Leaflet, fetches weather and alerts, runs segment predictions, and updates the UI.
- `segments-data.js` defines Long Island segments, OSRM geometry lookup, and baseline demand adjustments.
- `bbn-engine.js` contains the shared Bayesian inference logic.
- `cpts.json` contains the shared conditional probability tables.

## Run Locally

Use a static server because browser modules and `fetch('cpts.json')` do not work reliably from a direct `file://` open.

```bash
npm start
```

Then open:

```text
http://localhost:8087/
```

## Practical Use Case

This prototype is useful for discussing how local traffic risk might be displayed for commuters, dispatchers, local planners, or business operations that care about route conditions.

## Lessons To Learn

- A model becomes easier to question when it is attached to geography.
- Public data sources can be combined into a useful local dashboard.
- Baseline assumptions matter when real local traffic data is incomplete.
- Visualization can expose weaknesses in the model.
- Static deployment keeps prototypes easy to share.

## Open Questions

- Are the selected Long Island segments the right ones?
- Should this use official traffic feeds instead of assumptions?
- How accurate are OSRM route geometries for this use case?
- How often should weather and alerts refresh?
- Should the map show confidence, not just risk?
- What would make this useful for a commuter, dispatcher, or local planner?
- Could this be adapted to store-specific delivery routes or local business operations?
- What data source would make the predictions more credible?

## Known Limitations

- The model still uses general CPTs rather than local Long Island traffic training data.
- Segment demand profiles are assumptions, not measured traffic counts.
- OSRM route geometry, Open-Meteo weather, NWS alerts, Leaflet assets, map tiles, Google Fonts, and MathJax all depend on external services.
- It does not currently consume official real-time traffic speed or incident feeds.
- The map shows risk categories, not a validated traffic forecast.

## Possible Next Steps

- Replace baseline assumptions with real traffic count or speed data.
- Add confidence display for each segment.
- Add scheduled refresh for weather and alerts.
- Cache route geometry so the app is less dependent on OSRM at load time.
- Add route groups for delivery corridors or store-specific operations.
