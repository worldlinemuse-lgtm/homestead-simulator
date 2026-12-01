/** Visual-only equipment mounting dimensions (metres), not construction specs. */
export const SOLAR_RACK=Object.freeze({heightM:2.15,tiltRad:-.34,halfThicknessM:.11,postGapM:.055});
export function solarPostMount(zRelativeM,terrainRelativeM){
 if(!Number.isFinite(zRelativeM)||!Number.isFinite(terrainRelativeM))
   throw new RangeError("Invalid solar support coordinates");
 // World-space underside at a vertical post's fixed Z (invert the rotated box).
 // A local-Z sample is not the same point after rack rotation.
 const undersideM=SOLAR_RACK.heightM-
   Math.tan(SOLAR_RACK.tiltRad)*zRelativeM-
   SOLAR_RACK.halfThicknessM/Math.cos(SOLAR_RACK.tiltRad);
 const postTopM=undersideM-SOLAR_RACK.postGapM;
 const postBottomM=Math.min(-.12,terrainRelativeM-.22);
 if(postTopM<=postBottomM)throw new RangeError("Solar post would be inverted");
 return Object.freeze({undersideM,postTopM,postBottomM,
  lengthM:postTopM-postBottomM,centerM:(postTopM+postBottomM)/2,
  clearanceM:undersideM-postTopM});
}
/** Decorative rabbit-hutch roof overhang on either side of the actual cage. */
export const RABBIT_HUTCH_ROOF=Object.freeze({cageWidthM:7.45,roofWidthM:7.65,
 cageDepthM:3.05,roofDepthM:3.27,heightM:3.43});

/** Snap the ground-relative grab offset, not the object's center to the pointer. */
export function dragPlacementTarget(point,offset,step=.25){
 if(!Number.isFinite(step)||step<=0||!point||!offset||
    ![point.x,point.z,offset.x,offset.z].every(Number.isFinite))
   throw new RangeError("Invalid drag coordinates");
 const snap=n=>Math.round(n/step)*step;
 return {x:snap(point.x+offset.x),z:snap(point.z+offset.z)};
}
export function changedPlacement(start,end){
 return Math.abs(start.x-end.x)>1e-7||Math.abs(start.z-end.z)>1e-7||
        Math.abs((start.angle??0)-(end.angle??0))>1e-7;
}

/** Entire projected footprint must remain inside the editable terrain. */
export function footprintInsideSite(b){
 return Boolean(b&&[b.x0,b.x1,b.z0,b.z1].every(Number.isFinite)&&
 b.x0<=b.x1&&b.z0<=b.z1&&b.x0>=-58&&b.x1<=58&&b.z0>=-37&&b.z1<=36);
}

/** Subdivide a pointer move so a large frame delta cannot tunnel through obstacles. */
export function placementSweep(from,to,maxStep=.25){
 if(![from?.x,from?.z,to?.x,to?.z,maxStep].every(Number.isFinite)||maxStep<=0)throw new RangeError("Invalid placement sweep");
 const distance=Math.hypot(to.x-from.x,to.z-from.z);
 const n=Math.max(1,Math.ceil(distance/maxStep));
 if(n>1024)throw new RangeError("Placement sweep exceeds site");
 return Array.from({length:n},(_,i)=>({x:from.x+(to.x-from.x)*(i+1)/n,z:from.z+(to.z-from.z)*(i+1)/n}));
}

/** Sample a relocated route against the actual heightfield, preserving its
 * original signed clearance profile, including deliberately buried sections. */
export function relocateRouteSamples(samples,first,last,height){
 if(samples.length<2)throw new RangeError("Route needs two endpoints");
 const a=samples[0],b=samples.at(-1);
 return samples.map((p,i)=>{
  if(i===0)return {...first};
  if(i===samples.length-1)return {...last};
  const t=i/(samples.length-1);
  const x=p.x+(first.x-a.x)*(1-t)+(last.x-b.x)*t;
  const z=p.z+(first.z-a.z)*(1-t)+(last.z-b.z)*t;
  return {x,z,y:height(x,z)+p.y-height(p.x,p.z)};
 });
}

/** Reject out-of-world centers before sampling terrain or allocating geometry. */
export function placementCenterInsideSite(x,z){
 return Number.isFinite(x)&&Number.isFinite(z)&&x>=-58&&x<=58&&z>=-37&&z<=36;
}
