import test from "node:test";
import assert from "node:assert/strict";
import {validateLayout,saveLayout,LAYOUT_STORAGE_KEY} from "../src/visual-layout-storage.mjs";
const point={x:0,z:0,angle:0};
test("layout rejects delimiter-colliding site keys",()=>{
 assert.throws(()=>validateLayout({garden:point,sites:{"a|b":point},props:[]},["a","b"],[]));
});
test("oversized saves preserve previous stored layout",()=>{
 const storage=new Map([[LAYOUT_STORAGE_KEY,"previous"]]);
 assert.throws(()=>saveLayout({setItem:(k,v)=>storage.set(k,v)},{padding:"x".repeat(100001)}));
 assert.equal(storage.get(LAYOUT_STORAGE_KEY),"previous");
});
