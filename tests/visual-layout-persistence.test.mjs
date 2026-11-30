import test from "node:test";
import assert from "node:assert/strict";
import {validateLayoutEnvelope} from "../src/visual-layout-persistence.mjs";
const point={x:1,z:2,angle:0};
const fixture=()=>({schema:1,layout:{garden:{...point},sites:{house:{...point}},props:[{id:"prop-7",type:"barrel",...point}]}});
test("layout schema validates and isolates saved data",()=>{const f=fixture(),v=validateLayoutEnvelope(f,["house"],["barrel"]);v.garden.x=5;assert.equal(f.layout.garden.x,1);});
test("rejects missing sites, duplicate IDs, invalid coordinates and unsupported schema",()=>{for(const mutate of [f=>delete f.layout.sites.house,f=>f.layout.props.push({...f.layout.props[0]}),f=>f.layout.garden.x=Infinity,f=>f.schema=2,f=>f.layout.props[0].type="unknown"]){const f=fixture();mutate(f);assert.throws(()=>validateLayoutEnvelope(f,["house"],["barrel"]));}});
