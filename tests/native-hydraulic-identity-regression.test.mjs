import test from 'node:test';
import assert from 'node:assert/strict';
import {hydraulicControls,editHydraulicPart} from '../src/native-hydraulic-controls.mjs';
const pump=id=>({id,type:'pump_sky',params:{psi:20}});
test('hydraulic identities reject empty, missing and duplicate IDs before editing',()=>{
 for(const parts of [[pump('')],[pump(' ')],[pump(null)],[pump(1),pump('1')]]){
  const world={water:{parts}};const before=structuredClone(world);
  assert.throws(()=>editHydraulicPart(world,'1','psi',40),/identity/);
  assert.deepEqual(world,before);
 }
});
