/**
 * A minute-scale adapter for the ORIGINAL Water engine.
 *
 * Scientific solver: water-purification-simulator/source/engine.js,
 * blob e3e516aa462272d83442acc7904e5592eeb9f6e7,
 * vendored unchanged within vendor/water-engine.js.
 *
 * Pump electrical demand is metered elsewhere; the hydraulic pressure is
 * enabled only if the minute's full electrical allocation is delivered.
 * Gravity-fed flows remain governed by the original hydraulic solver.
 */
export const isNativePump = part => ["pump_sky","pump_vevor","pump_chapin"].includes(part?.type);
const EPS = 1e-7;
const validate = (name, x) => {
  if (!Number.isFinite(x) || x < 0) throw new RangeError(name + " must be finite and nonnegative");
  return x;
};
export const ORIGINAL_WATER_ENGINE_BLOB = "e3e516aa462272d83442acc7904e5592eeb9f6e7";

/**
 * @param {object} core - original HomesteadWaterCore with cloneWorld and step
 * @param {object} options
 * @param {number} options.pumpPressurePsi
 * @param {string} [options.pumpId] - exact model part ID; defaults to first pump_sky
 */
export function createOriginalWaterMinuteStep(core, {pumpPressurePsi, pumpId, pumps} = {}) {
  if (!core || typeof core.cloneWorld !== "function" || typeof core.step !== "function")
    throw new TypeError("Original Water cloneWorld/step engine required");
  if (!pumps) validate("pumpPressurePsi", pumpPressurePsi);
  if (pumps) {
    if (!Array.isArray(pumps) || new Set(pumps.map(p=>p.id)).size !== pumps.length) throw new TypeError("Invalid pump list");
    for (const p of pumps) { validate("pump pressure",p.psi); if(typeof p.id!=="string" || !p.id) throw new TypeError("Invalid pump ID"); }
  }
  if (pumpId !== undefined && (typeof pumpId !== "string" || !pumpId))
    throw new TypeError("Invalid Water pump ID");

  return function waterStep({minute, requestedWh, deliveredWh, state}) {
    if (!Number.isSafeInteger(minute) || minute < 0) throw new RangeError("Invalid water minute");
    validate("requestedWh", requestedWh);
    validate("deliveredWh", deliveredWh);
    if (deliveredWh > requestedWh + EPS) throw new RangeError("Water electrical allocation exceeds request");
    if (!state || !Array.isArray(state.parts)) throw new TypeError("Native Water world required");
    const world = core.cloneWorld(state);
    if (!world || world === state || !Array.isArray(world.parts))
      throw new Error("Original Water engine did not isolate state");
    const before = validate("cumulative native water production", world.produced);
    const configured = pumps ?? [{id:pumpId ?? String(world.parts.find(p=>isNativePump(p))?.id),psi:pumpPressurePsi}];
    const active = configured.map(config=>{
      const part=world.parts.find(p=>String(p.id)===config.id);
      if(!part || !isNativePump(part) || !part.params) throw new Error("Original Water pump identity missing or not a source pump");
      return {part,psi:config.psi,id:config.id,requestedWh:config.requestedWh};
    });
    const explicit=active.every(p=>p.requestedWh!==undefined);
    if(!explicit && active.some(p=>p.requestedWh!==undefined)) throw new Error("Mixed pump demand configuration");
    const count=active.filter(p=>p.psi>0).length;
    for(const p of active) p.requestedWh=validate("pump requested Wh",explicit?p.requestedWh:(p.psi>0&&count?requestedWh/count:0));
    if(Math.abs(active.reduce((s,p)=>s+p.requestedWh,0)-requestedWh)>EPS) throw new Error("Pump demand mismatch");
    let remaining=deliveredWh;
    const pumpAllocations=active.map(p=>{
      const servedWh=Math.min(remaining,p.requestedWh);
      remaining=Math.max(0,remaining-servedWh);
      const enabled=p.psi>0&&p.requestedWh>0&&servedWh+EPS>=p.requestedWh;
      p.part.params.psi=enabled?p.psi:0;
      return {id:p.id,requestedWh:p.requestedWh,servedWh,unservedWh:Math.max(0,p.requestedWh-servedWh),enabled};
    });
    if(Math.abs(pumpAllocations.reduce((s,p)=>s+p.servedWh,0)-deliveredWh)>EPS) throw new Error("Pump allocation mismatch");
    const pumpEnabled=pumpAllocations.some(p=>p.enabled);
    // Unmetered pumps must never generate pressure.
    const excluded=world.parts.filter(p=>isNativePump(p)&&!active.some(a=>a.part===p)).map(part=>({part,psi:part.params.psi}));
    for(const p of excluded) p.part.params.psi=0;
    // Advance exactly one native minute using its own bounded hydraulic
    // timesteps. The solver can shorten a step to avoid emptying/overfilling.
    let elapsed = 0, iterations = 0;
    while (elapsed < 60 - EPS) {
      const requestSeconds = Math.min(60 - elapsed, 60);
      const r = core.step(world, requestSeconds, 1);
      if (!r || !Number.isFinite(r.dt) || r.dt <= 0 ||
          r.dt > requestSeconds + EPS)
        throw new RangeError("Original Water engine returned invalid timestep");
      elapsed += r.dt;
      if (++iterations > 1000) throw new Error("Native Water substep iteration limit");
    }
    // Brownout pressure suppression is temporary, not an operator setting.
    // Keep the configured PSI for the next minute after a power interruption.
    for(const p of [...active,...excluded]) p.part.params.psi=p.psi;
    const produced = validate("cumulative native water production", world.produced);
    if (produced + EPS < before)
      throw new RangeError("Original Water production moved backwards");
    return {
      deliveredL: Math.max(0, produced - before),
      state: world,
      native: {
        source: "water-purification-simulator/source/engine.js",
        sourceBlob: ORIGINAL_WATER_ENGINE_BLOB,
        pumpEnabled, pumpAllocations, elapsedSeconds: elapsed,
        hydraulicSubsteps: iterations
      }
    };
  };
}
