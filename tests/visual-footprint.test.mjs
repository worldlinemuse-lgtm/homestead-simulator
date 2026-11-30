import test from "node:test";
import assert from "node:assert/strict";
import {footprintInsideSite} from "../src/visual-layout.mjs";
test("placement checks entire footprint rather than center",()=>{
 assert.equal(footprintInsideSite({x0:55,x1:58,z0:0,z1:2}),true);
 assert.equal(footprintInsideSite({x0:55,x1:59,z0:0,z1:2}),false);
 assert.equal(footprintInsideSite({x0:0,x1:2,z0:-38,z1:-35}),false);
 assert.equal(footprintInsideSite({x0:2,x1:1,z0:0,z1:1}),false);
});
