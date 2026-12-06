import test from "node:test";
import assert from "node:assert/strict";
import {absoluteRotationDelta,loadLayout} from "../src/visual-layout-storage.mjs";
test("absolute orientation uses shortest swept rotation",()=>{assert.ok(Math.abs(absoluteRotationDelta(350*Math.PI/180,10)-20*Math.PI/180)<1e-9);assert.ok(Math.abs(absoluteRotationDelta(10*Math.PI/180,350)+20*Math.PI/180)<1e-9);assert.equal(absoluteRotationDelta(0,360),0);for(const v of [-1,361,NaN])assert.throws(()=>absoluteRotationDelta(0,v));});
test("reject malformed storage envelope",()=>{for(const raw of ['null','[]','{"version":1,"layout":{},"extra":1}'])assert.throws(()=>loadLayout({getItem:()=>raw}));});
