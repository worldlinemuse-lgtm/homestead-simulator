// Source-native controls for existing hydraulic parts. No duplicate physics.
const RULES=Object.freeze({pump_sky:Object.freeze({psi:[0,100,"Pressure (psi)"]}),pump_vevor:Object.freeze({psi:[0,100,"Pressure (psi)"]}),pump_chapin:Object.freeze({psi:[0,100,"Pressure (psi)"]}),valve:Object.freeze({open:[0,100,"Valve opening (%)"]}),ballv:Object.freeze({open:[0,100,"Valve opening (%)"]}),ro:Object.freeze({drain:[0,10,"Reject-water ratio"]})});
export function hydraulicControls(world){
  const parts=world?.water?.parts;
  if(!Array.isArray(parts))return [];
  const seen=new Set();
  return parts.flatMap(part=>{
    const id=String(part.id);
    if(part.id==null||id.trim()===""||seen.has(id))throw new Error("Invalid native hydraulic identity");
    seen.add(id);
    return Object.entries(RULES[part.type]||{}).filter(([key])=>Object.hasOwn(part.params||{},key)).map(([key,[min,max,label]])=>({id,type:part.type,key,min,max,label,value:part.params[key]}));
  });
}
export function editHydraulicPart(draft,id,key,value){
  const control=hydraulicControls(draft).find(c=>c.id===id&&c.key===key);
  if(!control||typeof value!=="number"||!Number.isFinite(value)||value<control.min||value>control.max)
    throw new RangeError("Invalid native hydraulic part setting");
  draft.water.parts.find(p=>String(p.id)===id).params[key]=value;
  return draft;
}

/** Stable source identities for selectable live Water components; no inferred topology. */
export function nativeHydraulicPickPlan(parts){
  const fields=hydraulicControls({water:{parts}});
  return fields.map(({id,type,key})=>({id,type,key,
    label:type.startsWith("pump_")?"Water pressure pump":type==="ro"?"Reverse-osmosis treatment stage":"Water valve"}))
    .sort((a,b)=>a.type.localeCompare(b.type)||a.id.localeCompare(b.id));
}

/** Change an existing source pipe's material without resetting hydraulic inventory.
 * The original solver owns resistance, adapters and flow on the next minute.
 */
export function editHydraulicLinkKind(draft,id,kind,core){
  const water=draft?.water;
  if(!Array.isArray(water?.pipes)||!Array.isArray(water.parts)||!core?.PIPE||
     typeof core.cloneWorld!=="function")throw new TypeError("Original hydraulic topology unavailable");
  if(typeof id!=="string"||!id.trim()||typeof kind!=="string"||!Object.hasOwn(core.PIPE,kind))
    throw new RangeError("Invalid native pipe identity or kind");
  const ids=new Set();
  for(const pipe of water.pipes){
    if(pipe.id==null||ids.has(String(pipe.id)))throw new Error("Duplicate or missing native pipe identity");
    ids.add(String(pipe.id));
  }
  const matches=water.pipes.filter(pipe=>String(pipe.id)===id);
  if(matches.length!==1)throw new RangeError("Unknown native pipe");
  const pipe=matches[0];
  if(pipe.from===pipe.to||!water.parts.some(part=>part.id===pipe.from)||!water.parts.some(part=>part.id===pipe.to))
    throw new Error("Invalid native pipe endpoints");
  const next=core.cloneWorld(water);
  if(next===water||next.pipes===water.pipes)throw new Error("Native topology clone not isolated");
  next.pipes.find(p=>String(p.id)===id).kind=kind;
  // Invalidate only derived solver caches; all physical state and counters survive.
  delete next._by;delete next._H;
  draft.water=next;
  return draft;
}

/** Reconnect an existing directed source pipe, preserving all physical inventory.
 * Endpoint IDs are exact native IDs, not scene IDs. Parallel pipes remain legal.
 */
export function reconnectHydraulicLink(draft,id,from,to,core){
  const water=draft?.water;
  if(!Array.isArray(water?.pipes)||!Array.isArray(water.parts)||
     typeof core?.cloneWorld!=="function"||!core.PIPE)
    throw new TypeError("Original hydraulic topology unavailable");
  const parts=new Map();
  for(const part of water.parts){
    if(part.id==null||parts.has(part.id))throw new Error("Invalid native part identity");
    parts.set(part.id,part);
  }
  if(from===to||!parts.has(from)||!parts.has(to))
    throw new RangeError("Invalid native pipe endpoints");
  const ids=new Set();
  let selected;
  for(const pipe of water.pipes){
    if(pipe.id==null||ids.has(String(pipe.id)))throw new Error("Invalid native pipe identity");
    ids.add(String(pipe.id));
    if(String(pipe.id)===id)selected=pipe;
  }
  if(!selected||!Object.hasOwn(core.PIPE,selected.kind))throw new RangeError("Unknown native pipe");
  const next=core.cloneWorld(water);
  if(next===water||next.pipes===water.pipes||next.parts===water.parts||
     next.pipes.some((pipe,i)=>pipe===water.pipes[i]))
    throw new Error("Native topology clone not isolated");
  const pipe=next.pipes.find(p=>String(p.id)===id);
  pipe.from=from;pipe.to=to;
  for(const edge of next.pipes){
    if(edge.from===edge.to||!parts.has(edge.from)||!parts.has(edge.to)||
       !Object.hasOwn(core.PIPE,edge.kind))throw new RangeError("Invalid native topology");
  }
  delete next._by;delete next._H;
  draft.water=next;
  return draft;
}

/** Add or remove a source-native pipe. Pipes hold no liquid inventory in the
 * original solver; all stored volume belongs to parts. Commit only after validation.
 */
export function editHydraulicLinkInventory(draft, operation, link, core){
  const water=draft?.water;
  if(!Array.isArray(water?.parts)||!Array.isArray(water.pipes)||!core?.PIPE||
     typeof core.cloneWorld!=="function")throw new TypeError("Original hydraulic topology unavailable");
  if(!["add","remove"].includes(operation)||typeof link?.id!=="string"||!link.id.trim())
    throw new RangeError("Invalid pipe inventory operation");
  const parts=new Set(water.parts.map(p=>p.id));
  if(parts.size!==water.parts.length||parts.has(null)||parts.has(undefined))
    throw new Error("Invalid native part identity");
  const ids=new Set(water.parts.map(p=>String(p.id)));
  for(const p of water.pipes){
    if(p.id==null||ids.has(String(p.id)))throw new Error("Duplicate native hydraulic identity");
    ids.add(String(p.id));
  }
  const exists=water.pipes.some(p=>String(p.id)===link.id);
  if(operation==="add"&&(ids.has(link.id)||link.from===link.to||
     !parts.has(link.from)||!parts.has(link.to)||!Object.hasOwn(core.PIPE,link.kind)))
    throw new RangeError("Invalid new native pipe");
  if(operation==="remove"&&!exists)throw new RangeError("Unknown native pipe");
  const next=core.cloneWorld(water);
  if(next===water||next.parts===water.parts||next.pipes===water.pipes||
     next.pipes.some((p,i)=>p===water.pipes[i]))throw new Error("Native topology clone not isolated");
  if(operation==="add")next.pipes.push({id:link.id,from:link.from,to:link.to,kind:link.kind,player:true});
  else next.pipes=next.pipes.filter(p=>String(p.id)!==link.id);
  for(const p of next.pipes){
    if(p.from===p.to||!parts.has(p.from)||!parts.has(p.to)||!Object.hasOwn(core.PIPE,p.kind))
      throw new RangeError("Invalid native topology");
  }
  delete next._by;delete next._H;
  draft.water=next;
  return draft;
}

/** Add an empty original component or remove an empty, disconnected component.
 * Never silently create or discard liquid or reset existing treatment state.
 */
export function editHydraulicPartInventory(draft,operation,part,core){
  const water=draft?.water;
  if(!Array.isArray(water?.parts)||!Array.isArray(water.pipes)||
     !core?.DEF||!core.PIPE||typeof core.mkPart!=="function"||
     typeof core.cloneWorld!=="function")throw new TypeError("Original hydraulic component factory unavailable");
  if(!["add","remove"].includes(operation)||typeof part?.id!=="string"||!part.id.trim())
    throw new RangeError("Invalid component inventory operation");
  const ids=new Set();
  for(const item of [...water.parts,...water.pipes]){
    if(typeof item.id!=="string"||!item.id.trim()||ids.has(item.id))
      throw new Error("Invalid native hydraulic identity");
    ids.add(item.id);
  }
  const existing=water.parts.find(p=>p.id===part.id);
  if(operation==="add"&&(ids.has(part.id)||!Object.hasOwn(core.DEF,part.type)||
     !Number.isFinite(part.x)||!Number.isFinite(part.z)))
    throw new RangeError("Invalid new native component");
  if(operation==="remove"&&(!existing||existing.rt?.vol!==0||
     water.pipes.some(p=>p.from===part.id||p.to===part.id)))
    throw new RangeError("Disconnect and empty the native component before removal");
  const next=core.cloneWorld(water);
  if(next===water||next.parts===water.parts||next.pipes===water.pipes||
     next.parts.some((p,i)=>p===water.parts[i]))throw new Error("Native topology clone not isolated");
  if(operation==="add"){
    const created=core.mkPart(part.type,part.x,part.z,{id:part.id,params:{init:0}});
    if(created?.id!==part.id||created.type!==part.type||created.rt?.vol!==0)
      throw new Error("Original component factory did not create empty inventory");
    next.parts.push(created);
  }else next.parts=next.parts.filter(p=>p.id!==part.id);
  const endpoints=new Set(next.parts.map(p=>p.id));
  for(const pipe of next.pipes){
    if(pipe.from===pipe.to||!endpoints.has(pipe.from)||!endpoints.has(pipe.to)||
       !Object.hasOwn(core.PIPE,pipe.kind))throw new RangeError("Invalid native topology");
  }
  delete next._by;delete next._H;
  draft.water=next;
  return draft;
}
