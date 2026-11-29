import test from "node:test";
import assert from "node:assert/strict";
import {hydraulicControls,editHydraulicPart} from "../src/native-hydraulic-controls.mjs";
const fixture=()=>({water:{parts:[{id:1,type:"pump_sky",params:{psi:50}},{id:2,type:"pump_sky",params:{psi:30}},{id:3,type:"ro",params:{drain:2}}]}});
test("distinct live pumps and treatment stages retain source identities",()=>{
 const world=fixture();
 assert.deepEqual(hydraulicControls(world).map(c=>[c.id,c.key,c.value]),[["1","psi",50],["2","psi",30],["3","drain",2]]);
 editHydraulicPart(world,"2","psi",60);editHydraulicPart(world,"3","drain",4);
 assert.deepEqual(world.water.parts.map(p=>p.params),[{psi:50},{psi:60},{drain:4}]);
});
test("invalid edits cannot mutate source state",()=>{
 const world=fixture(),before=structuredClone(world);
 for(const args of [["1","psi",101],["3","psi",20],["2","psi",NaN],["missing","psi",20],["3","drain",-1]])assert.throws(()=>editHydraulicPart(world,...args));
 assert.deepEqual(world,before);
});
