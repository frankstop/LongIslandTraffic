import { NODES, generateJointDistribution, query } from './bbn-engine.js';
import { SEGMENTS, fetchSegmentGeometry, adjustDemandCPT } from './segments-data.js';

// Global Variables State (MELVILLE, NY Weather)
const globalEvidence = {
  d: "Weekday",
  t: "Morning Rush",
  w: "Clear/Cloudy"
};

// Application State
let appCPTs = null;
let activeSegments = [];
let selectedSegment = null;
let map = null;

// Sandbox state
let sandboxActive = false;
let sandboxSegment = null;

// Initialize Leaflet Map and App
async function init() {
  try {
    // 1. Load baseline CPTs
    const response = await fetch('cpts.json');
    if (!response.ok) throw new Error("Could not load cpts.json");
    appCPTs = await response.json();

    // 2. Initialize Leaflet Map centered on central Long Island (Melville/Dix Hills area)
    map = L.map('map', {
      zoomControl: true,
      zoomSnap: 0.1
    }).setView([40.80, -73.30], 10); // Center coordinates, zoom level 10

    // Add CartoDB Dark Matter tile layer for high-end dark-mode aesthetics
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
      subdomains: 'abcd',
      maxZoom: 20
    }).addTo(map);

    // 3. Setup global selectors
    setupGlobalSelectors();

    // 4. Load segments, fetch geometries, and generate individual BBN joint tables
    await loadHighwaySegments();

    // 5. Fetch live weather on startup
    await fetchLiveMelvilleWeather();

    // 6. Bind other event listeners
    setupEventListeners();
    
    logConsole("System", "Long Island Traffic Map initialized.");
  } catch (error) {
    console.error("Initialization error:", error);
    logConsole("System", `Error during load: ${error.message}`);
  }
}

// Global Selector buttons bindings
function setupGlobalSelectors() {
  // Set default active button states
  setActiveButton('D', globalEvidence.d);
  setActiveButton('T', globalEvidence.t);
  setActiveButton('W', globalEvidence.w);

  document.querySelectorAll('.selector-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const varName = btn.dataset.var;
      const val = btn.dataset.val;
      
      globalEvidence[varName.toLowerCase()] = val;
      setActiveButton(varName, val);
      
      logConsole("Query", `Global evidence updated: ${varName} = ${val}.`);
      updateInference();
    });
  });
}

function setActiveButton(varName, value) {
  const group = document.getElementById(`btn-group-${varName}`);
  if (!group) return;
  group.querySelectorAll('.selector-btn').forEach(btn => {
    if (btn.dataset.val === value) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });
}

// Load highways segments and draw them
async function loadHighwaySegments() {
  activeSegments = [];
  
  for (const segDef of SEGMENTS) {
    // Clone segment definition
    const segment = JSON.parse(JSON.stringify(segDef));
    
    // 1. Adjust CPT according to baseline demand profile (High, Moderate, Low)
    segment.cpts = adjustDemandCPT(appCPTs, segment.demandProfile);
    
    // 2. Generate joint distribution for this segment
    segment.joint = generateJointDistribution(segment.cpts);
    
    // 3. Fetch geometry polyline from OSRM
    const coordinates = await fetchSegmentGeometry(segment);
    
    // 4. Create Leaflet Polyline
    segment.polyline = L.polyline(coordinates, {
      color: '#4b5563', // gray default
      weight: 6,
      opacity: 0.8,
      interactive: true,
      lineCap: 'round'
    }).addTo(map);

    // Glow effects on hover
    segment.polyline.on('mouseover', () => {
      segment.polyline.setStyle({ weight: 9, opacity: 0.95 });
    });
    segment.polyline.on('mouseout', () => {
      if (selectedSegment && selectedSegment.id === segment.id) {
        segment.polyline.setStyle({ weight: 8, opacity: 0.9 });
      } else {
        segment.polyline.setStyle({ weight: 6, opacity: 0.8 });
      }
    });

    // Select segment on click
    segment.polyline.on('click', () => {
      selectSegment(segment);
    });

    activeSegments.push(segment);
  }

  // Perform initial inference to color highways
  updateInference();
}

// Perform inference for all segments and update map colors
function updateInference() {
  for (const segment of activeSegments) {
    // Compile evidence: Global inputs + local segment incidents
    const evidence = {
      d: globalEvidence.d,
      t: globalEvidence.t,
      w: globalEvidence.w,
      c: segment.localEvidence.c,
      a: segment.localEvidence.a
    };

    // Run inference query
    const result = query(segment.joint, evidence);
    if (!result) continue;

    segment.posteriors = result.posteriors;
    segment.pEvidence = result.pEvidence;

    // Determine highest probability Traffic Congestion state to color line
    const tc = result.posteriors.TC;
    let color = '#10b981'; // Low: Green
    
    // Weighted congestion score
    const congestionScore = (tc.Low * 1) + (tc.Medium * 2) + (tc.High * 3);
    
    if (congestionScore < 1.6) {
      color = '#10b981'; // Green
    } else if (congestionScore < 2.3) {
      color = '#f59e0b'; // Amber/Orange
    } else {
      color = '#ef4444'; // Red
    }

    // Update polyline color
    segment.polyline.setStyle({ color: color });
  }

  // Update details panel if a segment is active
  if (selectedSegment) {
    renderInspectorContent();
    updateMathLivePanel();
  }
}

// Select Segment
function selectSegment(segment) {
  selectedSegment = segment;

  // Visual selection highlighting
  activeSegments.forEach(s => {
    s.polyline.setStyle({ weight: 6, opacity: 0.8 });
  });
  segment.polyline.setStyle({ weight: 8, opacity: 0.9 });

  // Update panel display
  document.getElementById('inspector-empty-state').classList.add('hidden');
  document.getElementById('inspector-content').classList.remove('hidden');

  renderInspectorContent();
  updateMathLivePanel();

  // Reset sandbox steps if selection changed
  resetSandboxState();
}

// Render Inspector contents
function renderInspectorContent() {
  if (!selectedSegment) return;

  const s = selectedSegment;
  document.getElementById('segment-name').textContent = s.name;
  document.getElementById('segment-corridor').textContent = s.corridor;
  document.getElementById('segment-demand-profile').textContent = `${s.demandProfile} Demand`;

  // Compute segment prior rates for display
  const d_cpt = s.cpts.D[globalEvidence.d];
  const t_cpt = s.cpts.T[globalEvidence.t];
  
  // Local priors (Accident and Construction prior risk given global weather/time)
  const constructionPrior = s.cpts.C[globalEvidence.d]["Yes"];
  const accidentPrior = s.cpts.A[globalEvidence.t][globalEvidence.w]["Yes"];
  
  document.getElementById('segment-construction-prob').textContent = `${(constructionPrior * 100).toFixed(1)}%`;
  document.getElementById('segment-accident-prob').textContent = `${(accidentPrior * 100).toFixed(2)}%`;

  // Render Traffic Congestion progress bars
  const tcPost = s.posteriors.TC;
  const trafficContainer = document.getElementById('segment-traffic-probabilities');
  trafficContainer.innerHTML = '';
  
  for (const state of ["Low", "Medium", "High"]) {
    const prob = tcPost[state] || 0;
    const pct = (prob * 100).toFixed(1);
    let colorClass = 'green';
    if (state === "Medium") colorClass = 'orange';
    else if (state === "High") colorClass = 'red';
    
    trafficContainer.innerHTML += `
      <div class="prob-row">
        <div class="prob-labels">
          <span class="prob-name">${state} Congestion</span>
          <span class="prob-val">${pct}%</span>
        </div>
        <div class="prob-track">
          <div class="prob-fill ${colorClass}" style="width: ${pct}%;"></div>
        </div>
      </div>
    `;
  }

  // Render Capacity progress bars
  const rcPost = s.posteriors.RC;
  const capacityContainer = document.getElementById('segment-capacity-probabilities');
  capacityContainer.innerHTML = '';
  
  for (const state of ["Full", "Reduced", "Blocked"]) {
    const prob = rcPost[state] || 0;
    const pct = (prob * 100).toFixed(1);
    let colorClass = 'green';
    if (state === "Reduced") colorClass = 'cyan';
    else if (state === "Blocked") colorClass = 'violet';
    
    capacityContainer.innerHTML += `
      <div class="prob-row">
        <div class="prob-labels">
          <span class="prob-name">${state} Capacity</span>
          <span class="prob-val">${pct}%</span>
        </div>
        <div class="prob-track">
          <div class="prob-fill ${colorClass}" style="width: ${pct}%;"></div>
        </div>
      </div>
    `;
  }

  // Sync checkboxes
  const checkC = document.getElementById('toggle-construction');
  const checkA = document.getElementById('toggle-accident');
  
  checkC.checked = s.localEvidence.c === "Yes";
  checkA.checked = s.localEvidence.a === "Yes";
}

// Fetch live weather coordinates (Melville, NY)
async function fetchLiveMelvilleWeather() {
  const syncEl = document.getElementById('weather-sync');
  syncEl.textContent = "Updating...";

  try {
    // Melville, NY Lat: 40.79, Lon: -73.42
    const lat = 40.79;
    const lon = -73.42;
    const timezone = "America/New_York";
    
    const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current_weather=true&timezone=${encodeURIComponent(timezone)}`;
    const weatherRes = await fetch(weatherUrl);
    if (!weatherRes.ok) throw new Error("Weather API failed");
    const weatherData = await weatherRes.json();
    
    const current = weatherData.current_weather;
    const tempCelsius = current.temperature;
    const tempFahrenheit = (tempCelsius * 9/5) + 32;
    const wcode = current.weathercode;
    const localTimeStr = current.time; // Format: YYYY-MM-DDTHH:MM

    // 1. Map weather code
    let weatherState = "Clear/Cloudy";
    let weatherLabel = "Clear";
    let icon = "☀";
    
    if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(wcode)) {
      weatherState = "Rainy/Stormy";
      weatherLabel = "Rainy/Stormy";
      icon = "🌧";
    } else if ([45, 48, 71, 73, 75, 77, 85, 86].includes(wcode)) {
      weatherState = "Snowy/Foggy";
      weatherLabel = "Snowy/Foggy";
      icon = "❄";
    }

    // 2. Map date/time to Day Type and Time of Day
    const localDt = new Date(localTimeStr);
    const hour = localDt.getHours();
    const day = localDt.getDay(); // 0 is Sunday, 6 is Saturday

    const dayState = (day === 0 || day === 6) ? "Weekend" : "Weekday";
    
    let timeState = "Night";
    if (6 <= hour && hour < 10) timeState = "Morning Rush";
    else if (10 <= hour && hour < 16) timeState = "Midday";
    else if (16 <= hour && hour < 20) timeState = "Evening Rush";

    // Set globals
    globalEvidence.d = dayState;
    globalEvidence.t = timeState;
    globalEvidence.w = weatherState;

    // Update UI Elements
    document.getElementById('weather-temp').textContent = `${tempFahrenheit.toFixed(0)}°F`;
    document.getElementById('weather-desc').textContent = weatherLabel;
    document.getElementById('weather-icon').textContent = icon;
    
    const now = new Date();
    syncEl.textContent = `Synced: ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

    // Update Active global buttons
    setActiveButton('D', dayState);
    setActiveButton('T', timeState);
    setActiveButton('W', weatherState);

    logConsole("API", `Weather fetched for Melville, NY. Code ${wcode} (${weatherLabel}), Temp: ${tempFahrenheit.toFixed(0)}°F. Local hour: ${hour}.`);
    
    // Fetch active NWS Weather alerts
    await fetchActiveNWSAlerts();

    updateInference();
  } catch (error) {
    console.error("Melville weather fetch error:", error);
    syncEl.textContent = "Sync failed";
    logConsole("System", "Could not fetch current Melville weather. Using default priors.");
  }
}

// Fetch active weather alerts from NWS (National Weather Service)
async function fetchActiveNWSAlerts() {
  const alertEl = document.getElementById('weather-alert-banner');
  const alertTextEl = document.getElementById('alert-text');
  
  try {
    // Zone NYZ078 is Nassau, NYZ080 is Suffolk East
    const response = await fetch('https://api.weather.gov/alerts/active/zone/NYZ078');
    if (!response.ok) throw new Error("NWS alerts failed");
    const data = await response.json();
    
    if (data.features && data.features.length > 0) {
      const alertName = data.features[0].properties.event;
      alertTextEl.textContent = `NWS Alert: ${alertName}`;
      alertEl.classList.remove('hidden');
      logConsole("API", `Active NWS Alert detected for Nassau County: "${alertName}".`);
    } else {
      // Check Suffolk zone NYZ080
      const subResponse = await fetch('https://api.weather.gov/alerts/active/zone/NYZ080');
      if (subResponse.ok) {
        const subData = await subResponse.json();
        if (subData.features && subData.features.length > 0) {
          const alertName = subData.features[0].properties.event;
          alertTextEl.textContent = `NWS Alert: ${alertName}`;
          alertEl.classList.remove('hidden');
          logConsole("API", `Active NWS Alert detected for Suffolk County: "${alertName}".`);
          return;
        }
      }
      alertEl.classList.add('hidden');
    }
  } catch (error) {
    console.warn("NWS Alerts fetch error (possibly rate-limited or offline):", error);
    alertEl.classList.add('hidden');
  }
}

// Reset Incidents across map
function resetMap() {
  activeSegments.forEach(s => {
    s.localEvidence.a = null;
    s.localEvidence.c = null;
  });
  selectedSegment = null;
  document.getElementById('inspector-empty-state').classList.remove('hidden');
  document.getElementById('inspector-content').classList.add('hidden');
  
  resetSandboxState();
  logConsole("Query", "All road incidents cleared. Map reset.");
  updateInference();
}

// Update Math Calculus Panel
function updateMathLivePanel() {
  const container = document.getElementById('math-live-output');
  if (!container || !selectedSegment) return;

  const s = selectedSegment;
  const tcPost = s.posteriors.TC;
  const w = globalEvidence.w;
  const t = globalEvidence.t;
  const d = globalEvidence.d;

  let localEv = [];
  if (s.localEvidence.a) localEv.push(`Accident = ${s.localEvidence.a}`);
  if (s.localEvidence.c) localEv.push(`Construction = ${s.localEvidence.c}`);
  
  const localEvString = localEv.length > 0 ? `, ${localEv.join(', ')}` : '';
  const evidenceString = `D=${d}, T=${t}, W=${w}${localEvString}`;

  container.innerHTML = `
    <h4>Live Inference Matrix [Segment: ${s.id}]</h4>
    <div class="live-calc-box">
      <div class="live-calc-line">Evidence E: <span class="live-calc-formula">${evidenceString}</span></div>
      <div class="live-calc-line">P(Evidence) = ${(s.pEvidence).toFixed(6)}</div>
      <div class="live-calc-line highlight">Resulting Congestion probabilities:</div>
      <div class="live-calc-line">&bull; Low Congestion P(TC=Low | E) = <strong>${(tcPost.Low * 100).toFixed(1)}%</strong></div>
      <div class="live-calc-line">&bull; Med Congestion P(TC=Med | E) = <strong>${(tcPost.Medium * 100).toFixed(1)}%</strong></div>
      <div class="live-calc-line">&bull; High Congestion P(TC=High | E) = <strong>${(tcPost.High * 100).toFixed(1)}%</strong></div>
    </div>
  `;
}

// Console Logging
function logConsole(type, message) {
  const logEl = document.getElementById('sandbox-log');
  if (!logEl) return;

  const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const typeClass = type.toLowerCase();
  
  logEl.innerHTML += `
    <div class="console-line">
      <span class="system">[${timestamp}]</span> 
      <span class="${typeClass}">${type}:</span> 
      ${message}
    </div>
  `;
  logEl.scrollTop = logEl.scrollHeight;
}

// Sandbox Step 1
function runSandboxStep1() {
  if (!selectedSegment) {
    alert("Please click on a highway segment on the map first!");
    return;
  }
  
  sandboxSegment = selectedSegment;
  sandboxActive = true;
  
  // Step 1: Force Congestion = High (diagnostic inference)
  // We'll calculate the query P(Accident = Yes | TC = High, D, T, W, localConstruction)
  const baseEvidence = {
    d: globalEvidence.d,
    t: globalEvidence.t,
    w: globalEvidence.w,
    c: sandboxSegment.localEvidence.c,
    tc: "High" // observe high congestion
  };

  const result = query(sandboxSegment.joint, baseEvidence);
  if (!result) {
    logConsole("Sandbox", "Error running step: impossible evidence combination.");
    return;
  }

  const pAcc = result.posteriors.A.Yes;
  const pConst = result.posteriors.C.Yes;
  
  logConsole("Query", `Sandbox Step 1: Observing High Congestion on "${sandboxSegment.name}" (TC = High).`);
  logConsole("Result", `Posterior P(Accident = Yes | TC = High) rose to **${(pAcc * 100).toFixed(2)}%**.`);
  logConsole("Result", `Posterior P(Construction = Yes | TC = High) rose to **${(pConst * 100).toFixed(1)}%**.`);

  document.getElementById('btn-step1').classList.add('active');
  document.getElementById('btn-step2').disabled = false;
}

// Sandbox Step 2
function runSandboxStep2() {
  if (!sandboxActive || !sandboxSegment) return;

  // Step 2: Now also observe Construction = Yes
  const baseEvidence = {
    d: globalEvidence.d,
    t: globalEvidence.t,
    w: globalEvidence.w,
    c: "Yes", // observe construction
    tc: "High" // observe high congestion
  };

  const result = query(sandboxSegment.joint, baseEvidence);
  if (!result) return;

  const pAcc = result.posteriors.A.Yes;

  logConsole("Query", `Sandbox Step 2: Observing Construction = Yes under High Congestion on "${sandboxSegment.name}".`);
  logConsole("Result", `Accident probability P(Accident = Yes | TC = High, Construction = Yes) drops to **${(pAcc * 100).toFixed(2)}%**!`);
  logConsole("Explaining", "The Construction explains the High Congestion, mathematically 'explaining away' the Accident probability. The graph's v-structure (RC -> TC) propagates this diagnostic inference.");

  document.getElementById('btn-step2').classList.add('active');
}

function resetSandboxState() {
  sandboxActive = false;
  sandboxSegment = null;
  document.getElementById('btn-step1').classList.remove('active');
  document.getElementById('btn-step2').classList.remove('active');
  document.getElementById('btn-step2').disabled = true;
}

// Setup App event listeners
function setupEventListeners() {
  document.getElementById('reset-map-btn').addEventListener('click', resetMap);
  document.getElementById('btn-fetch-weather').addEventListener('click', fetchLiveMelvilleWeather);

  // Inspector toggles
  document.getElementById('toggle-construction').addEventListener('change', (e) => {
    if (!selectedSegment) return;
    selectedSegment.localEvidence.c = e.target.checked ? "Yes" : null;
    logConsole("Query", `Segment "${selectedSegment.name}" Construction Zone state: ${e.target.checked ? 'Yes' : 'No'}.`);
    resetSandboxState();
    updateInference();
  });

  document.getElementById('toggle-accident').addEventListener('change', (e) => {
    if (!selectedSegment) return;
    selectedSegment.localEvidence.a = e.target.checked ? "Yes" : null;
    logConsole("Query", `Segment "${selectedSegment.name}" Accident state: ${e.target.checked ? 'Yes' : 'No'}.`);
    resetSandboxState();
    updateInference();
  });

  // Sandbox Scenario Buttons
  document.getElementById('btn-step1').addEventListener('click', runSandboxStep1);
  document.getElementById('btn-step2').addEventListener('click', runSandboxStep2);

  // Tabs navigation
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
      
      btn.classList.add('active');
      const paneId = `tab-${btn.dataset.tab}`;
      document.getElementById(paneId).classList.add('active');
    });
  });
}

// Run on page load
document.addEventListener('DOMContentLoaded', init);
