import test from 'node:test';
import assert from 'node:assert/strict';
import {placementCenterInsideSite} from '../src/visual-layout.mjs';
test('reject unsafe terrain sampling coordinates before movement',()=>{
 for(const [x,z] of [[Infinity,0],[NaN,0],[0,-38],[59,0],[0,37],[1e100,0]])assert.equal(placementCenterInsideSite(x,z),false);
 for(const [x,z] of [[-58,-37],[58,36],[0,0]])assert.equal(placementCenterInsideSite(x,z),true);
});
