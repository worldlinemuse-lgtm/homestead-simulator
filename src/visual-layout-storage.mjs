export const LAYOUT_KEY="homestead.visual-layout.v1";
export function validateLayout(input,siteIds,types){
 const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join("|")===keys.slice().sort().join("|");
 const point=v=>exact(v,["x","z","angle"])&&[v.x,v.z,v.angle].every(Number.isFinite)&&Math.abs(v.x)<=1000&&Math.abs(v.z)<=1000&&Math.abs(v.angle)<=1e6;
 if(!exact(input,["version","layout"])||input.version!==1)throw Error("Unsupported layout version");
 const l=input.layout;
 if(!exact(l,["garden","sites","props"])||!point(l.garden)||!exact(l.sites,siteIds)||!Object.values(l.sites).every(point)||!Array.isArray(l.props)||l.props.length>100)throw Error("Invalid layout structure");
 const ids=new Set();
 for(const p of l.props){
  if(!exact(p,["id","type","x","z","angle"])||typeof p.id!=="string"||!/^prop-[1-9][0-9]{0,8}$/.test(p.id)||ids.has(p.id)||!types.includes(p.type)||!point({x:p.x,z:p.z,angle:p.angle}))throw Error("Invalid layout prop");
  ids.add(p.id);
 }
 return structuredClone(l);
}
export function saveLayout(storage,editor){storage.setItem(LAYOUT_KEY,JSON.stringify({version:1,layout:editor.layout()}));}
export function loadLayout(storage,editor){const raw=storage.getItem(LAYOUT_KEY);if(raw===null)throw Error("No saved layout");if(raw.length>100000)throw Error("Saved layout too large");return editor.restore(JSON.parse(raw));}
