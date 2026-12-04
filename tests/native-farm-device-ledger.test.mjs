import test from 'node:test';
import assert from 'node:assert/strict';
import {initialOriginalFarmMinuteState,originalFarmDemandPerMinute,createOriginalFarmMinuteStep} from '../src/native-farm-minute.mjs';

function fixture(ids=['heater','fan']){
  let state={day:0,supply:null};
  const farm={
    checkpoint:()=>structuredClone(state),
    restoreCheckpoint:s=>{state=structuredClone(s);},
    snapshot:()=>({day:state.day,daily:{waterGal:1440}}),
    equipmentSnapshot:()=>ids.map((id,i)=>({id,type:i?'fan':'heater',nativeDailyDemandWh:1440*(i+1)})),
    advanceDay:supply=>{state.day++;state.supply=structuredClone(supply);}
  };
  return {farm,step:createOriginalFarmMinuteStep(farm),state:initialOriginalFarmMinuteState(farm)};
}
test('Farm partial electrical and water delivery retains per-device deficits and daily coverage',()=>{
  const {farm,step,state}=fixture();
  const a=step({minute:1438,requestedWh:3,deliveredWh:1.5,waterDeliveredL:1,state});
  assert.equal(a.waterConsumedL,1);
  assert.deepEqual(a.native.equipment.map(e=>[e.requestedWh,e.servedWh,e.unservedWh]),[[1,1,0],[2,.5,1.5]]);
  const b=step({minute:1439,requestedWh:3,deliveredWh:0,waterDeliveredL:0,state:a.state});
  assert.equal(b.native.advancedDay,true);
  assert.deepEqual(b.native.completedDay.supply.equipmentCoverageById,{heater:.5,fan:.125});
  assert.equal(b.native.completedDay.supply.electricityCoverage,.25);
  assert.equal(b.native.completedDay.supply.waterCoverage,1/(2*3.78541));
  assert.equal(farm.snapshot().day,0);
  assert.equal(b.state.checkpoint.day,1);
});
test('invalid or colliding native identities fail without mutating singleton',()=>{
  for(const ids of [[1,'1'],['','fan'],[null,'fan']]){
    const {farm}=fixture(ids);
    const before=farm.checkpoint();
    assert.throws(()=>originalFarmDemandPerMinute(farm),/identity/);
    assert.deepEqual(farm.checkpoint(),before);
  }
});
test('object-property-shaped equipment identities remain independent ledger entries',()=>{
  const {step,state}=fixture(['__proto__','constructor']);
  const r=step({minute:1439,requestedWh:3,deliveredWh:1,waterDeliveredL:0,state});
  assert.equal(Object.hasOwn(r.native.completedDay.supply.equipmentCoverageById,'__proto__'),true);
  assert.equal(r.native.completedDay.supply.equipmentCoverageById.__proto__,1);
  assert.equal(r.native.completedDay.supply.equipmentCoverageById.constructor,0);
});
