import test from "node:test";
import assert from "node:assert/strict";
import {createOriginalWaterMinuteStep} from "../src/native-water-minute.mjs";
test("unequal pump nameplates conserve partial and zero supply",()=>{
 const core={cloneWorld:structuredClone,step(world,dt){world.produced+=world.parts.reduce((n,p)=>n+p.params.psi,0)*dt;return {dt};}};
 const state={produced:0,parts:[{id:"a",type:"pump_sky",params:{psi:10}},{id:"b",type:"pump_sky",params:{psi:20}}]};
 const step=createOriginalWaterMinuteStep(core,{pumps:[{id:"a",psi:10,requestedWh:1},{id:"b",psi:20,requestedWh:3}]});
 for(const deliveredWh of [0,2,4]){
  const r=step({minute:0,requestedWh:4,deliveredWh,state});
  const a=r.native.pumpAllocations;
  assert.equal(a.reduce((n,p)=>n+p.servedWh,0),deliveredWh);
  assert.equal(a.reduce((n,p)=>n+p.unservedWh,0),4-deliveredWh);
  assert.deepEqual(a.map(p=>p.enabled),[deliveredWh>=1,deliveredWh===4]);
  assert.equal(r.deliveredL,deliveredWh===0?0:deliveredWh===2?600:1800);
  assert.equal(state.produced,0);
  assert.deepEqual(r.state.parts.map(p=>p.params.psi),[10,20]);
 }
});
