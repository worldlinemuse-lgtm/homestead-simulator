import test from "node:test";
import assert from "node:assert/strict";
import {reconnectHydraulicLink} from "../src/native-hydraulic-controls.mjs";
const core={PIPE:{hose:{}},cloneWorld:structuredClone};
const fixture=()=>({clockMinute:60,storedWaterL:7,water:{parts:[{id:"a",rt:{vol:20}},{id:"b",rt:{vol:3}},{id:"c",rt:{vol:4}}],pipes:[{id:"e",from:"a",to:"b",kind:"hose"}],produced:12,drained:2,spilled:1}});
test("reconnect preserves inventories and counters and isolates previous topology",()=>{
 const draft=fixture(),before=structuredClone(draft),old=draft.water;
 reconnectHydraulicLink(draft,"e","a","c",core);
 assert.equal(draft.water.pipes[0].to,"c");
 assert.deepEqual(old,before.water);
 assert.deepEqual(draft.water.parts,before.water.parts);
 assert.deepEqual({...draft.water,pipes:before.water.pipes},before.water);
 assert.equal(draft.storedWaterL,7);
 assert.equal(draft.clockMinute,60);
});
test("invalid endpoints and unknown links roll back without mutation",()=>{
 for(const args of [["e","a","a"],["e","a","missing"],["missing","a","c"]]){
  const draft=fixture(),before=structuredClone(draft);
  assert.throws(()=>reconnectHydraulicLink(draft,...args,core));
  assert.deepEqual(draft,before);
 }
});
