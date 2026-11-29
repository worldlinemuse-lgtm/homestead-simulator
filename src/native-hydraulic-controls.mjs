// Source-native controls for existing hydraulic parts. No duplicate physics.
const RULES=Object.freeze({pump_sky:Object.freeze({psi:[0,100,"Pressure (psi)"]}),ro:Object.freeze({drain:[0,10,"Reject-water ratio"]})});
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
    label:type==="pump_sky"?"Water pressure pump":"Reverse-osmosis treatment stage"}))
    .sort((a,b)=>a.type.localeCompare(b.type)||a.id.localeCompare(b.id));
}
