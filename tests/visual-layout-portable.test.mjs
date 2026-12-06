import test from "node:test";
import assert from "node:assert/strict";
import {encodeLayout,decodeLayout} from "../src/visual-layout-storage.mjs";
test("portable layout envelope round trips without changing coordinates",()=>{
 const layout={garden:{x:1,z:2,angle:Math.PI},sites:{},props:[]};
 assert.deepEqual(decodeLayout(encodeLayout(layout)),layout);
});
test("portable layout rejects oversized and unsupported envelopes",()=>{
 for(const raw of [null,"x".repeat(100001),'{"version":2,"layout":{}}','{"version":1,"layout":{},"extra":1}'])assert.throws(()=>decodeLayout(raw));
});
