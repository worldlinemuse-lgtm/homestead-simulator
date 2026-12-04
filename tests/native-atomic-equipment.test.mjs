import test from "node:test";
import assert from "node:assert/strict";
import {addConnectedOriginalWaterEquipment} from "../src/native-equipment-edits.mjs";
const core={DEF:{tank:{}},PIPE:{tube:{}},cloneWorld:structuredClone,
  mkPart:(type,x,z,o)=>({type,x,z,id:o.id,params:o.params,rt:{vol:0}})};
const initial=()=>({clockMinute:60,storedWaterL:12,water:{produced:7,parts:[{id:"a",x:0,z:0,rt:{vol:30}},{id:"b",x:2,z:0,rt:{vol:4}}],pipes:[]}});
test("atomic default equipment and two connections preserve inventory",()=>{
  const d=initial();addConnectedOriginalWaterEquipment(d,core,{type:"tank",from:"a",to:"b"});
  assert.equal(d.water.parts.length,3);assert.equal(d.water.pipes.length,2);
  assert.equal(d.water.parts.reduce((n,p)=>n+p.rt.vol,0),34);
  assert.equal(d.water.produced,7);assert.equal(d.storedWaterL,12);assert.equal(d.clockMinute,60);
  assert.equal(d.water.pipes[0].to,d.water.parts[2].id);
  assert.equal(d.water.pipes[1].from,d.water.parts[2].id);
});
test("second connection failure rolls back first connection and equipment",()=>{
  const d=initial(),before=structuredClone(d);
  assert.throws(()=>addConnectedOriginalWaterEquipment(d,core,{type:"tank",from:"a",to:"missing"}));
  assert.deepEqual(d,before);
});
