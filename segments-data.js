// Long Island highway segment definitions and OSRM geometry fetching
export const SEGMENTS = [
  // --- Long Island Expressway (I-495) ---
  {
    id: "lie-nassau-west",
    corridor: "Long Island Expressway",
    name: "I-495: Queens Border to Jericho (Exits 30-40)",
    start: { lon: -73.712028, lat: 40.769058 },
    end: { lon: -73.535019, lat: 40.785054 },
    demandProfile: "High",
    localEvidence: { a: null, c: null }
  },
  {
    id: "lie-nassau-suffolk",
    corridor: "Long Island Expressway",
    name: "I-495: Jericho to Melville (Exits 40-49)",
    start: { lon: -73.535019, lat: 40.785054 },
    end: { lon: -73.349979, lat: 40.794356 },
    demandProfile: "Moderate",
    localEvidence: { a: null, c: null }
  },
  {
    id: "lie-suffolk-east",
    corridor: "Long Island Expressway",
    name: "I-495: Melville to Riverhead (Exits 49-73)",
    start: { lon: -73.349979, lat: 40.794356 },
    end: { lon: -72.689003, lat: 40.924204 },
    demandProfile: "Low",
    localEvidence: { a: null, c: null }
  },

  // --- Northern State Parkway ---
  {
    id: "nsp-nassau",
    corridor: "Northern State Parkway",
    name: "NSP: GCP Border to Jericho (Exits 25-37)",
    start: { lon: -73.707802, lat: 40.759257 },
    end: { lon: -73.534913, lat: 40.781915 },
    demandProfile: "High",
    localEvidence: { a: null, c: null }
  },
  {
    id: "nsp-suffolk",
    corridor: "Northern State Parkway",
    name: "NSP: Jericho to Commack (Exits 37-End)",
    start: { lon: -73.534913, lat: 40.781915 },
    end: { lon: -73.280564, lat: 40.834654 },
    demandProfile: "Moderate",
    localEvidence: { a: null, c: null }
  },

  // --- Southern State Parkway ---
  {
    id: "ssp-nassau",
    corridor: "Southern State Parkway",
    name: "SSP: Belt Pkwy Border to Massapequa (Exits 13-29)",
    start: { lon: -73.722015, lat: 40.688144 },
    end: { lon: -73.46996, lat: 40.705657 },
    demandProfile: "High",
    localEvidence: { a: null, c: null }
  },
  {
    id: "ssp-suffolk",
    corridor: "Southern State Parkway",
    name: "SSP: Massapequa to Sagtikos Pkwy (Exits 29-End)",
    start: { lon: -73.46996, lat: 40.705657 },
    end: { lon: -73.286045, lat: 40.732107 },
    demandProfile: "Moderate",
    localEvidence: { a: null, c: null }
  },

  // --- Sunrise Highway (NY-27) ---
  {
    id: "sunrise-west",
    corridor: "Sunrise Highway",
    name: "NY-27: Valley Stream to Copiague",
    start: { lon: -73.702102, lat: 40.659793 },
    end: { lon: -73.449984, lat: 40.677877 },
    demandProfile: "Moderate",
    localEvidence: { a: null, c: null }
  },
  {
    id: "sunrise-east",
    corridor: "Sunrise Highway",
    name: "NY-27: Copiague to Patchogue",
    start: { lon: -73.449984, lat: 40.677877 },
    end: { lon: -73.021045, lat: 40.778352 },
    demandProfile: "Low",
    localEvidence: { a: null, c: null }
  }
];

// Query public OSRM server to fetch route coordinates for map drawing
export async function fetchSegmentGeometry(segment) {
  const url = `https://router.project-osrm.org/route/v1/driving/${segment.start.lon},${segment.start.lat};${segment.end.lon},${segment.end.lat}?overview=full&geometries=geojson`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4000);
  
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`OSRM route query failed for ${segment.id}`);
    const data = await response.json();
    
    if (data.routes && data.routes.length > 0) {
      // Swap coordinates from [lon, lat] (OSM) to [lat, lon] (Leaflet)
      const coords = data.routes[0].geometry.coordinates;
      return coords.map(c => [c[1], c[0]]);
    } else {
      throw new Error(`No routing path found for ${segment.id}`);
    }
  } catch (error) {
    console.error(error);
    // Fallback: draw straight line if OSRM is down or unreachable
    return [
      [segment.start.lat, segment.start.lon],
      [segment.end.lat, segment.end.lon]
    ];
  } finally {
    clearTimeout(timeoutId);
  }
}

// Adjust CPT base demand matrix based on the segment's demand profile (High, Moderate, Low)
// This scales the baseline demand distribution to match geographic realities
export function adjustDemandCPT(baseCPT, demandProfile) {
  // Deep clone CPT
  const cpt = JSON.parse(JSON.stringify(baseCPT));
  
  // States: D (Weekday, Weekend), T (Morning Rush, Midday, Evening Rush, Night)
  // We want to shift BD (Low, Medium, High) probabilities depending on demandProfile
  for (const d of ["Weekday", "Weekend"]) {
    for (const t of ["Morning Rush", "Midday", "Evening Rush", "Night"]) {
      const original = cpt.BD[d][t];
      
      let p_low = original.Low;
      let p_med = original.Medium;
      let p_high = original.High;
      
      if (demandProfile === "High") {
        // Shift towards High demand
        p_low = p_low * 0.4;
        p_med = p_med * 0.9;
        p_high = 1.0 - (p_low + p_med);
      } else if (demandProfile === "Low") {
        // Shift towards Low demand
        p_high = p_high * 0.4;
        p_med = p_med * 0.8;
        p_low = 1.0 - (p_high + p_med);
      } // "Moderate" remains original MLE parameters from Minneapolis
      
      // Keep within bounds and normalize
      p_low = Math.max(0, Math.min(1, p_low));
      p_med = Math.max(0, Math.min(1, p_med));
      p_high = Math.max(0, Math.min(1, p_high));
      
      const sum = p_low + p_med + p_high;
      cpt.BD[d][t] = {
        Low: round(p_low / sum, 4),
        Medium: round(p_med / sum, 4),
        High: round(p_high / sum, 4)
      };
    }
  }
  return cpt;
}

function round(val, dec) {
  return parseFloat(val.toFixed(dec));
}
