import test from "node:test";
import assert from "node:assert/strict";
import {removeConnectedOriginalWaterEquipment} from "../src/native-equipment-edits.mjs";
const core={DEF:{tank:{}},PIPE:{tube:{}},cloneWorld:structuredClone,mkPart(){throw Error("unexpected factory");}};
const world=()=>({water:{parts:[{id:"a",type:"tank",rt:{vol:12}},{id:"b",type:"tank",rt:{vol:0}},{id:"c",type:"tank",rt:{vol:7}}],pipes:[{id:"ab",from:"a",to:"b",kind:"tube"},{id:"bc",from:"b",to:"c",kind:"tube"},{id:"ac",from:"a",to:"c",kind:"tube"}]}});
test("atomic removal preserves liquid and unrelated links",()=>{
 const draft=world(),before=structuredClone(draft);
 removeConnectedOriginalWaterEquipment(draft,core,"b");
 assert.deepEqual(draft.water.parts,[before.water.parts[0],before.water.parts[2]]);
 assert.deepEqual(draft.water.pipes,[before.water.pipes[2]]);
 assert.equal(draft.water.parts.reduce((n,p)=>n+p.rt.vol,0),19);
});
test("nonempty removal and late validation failure roll back",()=>{
 const draft=world(),before=structuredClone(draft);
 assert.throws(()=>removeConnectedOriginalWaterEquipment(draft,core,"a"));
 assert.deepEqual(draft,before);
 let calls=0;
 const failing={...core,cloneWorld(w){if(++calls===2)throw Error("clone failure");return structuredClone(w);}};
 assert.throws(()=>removeConnectedOriginalWaterEquipment(draft,failing,"b"),/clone failure/);
 assert.deepEqual(draft,before);
});
