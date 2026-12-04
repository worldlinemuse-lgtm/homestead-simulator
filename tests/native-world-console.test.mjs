import test from "node:test";
import assert from "node:assert/strict";
import {mountNativeWorldConsole} from "../src/native-world-console.mjs";
import {createOriginalNativeController} from "../src/native-coupled-runtime.mjs";

class Element {
  constructor(doc,tag){this.ownerDocument=doc;this.tagName=tag;this.children=[];this.handlers=new Map();this.textContent="";this.disabled=false;this.dataset={};this.value="";}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=[...children];}
  contains(node){return node===this||this.children.some(child=>child.contains(node));}
  remove(){this.removed=true;}
  setAttribute(key,value){this[key]=value;}
  addEventListener(name,fn){this.handlers.set(name,fn);}
  removeEventListener(name){this.handlers.delete(name);}
  checkValidity(){return this.value.trim()!=="" && Number.isFinite(Number(this.value)) && Number(this.value)>=Number(this.min) && Number(this.value)<=Number(this.max);}
  click(){this.handlers.get("click")?.();}
}
const document={createElement(tag){return new Element(document,tag);}};
const state={clockMinute:0,storedWaterL:4,waterCapacityL:10,solar:{},water:{},farm:{}};
const advanceHour=({clockMinute,state})=>({
  state:{...state,clockMinute:clockMinute+60},
  ledger:Array.from({length:60},(_,i)=>({
    minute:clockMinute+i,requestedWh:0,deliveredWh:0,
    baseServedWh:0,waterServedWh:0,farmServedWh:0,
    waterDeliveredL:0,waterConsumedL:0,waterOverflowL:0,
    waterRemainingL:state.storedWaterL
  })),
  totals:{energyRequestedWh:0,energyDeliveredWh:0,waterProducedL:0,waterConsumedL:0},
  waterOverflowL:0
});
test("scene and Utilities share real controller revisions and clock",()=>{
  const controller=createOriginalNativeController({initialState:state,advanceHour});
  const observed=[];
  const scene={renderNativeWorld(s,r){observed.push([s.clockMinute,r]);}};
  const root=new Element(document,"main");
  const ui=mountNativeWorldConsole({controller,scene,root});
  assert.deepEqual(observed,[[0,0]]);
  assert.equal(ui.clockMinute,0);
  const section=root.children[0];
  const button=section.children[2];
  button.click();
  assert.equal(controller.snapshot().clockMinute,60);
  assert.equal(ui.clockMinute,60);
  assert.deepEqual(observed.at(-1),[60,1]);
  ui.editAsset("tank",draft=>{draft.storedWaterL=7;});
  assert.equal(ui.snapshot().storedWaterL,7);
  assert.deepEqual(observed.at(-1),[60,2]);
  ui.dispose();
  assert.equal(section.removed,true);
  assert.equal(button.handlers.size,0);
});
test("invalid native advance reports error and does not mutate state",()=>{
  const controller=createOriginalNativeController({
    initialState:state,advanceHour(){throw Error("source solver failed");}
  });
  const errors=[];
  const root=new Element(document,"main");
  const ui=mountNativeWorldConsole({
    controller,scene:{renderNativeWorld(){}},root,onError:e=>errors.push(e.message)
  });
  root.children[0].children[2].click();
  assert.deepEqual(errors,["source solver failed"]);
  assert.equal(controller.snapshot().clockMinute,0);
  assert.equal(controller.revision,0);
  ui.dispose();
});

test("24-hour native advance uses the same controller and displays actual ledger totals",()=>{
  const controller=createOriginalNativeController({initialState:state,advanceHour});
  const root=new Element(document,"main");
  const sceneRevisions=[];
  const ui=mountNativeWorldConsole({controller,root,
    scene:{renderNativeWorld(s,r){sceneRevisions.push([s.clockMinute,r]);}}});
  const section=root.children[0];
  const dayButton=section.children[3];
  dayButton.click();
  assert.equal(controller.snapshot().clockMinute,1440);
  assert.equal(ui.clockMinute,1440);
  assert.deepEqual(sceneRevisions.at(-1),[1440,1]);
  assert.match(section.children[7].textContent,/Last 24 h/);
  assert.match(section.children[7].textContent,/electricity 0.00 Wh/);
  assert.match(section.children[7].textContent,/water 0.00 L produced/);
  assert.equal(dayButton.disabled,false);
  ui.dispose();
  assert.equal(dayButton.handlers.size,0);
});
test("failed 24-hour advance does not publish metering or partial state",()=>{
  const controller=createOriginalNativeController({initialState:state,
    advanceHour({clockMinute,state}){
      if(clockMinute===120)throw Error("native water solver failed");
      return advanceHour({clockMinute,state});
    }});
  const errors=[],root=new Element(document,"main");
  const ui=mountNativeWorldConsole({controller,root,
    scene:{renderNativeWorld(){}},onError:e=>errors.push(e.message)});
  const section=root.children[0];
  section.children[3].click();
  assert.deepEqual(errors,["native water solver failed"]);
  assert.equal(controller.snapshot().clockMinute,0);
  assert.equal(controller.revision,0);
  assert.equal(section.children[7].textContent,"");
  ui.dispose();
});

test("native console reports measured nonzero resource totals without inventing values",()=>{
  const measured=({clockMinute,state})=>({
    state:{...state,clockMinute:clockMinute+60,storedWaterL:state.storedWaterL+1},
    ledger:Array.from({length:60},(_,i)=>({
      minute:clockMinute+i,requestedWh:2,deliveredWh:1,
      baseServedWh:0.5,waterServedWh:0.25,farmServedWh:0.25,
      waterDeliveredL:0.05,waterConsumedL:2/60,waterOverflowL:0,
      waterRemainingL:state.storedWaterL+(i+1)/60
    })),
    totals:{energyRequestedWh:120,energyDeliveredWh:60,waterProducedL:3,waterConsumedL:2},
    waterOverflowL:0
  });
  const controller=createOriginalNativeController({initialState:{...state,waterCapacityL:40},advanceHour:measured});
  const root=new Element(document,"main");
  const ui=mountNativeWorldConsole({controller,root,scene:{renderNativeWorld(){}}});
  root.children[0].children[3].click();
  const display=root.children[0].children[7].textContent;
  assert.match(display,/Last 24 h/);
  assert.match(display,/1440.00 Wh delivered \/ 2880.00 Wh requested/);
  assert.match(display,/72.00 L produced, 48.00 L consumed/);
  assert.match(display,/28.00 L stored/);
  assert.equal(controller.snapshot().clockMinute,1440);
  ui.dispose();
});

test("both native advance controls remain disabled throughout a coupled batch",()=>{
  const root=new Element(document,"main");
  let section,observed;
  const controller=createOriginalNativeController({initialState:state,
    advanceHour(args){
      observed=[section.children[2].disabled,section.children[3].disabled];
      return advanceHour(args);
    }
  });
  const ui=mountNativeWorldConsole({controller,root,scene:{renderNativeWorld(){}}});
  section=root.children[0];
  section.children[3].click();
  assert.deepEqual(observed,[true,true]);
  assert.equal(section.children[2].disabled,false);
  assert.equal(section.children[3].disabled,false);
  ui.dispose();
});


test("native CSV export is enabled only after a complete metered batch",()=>{
  const controller=createOriginalNativeController({initialState:state,advanceHour});
  const root=new Element(document,"main");
  const ui=mountNativeWorldConsole({controller,root,scene:{renderNativeWorld(){}}});
  const section=root.children[0],exportButton=section.children[6];
  assert.equal(exportButton.disabled,true);
  section.children[2].click();
  assert.equal(exportButton.disabled,false);
  assert.equal(controller.snapshot().clockMinute,60);
  assert.equal(exportButton.handlers.has("click"),true);
  ui.editAsset("site",draft=>{draft.waterCapacityL=12;});
  assert.equal(exportButton.disabled,true);
  ui.dispose();
  assert.equal(exportButton.handlers.size,0);
});

test("failed native batch cannot enable CSV export",()=>{
  const controller=createOriginalNativeController({initialState:state,advanceHour(){throw Error("native failure");}});
  const root=new Element(document,"main");
  const ui=mountNativeWorldConsole({controller,root,scene:{renderNativeWorld(){}},onError(){}});
  const section=root.children[0];
  section.children[2].click();
  assert.equal(section.children[6].disabled,true);
  assert.equal(controller.snapshot().clockMinute,0);
  ui.dispose();
});

test("native hydraulic controls apply edits to exact source part identities",()=>{
  const initialState={...state,water:{parts:[
    {id:"p1",type:"pump_sky",params:{psi:20}},
    {id:"p2",type:"pump_sky",params:{psi:35}},
    {id:"r1",type:"ro",params:{drain:2}}
  ]}};
  const controller=createOriginalNativeController({initialState,advanceHour});
  const root=new Element(document,"main"),errors=[];
  const ui=mountNativeWorldConsole({controller,root,scene:{renderNativeWorld(){}},onError:e=>errors.push(e.message)});
  const group=root.children[0].children.find(e=>e.dataset.nativeHydraulicGroup==="true");
  assert.equal(group.children.length,4);
  const row=group.children.find(e=>e.children[0]?.children[0]?.dataset.nativeHydraulicId==="p2");
  const input=row.children[0].children[0],apply=row.children[1];
  assert.equal(input.dataset.nativeHydraulicField,"psi");
  input.value="45";apply.click();
  assert.deepEqual(controller.snapshot().water.parts.map(p=>p.params),[{psi:20},{psi:45},{drain:2}]);
  assert.equal(controller.revision,1);
  input.value="101";apply.click();
  assert.equal(controller.revision,1);
  assert.equal(errors.length,1);
  ui.dispose();
});

test("Farm equipment readout uses measured per-fixture electricity and clears after edits",()=>{
  const metered=args=>{
    const r=advanceHour(args);
    r.ledger=r.ledger.map(row=>({...row,requestedWh:3,deliveredWh:1.5,farmServedWh:1.5,
      native:{farm:{equipment:[
        {id:"h",type:"heater",requestedWh:1,servedWh:1},
        {id:"f",type:"fan",requestedWh:2,servedWh:.5}
      ]}}}));
    r.totals.energyRequestedWh=180;r.totals.energyDeliveredWh=90;
    return r;
  };
  const controller=createOriginalNativeController({initialState:state,advanceHour:metered});
  const root=new Element(document,"main");
  const ui=mountNativeWorldConsole({controller,root,scene:{renderNativeWorld(){}}});
  const panel=root.children[0].children.find(e=>e.dataset.nativeFarmMeter==="true");
  assert.equal(panel.hidden,true);
  root.children[0].children[2].click();
  assert.equal(panel.hidden,false);
  assert.deepEqual(panel.children[1].children.map(e=>e.textContent),[
    "heater #h","60.00 / 60.00 Wh delivered · 0.00 Wh unmet",
    "fan #f","30.00 / 120.00 Wh delivered · 90.00 Wh unmet"]);
  ui.editAsset("tank",draft=>{draft.waterCapacityL=12;});
  assert.equal(panel.hidden,true);
  assert.equal(panel.children.length,0);
  ui.dispose();
});
