import test from "node:test";
import assert from "node:assert/strict";
import {validateLayout,saveLayout,loadLayout} from "../src/visual-layout-storage.mjs";
const point={x:1,z:2,angle:0};
const layout={garden:point,sites:{house:point},props:[{id:"prop-4",type:"barrel",...point}]};
test("layout round trip and defensive copy",()=>{const map=new Map(),storage={setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k)??null};saveLayout(storage,layout);const copy=validateLayout(loadLayout(storage),["house"],["barrel"]);assert.deepEqual(copy,layout);copy.garden.x=9;assert.equal(layout.garden.x,1);});
test("reject invalid identity, nonfinite coordinates, missing sites and unknown props",()=>{for(const bad of [{...layout,sites:{}},{...layout,garden:{...point,x:Infinity}},{...layout,props:[...layout.props,...layout.props]},{...layout,props:[{...layout.props[0],type:"unknown"}]}])assert.throws(()=>validateLayout(bad,["house"],["barrel"]));});
