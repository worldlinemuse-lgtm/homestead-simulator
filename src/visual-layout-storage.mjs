export const LAYOUT_STORAGE_KEY="homestead.visual-layout.v1";
export const MAX_LAYOUT_LENGTH=100000;
export function validateLayout(value,siteIds,types){
 const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(key=>Object.hasOwn(v,key));
 const point=v=>exact(v,["x","z","angle"])&&[v.x,v.z,v.angle].every(Number.isFinite)&&Math.abs(v.x)<=1000&&Math.abs(v.z)<=1000&&Math.abs(v.angle)<=1e6;
 if(!exact(value,["garden","sites","props"])||!point(value.garden)||!exact(value.sites,siteIds)||!Object.values(value.sites).every(point)||!Array.isArray(value.props)||value.props.length>200)throw new RangeError("Invalid layout schema");
 const ids=new Set(siteIds);
 for(const p of value.props){
  if(!exact(p,["id","type","x","z","angle"])||typeof p.id!=="string"||!/^prop-[1-9][0-9]{0,8}$/.test(p.id)||ids.has(p.id)||!types.includes(p.type)||!point({x:p.x,z:p.z,angle:p.angle}))throw new RangeError("Invalid layout prop");
  ids.add(p.id);
 }
 return structuredClone(value);
}
export function encodeLayout(layout){
 const raw=JSON.stringify({version:1,layout});
 if(raw.length>MAX_LAYOUT_LENGTH)throw new RangeError("Saved layout too large");
 return raw;
}
export function saveLayout(storage,layout){
 storage.setItem(LAYOUT_STORAGE_KEY,encodeLayout(layout));
}
export function loadLayout(storage){
 const raw=storage.getItem(LAYOUT_STORAGE_KEY);
 if(raw===null)throw new Error("No saved layout");
 return decodeLayout(raw);
}
export function decodeLayout(raw){
 if(typeof raw!=="string")throw new TypeError("Layout must be JSON text");
 if(raw.length>MAX_LAYOUT_LENGTH)throw new RangeError("Saved layout too large");
 const data=JSON.parse(raw);
 if(!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).sort().join(",")!=="layout,version"||data.version!==1)throw new RangeError("Unsupported layout version");
 return data.layout;
}

export function absoluteRotationDelta(current,degrees){
 if(!Number.isFinite(current)||!Number.isFinite(degrees)||degrees<0||degrees>360)throw new RangeError("Orientation must be 0–360 degrees");
 const turn=2*Math.PI,target=degrees*Math.PI/180;
 return ((target-current+Math.PI)%turn+turn)%turn-Math.PI;
}
