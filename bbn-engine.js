export const NODES = {
  D: { name: "Day Type", states: ["Weekday", "Weekend"] },
  T: { name: "Time of Day", states: ["Morning Rush", "Midday", "Evening Rush", "Night"] },
  W: { name: "Weather", states: ["Clear/Cloudy", "Rainy/Stormy", "Snowy/Foggy"] },
  C: { name: "Road Construction", states: ["Yes", "No"] },
  A: { name: "Accident", states: ["Yes", "No"] },
  BD: { name: "Base Demand", states: ["Low", "Medium", "High"] },
  RC: { name: "Road Capacity", states: ["Full", "Reduced", "Blocked"] },
  TC: { name: "Traffic Congestion", states: ["Low", "Medium", "High"] }
};

export function generateJointDistribution(cpts) {
  const joint = [];
  const states_D = NODES.D.states;
  const states_T = NODES.T.states;
  const states_W = NODES.W.states;
  const states_C = NODES.C.states;
  const states_A = NODES.A.states;
  const states_BD = NODES.BD.states;
  const states_RC = NODES.RC.states;
  const states_TC = NODES.TC.states;

  for (const d of states_D) {
    for (const t of states_T) {
      for (const w of states_W) {
        for (const c of states_C) {
          for (const a of states_A) {
            for (const bd of states_BD) {
              for (const rc of states_RC) {
                for (const tc of states_TC) {
                  const p_d = cpts.D[d];
                  const p_t = cpts.T[t];
                  const p_w = cpts.W[w];
                  
                  const p_c = cpts.C[d][c];
                  const p_a = cpts.A[t][w][a];
                  const p_bd = cpts.BD[d][t][bd];
                  const p_rc = cpts.RC[c][a][rc];
                  const p_tc = cpts.TC[bd][rc][w][tc];

                  const p = p_d * p_t * p_w * p_c * p_a * p_bd * p_rc * p_tc;
                  joint.push({ d, t, w, c, a, bd, rc, tc, p });
                }
              }
            }
          }
        }
      }
    }
  }
  return joint;
}

export function query(joint, evidence) {
  let filtered = joint;
  
  const normalizedEvidence = {};
  for (const [key, val] of Object.entries(evidence)) {
    if (val !== null && val !== undefined) {
      normalizedEvidence[key.toLowerCase()] = val;
    }
  }

  for (const [key, val] of Object.entries(normalizedEvidence)) {
    filtered = filtered.filter(row => row[key] === val);
  }

  const pEvidence = filtered.reduce((sum, row) => sum + row.p, 0);

  if (pEvidence === 0) {
    return null;
  }

  const posteriors = {};
  const variables = ["d", "t", "w", "c", "a", "bd", "rc", "tc"];

  for (const varName of variables) {
    const nodeKey = varName.toUpperCase();
    const states = NODES[nodeKey].states;
    posteriors[nodeKey] = {};
    
    if (normalizedEvidence[varName] !== undefined) {
      const fixedValue = normalizedEvidence[varName];
      for (const state of states) {
        posteriors[nodeKey][state] = (state === fixedValue) ? 1.0 : 0.0;
      }
    } else {
      for (const state of states) {
        const stateProb = filtered
          .filter(row => row[varName] === state)
          .reduce((sum, row) => sum + row.p, 0);
        posteriors[nodeKey][state] = stateProb / pEvidence;
      }
    }
  }

  return {
    posteriors,
    pEvidence,
    matchingRowsCount: filtered.length
  };
}
