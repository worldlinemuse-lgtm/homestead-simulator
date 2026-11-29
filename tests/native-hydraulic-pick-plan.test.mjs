import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeHydraulicPickPlan} from '../src/native-hydraulic-controls.mjs';
test('live hydraulic selection identities survive source order and parameter edits',()=>{
  const p=[{id:2,type:'pump_sky',params:{psi:30}},{id:1,type:'pump_sky',params:{psi:10}},{id:'r',type:'ro',params:{drain:3}},{id:'tank',type:'barrel50',params:{}}];
  const before=nativeHydraulicPickPlan(p);
  p.reverse();p[2].params.psi=42;
  assert.deepEqual(nativeHydraulicPickPlan(p),before);
  assert.deepEqual(before.map(e=>e.id),['1','2','r']);
  assert.deepEqual(nativeHydraulicPickPlan(undefined),[]);
});
