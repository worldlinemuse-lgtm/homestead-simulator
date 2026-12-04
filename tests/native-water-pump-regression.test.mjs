import test from 'node:test';
import assert from 'node:assert/strict';
import {createOriginalWaterMinuteStep} from '../src/native-water-minute.mjs';

// Instrument the adapter boundary; this is not a replacement hydraulic solver.
function fixture() {
  const state={produced:0,parts:[
    {id:'a',type:'pump_sky',params:{psi:40}},
    {id:'b',type:'pump_sky',params:{psi:25}},
    {id:'excluded',type:'pump_sky',params:{psi:99}}
  ]};
  const observed=[];
  const core={
    cloneWorld:world=>structuredClone(world),
    step(world,seconds) {
      observed.push(world.parts.map(p=>p.params.psi));
      const dt=Math.min(seconds,17);
      return {dt};
    }
  };
  const step=createOriginalWaterMinuteStep(core,{pumps:[{id:'a',psi:40},{id:'b',psi:25}]});
  return {state,observed,step};
}

test('fully powered configured pumps retain their own pressure; unmetered pump remains off',()=>{
  const {state,observed,step}=fixture();
  const result=step({minute:0,requestedWh:10,deliveredWh:10,state});
  assert.equal(result.native.pumpEnabled,true);
  assert.equal(result.native.elapsedSeconds,60);
  assert.equal(result.native.hydraulicSubsteps,4);
  for(const pressure of observed) assert.deepEqual(pressure,[40,25,0]);
  assert.deepEqual(result.state.parts.map(p=>p.params.psi),[40,25,99]);
  assert.deepEqual(state.parts.map(p=>p.params.psi),[40,25,99]);
  assert.notEqual(result.state,state);
});

test('partial power runs only fully allocated pumps and recovery restores all configured pressure',()=>{
  const {state,observed,step}=fixture();
  const brownout=step({minute:0,requestedWh:10,deliveredWh:9,state});
  assert.equal(brownout.native.pumpEnabled,true);
  assert.deepEqual(brownout.native.pumpAllocations,[
    {id:'a',requestedWh:5,servedWh:5,unservedWh:0,enabled:true},
    {id:'b',requestedWh:5,servedWh:4,unservedWh:1,enabled:false}
  ]);
  for(const pressure of observed) assert.deepEqual(pressure,[40,0,0]);
  assert.deepEqual(brownout.state.parts.map(p=>p.params.psi),[40,25,99]);
  observed.length=0;
  const blackout=step({minute:1,requestedWh:10,deliveredWh:0,state:brownout.state});
  assert.equal(blackout.native.pumpEnabled,false);
  for(const pressure of observed) assert.deepEqual(pressure,[0,0,0]);
  observed.length=0;
  const recovered=step({minute:2,requestedWh:10,deliveredWh:10,state:blackout.state});
  assert.equal(recovered.native.pumpEnabled,true);
  for(const pressure of observed) assert.deepEqual(pressure,[40,25,0]);
});

test('zero demand cannot generate pump pressure and excessive allocation is rejected',()=>{
  const {state,observed,step}=fixture();
  const idle=step({minute:0,requestedWh:0,deliveredWh:0,state});
  assert.equal(idle.native.pumpEnabled,false);
  for(const pressure of observed) assert.deepEqual(pressure,[0,0,0]);
  assert.throws(()=>step({minute:1,requestedWh:1,deliveredWh:2,state}),/exceeds request/);
});
