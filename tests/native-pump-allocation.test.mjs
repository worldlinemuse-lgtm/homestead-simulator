import test from "node:test";
import assert from "node:assert/strict";
import {createOriginalWaterMinuteStep} from "../src/native-water-minute.mjs";
test("partial pump allocation conserves energy and suppresses underpowered pressure",()=>{
 const observed=[];
 const core={cloneWorld:structuredClone,step(world,dt){observed.push(world.parts.map(p=>p.params.psi));return {dt};}};
 const state={produced:0,parts:["a","b"].map(id=>({id,type:"pump_sky",params:{psi:50}}))};
 const step=createOriginalWaterMinuteStep(core,{pumps:["a","b"].map(id=>({id,psi:50,requestedWh:2}))});
 for(const deliveredWh of [0,3,4]){
 const r=step({minute:0,requestedWh:4,deliveredWh,state});
 assert.equal(r.native.pumpAllocations.reduce((s,p)=>s+p.servedWh,0),deliveredWh);
 assert.deepEqual(observed.at(-1),deliveredWh===0?[0,0]:deliveredWh===3?[50,0]:[50,50]);
 assert.deepEqual(r.state.parts.map(p=>p.params.psi),[50,50]);
 assert.deepEqual(state.parts.map(p=>p.params.psi),[50,50]);
 }
});
