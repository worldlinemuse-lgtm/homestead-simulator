import test from 'node:test';
import assert from 'node:assert/strict';
import {dragPlacementTarget,changedPlacement} from '../src/visual-layout.mjs';
test('drag preserves grab offset and snaps to quarter metres',()=>{
  assert.deepEqual(dragPlacementTarget({x:10.13,z:-3.18},{x:-2,z:.5}),{x:8.25,z:-2.75});
  assert.throws(()=>dragPlacementTarget({x:NaN,z:2},{x:0,z:0}),/Invalid drag/);
  assert.throws(()=>dragPlacementTarget({x:0,z:2},{x:0,z:0},0),/Invalid drag/);
});
test('returning to original position does not create a movement transaction',()=>{
  assert.equal(changedPlacement({x:1,z:2},{x:1,z:2}),false);
  assert.equal(changedPlacement({x:1,z:2},{x:1.25,z:2}),true);
  assert.equal(changedPlacement({x:1,z:2,angle:0},{x:1,z:2,angle:Math.PI/2}),true);
});
