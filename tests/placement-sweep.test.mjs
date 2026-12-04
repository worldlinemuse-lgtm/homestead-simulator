import test from "node:test";
import assert from "node:assert/strict";
import {placementSweep} from "../src/visual-layout.mjs";
test("fast drag checks intermediate footprints and reaches exact destination",()=>{const p=placementSweep({x:0,z:0},{x:3,z:4});assert.equal(p.length,20);assert.deepEqual(p.at(-1),{x:3,z:4});let last={x:0,z:0};for(const next of p){assert.ok(Math.hypot(next.x-last.x,next.z-last.z)<=.250000001);last=next;}});
test("invalid or unbounded sweep is rejected",()=>{assert.throws(()=>placementSweep({x:0,z:0},{x:Infinity,z:0}));assert.throws(()=>placementSweep({x:0,z:0},{x:10000,z:0}));});
