import test from "node:test";
import assert from "node:assert/strict";
import {editHydraulicLinkInventory as edit} from "../src/native-hydraulic-controls.mjs";
const core={PIPE:{direct:{},tube:{}},cloneWorld:structuredClone};
const fixture=()=>({clockMinute:17,storedWaterL:5,water:{parts:[{id:"a",rt:{vol:20}},{id:"b",rt:{vol:3}}],pipes:[],produced:8,drained:2,spilled:1,diverted:4}});
const link={id:"e",from:"a",to:"b",kind:"direct"};
test("pipe addition and removal preserve all physical state",()=>{
 const d=fixture(),before=structuredClone(d),old=d.water;
 edit(d,"add",link,core);
 assert.deepEqual(d.water.pipes,[{...link,player:true}]);
 assert.deepEqual(old,before.water);
 assert.deepEqual({...d.water,pipes:[]},before.water);
 edit(d,"remove",{id:"e"},core);
 assert.deepEqual(d,before);
});
test("invalid links and duplicate identities roll back",()=>{
 const d=fixture();edit(d,"add",link,core);const before=structuredClone(d);
 for(const [op,l] of [["add",link],["add",{...link,id:"a"}],["add",{...link,id:"f",to:"missing"}],["add",{...link,id:"f",to:"a"}],["add",{...link,id:"f",kind:"unknown"}],["remove",{id:"missing"}]]){
  assert.throws(()=>edit(d,op,l,core));assert.deepEqual(d,before);
 }
});
