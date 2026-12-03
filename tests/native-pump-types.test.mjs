import test from "node:test";
import assert from "node:assert/strict";
import {createOriginalWaterMinuteStep} from "../src/native-water-minute.mjs";
import {editHydraulicPart} from "../src/native-hydraulic-controls.mjs";
test("all original pump types are metered and brownout preserves settings",()=>{
 const state={produced:0,parts:["pump_sky","pump_vevor","pump_chapin"].map((type,i)=>({type,id:String(i),params:{psi:50}}))};
 const core={cloneWorld:structuredClone,step(w,dt){assert.deepEqual(w.parts.map(p=>p.params.psi),[50,0,0]);return {dt};}};
 const step=createOriginalWaterMinuteStep(core,{pumps:state.parts.map(p=>({id:p.id,psi:50,requestedWh:1}))});
 const result=step({minute:0,requestedWh:3,deliveredWh:1,state});
 assert.equal(result.native.pumpAllocations.reduce((s,p)=>s+p.servedWh,0),1);
 assert.deepEqual(result.state,state);
 assert.throws(()=>createOriginalWaterMinuteStep({...core,step(){throw Error("solver failure");}},{pumps:[{id:"1",psi:50,requestedWh:1}]})({minute:0,requestedWh:1,deliveredWh:1,state}));
 assert.deepEqual(state.parts.map(p=>p.params.psi),[50,50,50]);
});
test("source valve setting rejects invalid edits without mutation",()=>{
 const draft={water:{parts:[{id:"v",type:"ballv",params:{open:100}}]}};
 assert.throws(()=>editHydraulicPart(draft,"v","open",101));
 assert.equal(draft.water.parts[0].params.open,100);
 editHydraulicPart(draft,"v","open",0);
 assert.equal(draft.water.parts[0].params.open,0);
});
