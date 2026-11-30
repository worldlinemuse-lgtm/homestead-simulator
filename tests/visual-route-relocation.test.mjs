import test from 'node:test';import assert from 'node:assert/strict';import {relocateRouteSamples} from '../src/visual-layout.mjs';
test('relocated route preserves signed terrain clearance and exact equipment endpoints',()=>{
 const h=(x,z)=>Math.sin(x)*2+z*.1;
 const samples=Array.from({length:21},(_,i)=>({x:i,z:0,y:h(i,0)+(i===10?-.4:.3)}));
 const first={x:4,z:5,y:9},last={x:24,z:5,y:7};
 const moved=relocateRouteSamples(samples,first,last,h);
 assert.deepEqual(moved[0],first);assert.deepEqual(moved.at(-1),last);
 for(let i=1;i<20;i++)assert.ok(Math.abs(moved[i].y-h(moved[i].x,moved[i].z)-(samples[i].y-h(samples[i].x,samples[i].z)))<1e-9);
});
