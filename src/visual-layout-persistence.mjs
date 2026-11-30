export function validateLayoutEnvelope(value,siteIds,types){
 const exact=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join("|")===keys.slice().sort().join("|");
 const point=p=>exact(p,["x","z","angle"])&&[p.x,p.z,p.angle].every(Number.isFinite)&&Math.abs(p.x)<=1000&&Math.abs(p.z)<=1000&&Math.abs(p.angle)<=100000;
 if(!exact(value,["schema","layout"])||value.schema!==1)throw new RangeError("Unsupported layout schema");
 const l=value.layout;
 if(!exact(l,["garden","sites","props"])||!point(l.garden)||!exact(l.sites,siteIds)||!Object.values(l.sites).every(point)||!Array.isArray(l.props)||l.props.length>200)throw new RangeError("Invalid layout structure");
 const ids=new Set();
 for(const p of l.props){
  if(!exact(p,["id","type","x","z","angle"])||typeof p.id!=="string"||!/^prop-[1-9][0-9]{0,8}$/.test(p.id)||ids.has(p.id)||!types.includes(p.type)||!point({x:p.x,z:p.z,angle:p.angle}))throw new RangeError("Invalid layout prop");
  ids.add(p.id);
 }
 return structuredClone(l);
}
