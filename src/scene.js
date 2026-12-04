import {validateLayout} from "./visual-layout-storage.mjs";
import * as THREE from "three";
import {nativeFarmWorldPoses,nativeFarmComponentFootprint,FEET_TO_METRES} from "./upstream/farm-world/pose-adapter.mjs";
import {frameDeltaSeconds,smoothAlpha,gaitPose,chickenFootPhase,chickenSwingLift,
  CHICKEN_STANCE_FRACTION} from "./visual-motion.mjs";
import {FARM_PERIMETER,GARDEN_PLAN,gardenBounds,fenceToGardenClearance,
  nativeCoopRunPortal,aabbOverlap,FARM_ELECTRICAL_ROUTE,
  FARM_WATER_SUPPLY_ROUTE,utilityFenceClearance} from "./plot-layout.mjs";
import {seasonalSun} from "./seasonal-sun.mjs";
import {nativeHydraulicPickPlan} from "./native-hydraulic-controls.mjs";
import {solarPostMount,dragPlacementTarget,changedPlacement,footprintInsideSite,relocateRouteSamples,placementCenterInsideSite} from "./visual-layout.mjs";
import {nativeCoopRoofPlacement,nativeCoopGableProfile} from "./coop-roof-geometry.mjs";

/**
 * Homestead 3D landscape v2: a single physical site, NOT isolated simulation stages.
 * Geometry is illustrative: dimensions/electrical wiring are not installation plans.
 * All animation highlighting comes exclusively from the coordinator snapshot.
 * The original physics and biological models are untouched by this renderer.
 */
export function makeScene(canvas,onSelect=()=>{},farmVisual=null){
  const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:"high-performance"});
  // Adapt Farm Simulator world/perf.js's visual-only Auto quality policy.
  // Device DPR is an upper bound, not a promise of smooth rendering.
  const deviceDpr=Math.max(1,window.devicePixelRatio||1);
  const qualityDpr=[1,1.25,1.5];
  let qualityTier=deviceDpr>1.25?2:0,qualityFps=0;
  const quality={gaps:[],windowStart:0,slowSince:0,fastSince:0,coolUntil:0,
    changes:0,failedHigh:0,lockedHigh:false,frameCount:0};
  function pixelRatio(){return Math.min(deviceDpr,qualityDpr[qualityTier])}
  renderer.setPixelRatio(pixelRatio());
  function setVisualTier(t,now){
    if(t===qualityTier)return;
    qualityTier=THREE.MathUtils.clamp(t,0,2);
    quality.changes++;quality.coolUntil=now+5000;
    quality.slowSince=quality.fastSince=0;
    quality.gaps.length=0;
    renderer.setPixelRatio(pixelRatio());
    const r=canvas.getBoundingClientRect();
    renderer.setSize(Math.max(1,r.width),Math.max(1,r.height),false);
  }
  function observeFrameGap(now,gap){
    // Hidden tabs, debugging pauses and browser wakeups must not downgrade quality.
    if(document.hidden||gap>250||gap<=0){
      quality.gaps.length=0;quality.slowSince=quality.fastSince=0;
      quality.windowStart=now;return;
    }
    quality.gaps.push(gap);
    if(quality.gaps.length>90)quality.gaps.shift();
    if(now-quality.windowStart<600||quality.gaps.length<25)return;
    quality.windowStart=now;
    const ordered=[...quality.gaps].sort((a,b)=>a-b);
    const median=ordered[Math.floor(ordered.length/2)];
    qualityFps=1000/median;
    if(now<quality.coolUntil)return;
    if(qualityFps<39){
      quality.fastSince=0;
      if(!quality.slowSince)quality.slowSince=now;
      if(now-quality.slowSince>=2200&&qualityTier>0){
        if(qualityTier===2)quality.failedHigh++;
        if(quality.failedHigh>=2)quality.lockedHigh=true;
        setVisualTier(qualityTier-1,now);
      }
    }else if(qualityFps>55){
      quality.slowSince=0;
      if(!quality.fastSince)quality.fastSince=now;
      if(now-quality.fastSince>=10000&&qualityTier<2&&
         !(qualityTier===1&&quality.lockedHigh))setVisualTier(qualityTier+1,now);
    }else{quality.slowSince=quality.fastSince=0}
  }
  renderer.setClearColor(0xb9d8e6);
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.22;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const scene=new THREE.Scene();
  scene.fog=new THREE.FogExp2(0xaecbd2,.004);
  scene.background=new THREE.Color(0xb9d8e6);
  const camera=new THREE.PerspectiveCamera(46,1,.15,350);
  const skyLight=new THREE.HemisphereLight(0xe4f5ff,0x667b58,1.85);
  scene.add(skyLight);
  const direct=new THREE.DirectionalLight(0xfff1d9,2.5);
  direct.position.set(-38,60,12);direct.castShadow=true;
  direct.shadow.mapSize.set(2048,2048);
  direct.shadow.camera.left=-86;direct.shadow.camera.right=86;
  direct.shadow.camera.top=75;direct.shadow.camera.bottom=-75;
  direct.shadow.camera.near=1;direct.shadow.camera.far=200;
  direct.shadow.bias=-.00018;scene.add(direct);
  const V=(x,y,z)=>new THREE.Vector3(x,y,z);
  const mat=(color,o={})=>new THREE.MeshStandardMaterial({color,roughness:.86,...o});
  const m={
    grass:mat(0x72965f,{vertexColors:true,side:THREE.DoubleSide}),
    earth:mat(0x9a8a72), path:mat(0xa69b83,{vertexColors:true,side:THREE.DoubleSide}),
    bank:mat(0x6b8971,{vertexColors:true,side:THREE.DoubleSide}),
    creek:mat(0x4d838a,{metalness:.08,roughness:.32,transparent:true,opacity:.92,side:THREE.DoubleSide}),
    wood:mat(0x8b6548),cedar:mat(0x9c7856),darkWood:mat(0x5f4939),trim:mat(0xe8d6bc),
    roof:mat(0x46525a,{metalness:.18,roughness:.67}),roofAlt:mat(0x72504b),glass:mat(0xb6ced1,{metalness:.05,roughness:.18}),
    metal:mat(0x91a4a9,{metalness:.71,roughness:.34}),steel:mat(0x353f46,{metalness:.75,roughness:.31}),
    solar:mat(0x101d31,{metalness:.36,roughness:.19}),frame:mat(0x5a636c,{metalness:.66,roughness:.35}),
    pipe:mat(0x55757f,{metalness:.37,roughness:.45}),electric:mat(0x715d40,{metalness:.35}),
    water:mat(0x46a9d0,{metalness:.12,roughness:.16,transparent:true,opacity:.8,side:THREE.DoubleSide}),
    tank:mat(0xc0d0ca,{metalness:.28,roughness:.34,transparent:true,opacity:.48,side:THREE.DoubleSide,depthWrite:false}),
    concrete:mat(0x999f9d),stone:mat(0x85867b),bark:mat(0x564c35),
    foliage:mat(0x426b42,{roughness:.92}),foliage2:mat(0x5c8250,{roughness:.94}),
    straw:mat(0xd0b784),feather:mat(0xcdb394),featherWhite:mat(0xdad5cb),rabbit:mat(0xcfc5ae),pink:mat(0xb28e8b),
    eyes:mat(0x2c2b26,{roughness:.23}),comb:mat(0xb54437),beak:mat(0xc7a25b),
    glow:mat(0xffcf74,{emissive:0xd59c42,emissiveIntensity:.7}),
    flow:mat(0x7ce7f7,{emissive:0x49a4d2,emissiveIntensity:.75})
  };
  // Small, deterministic procedural PBR maps: locally generated, no external textures.
  // Wood grain, standing-seam roof, and solar cells are visual detail, NOT equipment specs.
  function illustratedTexture(kind){
    const side=512,canvas=document.createElement("canvas");canvas.width=canvas.height=side;
    const ctx=canvas.getContext("2d");let seed=kind.length*2391+97;
    const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
    if(kind==="cedar"||kind==="wood"){
      ctx.fillStyle=kind==="cedar"?"#97785b":"#8d6b4a";ctx.fillRect(0,0,side,side);
      for(let row=0;row<18;row++){
        const y=row*30,light=Math.floor(110+rnd()*48);
        ctx.fillStyle="rgba(240,209,160,.075)";ctx.fillRect(0,y+2,side,24);
        ctx.fillStyle="rgba(30,22,15,.35)";ctx.fillRect(0,y+29,side,2);
        const shift=(row%2)*120;
        for(let x=-shift;x<side;x+=150){
          ctx.fillStyle="rgba(43,32,21,.26)";ctx.fillRect(x,y+2,2,26);
          for(let j=0;j<15;j++){
            ctx.fillStyle=rnd()>.56?"rgba(255,232,180,.09)":"rgba(38,29,18,.09)";
            ctx.fillRect(x+rnd()*150,y+2+rnd()*24,15+rnd()*85,.5+rnd()*1.3);
          }
        }
      }
    }else if(kind==="roof"){
      ctx.fillStyle="#485560";ctx.fillRect(0,0,side,side);
      for(let j=0;j<13;j++){
        const y=j*40,shift=j%2?28:0;
        ctx.fillStyle="rgba(8,19,22,.25)";ctx.fillRect(0,y+38,side,2);
        for(let x=-shift;x<side;x+=60){
          const g=Math.floor(77+rnd()*28);ctx.fillStyle="rgb("+g+","+(g+7)+","+(g+12)+")";
          ctx.fillRect(x+1,y+2,57,35);
          ctx.fillStyle="rgba(232,242,239,.045)";ctx.fillRect(x+4,y+4,51,2);
        }
      }
    }else if(kind==="grass"||kind==="gravel"||kind==="river"){
      const base=kind==="grass"?"#79945d":kind==="gravel"?"#968b73":"#5a98a3";
      ctx.fillStyle=base;ctx.fillRect(0,0,side,side);
      const count=kind==="grass"?23000:kind==="gravel"?15000:2300;
      for(let i=0;i<count;i++){
        const x=rnd()*side,y=rnd()*side,v=rnd();
        if(kind==="grass"){
          ctx.strokeStyle=v>.5?"rgba(43,82,40,.20)":"rgba(204,213,130,.17)";
          ctx.lineWidth=.6+rnd()*.85;ctx.beginPath();
          ctx.moveTo(x,y);ctx.lineTo(x+(rnd()-.5)*3,y-2-rnd()*5);ctx.stroke();
        }else if(kind==="gravel"){
          ctx.fillStyle=v>.5?"rgba(42,41,34,.25)":"rgba(239,234,216,.20)";
          const sz=.3+rnd()*2.4;ctx.fillRect(x,y,sz,sz*.75);
        }else{
          ctx.strokeStyle=v>.5?"rgba(225,250,243,.21)":"rgba(17,88,122,.21)";
          ctx.lineWidth=.6+rnd()*1.6;ctx.beginPath();
          ctx.moveTo(x,y);ctx.quadraticCurveTo(x+4,y-1,x+13+rnd()*23,y);ctx.stroke();
        }
      }
    }else if(kind==="solar"){
      ctx.fillStyle="#131c35";ctx.fillRect(0,0,side,side);
      for(let row=0;row<6;row++)for(let col=0;col<10;col++){
        const x=col*51.2,y=row*85.3;
        const a=Math.floor(25+rnd()*12),b=Math.floor(42+rnd()*11);
        ctx.fillStyle="rgb("+a+","+(b+4)+","+(b+23)+")";ctx.fillRect(x+2,y+2,47,80);
        ctx.strokeStyle="rgba(138,175,205,.26)";ctx.lineWidth=.7;
        for(let k=1;k<5;k++){ctx.beginPath();ctx.moveTo(x+2+k*9.4,y+4);ctx.lineTo(x+2+k*9.4,y+80);ctx.stroke()}
        ctx.fillStyle="rgba(181,206,218,.22)";ctx.fillRect(x+1,y+41,49,.7);
      }
    }
    const tex=new THREE.CanvasTexture(canvas);
    tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=4;
    tex.wrapS=THREE.RepeatWrapping;tex.wrapT=THREE.RepeatWrapping;
    return tex;
  }
  m.cedar.map=illustratedTexture("cedar");m.cedar.color.set(0xffffff);m.cedar.needsUpdate=true;
  m.wood.map=illustratedTexture("wood");m.wood.color.set(0xffffff);m.wood.needsUpdate=true;
  m.roof.map=illustratedTexture("roof");m.roof.color.set(0xffffff);m.roof.needsUpdate=true;
  m.roofAlt.map=m.roof.map;m.roofAlt.color.set(0xd4bcb0);m.roofAlt.needsUpdate=true;
  m.solar.map=illustratedTexture("solar");m.solar.color.set(0xffffff);m.solar.needsUpdate=true;
  m.grass.map=illustratedTexture("grass");m.grass.color.set(0xf0f8ec);m.grass.needsUpdate=true;
  m.path.map=illustratedTexture("gravel");m.path.needsUpdate=true;
  m.creek.map=illustratedTexture("river");m.creek.needsUpdate=true;

  const seeded=(n)=>{const x=Math.sin(n*128.213)*43758.5453;return x-Math.floor(x)};
  // Depress the actual terrain under the existing creek; the stream no longer floats
  // above grass. Stream location is artwork, not a hydrological catchment model.
  const creekNodes=[[-53,-23],[-46,-29],[-36,-34],[-25,-33],[-17,-30],[-8,-34],[0,-41],[14,-45]];
  function creekDistance(x,z){
    let distance=Infinity;
    for(let i=1;i<creekNodes.length;i++){
      const [ax,az]=creekNodes[i-1],[bx,bz]=creekNodes[i];
      const vx=bx-ax,vz=bz-az;
      const t=THREE.MathUtils.clamp(((x-ax)*vx+(z-az)*vz)/(vx*vx+vz*vz),0,1);
      distance=Math.min(distance,Math.hypot(x-(ax+t*vx),z-(az+t*vz)));
    }
    return distance;
  }
  // One metre per scene unit (illustrative geometry, NOT certified hardware dimensions).
  // Terrain heights are sampled once; render vertices, resting contacts and future
  // terrain colliders all read this same triangulated heightfield, not a second
  // smooth function that disagrees with the triangles being drawn.
  const terrainSpec=Object.freeze({x0:-150,z0:-125,dx:300/156,dz:250/122,nx:156,nz:122,unit:"m"});
  function terrainSourceY(x,z){
    const edge=Math.max(0,(Math.abs(x)-39)/26,(Math.abs(z)-28)/22);
    const base=.18*Math.sin(x*.12)+.22*Math.cos(z*.11)+.15*Math.sin((x+z)*.16)+edge*edge*2.4;
    const channel=THREE.MathUtils.clamp(1-creekDistance(x,z)/8,0,1);
    return base-.80*channel*channel;
  }
  const groundHeights=new Float32Array((terrainSpec.nx+1)*(terrainSpec.nz+1));
  for(let j=0;j<=terrainSpec.nz;j++)for(let i=0;i<=terrainSpec.nx;i++){
    const x=terrainSpec.x0+i*terrainSpec.dx,z=terrainSpec.z0+j*terrainSpec.dz;
    groundHeights[j*(terrainSpec.nx+1)+i]=terrainSourceY(x,z);
  }
  function terrainY(x,z){
    const {x0,z0,dx,dz,nx,nz}=terrainSpec;
    const gx=THREE.MathUtils.clamp((x-x0)/dx,0,nx);
    const gz=THREE.MathUtils.clamp((z-z0)/dz,0,nz);
    const i=Math.min(nx-1,Math.floor(gx)),j=Math.min(nz-1,Math.floor(gz));
    const u=gx-i,v=gz-j,row=nx+1;
    const a=groundHeights[j*row+i],b=groundHeights[j*row+i+1];
    const cc=groundHeights[(j+1)*row+i],d=groundHeights[(j+1)*row+i+1];
    // The mesh uses triangles (a,c,b) and (b,c,d), separated by u+v=1.
    return u+v<=1?a*(1-u-v)+b*u+cc*v:
      d*(u+v-1)+b*(1-v)+cc*(1-u);
  }
  const at=(x,z,offset=0)=>V(x,terrainY(x,z)+offset,z);
  // Conservative support bounds over all terrain vertices in cells touched by
  // the footprint. By linear interpolation no triangle can exceed its corners.
  function footprintBounds(cx,cz,w,d){
    const {x0,z0,dx,dz,nx,nz}=terrainSpec;
    const xa=Math.max(0,Math.floor((cx-w/2-x0)/dx));
    const xb=Math.min(nx,Math.ceil((cx+w/2-x0)/dx));
    const za=Math.max(0,Math.floor((cz-d/2-z0)/dz));
    const zb=Math.min(nz,Math.ceil((cz+d/2-z0)/dz));
    let min=Infinity,max=-Infinity;
    for(let j=za;j<=zb;j++)for(let i=xa;i<=xb;i++){
      const h=groundHeights[j*(nx+1)+i];
      min=Math.min(min,h);max=Math.max(max,h);
    }
    return {min,max};
  }
  const foundations=[],foundationByRoot=new Map();
  function foundationFor(g,cx,cz,w,d,material=m.stone,{clearance=.04,embed=.32,round=false}={}){
    const bounds=footprintBounds(cx,cz,w,d);
    const top=bounds.max+clearance,bottom=bounds.min-embed,height=top-bottom;
    g.position.y=top;
    const pad=round?
      cyl(w/2,w/2,height,material,0,-height/2,0,32):
      box(w+.08,height,d+.08,material,0,-height/2,0);
    pad.name=g.userData.label+" foundation";
    pad.userData={assetId:g.userData.label,physicsRole:"fixed",collider:"static-support",unit:"m"};
    g.add(pad);
    const record={asset:g.userData.label,top,bottom,minTerrain:bounds.min,
      maxTerrain:bounds.max,footprint:[w,d],minimumEmbedM:bounds.min-bottom};
    foundations.push(record);
    foundationByRoot.set(g,{pad,w,d,clearance,embed,round,record,initialHeight:height});
    return g;
  }
  function groundEditableRoot(root,x,z){
    root.position.copy(at(x,z));
    const support=foundationByRoot.get(root);
    if(!support){if(root===panels)refitSolarSupports();return;}
    const {pad,w,d,clearance,embed,round,record,initialHeight}=support;
    const c=Math.abs(Math.cos(root.rotation.y)),s=Math.abs(Math.sin(root.rotation.y));
    const bounds=footprintBounds(x,z,round?w:w*c+d*s,round?d:w*s+d*c);
    const top=bounds.max+clearance,bottom=bounds.min-embed,height=top-bottom;
    root.position.y=top;pad.scale.y=height/initialHeight;pad.position.y=-height/2;
    Object.assign(record,{top,bottom,minTerrain:bounds.min,maxTerrain:bounds.max,minimumEmbedM:bounds.min-bottom});
    root.updateMatrixWorld(true);
    if(root===panels)refitSolarSupports();
  }
  function mesh(geo,material,x=0,y=0,z=0,cast=true){
    const v=new THREE.Mesh(geo,material);v.position.set(x,y,z);v.castShadow=cast;v.receiveShadow=true;return v;
  }
  const box=(w,h,d,material,x=0,y=0,z=0)=>mesh(new THREE.BoxGeometry(w,h,d),material,x,y,z);
  const cyl=(top,bottom,h,material,x=0,y=0,z=0,n=20)=>mesh(new THREE.CylinderGeometry(top,bottom,h,n),material,x,y,z);
  const ell=(a,b,c,material,x=0,y=0,z=0)=>{const o=mesh(new THREE.SphereGeometry(1,12,9),material,x,y,z);o.scale.set(a,b,c);return o};
  // A single immutable feather silhouette buffer is shared across every bird.
  // Farm source world/perf.js advocates visual-only efficiency: this lowers
  // GPU buffer churn without changing animal identities, counts or biology.
  // The feathers remain separate draw calls (future material batching work).
  const plumageGeometry=new THREE.SphereGeometry(1,12,9);
  const featherEll=(a,b,c,material,x=0,y=0,z=0)=>{
    const o=mesh(plumageGeometry,material,x,y,z);
    o.scale.set(a,b,c);return o;
  };
  function group(kind,label,x,z){const o=new THREE.Group();o.position.copy(at(x,z));o.userData={kind,label};scene.add(o);return o}
  const selectable=[];
  function select(g){g.traverse(o=>{if(o.isMesh&&!selectable.includes(o))selectable.push(o)});return g}
  // Continuous, softly undulating and naturally mottled terrain.
  let terrainMesh=null;
  {
    const nx=156,nz=122,v=[],uv=[],colors=[],indices=[],cc=new THREE.Color();
    for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
      const x=-150+i*300/nx,z=-125+j*250/nz;
      v.push(x,groundHeights[j*(nx+1)+i],z);uv.push(i/nx*26,j/nz*23);
      const n=.5+seeded(i*91+j*307)*.5;
      cc.setHSL(.275+(n-.5)*.045,.24+n*.1,.31+n*.085);colors.push(cc.r,cc.g,cc.b);
    }
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const a=j*(nx+1)+i,b=a+1,c=a+nx+1,d=c+1;indices.push(a,c,b,b,c,d);
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute("position",new THREE.Float32BufferAttribute(v,3));
    g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
    g.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));g.setIndex(indices);g.computeVertexNormals();
    const ground=mesh(g,m.grass,0,0,0,false);
    ground.name="Unified homestead terrain (1 unit = 1 m)";
    ground.userData={physicsRole:"fixed",collider:"heightfield",unit:"m"};
    ground.castShadow=false;scene.add(ground);terrainMesh=ground;
  }
  // Curving, terrain-following track and stepping paths; not rectangular zoning.
  function ribbon(nodes,width,material,salt=1){
    const curve=new THREE.CatmullRomCurve3(nodes.map(([x,z])=>V(x,0,z)),false,"centripetal",.24);
    const N=110,verts=[],uv=[],colors=[],indices=[];
    const cl=new THREE.Color();
    for(let k=0;k<=N;k++){
      const t=k/N,p=curve.getPoint(t),tan=curve.getTangent(t),len=Math.hypot(tan.x,tan.z)||1;
      const nx=-tan.z/len,nz=tan.x/len;
      for(let side of [-1,1]){
        const w=width*(.93+.09*Math.sin(t*25+salt));
        const x=p.x+side*nx*w*.5,z=p.z+side*nz*w*.5;
        verts.push(x,terrainY(x,z)+.045+(material===m.creek?0.15:0),z);
        uv.push(t*14,side===-1?0:1);
        const n=seeded(k*7+salt*29+side*3),h=material===m.bank?0.30:0.10;
        cl.setRGB(.78+(n-.5)*h,.78+(n-.5)*h,.78+(n-.5)*h);
        colors.push(cl.r,cl.g,cl.b);
      }
      if(k<N){const i=k*2;indices.push(i,i+2,i+1,i+1,i+2,i+3)}
    }
    const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(verts,3));
    g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
    g.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));g.setIndex(indices);g.computeVertexNormals();
    const out=mesh(g,material,0,0,0,false);out.castShadow=false;scene.add(out);return curve;
  }
  ribbon([[-53,20],[-44,13],[-31,8],[-15,10],[2,14],[17,17],[38,21]],4.6,m.path,4);
  ribbon([[2,14],[2,4],[-4,-6],[-8,-15]],2.1,m.path,8);
  ribbon([[2,14],[16,6],[23,-4],[30,-14]],2.1,m.path,5);
  ribbon([[-8,-15],[-17,-20],[-27,-18]],1.5,m.path,2);
  // Separate shoreline strips: a full-width bank ribbon would render OVER the
  // recessed water and visually erase it (caught in desktop/mobile CI images).
  function shoreline(offset){
    return creekNodes.map(([x,z],i)=>{
      const before=creekNodes[Math.max(i-1,0)],after=creekNodes[Math.min(i+1,creekNodes.length-1)];
      const dx=after[0]-before[0],dz=after[1]-before[1],len=Math.hypot(dx,dz)||1;
      return [x-dz/len*offset,z+dx/len*offset];
    });
  }
  ribbon(shoreline(3.5),1.4,m.bank,11);
  ribbon(shoreline(-3.5),1.4,m.bank,12);
  const streamCurve=ribbon(creekNodes,4.65,m.creek,11);
  // Natural riverbank stones and scattered ground cover.
  const stoneGeometry=new THREE.DodecahedronGeometry(1,0);
  // Multi-blade foliage clumps: a small instanced mesh replaces the black-looking
  // single cones seen in CI screenshots. Natural variation is geometry/color only.
  function grassClumpGeometry(){
    const points=[],colors=[];
    const palette=[0x6a945c,0x7ba05c,0x5e8554,0x8ba96a,0x648c4c];
    for(let b=0;b<5;b++){
      const a=b*Math.PI*2/5,dx=Math.cos(a),dz=Math.sin(a);
      const sideX=-dz*.067,sideZ=dx*.067;
      const px=dx*.085,pz=dz*.085,tip=.13+(b%2)*.11;
      points.push(px-sideX,0,pz-sideZ,px+sideX,0,pz+sideZ,px+dx*tip,.40+(b%3)*.13,pz+dz*tip);
      const tint=new THREE.Color(palette[b]);
      for(let i=0;i<3;i++)colors.push(tint.r,tint.g,tint.b);
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute("position",new THREE.Float32BufferAttribute(points,3));
    geo.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
    geo.computeVertexNormals();return geo;
  }
  const vegetationGeo=grassClumpGeometry();
  const vegetationMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.97,side:THREE.DoubleSide,vertexColors:true});
  const stones=new THREE.InstancedMesh(stoneGeometry,m.stone,110),herbs=new THREE.InstancedMesh(vegetationGeo,vegetationMaterial,2800);
  const dummy=new THREE.Object3D();
  for(let i=0;i<110;i++){
    const t=seeded(i*5.66),p=streamCurve.getPoint(t);
    const angle=i%2?Math.PI/2:-Math.PI/2;
    const tangent=streamCurve.getTangent(t);
    const normal=V(-tangent.z,0,tangent.x).multiplyScalar((3+seeded(i*2.4)*2)* (i%2?1:-1));
    const x=p.x+normal.x,z=p.z+normal.z;
    dummy.position.copy(at(x,z,.12));dummy.rotation.set(seeded(i)*1.4,seeded(i+30)*Math.PI,seeded(i+70));
    const s=.18+seeded(i*13)*.52;dummy.scale.set(s,s*.6,s*1.2);dummy.updateMatrix();stones.setMatrixAt(i,dummy.matrix);
  }
  stones.castShadow=false;scene.add(stones);
  let herbCount=0;
  for(let i=0;i<2800;i++){
    const x=-74+seeded(i*47.5)*148,z=-54+seeded(i*72.2)*108;
    if(creekDistance(x,z)<3.7||(x>-43&&x<-17&&z>-23&&z<2)||(x>-14&&x<16&&z>-27&&z<0)||(x>18&&x<49&&z>-20&&z<20))continue;
    const s=.5+seeded(i*9)*1.8;dummy.position.copy(at(x,z,.025));
    dummy.rotation.set(0,seeded(i*8)*Math.PI*2,0);dummy.scale.set(s,s,s);dummy.updateMatrix();herbs.setMatrixAt(herbCount++,dummy.matrix);
  }
  herbs.count=herbCount;herbs.instanceMatrix.needsUpdate=true;herbs.castShadow=false;scene.add(herbs);

  // Tree geometry uses shared materials. Placement preserves sightlines across the working systems.
  const trunkGeometry=new THREE.CylinderGeometry(.22,.36,4,7);
  const crownGeometry=new THREE.IcosahedronGeometry(1,1);
  function tree(x,z,scale=1,evergreen=false){
    const root=new THREE.Group();root.position.copy(at(x,z));
    if(evergreen){
      root.add(cyl(.19*scale,.31*scale,3.4*scale,m.bark,0,1.7*scale,0,7));
      for(let k=0;k<3;k++)root.add(mesh(new THREE.ConeGeometry((2.1-k*.39)*scale,(4.7-k*.5)*scale,8),k%2?m.foliage:m.foliage2,0,(3.1+k*.85)*scale,0));
    }else{
      const trunk=mesh(trunkGeometry,m.bark,0,1.9*scale,0);trunk.scale.set(scale,scale,scale);root.add(trunk);
      // Clustered irregular canopy and woody branches: no perfect "lollipop" spheres.
      for(let k=0;k<13;k++){
        const a=k*2.39996,rad=(1.1+seeded(k*.73+x)*1.65)*scale;
        const spread=V(Math.sin(a)*rad,0,Math.cos(a)*rad);
        const branch=cyl(.07*scale,.13*scale,rad*1.5,m.bark,spread.x*.32,(3.8+seeded(k+z)*.6)*scale,spread.z*.32,6);
        branch.rotation.z=-Math.sin(a)*.56;branch.rotation.x=Math.cos(a)*.56;root.add(branch);
        const leaf=mesh(crownGeometry,k%3?m.foliage:m.foliage2,spread.x,(4.2+seeded(k+x)*1.1)*scale,spread.z);
        const r=(.86+seeded(k*5+x)*.66)*scale;
        leaf.scale.set(r*1.13,r*.87,r);leaf.rotation.set(seeded(k*18)*.8,k*.7,.17);root.add(leaf);
      }
    }
    scene.add(root);
  }
  const treeSites=[[-58,39,1.4,1],[-49,35,1.25,1],[-40,43,1.3,0],[-22,40,1.1,0],
    [-4,42,1.4,0],[14,43,1.1,0],[38,39,1.2,1],[52,29,1.25,0],
    [-60,-11,1.4,1],[-54,-42,1.5,1],[-43,-47,1.1,0],[-27,-44,1.0,0],
    [37,-37,1.2,1],[53,-30,1.45,1],[60,-3,1.25,0],[-54,0,1.2,1],
    [56,8,1.3,0],[47,40,1.2,0],[-5,-48,.9,0]];
  treeSites.forEach(([x,z,s,ever])=>tree(x,z,s,!!ever));

  // Closed gable ends built as shallow triangular prisms; the roof remains
  // genuinely pitched rather than two rectangular slabs over an open attic.
  let closedGableCount=0;
  function gableEnd(parent,width,wallTop,ridgeHeight,z,material){
    const shape=new THREE.Shape();
    shape.moveTo(-width/2,wallTop);shape.lineTo(0,ridgeHeight);
    shape.lineTo(width/2,wallTop);shape.closePath();
    const g=new THREE.ExtrudeGeometry(shape,{depth:.13,bevelEnabled:false,curveSegments:1});
    const end=mesh(g,material,0,0,z,false);
    end.name="Enclosed gable wall";
    end.userData={physicsRole:"fixed",collider:"visual-only",unit:"m"};
    parent.add(end);closedGableCount++;return end;
  }

  // Construct real gaps in the front masonry; never paint doors or glass over
  // an opaque building box. Each solid band has a named fixed AABB proxy.
  function facadeWithOpenings(parent,label,w,h,z,openings,material,thickness=.28){
    const parts=[],ys=[0,h],half=w/2,eps=1e-6;
    for(const o of openings){
      if(o.w<=0||o.h<=0||Math.abs(o.x)+o.w/2>half+eps||
         o.y-o.h/2<0||o.y+o.h/2>h)throw Error("Invalid facade opening: "+o.name);
      ys.push(o.y-o.h/2,o.y+o.h/2);
    }
    const cuts=[...new Set(ys.map(y=>Number(y.toFixed(7))))].sort((a,b)=>a-b);
    for(let j=1;j<cuts.length;j++){
      const lower=cuts[j-1],upper=cuts[j],cy=(lower+upper)/2;
      if(upper-lower<eps)continue;
      const holes=openings.filter(o=>cy>o.y-o.h/2+eps&&cy<o.y+o.h/2-eps)
        .map(o=>[o.x-o.w/2,o.x+o.w/2]).sort((a,b)=>a[0]-b[0]);
      let cursor=-half;
      function addTo(right){
        if(right-cursor<=eps)return;
        const width=right-cursor;
        const wall=box(width,upper-lower,thickness,material,(right+cursor)/2,cy,z);
        wall.name=label+"/solid/"+parts.length;
        wall.userData={assetId:label,physicsRole:"fixed",
          collider:{type:"aabb",sizeM:[width,upper-lower,thickness]},unit:"m"};
        parent.add(wall);parts.push(wall);
      }
      for(const [left,right] of holes){if(left>cursor)addTo(left);cursor=Math.max(cursor,right)}
      addTo(half);
    }
    return {parts,openings,z};
  }
  function rearAndSides(parent,label,w,h,d,material){
    const parts=[
      box(w,h,.26,material,0,h/2,-d/2),
      box(.26,h,d,material,-w/2,h/2,0),
      box(.26,h,d,material,w/2,h/2,0)
    ];
    for(const [i,p] of parts.entries()){
      p.name=label+"/"+["rear-wall","west-wall","east-wall"][i];
      p.userData={physicsRole:"fixed",collider:{type:"aabb",
        sizeM:[p.geometry.parameters.width,p.geometry.parameters.height,p.geometry.parameters.depth]}};
      parent.add(p);
    }
    const base=box(w-.3,.14,d-.3,m.wood,0,.12,0);
    base.name=label+"/floor";parent.add(base);
  }
  // House and utility outbuilding belong to the same farmyard; no visual boxes as zones.
  const homestead=group("overview","Home and utility loads",6,12);
  foundationFor(homestead,6,12,13.1,9.7);

  const houseWindows=[-4.16,4.16].flatMap(x=>[1.63,4.43].map(y=>
    ({name:"window-"+x+"-"+y,x,y,w:1.56,h:1.38})));
  houseWindows.push({name:"upper-center",x:0,y:4.43,w:1.56,h:1.38});
  const houseFront=facadeWithOpenings(homestead,"house/front",13,6,4.8,
    [...houseWindows,{name:"door",x:0,y:1.23,w:1.20,h:2.18}],m.cedar);
  rearAndSides(homestead,"house",13,6,9.6,m.cedar);
  homestead.add(box(12.65,.18,9.2,m.wood,0,3.01,0));
  // A two-storey house with windows scaled as architectural openings,
  // not the previous 3.2 m tall single-pane billboards.
  // Shared material: warm glazing is an illustrative interior glow, not
  // evidence of a wired lighting circuit or a separately accounted load.
  const litWindowMaterial=m.glass.clone();
  litWindowMaterial.emissive.setHex(0xffb75e);
  litWindowMaterial.emissiveIntensity=0;
  const warmWindows=[];
  function houseWindow(px,y,pz=5.00){
    const trim=box(1.83,1.65,.13,m.trim,px,y,pz);homestead.add(trim);
    const glass=box(1.56,1.38,.09,litWindowMaterial,px,y,pz-.17);homestead.add(glass);
    homestead.add(box(.065,1.47,.12,m.trim,px,y,pz+.04));
    homestead.add(box(1.62,.07,.12,m.trim,px,y,pz+.04));
    homestead.add(box(2.06,.14,.35,m.stone,px,y-.88,pz+.06));
    warmWindows.push(glass);
  }
  for(const x of [-4.16,4.16]){
    houseWindow(x,1.63);houseWindow(x,4.43);
  }
  houseWindow(0,4.43);
  // Two low-cost unshadowed warm fixtures; keep light pools local, not a
  // second global sun. Visual only; supplied site energy gates their glow.
  const fixtureGlass=mat(0xffd39a,{emissive:0xff9d3d,emissiveIntensity:0});
  const porchFixtures=[];
  function addPorchFixture(parent,x,y,z){
    parent.add(box(.34,.28,.24,m.darkWood,x,y+.20,z-.09));
    parent.add(box(.25,.33,.23,fixtureGlass,x,y,z));
    const light=new THREE.PointLight(0xffb768,0,9,2);
    light.position.set(x,y-.18,z+.48);
    light.castShadow=false;
    parent.add(light);porchFixtures.push(light);
  }
  addPorchFixture(homestead,1.38,2.43,5.08);
  const frontDoor=box(1.20,2.18,.15,m.darkWood,0,1.23,4.91);
  frontDoor.name="Home entry door";homestead.add(frontDoor);
  for(const x of [-.66,.66])homestead.add(box(.105,2.37,.19,m.trim,x,1.25,5.03));
  homestead.add(box(1.45,.16,.19,m.trim,0,2.47,5.03));
  homestead.add(cyl(.075,.075,.07,m.metal,.42,1.25,5.05,12));
  homestead.add(box(1.70,.11,.70,m.stone,0,.20,5.33));
  for(const side of [-1,1]){
    const roof=box(7.6,.36,10.4,m.roof,side*3.2,7.1,0);
    roof.rotation.z=-side*.37;homestead.add(roof);
    homestead.add(box(.21,.13,10.57,m.trim,side*6.71,5.89,0));
  }
  gableEnd(homestead,12.8,5.94,8.36,4.77,m.cedar);
  gableEnd(homestead,12.8,5.94,8.36,-4.91,m.cedar);
  homestead.add(box(.36,.22,10.57,m.roof,0,8.35,0));
  // Plausible chimney proportion and cap; visual only, no stove or flue model.
  homestead.add(box(.92,2.15,.92,m.stone,-4.25,7.70,-1.0));
  homestead.add(box(1.16,.14,1.16,m.concrete,-4.25,8.83,-1.0));
  homestead.add(box(14,.3,3.8,m.wood,0,.18,6.5));
  for(const x of [-6,6])for(const z of [5.4,7.65])
    homestead.add(cyl(.12,.12,1.8,m.wood,x,1.0,z,8));
  for(const x of [-6,0,6])for(const z of [5.4,7.65]){
    const land=terrainY(6+x,12+z);
    const top=homestead.position.y+.16,bottom=land-.24;
    const height=Math.max(.01,top-bottom);
    const pier=box(.31,height,.31,m.stone,x,.16-height/2,z);
    pier.name="Porch pier";pier.userData.physicsRole="fixed";homestead.add(pier);
  }

  // Utility shed with a roof, door, vents; energy equipment is attached to its wall.
  const power=group("energy","Solar inverter and battery", -18,-7);
  foundationFor(power,-18,-7,8.2,6.7);
  power.add(box(8,4.1,6.5,m.wood,0,2.05,0));
  // Centered, fully supported shed roof: no displaced mono-pitch slab.
  const powerRoof=box(8.8,.35,7.20,m.roof,0,4.43,0);power.add(powerRoof);
  for(const z of [-3.57,3.57])power.add(box(8.8,.14,.09,m.trim,0,4.32,z));
  power.add(box(1.48,2.31,.12,m.darkWood,0,1.24,3.31));
  for(const x of [-.80,.80])power.add(box(.10,2.46,.13,m.trim,x,1.25,3.39));
  power.add(box(1.76,.12,.13,m.trim,0,2.48,3.39));
  for(const x of [-2.35,2.35]){
    power.add(box(1.03,.58,.09,m.darkWood,x,3.38,3.31));
    for(let n=0;n<3;n++)power.add(box(.94,.045,.10,m.metal,x,3.22+n*.14,3.39));
  }
  const batteryBox=box(1.65,2.25,1.1,m.steel,-2.5,1.4,3.65);power.add(batteryBox);
  batteryBox.userData={kind:"energy",label:"Battery storage module",
    sourcePath:"source/battery.js",modelScope:"isolated-source-study"};
  const chargeRail=box(1.13,.13,.075,m.glow,-2.5,2.07,4.27);power.add(chargeRail);
  const inverter=box(1.75,1.5,.65,m.metal,2.4,2.2,3.62);power.add(inverter);
  power.add(box(1.35,.34,.08,m.steel,2.4,2.27,4.01));
  const inverterLed=new THREE.PointLight(0xa3f1e3,0,5);inverterLed.position.set(2.4,2.45,4.4);power.add(inverterLed);
  // Four 435 W panel references, visually grouped 2x2. Dimensions illustrative.
  const panels=group("energy","Ground-mounted solar array",-35,-11);
  const solarSupportProof=[];
  const solarSupportMeshes=[];
  function panel(x,z){
    const mount=new THREE.Group();mount.position.set(x,0,z);
    const height=2.15;
    const rack=box(5.35,.22,3.00,m.frame,0,height,0);rack.rotation.x=-.34;mount.add(rack);
    const face=box(5.08,.11,2.76,m.solar,0,height+.12,-.04);face.rotation.x=-.34;mount.add(face);
    // Cell separators share the PV face's local tilted coordinate frame.
    // Unrotated world-horizontal strips previously floated above the glass.
    const cellTrim=new THREE.Group();
    cellTrim.position.set(0,height+.19,-.04);
    cellTrim.rotation.x=-.34;
    for(const dx of [-1.62,0,1.62])cellTrim.add(box(.035,.015,2.7,m.metal,dx,0,0));
    for(const dz of [-.72,.72])cellTrim.add(box(5.07,.025,.035,m.metal,0,0,dz));
    mount.add(cellTrim);
    for(const dx of [-2,2])for(const dz of [-.75,.88]){
      // Posts end BELOW the tilted rack rather than piercing the PV face.
      const floor=terrainY(panels.position.x+x+dx,panels.position.z+z+dz)-panels.position.y;
      const support=solarPostMount(dz,floor);
      const leg=cyl(.11,.14,support.lengthM,m.steel,dx,support.centerM,dz,8);
      mount.add(leg);
      solarSupportProof.push(support);
      const supportIndex=solarSupportProof.length-1;
      // Each small pad reaches below the same triangulated heightfield.
      const footTop=.23,footBottom=Math.min(-.08,floor-.24);
      const foot=cyl(.13,.16,footTop-footBottom,m.concrete,dx,(footTop+footBottom)/2,dz,9);
      mount.add(foot);
      solarSupportMeshes.push({leg,rack,foot,mount,dx,dz,supportIndex,legHeight:support.lengthM,footHeight:footTop-footBottom});
    }
    panels.add(mount);
  }
  for(let i=0;i<4;i++)panel((i%2?3.5:-3.5),Math.floor(i/2)*5.8-3);
  // Refit each rack support to the actual terrain after layout translation or rotation.
  function refitSolarSupports(){
    panels.updateWorldMatrix(true,true);
    for(const item of solarSupportMeshes){
      const {leg,foot,mount,dx,dz,supportIndex,legHeight,footHeight}=item;
      const p=mount.localToWorld(new THREE.Vector3(dx,0,dz));
      const floor=terrainY(p.x,p.z)-p.y;
      const support=solarPostMount(dz,floor);
      leg.scale.y=support.lengthM/legHeight;leg.position.y=support.centerM;
      const top=.23,bottom=Math.min(-.08,floor-.24);
      foot.scale.y=(top-bottom)/footHeight;foot.position.y=(top+bottom)/2;
      solarSupportProof[supportIndex]=support;
    }
    panels.updateWorldMatrix(true,true);
  }
  // Solar cable and AC feeders — low-profile conceptual routes, not wiring guidance.
  const routeMeshes=new Map();
  function route(nodes,material,r=.095){
    const curve=new THREE.CatmullRomCurve3(nodes.map(([x,z,h])=>at(x,z,h??.24)),false,"centripetal",.35);
    const o=mesh(new THREE.TubeGeometry(curve,48,r,7,false),material,0,0,0,false);o.castShadow=false;scene.add(o);routeMeshes.set(curve,{mesh:o,r,points:curve.points.map(p=>p.clone())});return curve;
  }
  const pvCable=route([[-35,-9,.23],[-31,-6,.23],[-26,-6,.23],[-22,-4,.55],[-20,-4,1.5]],m.electric,.09);
  const pumpCable=route([[-16,-4,.45],[-12,-9,.24],[-9,-18,.24],[-8,-25,1.0]],m.electric,.09);
  const homeCable=route([[-16,-4,.45],[-10,3,.24],[0,8,.26],[6,8,.6]],m.electric,.09);
  // Outside the perimeter instead of crossing two farm-fence segments.
  const farmCable=route(FARM_ELECTRICAL_ROUTE,m.electric,.09);

  // Stream intake, pump, vertically arranged filter skids, elevated treated water tank.
  const water=group("water","Water treatment and storage",-7,-23);
  foundationFor(water,-7,-23,10.4,6.2,m.concrete);
  const intake=at(-18,-31,.16),pumpPos=at(-8,-25,.5);
  water.add(box(9,.3,5.8,m.concrete,-.5,.18,0));
  water.add(box(2.8,1.0,2.0,m.steel,-.4,.88,-1.7));
  const motor=cyl(.75,.75,2.3,m.metal,-.4,1.65,-1.7);motor.rotation.z=Math.PI/2;water.add(motor);
  // This visible pump body maps to source preset E part p, not a decorative proxy.
  motor.userData={kind:"water",label:"Water pressure pump",sourcePreset:"E",sourcePartKey:"p"};
  water.add(cyl(.29,.29,.6,m.steel,.7,1.45,-1.7));
  const pumpLight=new THREE.PointLight(0x8bcbd5,0,6);pumpLight.position.set(-.4,1.9,-1.6);water.add(pumpLight);
  // Water Simulator source/ui.js buildPart('pump'/'ro'): upgrade its simple
  // cylinder + rotor vocabulary into an illustrative motor/pump and RO assembly.
  // These are NOT manufacturer-specific dimensions or additional modeled stages.
  const motorShell=mat(0x718b91,{metalness:.78,roughness:.36});
  const motorEnd=mat(0x394b55,{metalness:.72,roughness:.44});
  const roShell=mat(0xe6ebeb,{metalness:.12,roughness:.36});
  const roCollar=mat(0x2c5365,{metalness:.38,roughness:.40});
  const brass=mat(0xb99c62,{metalness:.68,roughness:.31});
  const motorFins=new THREE.Group();
  motorFins.position.set(-.4,1.65,-1.7);
  motorFins.userData={kind:"water",label:"Water pressure pump",sourcePreset:"E",sourcePartKey:"p"};
  // Fins follow the existing horizontal motor silhouette without changing the pump curve.
  for(let i=0;i<11;i++){
    const x=-.95+i*.19;
    for(let k=0;k<12;k++){
      const a=k*Math.PI/6;
      const fin=box(.065,.17,.24,motorShell,x,.74*Math.cos(a),.74*Math.sin(a));
      fin.rotation.x=a;motorFins.add(fin);
    }
  }
  water.add(motorFins);
  const pumpFan=new THREE.Group();pumpFan.position.set(-1.60,1.65,-1.7);
  pumpFan.userData={kind:"water",label:"Water pressure pump",sourcePreset:"E",sourcePartKey:"p"};
  pumpFan.add(cyl(.18,.18,.10,motorEnd,0,0,0,16));
  for(let k=0;k<7;k++){
    const blade=box(.08,.39,.07,motorShell,.25*Math.cos(k*Math.PI*2/7),.25*Math.sin(k*Math.PI*2/7),0);
    blade.rotation.z=k*Math.PI*2/7;pumpFan.add(blade);
  }
  water.add(pumpFan);
  const motorGuard=cyl(.80,.80,.16,motorEnd,-1.69,1.65,-1.7,24);
  motorGuard.rotation.z=Math.PI/2;water.add(motorGuard);
  motorGuard.userData={kind:"water",label:"Water pressure pump",sourcePreset:"E",sourcePartKey:"p"};
  for(let i=0;i<4;i++){
    const foot=box(.44,.12,.46,motorEnd,-1.20+i*.46,.38,-1.7);
    water.add(foot);
  }
  // Visible flange and bolts are presentation details, not hydraulic junctions.
  const pumpFlange=cyl(.53,.53,.14,brass,.90,1.45,-1.7,18);
  pumpFlange.rotation.z=Math.PI/2;water.add(pumpFlange);
  pumpFlange.userData={kind:"water",label:"Water pressure pump",sourcePreset:"E",sourcePartKey:"p"};
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4;
    const bolt=cyl(.07,.07,.14,m.steel,1.0,1.45+.40*Math.sin(a),-1.7+.40*Math.cos(a),8);
    bolt.rotation.z=Math.PI/2;water.add(bolt);
  }
  // Gauge face is intentionally uncalibrated; a fixed pointer must not imply psi.
  const gauge= new THREE.Group();gauge.position.set(.65,2.48,-1.7);
  gauge.add(cyl(.25,.25,.12,m.steel,0,0,0,24));
  gauge.add(cyl(.20,.20,.13,roShell,0,0,.06,24));
  gauge.add(box(.025,.17,.015,m.darkWood,0,.02,.142));
  water.add(gauge);

  // The source model is pump -> reverse osmosis. Visible cartridges represent stages,
  // not three additional treatment units in the numerical solver.

  const roSelectInfo=Object.freeze({kind:"water",label:"Reverse-osmosis treatment stage",sourcePreset:"E",sourcePartKey:"r"});
  const roPick=(object)=>{object.userData={...roSelectInfo};return object;};
  const skids=[];
  // Three parallel visual housings stand for one modeled RO unit. They are
  // not separate solver nodes and do not promise a three-stage treatment train.
  water.add(box(7.4,.32,2.8,m.steel,4.0,.4,-1));
  for(let i=0;i<3;i++){
    const x=2.1+i*1.75;
    const cartridge=cyl(.52,.52,2.85,roShell,x,1.90,-1.0,28);
    water.add(cartridge);skids.push(cartridge);
    cartridge.userData={kind:"water",label:"Reverse-osmosis treatment stage",sourcePreset:"E",sourcePartKey:"r"};
    water.add(roPick(cyl(.60,.60,.27,roCollar,x,3.47,-1.0,28)));
    water.add(roPick(cyl(.60,.60,.25,roCollar,x,.39,-1.0,28)));
    water.add(roPick(cyl(.17,.17,.19,brass,x,3.66,-1.0,12)));
    water.add(roPick(cyl(.17,.17,.17,brass,x,.26,-1.0,12)));
    for(const z of [-1.63,-.37]){
      water.add(roPick(box(.13,3.0,.11,m.steel,x,1.95,z)));
    }
    // Opaque service stripes improve legibility from an oblique camera.
    for(const y of [1.05,2.9])water.add(roPick(cyl(.535,.535,.08,roCollar,x,y,-1.0,28)));
  }
  // Service manifolds and return line visually connect the housings, rather
  // than suggesting three unrelated independent filter devices.
  function localTube(points,radius,material){
    const curve=new THREE.CatmullRomCurve3(points.map(p=>V(...p)),false,"centripetal");
    const pipe=mesh(new THREE.TubeGeometry(curve,32,radius,10),material,0,0,0,false);
    pipe.castShadow=false;water.add(pipe);
  }
  localTube([[2.1,3.78,-1],[3.85,3.78,-1],[5.6,3.78,-1]],.095,m.pipe);
  localTube([[2.1,.17,-1],[3.85,.17,-1],[5.6,.17,-1]],.085,m.pipe);
  localTube([[.9,1.5,-1.7],[1.1,1.5,-1.7],[1.1,3.78,-1],[2.1,3.78,-1]],.085,m.pipe);
  localTube([[5.6,.17,-1],[6.6,.17,-1],[6.6,.6,.1]],.08,m.pipe);
  for(const x of [2.1,3.85,5.6]){
    water.add(cyl(.17,.17,.16,brass,x,3.8,-1,12));
  }
  water.add(box(2.0,.8,.28,m.darkWood,4.0,1.95,1.15));
  // Physical skid support and reject manifold, illustrative geometry only.
  for(const x of [1.0,7.0])for(const z of [-2.2,.2]){
    water.add(roPick(box(.18,.42,.18,m.steel,x,.22,z)));
    water.add(roPick(box(.48,.08,.48,m.steel,x,.06,z)));
  }
  const rejectHeader=cyl(.10,.10,6.0,m.pipe,4.0,.70,.65,12);
  rejectHeader.rotation.z=Math.PI/2;water.add(roPick(rejectHeader));
  for(const x of [2.0,4.0,6.0]){
    const branch=cyl(.075,.075,.85,m.pipe,x,.70,.22,12);
    branch.rotation.x=Math.PI/2;water.add(roPick(branch));
  }
  water.add(roPick(cyl(.13,.13,.65,brass,7.0,.40,.65,12)));

  // Additional individually selectable source devices when a role has more
  // than one native component. This is a visual inventory, not a pipe solver.
  const nativeWaterDevices=new THREE.Group();
  water.add(nativeWaterDevices);
  let nativeWaterSignature="",nativeWaterPlan=[];
  function syncNativeWaterDevices(parts){
    const plan=nativeHydraulicPickPlan(parts);
    const signature=JSON.stringify(plan);
    if(signature===nativeWaterSignature)return;
    nativeWaterSignature=signature;nativeWaterPlan=plan;
    for(const device of [...nativeWaterDevices.children]){
      device.traverse(o=>{
        if(!o.isMesh)return;
        const i=selectable.indexOf(o);if(i>=0)selectable.splice(i,1);
        o.geometry.dispose();
      });
      nativeWaterDevices.remove(device);
    }
    const multiple=plan.filter(p=>plan.filter(other=>other.type===p.type).length>1);
    for(const [i,p] of multiple.entries()){
      const device=new THREE.Group();
      const x=-2.8+(i%4)*2.0,z=3.8+Math.floor(i/4)*2.1;
      device.position.set(x,terrainY(water.position.x+x,water.position.z+z)-water.position.y,z);
      device.userData={kind:"water",label:p.label,nativeHydraulicId:p.id};
      device.add(box(1.65,.22,1.45,m.concrete,0,.13,0));
      if(p.type==="pump_sky"){
        const body=cyl(.44,.44,1.15,m.metal,0,.85,0,20);
        body.rotation.z=Math.PI/2;device.add(body);
        device.add(box(1.25,.35,.85,m.steel,0,.45,0));
      }else{
        device.add(cyl(.43,.43,1.5,roShell,0,1.0,0,24));
        device.add(cyl(.49,.49,.15,roCollar,0,1.75,0,24));
      }
      nativeWaterDevices.add(device);select(device);
    }
  }

  // Tank positioned uphill from the farm, stainless jacket and actual model water level.
  const tankX=12,tankZ=-17;
  const tank=group("water","Treated-water storage tank",tankX,tankZ);
  foundationFor(tank,tankX,tankZ,6.2,6.2,m.concrete,{round:true});
  tank.add(cyl(3.1,3.1,.28,m.concrete,0,.18,0));
  const tankShell=cyl(2.8,2.8,5.2,m.tank,0,2.95,0,30);tank.add(tankShell);
  tank.add(cyl(2.95,2.95,.32,m.steel,0,5.64,0,30));
  for(let i=0;i<4;i++)tank.add(cyl(.095,.095,5.1,m.steel,2.67*Math.cos(i*Math.PI/2),2.95,2.67*Math.sin(i*Math.PI/2),8));
  const tankFill=cyl(2.55,2.55,1,m.water,0,1.0,0,30);tank.add(tankFill);
  const tankRim=cyl(2.6,2.6,.03,m.flow,0,1.0,0,30);tank.add(tankRim);
  // Water Simulator source/ui.js: water surfaces respond to measured inventory and solver output.
  // These subdued concentric rings are purely visual; they do not calculate hydraulic flow.
  const tankRipples=[];
  for(let i=0;i<3;i++){
    const ring=new THREE.Mesh(
      new THREE.RingGeometry(1.0,1.045,48),
      new THREE.MeshBasicMaterial({color:0xd1f4ff,transparent:true,opacity:.22,side:THREE.DoubleSide,depthWrite:false})
    );
    ring.rotation.x=-Math.PI/2;ring.visible=false;tank.add(ring);tankRipples.push(ring);
  }

  // Physical visually connected hose route (just above ground).
  const intakeLine=route([[-18,-31,.1],[-14,-30,.24],[-11,-27,.24],[-8,-25,1.1]],m.pipe,.16);
  const filterLine=route([[-8,-25,1.12],[-5,-24,.95],[-2,-24,1.45],[-1,-23,2.1]],m.pipe,.14);
  const fillLine=route([[-1,-23,2.1],[3,-22,.65],[8,-19,.72],[12,-17,5.65]],m.pipe,.13);
  // Through the existing south gate, buried below its walk-through corridor.
  // Flow particles share this same authoritative visual path, including burial.
  const supplyLine=route(FARM_WATER_SUPPLY_ROUTE,m.pipe,.13);
  const electricSamples=farmCable.getPoints(192);
  const supplySamples=supplyLine.getPoints(192);
  const gateSamples=supplySamples.filter(p=>Math.abs(p.z+2)<.30);
  const utilityRoutingAudit=Object.freeze({
    farmElectricalFenceClearanceM:utilityFenceClearance(
      electricSamples.map(p=>[p.x,p.z])),
    waterSupplyFenceClearanceM:utilityFenceClearance(
      supplySamples.map(p=>[p.x,p.z])),
    gateBurialM:gateSamples.length?
      Math.min(...gateSamples.map(p=>terrainY(p.x,p.z)-p.y)):-Infinity,
    gateCrossingX:gateSamples.length?
      gateSamples.reduce((sum,p)=>sum+p.x,0)/gateSamples.length:NaN,
    gateSampleCount:gateSamples.length,
    maxUtilityVisualRadiusM:.177
  });
  // Farm-sim world/draw.js: represent actual enclosure features (battens,
  // ventilators, pop-door, ramp, nest access and fixtures) without inventing
  // extra biological model entities. All fixture levels are intentionally
  // UNSPECIFIED because they are not supplied per fixture by this snapshot.
  const screenWire=new THREE.LineBasicMaterial({color:0xb7c5c3,transparent:true,opacity:.64,depthWrite:false});
  const bottleGlass=mat(0xb6e2eb,{metalness:.05,roughness:.12,transparent:true,opacity:.42,depthWrite:false});
  let housingScreenCount=0,illustrativeCageDoors=0;
  function enclosureScreen(target,x0,y0,z,w,h,dx=.27,dy=.26){
    const v=[];
    const nx=Math.ceil(w/dx),ny=Math.ceil(h/dy);
    for(let n=0;n<=nx;n++){
      const x=x0+w*n/nx;v.push(x,y0,z,x,y0+h,z);
    }
    for(let n=0;n<=ny;n++){
      const y=y0+h*n/ny;v.push(x0,y,z,x0+w,y,z);
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute("position",new THREE.Float32BufferAttribute(v,3));
    const screen=new THREE.LineSegments(geometry,screenWire);
    screen.castShadow=false;screen.receiveShadow=false;
    target.add(screen);housingScreenCount++;
    return screen;
  }
  // Retire the oversized false 'henhouse' as a storage barn OUTSIDE the
  // native chicken habitat. Only the model-aligned small coop constructed below
  // is chicken housing. Do not stretch a 2.44 m Farm coop into a 9 m collider.
  const barn=group("farm","Feed and equipment storage barn",33,-12);
  foundationFor(barn,33,-12,9.25,8.5);
  // Decorative doors and exterior cabinets on this separate storage building
  // do not represent native Farm fixtures or alter biological state.
  // Continuous siding is textured wood; trim gives the coop construction-scale detail.
  barn.add(box(9.35,.32,8.8,m.stone,0,.16,0));
  
  const coopFront=facadeWithOpenings(barn,"coop/front",9,5.5,4.2,
    [{name:"person-door",x:-2.42,y:1.30,w:1.56,h:2.38},
     {name:"bird-door",x:0,y:1.24,w:.92,h:.79},
     ...[-2.65,2.65].map(x=>({name:"window-"+x,x,y:3.93,w:1.58,h:1.27}))],
     m.cedar,.26);
  rearAndSides(barn,"coop",9,5.5,8.4,m.cedar);
  for(const x of [-4.4,-3.55,-2.7,-1.85,1.85,2.7,3.55,4.4]){
    barn.add(box(.07,5.05,.095,m.trim,x,2.87,4.27));
  }
  for(const z of [-3.99,4.28]){
    barn.add(box(9.25,.19,.14,m.darkWood,0,.49,z));
    barn.add(box(9.25,.14,.14,m.trim,0,5.43,z));
  }
  // Full-size service door is separate from the chicken-scale pop hole;
  // the ramp reaches the latter, not an implausibly oversized service doorway.
  addPorchFixture(barn,-.95,2.68,4.55);
  const coopDoor=box(1.56,2.38,.15,m.darkWood,-2.42,1.30,4.30);
  barn.add(coopDoor);
  for(const x of [-3.27,-1.57])barn.add(box(.11,2.46,.18,m.trim,x,1.32,4.39));
  barn.add(box(1.79,.14,.18,m.trim,-2.42,2.55,4.39));
  barn.add(cyl(.075,.075,.09,m.metal,-1.91,1.31,4.45,10));
  // Open sliding chicken hatch: the slab is raised above its actual opening.
  // This is visual static geometry; it does not claim dynamic gate automation.
  const popDoor=box(.92,.79,.15,m.darkWood,0,2.08,4.34);
  popDoor.name="Coop raised chicken hatch";barn.add(popDoor);
  for(const x of [-.54,.54])barn.add(box(.06,1.65,.15,m.steel,x,1.62,4.45));
  for(const x of [-.52,.52])barn.add(box(.095,.97,.17,m.trim,x,1.23,4.39));
  barn.add(box(1.15,.12,.18,m.trim,0,1.76,4.39));
  barn.add(box(1.18,.11,.31,m.wood,0,.78,4.50));
  // Correct the original inverted (valley) roof: ridge higher than eaves.
  for(const side of [-1,1]){
    const roof=box(5.35,.32,9.35,m.roofAlt,side*2.43,6.35,0);
    roof.rotation.z=-side*.35;barn.add(roof);
    const fascia=box(.22,.24,9.5,m.trim,side*4.93,5.48,0);
    fascia.rotation.z=-side*.35;barn.add(fascia);
  }
  barn.add(box(.37,.26,9.7,m.roof,0,7.12,0));
  // Close both triangular openings behind the roof, including the rear face.
  gableEnd(barn,8.9,5.45,7.12,4.18,m.cedar);
  gableEnd(barn,8.9,5.45,7.12,-4.32,m.cedar);
  // Gable ventilation louvers, roof eaves and illuminated-looking windows.
  for(const y of [5.65,5.83,6.01]){
    barn.add(box(1.24,.08,.14,m.darkWood,0,y,4.31));
  }
  for(const x of [-2.65,2.65]){
    barn.add(box(1.83,1.53,.12,m.trim,x,3.93,4.33));
    barn.add(box(1.58,1.27,.08,m.glass,x,3.93,4.24));
    barn.add(box(.08,1.36,.12,m.trim,x,3.93,4.40));
    barn.add(box(1.66,.07,.12,m.trim,x,3.93,4.40));
    barn.add(box(2.03,.14,.30,m.wood,x,3.12,4.46));
  }
  // Illustration of the exterior nest-access hatch; boxes do not alter egg count.
  for(const z of [-2.1,0,2.1]){
    barn.add(box(1.12,1.23,1.57,m.wood,4.96,2.60,z));
    const lid=box(1.50,.16,1.92,m.roofAlt,5.01,3.27,z);
    lid.rotation.z=-.18;barn.add(lid);
    barn.add(box(.62,.11,.11,m.metal,5.60,2.48,z));
  }
  // Cleated entry ramp into the fenced run. Static facade: no automatic-door claim.
  const ramp=box(2.15,.17,4.25,m.wood,0,.82,6.38);
  ramp.rotation.x=.235;barn.add(ramp);
  for(const zz of [4.95,5.58,6.21,6.84,7.47]){
    const yy=.82-(zz-6.38)*Math.sin(.235)+.12;
    const rung=box(2.08,.10,.19,m.trim,0,yy,zz);
    rung.rotation.x=.235;barn.add(rung);
  }
  for(const x of [-1.08,1.08]){
    const sideRail=box(.12,.25,4.36,m.darkWood,x,.99,6.36);
    sideRail.rotation.x=.235;barn.add(sideRail);
  }
  // A small illustrative feed trough; its contents are deliberately not drawn
  // because this coordinator exposes aggregate feed demand, not fixture inventory.
  barn.add(box(2.5,.25,.67,m.steel,2.9,.64,6.0));
  barn.add(box(2.24,.055,.48,m.darkWood,2.9,.79,6.0));
  for(const x of [1.87,3.93])barn.add(box(.16,.65,.20,m.wood,x,.33,6.0));
  const animalArea=group("farm","Pasture, hutches and livestock",30,5);
  // The outer property fence is distinct from native chicken-run collision rails.
  // Its gate is a farm-access opening, not a false doorway into the native coop.
  const fenceLines=FARM_PERIMETER;
  function woodFence(a,b){
    const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz),num=Math.ceil(len/2.2);
    const dir=V(dx/len,0,dz/len);
    for(let i=0;i<=num;i++){
      const t=i/num,x=a[0]+t*dx,z=a[1]+t*dz,h=terrainY(x,z);
      const post=cyl(.10,.11,1.65,m.wood,x,h+.8,z,7);scene.add(post);
    }
    for(const height of [.55,1.18]){
      const curve=route([[a[0],a[1],height],[b[0],b[1],height]],m.darkWood,.065);
      void curve;
    }
  }
  fenceLines.forEach(([a,b])=>woodFence(a,b));
  for(const gx of [28.35,31.65]){
    const y=terrainY(gx,-2);
    const post=cyl(.14,.16,1.83,m.darkWood,gx,y+.9,-2,9);
    post.name="Coop gate opening marker";scene.add(post);
  }
  // Rabbit housing is rendered exclusively from authoritative Farm hutch
  // components in syncNativeEnclosures(). Do not create parallel cages here:
  // their fixed footprints would disagree with rabbit agent collision space.
  const trough=group("farm","Livestock waterer",29,5);
  trough.add(cyl(.95,.95,.88,m.steel,0,.48,0,16));
  const troughWater=cyl(.84,.84,.05,m.water,0,.90,0,16);trough.add(troughWater);
  trough.add(cyl(.13,.13,2.0,m.pipe,-.2,1.08,0,10));
  // Setback from BOTH the property fence and the authoritative chicken run.
  // Plant and bed positions share this one plan; never put rows through rails.
  const garden=group("farm","Kitchen garden",GARDEN_PLAN.x,GARDEN_PLAN.z);
  for(let row=0;row<GARDEN_PLAN.rows;row++){
    const x=(row-(GARDEN_PLAN.rows-1)/2)*GARDEN_PLAN.rowSpacingM;
    const bed=box(GARDEN_PLAN.bedWidthM,.12,GARDEN_PLAN.bedLengthM,m.earth,x,.12,0);garden.add(bed);
    for(let i=0;i<GARDEN_PLAN.plantsPerRow;i++){
      const z=(i-(GARDEN_PLAN.plantsPerRow-1)/2)*GARDEN_PLAN.plantSpacingM;
      garden.add(cyl(.1,.03,.4,m.foliage2,x,.43,z,5));
      for(const side of [-1,1]){
        const leaf=ell(.24,.085,.43,m.foliage2,x+side*.16,.62,z+side*.13);
        leaf.rotation.z=side*.35;garden.add(leaf);
      }
    }
  }

  // Visual animals use the real farm population: species/stage are model fields.
  // Their tiny idle motions are deliberately visual-only (never RNG for biology).
  const agents=new THREE.Group();scene.add(agents);
  // Original farm-sim component footprint coordinates (feet) control the
  // physical bounds of native agent collision. Show those exact footprints
  // inside the same landscape, rather than inventing unrelated pen rectangles.
  // Heights, rail diameter and construction are illustrative; footprint is not.
  const nativeEnclosures=new THREE.Group();scene.add(nativeEnclosures);
  // Built from the ORIGINAL native coop footprint, not the storage barn.
  const nativeCoopHouses=new THREE.Group();scene.add(nativeCoopHouses);
  let nativeCoopProof={footprints:[],walls:[],portal:null};
  // Original Farm world/base.js floorZ(hutch) = 2.05 ft. This is the
  // visual-only support surface used by native rabbit agent poses, not a
  // replacement for Farm collision or its biological state.
  const NATIVE_HUTCH_FLOOR_M=2.05*FEET_TO_METRES;
  const nativeHutchFloors=new THREE.Group();scene.add(nativeHutchFloors);
  const nativeHutchSupports=new THREE.Group();scene.add(nativeHutchSupports);
  const hutchFloorMat=mat(0x8d9b9d,{roughness:.69,metalness:.44,side:THREE.DoubleSide});
  const hutchWireMat=new THREE.LineBasicMaterial({color:0xc0cecc,transparent:true,opacity:.8,depthWrite:false});
  let nativeEnclosureKey="",nativeEnclosureCount=0,nativeEnclosureFootprints=[];
  let nativeRailEndpointResidualM=0,nativeRailCount=0;
  function syncNativeEnclosures(farm,origin){
    // An absent or invalid placement origin must remove the old visual pens.
    // Otherwise a scenario switch can leave obsolete collision-looking rails
    // in the scene, even though no authoritative placement is available.
    const validOrigin=origin&&["x","y","z"].every(k=>Number.isFinite(origin[k]));
    const components=validOrigin&&Array.isArray(farm?.components)?farm.components:[];
    const comps=components.filter(c=>["run","hutch"].includes(c.type));
    const coops=components.filter(c=>c.type==="coop");
    const portal=nativeCoopRunPortal(components,origin);
    const key=JSON.stringify([validOrigin?origin:null,comps,coops]);
    if(key===nativeEnclosureKey)return;
    nativeEnclosureKey=key;
    nativeEnclosures.traverse(o=>{if(o.geometry)o.geometry.dispose();});
    nativeEnclosures.clear();
    nativeCoopHouses.traverse(o=>{if(o.geometry)o.geometry.dispose();});
    nativeCoopHouses.clear();
    nativeCoopProof={footprints:[],walls:[],portal};
    nativeHutchFloors.traverse(o=>{if(o.geometry)o.geometry.dispose();});
    nativeHutchFloors.clear();
    nativeHutchSupports.traverse(o=>{if(o.geometry)o.geometry.dispose();});
    nativeHutchSupports.clear();
    nativeEnclosureCount=0;nativeEnclosureFootprints=[];
    nativeRailEndpointResidualM=0;nativeRailCount=0;
    if(!validOrigin)return;
    // Build all opaque walls exactly at native coop boundaries. The east-side
    // OPEN FACE matches the original Farm run and never blocks flock traffic.
    // A flat open doorway has no invented raised threshold or blocking ramp.
    for(const c of coops){
      const fp=nativeFarmComponentFootprint(c,origin);
      if(!fp)continue;
      nativeCoopProof.footprints.push(fp);
      const {x0,x1,z0,z1}=fp,cx=(x0+x1)/2,cz=(z0+z1)/2;
      const corners=[[x0,z0],[x1,z0],[x1,z1],[x0,z1]];
      const heights=corners.map(([x,z])=>terrainY(x,z));
      const base=Math.max(...heights),bottom=Math.min(...heights)-.10;
      const top=base+2.02,height=top-bottom;
      function wall(w,d,x,z,label,y0=bottom,y1=top){
        if(w<=0||d<=0||y1<=y0)return;
        const mesh=box(w,y1-y0,d,m.cedar,x,(y0+y1)/2,z);
        mesh.name="Native coop "+label+" "+String(c.id);
        nativeCoopHouses.add(mesh);
        const b=new THREE.Box3().setFromObject(mesh);
        nativeCoopProof.walls.push({label,componentId:c.id,
          x0:b.min.x,x1:b.max.x,z0:b.min.z,z1:b.max.z});
      }
      // Wall thickness extends OUTWARD from the agent's physical boundary.
      wall(.09,z1-z0+.16,x0-.045,cz,"west wall");
      wall(x1-x0+.18,.09,cx,z0-.045,"south wall");
      wall(x1-x0+.18,.09,cx,z1+.045,"north wall");
      const onEast=portal&&portal.coopId===c.id&&portal.axis==="x"&&
        Math.abs(portal.plane-x1)<1e-6;
      if(onEast){
        const p0=Math.max(z0,portal.start),p1=Math.min(z1,portal.end);
        if(p0>z0+.01)wall(.09,p0-z0,x1+.045,(z0+p0)/2,"east wall left");
        if(p1<z1-.01)wall(.09,z1-p1,x1+.045,(p1+z1)/2,"east wall right");
        // Lintel above the native shared-door route; birds stay at ground level.
        wall(.09,p1-p0,x1+.045,(p0+p1)/2,"portal lintel",base+1.22,top);
      }else wall(.09,z1-z0+.16,x1+.045,cz,"east wall");
      // Align the roof underside with the actual north/south wall supports.
      // The eaves extend below the wall top outside the footprint by design.
      const {panelDepth:roofDepth,pitch,thickness:roofThickness,
        centerAboveWall}=nativeCoopRoofPlacement(z1-z0);
      const roofCenterY=top+centerAboveWall;
      for(const side of [-1,1]){
        const roof=box(x1-x0+.35,roofThickness,roofDepth,m.roof,
          cx,roofCenterY,cz+side*(z1-z0)/4);
        roof.rotation.x=side*pitch;
        roof.name="Native coop pitched roof "+String(c.id);
        nativeCoopHouses.add(roof);
      }
      // Fill both triangular end openings without altering native Farm walls,
      // door clearance, or the authoritative agent footprint.
      const gable=nativeCoopGableProfile(z1-z0,{pitch,thickness:roofThickness});
      for(const endX of [x0-.09,x1+.09]){
        const positions=new Float32Array([
          endX,top+gable.baseY,cz+gable.leftZ,
          endX,top+gable.baseY,cz+gable.rightZ,
          endX,top+gable.ridgeY,cz+gable.ridgeZ
        ]);
        const geometry=new THREE.BufferGeometry();
        geometry.setAttribute("position",new THREE.BufferAttribute(positions,3));
        geometry.computeVertexNormals();
        const infill=new THREE.Mesh(geometry,m.cedar.clone());
        infill.material.side=THREE.DoubleSide;
        infill.castShadow=true;infill.receiveShadow=true;
        infill.name="Native coop gable infill "+String(c.id);
        nativeCoopHouses.add(infill);
      }
    }
    for(const c of comps){
      const footprint=nativeFarmComponentFootprint(c,origin);
      if(!footprint)continue;
      const {x0,x1,z0,z1}=footprint;
      const raised=c.type==="hutch"?NATIVE_HUTCH_FLOOR_M:0;
      const H=c.type==="run"?1.28:.87;
      const corners=[[x0,z0],[x1,z0],[x1,z1],[x0,z1]];
      for(const [x,z] of corners){
        const ground=terrainY(x,z),post=cyl(.045,.045,H+raised+.25,m.wood,x,
          ground+(H+raised+.25)/2,z,7);
        nativeEnclosures.add(post);
      }
      for(let i=0;i<4;i++){
        const [ax,az]=corners[i],[bx,bz]=corners[(i+1)%4];
        const dx=bx-ax,dz=bz-az,len=Math.hypot(dx,dz);
        const N=Math.max(1,Math.ceil(len/1.1));
        for(let q=0;q<N;q++){
          // Cut the ORIGINAL Farm coop-to-run doorway out of the attached
          // run's west fence. The former 3-rail solid wall crossed the birds'
          // native door transition and was visible in the user's screenshot.
          const start=q/N,end=(q+1)/N;
          let portions=[[start,end]];
          const axis=portal?.axis;
          const attached=c.type==="run"&&portal?.runId===c.id &&
            (axis==="x"?Math.abs(ax-portal.plane)<1e-6&&Math.abs(bx-portal.plane)<1e-6:
             axis==="z"?Math.abs(az-portal.plane)<1e-6&&Math.abs(bz-portal.plane)<1e-6:false);
          if(attached){
            const v0=axis==="x"?az:ax,v1=axis==="x"?bz:bx;
            const cut0=(portal.start-v0)/(v1-v0);
            const cut1=(portal.end-v0)/(v1-v0);
            const lo=Math.min(cut0,cut1),hi=Math.max(cut0,cut1);
            portions=[];
            if(start<lo-1e-7)portions.push([start,Math.min(end,lo)]);
            if(end>hi+1e-7)portions.push([Math.max(start,hi),end]);
          }
          for(const [t0,t1] of portions){
          if(t1-t0<1e-7)continue;
          const xa=ax+dx*t0,za=az+dz*t0,xb=ax+dx*t1,zb=az+dz*t1;
          const cx=(xa+xb)/2,cz=(za+zb)/2;
          for(const h of [.25,.65,H]){
            // A flat midpoint-height rail can float above the uphill corner
            // and cut through the downhill one. Fit the rail to the exact
            // terrain-sampled endpoint elevations instead. Its X/Z endpoints
            // still coincide with the original Farm component footprint.
            const ya=terrainY(xa,za)+raised+h;
            const yb=terrainY(xb,zb)+raised+h;
            const railVector=V(xb-xa,yb-ya,zb-za);
            const railLength=railVector.length();
            const bar=box(railLength,.031,.036,m.steel,0,0,0);
            bar.quaternion.setFromUnitVectors(V(1,0,0),railVector.normalize());
            bar.position.set(cx,(ya+yb)/2,cz);
            // Independently inspect the rotated geometry's actual endpoints.
            const half=V(railLength/2,0,0).applyQuaternion(bar.quaternion);
            const endpointA=bar.position.clone().sub(half);
            const endpointB=bar.position.clone().add(half);
            nativeRailEndpointResidualM=Math.max(nativeRailEndpointResidualM,
              endpointA.distanceTo(V(xa,ya,za)),endpointB.distanceTo(V(xb,yb,zb)));
            nativeRailCount++;
            nativeEnclosures.add(bar);
          }
          }
        }
      }
      nativeEnclosureCount++;
      nativeEnclosureFootprints.push(footprint);
      if(c.type==="hutch"){
        // A real raised floor, following the SAME triangulated terrain sampler
        // under the native rabbit rigs. Mesh and wire are illustrative; no
        // model fixture levels or animal health outcomes are inferred.
        const width=x1-x0,depth=z1-z0,cx=(x0+x1)/2,cz=(z0+z1)/2;
        const nx=Math.max(1,Math.ceil(width/.4)),nz=Math.max(1,Math.ceil(depth/.4));
        const floorGeometry=new THREE.PlaneGeometry(width-.08,depth-.08,nx,nz);
        const vertices=floorGeometry.attributes.position;
        for(let i=0;i<vertices.count;i++){
          const x=cx+vertices.getX(i),z=cz-vertices.getY(i);
          vertices.setZ(i,terrainY(x,z)+NATIVE_HUTCH_FLOOR_M);
        }
        floorGeometry.computeVertexNormals();
        const deck=new THREE.Mesh(floorGeometry,hutchFloorMat);
        deck.name="Native rabbit hutch raised floor "+String(c.id);
        deck.userData={nativeComponentId:c.id,visualOnly:true};
        deck.position.set(cx,0,cz);deck.rotation.x=-Math.PI/2;
        deck.receiveShadow=true;deck.castShadow=false;
        nativeHutchFloors.add(deck);
        // Supports terminate on the actual triangulated deck surface, not on
        // independently sampled nonlinear terrain. Raycast the rendered mesh
        // at each support center to avoid interpolation gaps on slopes.
        deck.updateMatrixWorld(true);
        const deckRaycaster=new THREE.Raycaster();
        for(const [px,pz] of [[x0+.09,z0+.09],[x1-.09,z0+.09],
          [x1-.09,z1-.09],[x0+.09,z1-.09]]){
          const bottom=terrainY(px,pz)-.04;
          deckRaycaster.set(V(px,10000,pz),V(0,-1,0));
          const hits=deckRaycaster.intersectObject(deck,false);
          if(!hits.length)throw new Error("Native hutch support misses deck "+String(c.id));
          const top=hits[0].point.y;
          const leg=box(.105,top-bottom,.105,m.wood,px,(bottom+top)/2,pz);
          leg.name="Native raised hutch support "+String(c.id);
          leg.userData={nativeComponentId:c.id,visualOnly:true,
            groundY:terrainY(px,pz),baseY:bottom,topY:top};
          nativeHutchSupports.add(leg);
        }
        const segments=[];
        const line=(xA,zA,xB,zB)=>{
          segments.push(xA,terrainY(xA,zA)+NATIVE_HUTCH_FLOOR_M+.008,zA,
            xB,terrainY(xB,zB)+NATIVE_HUTCH_FLOOR_M+.008,zB);
        };
        const xCount=Math.max(1,Math.ceil((width-.08)/.24));
        const zCount=Math.max(1,Math.ceil((depth-.08)/.24));
        for(let xi=0;xi<=xCount;xi++){
          const x=x0+.04+(width-.08)*xi/xCount;
          for(let zi=0;zi<zCount;zi++){
            const za=z0+.04+(depth-.08)*zi/zCount;
            const zb=z0+.04+(depth-.08)*(zi+1)/zCount;
            line(x,za,x,zb);
          }
        }
        for(let zi=0;zi<=zCount;zi++){
          const z=z0+.04+(depth-.08)*zi/zCount;
          for(let xi=0;xi<xCount;xi++){
            const xa=x0+.04+(width-.08)*xi/xCount;
            const xb=x0+.04+(width-.08)*(xi+1)/xCount;
            line(xa,z,xb,z);
          }
        }
        const wireGeometry=new THREE.BufferGeometry();
        wireGeometry.setAttribute("position",new THREE.Float32BufferAttribute(segments,3));
        const wire=new THREE.LineSegments(wireGeometry,hutchWireMat);
        wire.name="Native hutch wire floor "+String(c.id);
        wire.userData={nativeComponentId:c.id,visualOnly:true};
        nativeHutchFloors.add(wire);
      }
    }
  }
  // Visual vocabulary adapted from the user's Farm Simulator:
  // source/src/world/agents.js (RAB / HEN palettes and species movement) and
  // world/looks.js (life-stage distinctions) and world/physics.js (rabbit hopping).
  // This is a distinct Three.js illustration layer. It does NOT run or alter farm biology.
  const rabbitColors=[0xefeae2,0x8b6a4e,0x3b3734,0xc9a27c,0x9c9c9c];
  const chickenColors=[0x8a3f17,0xf3efe4,0x2a2a2a,0xc9a062];
  const animalMaterialCache=new Map(),eyeGeo=new THREE.SphereGeometry(.055,9,7);
  function coat(species,id,shade=false){
    const palette=species==="chicken"?chickenColors:rabbitColors;
    const slot=Math.floor(seeded(id*3.71)*palette.length);
    const key=species+":"+slot+":"+shade;
    if(!animalMaterialCache.has(key)){
      const color=new THREE.Color(palette[slot]);
      if(shade)color.multiplyScalar(.77);
      animalMaterialCache.set(key,mat(color,{roughness:.96}));
    }
    return animalMaterialCache.get(key);
  }
  // Closed, bounded walking circuits in clear areas of the shared farmyard.
  // These are visual roaming plans only; biological location/foraging activity
  // is NOT present in the Farm model snapshot and is not inferred here.
  function animal(a,index){
    const species=a.sp,id=Number(a.id)||index+1,chicken=species==="chicken";
    const o=new THREE.Group(),base=coat(species,id),darker=coat(species,id,true);
    const head=new THREE.Group(),torso=new THREE.Group(),limbs=[],wings=[],ears=[];
    o.add(torso);torso.add(head);
    if(chicken){
      torso.add(ell(.46,.43,.65,base,0,.65,0));
      // Layered scapulars, flight-feather tips and a swept tail replace the
      // smooth capsule silhouette. The palette and visual-only distinction
      // follow Farm Simulator world/looks.js; no breed identity is inferred
      // from the Farm snapshot's absent breed field.
      const featherCount=8;
      for(const side of [-1,1]){
        for(let row=0;row<3;row++){
          const plume=featherEll(.095,.105,.285,row===2?darker:base,
            side*(.395-row*.025),.78-row*.105,-.13-row*.125);
          plume.rotation.y=side*(.22+row*.06);
          plume.rotation.x=-.22-row*.12;
          torso.add(plume);
        }
        // Downward-pointing wing tips extend beyond the oval wing body.
        const flight=featherEll(.085,.09,.33,darker,side*.42,.63,-.32);
        flight.rotation.x=-.35;flight.rotation.y=side*.22;
        torso.add(flight);
      }
      const tail=new THREE.Group();tail.position.set(0,.75,-.54);
      for(const side of [-2,-1,0,1,2]){
        const feather=featherEll(.072,.29,.13,side===0?base:darker,
          side*.095,.15+(.10-Math.abs(side)*.045),-.13);
        feather.rotation.x=-.54;
        feather.rotation.z=-side*.12;
        tail.add(feather);
      }
      torso.add(tail);
      head.position.set(0,.83,.37);
      head.add(ell(.29,.31,.30,base,0,.19,.11));
      const beak=mesh(new THREE.ConeGeometry(.145,.34,7),m.beak,0,.11,.44);
      beak.rotation.x=Math.PI/2;head.add(beak);
      head.add(ell(.105,.20,.09,m.comb,0,.52,.08));
      for(const side of [-1,1]){
        const wing=ell(.21,.18,.43,darker,side*.34,.75,-.08);
        torso.add(wing);wings.push(wing);
        head.add(mesh(eyeGeo,m.eyes,side*.252,.24,.29,false));
        // Separate foot and shin rigs permit true world-planted stance.
        const leg=new THREE.Group(),foot=new THREE.Group();
        const shin=cyl(.035,.044,1,m.beak,0,0,0,9);
        for(const toe of [-1,0,1])
          foot.add(box(.054,.044,.19,m.beak,toe*.081,.022,.085));
        foot.add(box(.06,.043,.11,m.beak,0,.021,-.068));
        foot.add(ell(.082,.056,.094,m.beak,0,.051,0));
        leg.add(shin,foot);o.add(leg);
        leg.userData={side,shin,foot,state:"unset",cycle:-1,
          anchor:null,lastWorld:null,swingStart:null,plantedYaw:0,grounded:true};
        limbs.push(leg);
      }
    }else{
      torso.add(ell(.56,.42,.80,base,0,.52,0));
      torso.add(ell(.23,.23,.22,base,0,.56,-.77)); // tail
      head.position.set(0,.67,.56);
      head.add(ell(.36,.33,.34,base,0,.08,.07));
      for(const side of [-1,1]){
        const ear=new THREE.Group();ear.position.set(side*.20,.37,.00);
        const fur=ell(.14,.46,.17,base,0,.36,0);fur.rotation.z=-side*.09;ear.add(fur);
        const inside=ell(.076,.34,.055,m.pink,0,.36,.145);inside.rotation.z=-side*.09;ear.add(inside);
        head.add(ear);ears.push(ear);
        head.add(mesh(eyeGeo,m.eyes,side*.295,.14,.31,false));
        head.add(ell(.19,.12,.16,base,side*.15,-.09,.29));
        const paw=new THREE.Group();paw.position.set(side*.36,.28,.27);
        paw.add(ell(.17,.11,.25,darker,0,0,.08));o.add(paw);limbs.push(paw);
      }
      head.add(ell(.09,.075,.09,m.pink,0,.005,.41));
    }
    // Native Farm controller owns movement; spawn is a stationary display placeholder.
    // Never synthesize a circular route while awaiting native world initialization.
    const p=species==="chicken"?V(35+(index%4)*.6,0,2+(Math.floor(index/4)%3)*.6):
      V(31+(index%4)*.45,0,13+(Math.floor(index/4)%3)*.45);
    o.userData={kind:species,id,plumageFeathers:chicken?13:0,
      phase:seeded(id*13+50)*Math.PI*2,
      head,torso,limbs,wings,ears,health:100,stage:a.st,age:Number(a.age)||0,
      travelM:0,
      footPhaseOffset:seeded(id*47.21),walking:false};
    o.position.copy(at(p.x,p.z));
    return o;
  }
  // In stance foot contact remains fixed in world X/Z and yaw. During
  // swing it advances toward a future step and samples the shared heightfield.
  // These visual poses do not create impulses or change farm biological state.
  const footUp=V(0,1,0);
  function stepChickenFeet(rig,s,active){
    rig.updateMatrixWorld(true);
    const scale=Math.max(.12,rig.scale.x/.44);
    const strideM=.25*scale,stepHeightM=.07*scale;
    for(let i=0;i<s.limbs.length;i++){
      const u=s.limbs[i].userData;
      const step=chickenFootPhase(s.travelM,i,strideM,s.footPhaseOffset*strideM);
      const under=rig.localToWorld(V(u.side*.19,0,.13));
      const next=rig.localToWorld(V(u.side*.19,0,.39));
      let x,z,lift=0;
      if(!active){
        x=under.x;z=under.z;u.anchor={x,z};
        u.plantedYaw=rig.rotation.y;
        u.state="stance";u.cycle=step.cycle;u.grounded=true;
      }else if(step.stance){
        if(u.state!=="stance"||u.cycle!==step.cycle||!u.anchor){
          const p=u.lastWorld||under;
          u.anchor={x:p.x,z:p.z};
          u.plantedYaw=rig.rotation.y;
        }
        x=u.anchor.x;z=u.anchor.z;
        u.state="stance";u.cycle=step.cycle;u.grounded=true;
      }else{
        if(u.state!=="swing"||u.cycle!==step.cycle||!u.swingStart)
          u.swingStart=u.lastWorld?{...u.lastWorld}:{x:under.x,z:under.z};
        const progress=(step.phase-CHICKEN_STANCE_FRACTION)/
          (1-CHICKEN_STANCE_FRACTION);
        const ease=progress*progress*(3-2*progress);
        x=u.swingStart.x+(next.x-u.swingStart.x)*ease;
        z=u.swingStart.z+(next.z-u.swingStart.z)*ease;
        lift=chickenSwingLift(step.phase,stepHeightM);
        u.state="swing";u.cycle=step.cycle;u.grounded=false;
      }
      const y=terrainY(x,z)+lift;
      const local=rig.worldToLocal(V(x,y,z));
      u.foot.position.copy(local);
      u.foot.rotation.y=u.grounded?u.plantedYaw-rig.rotation.y:0;
      const ankle=local.clone().add(V(0,.047,0));
      const hip=V(u.side*.19,.35,.10);
      const length=Math.max(.015,hip.distanceTo(ankle));
      u.shin.position.copy(hip).add(ankle).multiplyScalar(.5);
      u.shin.scale.set(1,length,1);
      u.shin.quaternion.setFromUnitVectors(footUp,
        hip.clone().sub(ankle).normalize());
      u.lastWorld={x,z};
    }
  }

  // Farm Simulator source/src/world/sync.js reconciles by immutable model ID.
  // Preserve each surviving Three.js rig, pose, and future physics body.
  const animalById=new Map(),ownedAnimalGeometry=new Set();
  let animalAdded=0,animalRemoved=0;
  function retireAnimal(key){
    const creature=animalById.get(key);
    if(!creature)return;
    agents.remove(creature);
    creature.traverse(node=>{
      if(!node.isMesh||!node.geometry||node.geometry===eyeGeo||
         node.geometry===plumageGeometry)return;
      // Every generated body part has its own geometry. Never dispose the
      // shared eye sphere or global coat/fixture materials.
      if(!ownedAnimalGeometry.has(node.geometry))return;
      node.geometry.dispose();
      ownedAnimalGeometry.delete(node.geometry);
    });
    animalById.delete(key);animalRemoved++;
  }
  function syncAnimals(farm){
    // Only actual farm records may create animals; no synthetic births/deaths.
    const present=(farm?.animals||[]).filter(a=>a.sp==="rabbit"||a.sp==="chicken").slice(0,50);
    const lookup=new Map();
    for(const a of present){
      const key=String(a.id);
      if(a.id==null||lookup.has(key))continue;
      lookup.set(key,a);
    }
    for(const key of [...animalById.keys()])if(!lookup.has(key))retireAnimal(key);
    for(const [key,a] of lookup){
      let creature=animalById.get(key);
      if(creature&&creature.userData.kind!==a.sp){
        retireAnimal(key);creature=null;
      }
      if(!creature){
        creature=animal(a,animalById.size);
        creature.name="Animal "+a.sp+" #"+key;
        creature.userData.modelId=key;
        creature.userData.physicsRole="moving";
        creature.traverse(node=>{
          if(node.isMesh&&node.geometry&&node.geometry!==eyeGeo&&
               node.geometry!==plumageGeometry)
            ownedAnimalGeometry.add(node.geometry);
        });
        animalById.set(key,creature);agents.add(creature);animalAdded++;
      }
    }
    for(const creature of agents.children){
      const a=lookup.get(creature.userData.modelId);if(!a)continue;
      const u=creature.userData;u.stage=a.st;u.age=Number(a.age)||0;
      u.health=Number.isFinite(a.health)?THREE.MathUtils.clamp(a.health,0,100):100;
      // Stage size is a visual class, not a fabricated breed-specific weight curve.
      const stageScale=a.st==="kit"?.29:a.st==="chick"?.30:
        a.st==="grower"?.76:a.st==="pullet"||a.st==="cockerel"?.84:1;
      // 1 scene unit = 1 m. Original arbitrary-scale chickens were ~1.56 m
      // high, which exceeded the farm fence. These are plausible illustrative
      // silhouettes, not manufacturer-grade or breed-measured morphometrics.
      creature.scale.setScalar((a.sp==="chicken"?.44:.40)*stageScale);
    }
  }

  // Resource flows follow actual coordinator data and are laid along visible connections.
  // Water Simulator source/ui.js buildPipe()/frame(): instanced particles, flow-aware speed,
  // wet-line highlighting. The coordinator exposes *hourly aggregate* transfers, not
  // per-pipe L/min, so speed/brightness here is a bounded VISUAL encoding, not a
  // claim of physically measured velocity inside a particular diameter.
  const flows=[],flowDummy=new THREE.Object3D();
  function addFlow(curve,kind,n,size=.13){
    const electrical=["pv","pumpPower","buildingPower"].includes(kind);
    const particles=new THREE.InstancedMesh(
      new THREE.SphereGeometry(size,8,6),
      new THREE.MeshBasicMaterial({color:electrical?0xffd48b:0x8adafa,transparent:true,opacity:.88,depthWrite:false}),n);
    particles.visible=false;particles.frustumCulled=false;scene.add(particles);
    // The status sheath is deliberately subtle, unlike a permanently glowing pipe.
    const sheath=new THREE.Mesh(
      new THREE.TubeGeometry(curve,56,electrical?.119:.177,8,false),
      new THREE.MeshBasicMaterial({color:electrical?0xe6ba72:0x72bfe0,transparent:true,opacity:.20,depthWrite:false}));
    sheath.visible=false;sheath.castShadow=false;scene.add(sheath);
    flows.push({mesh:particles,sheath,curve,kind,n,phase:0,size});
  }
  addFlow(pvCable,"pv",8);
  addFlow(pumpCable,"pumpPower",7);
  addFlow(homeCable,"buildingPower",8);
  addFlow(farmCable,"buildingPower",8);
  addFlow(intakeLine,"rawWater",6,.11);
  addFlow(filterLine,"rawWater",5,.11);
  addFlow(fillLine,"treatedWater",8,.10);
  addFlow(supplyLine,"animalWater",10,.10);
  function flowAmount(kind,e,w){
    let amount=0;
    if(kind==="pv")amount=e?.pvWh;
    else if(kind==="pumpPower")amount=e?.servedPumpWh;
    else if(kind==="buildingPower")amount=e?.servedBaseWh;
    else if(kind==="rawWater"||kind==="treatedWater")amount=w?.treatedL;
    else if(kind==="animalWater")amount=w?.consumedL;
    return Number.isFinite(amount)&&amount>0?amount:0;
  }

  // Waypoints frame locations inside one walkable-looking landscape, not tiles.
  const views={
    overview:{eye:V(16,59,91),look:V(0,1.5,-8)},
    // User-facing Solar view frames actual panel models at close enough range
    // for the support geometry to be inspected, including on mobile.
    energy:{eye:V(-32,16,14),look:V(-32,2,-10)},
    battery:{eye:V(-20.5,7,9),look:V(-20.5,2,-3.35)},
    water:{eye:V(17,24,-1),look:V(0,2,-23)},
    farm:{eye:V(46,4.6,14),look:V(39.5,.8,11.1)},
    farmStudy:{eye:V(31,10,3),look:V(31,2,-8)}, // actual selectable Farm equipment building
    // Dedicated native-hutch inspection framing, derived from Farm footprints.
    hutch:null,
    // Test-accessible roof side view, computed only after native Farm sync.
    coopRoof:null
  };
  let view="overview",moving=false,trackedAnimalId=null;
  const eye=views.overview.eye.clone(),focus=views.overview.look.clone();
  const toEye=eye.clone(),toLook=focus.clone();
  camera.position.copy(eye);camera.lookAt(focus);
  function cameraFloor(pos){pos.y=Math.max(pos.y,terrainY(pos.x,pos.z)+.75);return pos}
  function go(kind){
    // Native Farm footprints are populated asynchronously after scene creation.
    // Compute the hutch waypoint at navigation time, never from the empty startup list.
    if(kind==="hutch"){
      const h=nativeEnclosureFootprints.filter(p=>p.type==="hutch");
      if(!h.length)throw new Error("Native Farm hutch footprints unavailable for camera focus");
      const p=h[0],x=(p.x0+p.x1)/2,z=(p.z0+p.z1)/2;
      views.hutch={eye:V(x-2.4,terrainY(x,z)+2.4,z+3.2),
        look:V(x,terrainY(x,z)+1.0,z)};
    }
    if(kind==="coopRoof"){
      const fp=nativeCoopProof.footprints[0];
      if(!fp)throw new Error("Native Farm coop footprint unavailable for roof inspection");
      const cx=(fp.x0+fp.x1)/2,cz=(fp.z0+fp.z1)/2;
      const roof=nativeCoopHouses.children.find(o=>o.name.startsWith("Native coop pitched roof "));
      if(!roof)throw new Error("Native Farm coop roof meshes unavailable for inspection");
      nativeCoopHouses.updateMatrixWorld(true);
      const bounds=new THREE.Box3().setFromObject(nativeCoopHouses);
      const targetY=bounds.max.y-.55;
      // Look along the ridge from the west with both pitched slabs visible.
      views.coopRoof={eye:V(fp.x0-8,targetY+2.2,cz+4.0),
        look:V(cx,targetY,cz)};
    }
    view=views[kind]?kind:"overview";trackedAnimalId=null;
    toEye.copy(views[view].eye);toLook.copy(views[view].look);cameraFloor(toEye);
  }
  function focusAnimal(rig){
    const id=String(rig?.userData?.modelId??"");
    if(!id||!animalById.has(id))return;
    trackedAnimalId=id;
    const p=rig.position,scale=rig.scale.x;
    toLook.set(p.x,p.y+Math.max(.24,scale*.75),p.z);
    toEye.set(p.x+2.2,p.y+1.8,p.z+3.0);cameraFloor(toEye);
  }
  // Main Water equipment must actually participate in raycast selection.
  // Previously only newly edited visual props were registered as selectable.
  select(water);select(tank);select(power);select(panels);
  canvas.tabIndex=0;
  canvas.setAttribute("aria-label","Interactive 3D homestead. Select an object and use arrow keys for fine movement.");
  const ray=new THREE.Raycaster(),pointerMap=new Map();
  let gestureMoved=false,pinchDistance=null,pinchCenter=null;
  const dragFeedback=(message)=>{const status=document.getElementById("editStatus");if(status)status.textContent=message;};
  function cancelDrag(){
    if(dragging?.moved){
      const obj=editableObjects.get(dragging.id);
      if(obj){groundEditableRoot(obj.root,dragging.originalPosition.x,dragging.originalPosition.z);obj.root.updateMatrixWorld(true);}
    }
    dragging=null;canvas.style.cursor="";
  }
  function panCamera(dx,dy){
    const forward=toLook.clone().sub(toEye);forward.y=0;forward.normalize();
    const right=new THREE.Vector3().crossVectors(forward,new THREE.Vector3(0,1,0));
    const scale=2*toEye.distanceTo(toLook)*Math.tan(THREE.MathUtils.degToRad(camera.fov/2))/Math.max(1,canvas.clientHeight);
    const shift=right.multiplyScalar(-dx*scale).addScaledVector(forward,dy*scale);
    toLook.add(shift);toEye.add(shift);cameraFloor(toEye);
  }
  canvas.addEventListener("pointerdown",e=>{
    if(e.pointerType==="mouse"&&e.button!==0&&e.button!==1&&e.button!==2)return;
    if(pointerMap.size===0)gestureMoved=false;
    pointerMap.set(e.pointerId,{x:e.clientX,y:e.clientY,x0:e.clientX,y0:e.clientY,pan:e.button===1||e.button===2||e.shiftKey});
    canvas.setPointerCapture(e.pointerId);
    if(e.pointerType==="mouse")canvas.focus({preventScroll:true});
    if(editorEnabled&&!pendingPlaceType&&pointerMap.size===1&&!pointerMap.get(e.pointerId).pan){
      const rect=canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(
        (e.clientX-rect.left)/rect.width*2-1,
        -(e.clientY-rect.top)/rect.height*2+1),camera);
      const hit=ray.intersectObjects([...selectable],true)[0];
      const root=editableRoot(hit?.object);
      if(root){
        const id=root.userData.editorId;
        selectVisualObject(id);
        const floorHit=ray.intersectObject(terrainMesh,true)[0];
        if(floorHit){
          dragging={id,pointerId:e.pointerId,offsetX:root.position.x-floorHit.point.x,
            offsetZ:root.position.z-floorHit.point.z,originalPosition:root.position.clone(),
            start:visualLayout(),moved:false,blocked:false};
          canvas.style.cursor="grab";
        }
      }
    }
    if(pointerMap.size>=2){gestureMoved=true;trackedAnimalId=null;cancelDrag();const p=[...pointerMap.values()];
      pinchDistance=Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y);pinchCenter={x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2};}
  });
  canvas.addEventListener("pointermove",e=>{
    const p=pointerMap.get(e.pointerId);if(!p)return;
    const dx=e.clientX-p.x,dy=e.clientY-p.y;p.x=e.clientX;p.y=e.clientY;
    // After a pinch, the remaining finger must lift before a new orbit begins.
    if(p.suppressSingle&&pointerMap.size===1)return;
    if(Math.hypot(p.x-p.x0,p.y-p.y0)>(e.pointerType==="touch"?9:4)){
      gestureMoved=true;trackedAnimalId=null;
    }
    if(dragging && pointerMap.size===1 && dragging.pointerId===e.pointerId){
      const rect=canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(
        (e.clientX-rect.left)/rect.width*2-1,
        -(e.clientY-rect.top)/rect.height*2+1),camera);
      const hit=ray.intersectObject(terrainMesh,true)[0];
      if(hit){
        // As in the original Water editor, the placement grid is 0.25 m.
        // Preserve the pointer grab offset, so the object does not jump.
        if(gestureMoved){
          const target=dragPlacementTarget(hit.point,{x:dragging.offsetX,z:dragging.offsetZ});
          canvas.style.cursor="grabbing";
          // This is a layout editor, not physical object transport. Only the
          // destination needs to be usable; users can move across obstacles.
          if(moveVisualObject(dragging.id,target.x,target.z,false)){
            dragging.moved=true;dragging.blocked=false;
            dragFeedback("Moving object · "+target.x.toFixed(2)+", "+target.z.toFixed(2)+" m");
          }else{
            dragging.blocked=true;canvas.style.cursor="not-allowed";
            dragFeedback("Placement blocked · release to keep the last valid position");
          }
        }
      }
      return;
    }
    if(pointerMap.size===2){
      const pair=[...pointerMap.values()];
      const d=Math.max(2,Math.hypot(pair[0].x-pair[1].x,pair[0].y-pair[1].y));
      if(pinchDistance!==null){
        const direction=THREE.MathUtils.clamp(pinchDistance/d,.82,1.22);
        const offset=toEye.clone().sub(toLook).multiplyScalar(direction);
        offset.clampLength(view==="farm"?2.8:8,155);
        toEye.copy(toLook).add(offset);cameraFloor(toEye);
      }
      const center={x:(pair[0].x+pair[1].x)/2,y:(pair[0].y+pair[1].y)/2};
      if(pinchCenter)panCamera(center.x-pinchCenter.x,center.y-pinchCenter.y);
      pinchCenter=center;pinchDistance=d;
    }else if(pointerMap.size===1&&gestureMoved){
      if(p.pan){
        panCamera(dx,dy);return;
      }
      const offset=toEye.clone().sub(toLook);
      const sph=new THREE.Spherical().setFromVector3(offset);
      sph.theta-=dx*.0048;sph.phi=THREE.MathUtils.clamp(sph.phi+dy*.0048,.24,1.43);
      offset.setFromSpherical(sph);
      toEye.copy(toLook).add(offset);cameraFloor(toEye);
    }
  });
  canvas.addEventListener("pointerup",e=>{
    if(!pointerMap.has(e.pointerId))return;
    const wasPan=pointerMap.get(e.pointerId).pan;
    const wasMulti=pointerMap.size>1;
    pointerMap.delete(e.pointerId);
    if(wasMulti&&pointerMap.size===1)for(const remaining of pointerMap.values())remaining.suppressSingle=true;
    if(pointerMap.size<2){pinchDistance=null;pinchCenter=null;}
    else if(wasMulti){const pair=[...pointerMap.values()];pinchDistance=Math.hypot(pair[0].x-pair[1].x,pair[0].y-pair[1].y);pinchCenter={x:(pair[0].x+pair[1].x)/2,y:(pair[0].y+pair[1].y)/2};}
    if(wasPan)return;
    if(dragging&&dragging.pointerId===e.pointerId){
      const movedObject=editableObjects.get(dragging.id);
      const changed=dragging.moved&&movedObject&&changedPlacement(dragging.originalPosition,movedObject.root.position);
      if(changed)registerUndo(dragging.start);
      const blocked=dragging.blocked;
      dragging=null;canvas.style.cursor="";
      if(blocked&&!changed)dragFeedback("Move rejected · object remains in its original position");
      if(changed){
        onSelect(movedObject?.root.userData.kind||"farm",movedObject?.root.userData.label,{silentInspector:true});
        return;
      }
    }
    if(gestureMoved)return;
    const r=canvas.getBoundingClientRect(),coords=new THREE.Vector2(
      (e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1
    );
    ray.setFromCamera(coords,camera);
    if(pendingPlaceType){
      const ground=ray.intersectObject(terrainMesh,true)[0];
      if(ground){
        try{
          const type=pendingPlaceType;
          const snap=v=>Math.round(v*4)/4;
          const placed=placeVisualObjectAt(type,snap(ground.point.x),snap(ground.point.z));
          pendingPlaceType=null;canvas.style.cursor="";onSelect("farm",placed.label,{silentInspector:true});
          const status=document.getElementById("editStatus");
          if(status)status.textContent="Placed "+placed.label+". Drag to reposition; use Undo to restore.";
        }catch(err){
          const status=document.getElementById("editStatus");
          if(status)status.textContent=err.message;
        }
      }
      return;
    }
    const hits=ray.intersectObjects([...selectable,agents],true);
    if(hits.length){
      let g=hits[0].object;
      while(g&&!g.userData.kind)g=g.parent;
      if(g?.userData.kind){
        const root=editableRoot(hits[0].object);
        if(root)selectVisualObject(root.userData.editorId);
        const kind=g.userData.kind;
        if(kind==="chicken"||kind==="rabbit"){
          onSelect("farm",(kind==="chicken"?"Chicken":"Rabbit")+" #"+g.userData.id);
          focusAnimal(g);
        }else {
          let nativeHydraulicId=g.userData.nativeHydraulicId;
          if(kind==="water"&&nativeHydraulicId===undefined){
            const candidates=nativeWaterPlan.filter(p=>p.label===g.userData.label);
            if(candidates.length===1)nativeHydraulicId=candidates[0].id;
          }
          onSelect(kind,g.userData.label,{nativeHydraulicId});
        }
      }
    }
  });
  const cancelPointer=e=>{
    if(!pointerMap.has(e.pointerId))return;
    const wasMulti=pointerMap.size>1;
    pointerMap.delete(e.pointerId);pinchDistance=null;pinchCenter=null;gestureMoved=true;
    // Rebase a surviving pinch pair after cancellation of a third contact.
    if(pointerMap.size>=2){
      const pair=[...pointerMap.values()];
      pinchDistance=Math.max(2,Math.hypot(pair[0].x-pair[1].x,pair[0].y-pair[1].y));
      pinchCenter={x:(pair[0].x+pair[1].x)/2,y:(pair[0].y+pair[1].y)/2};
    }
    if(wasMulti&&pointerMap.size===1)for(const remaining of pointerMap.values())remaining.suppressSingle=true;
    if(dragging?.pointerId===e.pointerId)cancelDrag();
  };
  canvas.addEventListener("pointercancel",cancelPointer);
  canvas.addEventListener("lostpointercapture",cancelPointer);
  // A backgrounded tab or lost window focus must never leave a live drag.
  function abortPointerGesture(){
    cancelDrag();
    const ids=[...pointerMap.keys()];
    pointerMap.clear();
    pinchDistance=null;pinchCenter=null;gestureMoved=true;
    for(const id of ids){
      if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    }
  }
  window.addEventListener("blur",abortPointerGesture);
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden)abortPointerGesture();
  });
  canvas.addEventListener("contextmenu",e=>e.preventDefault());
  canvas.addEventListener("wheel",e=>{
    e.preventDefault();
    // Zoom remains available during a drag. Rebase the grab offset as the
    // camera eases, so zoom alone does not relocate the selected object.
    if(dragging)dragging.rebaseCamera=true;
    trackedAnimalId=null;
    // Wheel deltas can be pixels, lines or pages depending on the device.
    // Normalize before zooming and bound individual events to avoid jumps.
    const pixels=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1);
    if(!Number.isFinite(pixels))return;
    const delta=Math.exp(THREE.MathUtils.clamp(pixels*.0011,-.25,.25));
    const d=toEye.clone().sub(toLook);
    d.multiplyScalar(delta).clampLength(view==="farm"?2.8:8,140);
    toEye.copy(toLook).add(d);cameraFloor(toEye);
  },{passive:false});

  [homestead,power,panels,water,tank,barn,animalArea,trough,garden].forEach(select);
  // Placement editor: users may move the VISUAL garden and add/change props.
  // Authoritative equipment, native pens and animal biology are deliberately locked.
  // Spatial picking and placement follow original Water source/ui.js: stable part
  // IDs, raycast selection, ground snapping and edit/undo, not arrow-only routing.
  // These are layout transforms; original Solar/Water/Farm engines stay authoritative.
  const editableObjects=new Map([["garden",{root:garden,type:"garden",locked:true,site:false}]]);
  garden.userData.editorId="garden";
  const siteRoots=new Map([
    ["site-house",homestead],["site-solar-array",panels],
    ["site-solar-battery",power],["site-water-treatment",water],
    ["site-water-storage",tank],["site-farm-barn",barn],
    ["site-livestock-waterer",trough]
  ]);
  const initialSites=new Map();
  for(const [id,root] of siteRoots){
    root.userData.editorId=id;
    editableObjects.set(id,{root,type:"native-site",locked:true,site:true});
    initialSites.set(id,{x:root.position.x,z:root.position.z,angle:root.rotation.y});
  }
  let editorEnabled=true,selectedEditId="garden",serial=0,dragging=null,
      pendingPlaceType=null;
  const undoHistory=[],redoHistory=[];
  // Keep conceptual utility endpoints attached to moved equipment, including rotation.
  const routedEndpoints=[[pvCable,panels,power],[pumpCable,power,water],[homeCable,power,homestead],[farmCable,power,barn],[intakeLine,null,water],[filterLine,water,water],[fillLine,water,tank],[supplyLine,tank,trough]].map(([curve,start,end])=>{
    const original=routeMeshes.get(curve).points;
    const anchor=(root,p)=>root?root.worldToLocal(p.clone()):p.clone();
    return {curve,start,end,a:anchor(start,original[0]),b:anchor(end,original.at(-1)),samples:curve.getPoints(Math.max(48,Math.ceil(curve.getLength()*2))),signature:null};
  });
  function refreshUtilityRoutes(){
    for(const entry of routedEndpoints){
      const {curve,start,end,a,b}=entry;
      const signature=[start,end].map(root=>root?[root.position.x,root.position.y,root.position.z,root.rotation.y].join(","):"fixed").join("|");
      if(entry.signature===signature)continue;
      entry.signature=signature;
      const route=routeMeshes.get(curve),original=route.points;
      const first=start?start.localToWorld(a.clone()):a.clone(),last=end?end.localToWorld(b.clone()):b.clone();
      // Retain the original curve until equipment actually moves. Sample the
      // full clearance profile, not just sparse control points, on relocation.
      const unchanged=first.distanceToSquared(original[0])<1e-12&&last.distanceToSquared(original.at(-1))<1e-12;
      curve.points=unchanged?original.map(p=>p.clone()):relocateRouteSamples(entry.samples,first,last,terrainY).map(p=>new THREE.Vector3(p.x,p.y,p.z));
      curve.updateArcLengths();
      route.mesh.geometry.dispose();route.mesh.geometry=new THREE.TubeGeometry(curve,Math.max(48,curve.points.length*2),route.r,7,false);
      for(const flow of flows)if(flow.curve===curve){flow.sheath.geometry.dispose();flow.sheath.geometry=new THREE.TubeGeometry(curve,Math.max(56,curve.points.length*2),["pv","pumpPower","buildingPower"].includes(flow.kind)?.119:.177,8,false);}
    }
  }
  function utilityRouteAudit(){
    refreshUtilityRoutes();
    return routedEndpoints.map(({curve,start,end,a,b,samples})=>{
      const first=start?start.localToWorld(a.clone()):a.clone(),last=end?end.localToWorld(b.clone()):b.clone();
      const points=curve.getPoints(Math.max(48,samples.length-1));
      const original=routeMeshes.get(curve).points;
      const moved=first.distanceToSquared(original[0])>=1e-12||last.distanceToSquared(original.at(-1))>=1e-12;
      let minClearanceM=Infinity,maxClearanceErrorM=0;
      for(let i=1;i<points.length-1;i++){
        const p=points[i],q=samples[i];
        const clearance=p.y-terrainY(p.x,p.z);
        minClearanceM=Math.min(minClearanceM,clearance);
        if(q)maxClearanceErrorM=Math.max(maxClearanceErrorM,Math.abs(clearance-(q.y-terrainY(q.x,q.z))));
      }
      return {startId:start?.userData.editorId??null,endId:end?.userData.editorId??null,moved,
        startErrorM:points[0].distanceTo(first),endErrorM:points.at(-1).distanceTo(last),minClearanceM,maxClearanceErrorM};
    });
  }
  // A visible, non-pickable outline identifies the exact group being edited.
  const selectionOutline=new THREE.Box3Helper(new THREE.Box3(),0x63d9ff);
  selectionOutline.material.depthTest=false;selectionOutline.material.transparent=true;
  selectionOutline.material.opacity=.9;selectionOutline.renderOrder=1000;
  selectionOutline.visible=false;scene.add(selectionOutline);
  let outlineSignature="",outlineRoot=null;
  function updateSelectionOutline(){
    const root=editableObjects.get(selectedEditId)?.root;
    selectionOutline.visible=Boolean(root);
    if(!selectionOutline.visible)return;
    const signature=[root.position.x,root.position.y,root.position.z,root.rotation.y,root.children.length].join("|");
    if(root!==outlineRoot||signature!==outlineSignature){
      root.updateWorldMatrix(true,true);
      selectionOutline.box.setFromObject(root);
      outlineRoot=root;outlineSignature=signature;
    }
    selectionOutline.material.color.setHex(dragging?.blocked?0xff846b:dragging?.moved?0x72ef9d:0x63d9ff);
  }
  const PROP_TYPES=Object.freeze(["planter","compost","fruit-tree","barrel"]);
  function removeSelectable(group){
    group.traverse(o=>{if(o.isMesh){
      const ix=selectable.indexOf(o);if(ix>=0)selectable.splice(ix,1);
    }});
  }
  function visualLayout(){
    return {garden:{x:garden.position.x,z:garden.position.z,angle:garden.rotation.y},
      sites:Object.fromEntries([...siteRoots.keys()].map(id=>{
        const root=editableObjects.get(id).root;
        return [id,{x:root.position.x,z:root.position.z,angle:root.rotation.y}];
      })),
      props:[...editableObjects].filter(([id,entry])=>id!=="garden"&&!entry.site)
        .map(([id,entry])=>({id,type:entry.type,x:entry.root.position.x,
          z:entry.root.position.z,angle:entry.root.rotation.y}))};
  }
  function registerUndo(layout=visualLayout()){
    redoHistory.length=0;undoHistory.push(layout);if(undoHistory.length>35)undoHistory.shift()
  }
  function buildVisualProp(group,type){
    if(!PROP_TYPES.includes(type))throw new RangeError("Unknown visual prop");
    removeSelectable(group);
    for(const old of [...group.children]){group.remove(old);old.traverse(child=>{
      if(child.geometry)child.geometry.dispose();
    })}
    if(type==="planter"){
      group.add(box(1.8,.48,1.1,m.wood,0,.27,0));
      group.add(box(1.58,.08,.94,m.earth,0,.55,0));
      for(const x of [-.55,0,.55])for(const z of [-.25,.25])
        group.add(ell(.22,.24,.22,m.foliage2,x,.78,z));
    }else if(type==="compost"){
      group.add(box(1.55,1.05,1.25,m.wood,0,.54,0));
      for(const x of [-.55,0,.55])
        group.add(box(.14,.87,.08,m.darkWood,x,.52,.65));
      const cover=box(1.67,.13,1.36,m.roof,0,1.10,0);
      cover.rotation.z=-.09;group.add(cover);
    }else if(type==="fruit-tree"){
      group.add(cyl(.20,.27,2.8,m.bark,0,1.40,0,8));
      group.add(ell(1.12,1.16,1.06,m.foliage,0,3.17,0));
      for(const [x,z] of [[-.63,-.27],[.55,.45],[.30,-.65]])
        group.add(ell(.16,.16,.16,m.comb,x,3.0,z));
    }else{
      group.add(cyl(.67,.70,1.45,m.steel,0,.73,0,18));
      group.add(cyl(.72,.72,.11,m.metal,0,1.46,0,18));
      group.add(cyl(.08,.08,.34,m.pipe,.52,.44,0,8));
    }
    select(group);
  }
  function freshVisualProp(type,id,x,z,angle=0){
    if(!PROP_TYPES.includes(type))throw new RangeError("Unsupported object type");
    const root=new THREE.Group();
    root.position.copy(at(x,z));root.rotation.y=angle;
    root.userData={kind:"farm",label:"Visual prop "+id,editorId:id,visualOnly:true};
    buildVisualProp(root,type);scene.add(root);
    groundEditableRoot(root,x,z);
    editableObjects.set(id,{root,type,locked:false});
    return root;
  }
  function applyVisualLayout(layout){
    garden.rotation.y=layout.garden.angle;
    groundEditableRoot(garden,layout.garden.x,layout.garden.z);
    for(const [id,root] of siteRoots){
      const point=layout.sites?.[id]||initialSites.get(id);
      root.rotation.y=point.angle;groundEditableRoot(root,point.x,point.z);
    }
    for(const [id,entry] of [...editableObjects]){
      if(id==="garden"||entry.site)continue;
      removeSelectable(entry.root);scene.remove(entry.root);
      entry.root.traverse(o=>{if(o.geometry)o.geometry.dispose()});
      editableObjects.delete(id);
    }
    for(const prop of layout.props){
      freshVisualProp(prop.type,prop.id,prop.x,prop.z,prop.angle);
      const match=/^prop-(\d+)$/.exec(prop.id);
      if(match)serial=Math.max(serial,Number(match[1]));
    }
    outlineSignature="";
    if(!editableObjects.has(selectedEditId))selectedEditId="garden";
  }
  function insidePlacement(root,id){
    root.updateMatrixWorld(true);
    const bounds3=new THREE.Box3().setFromObject(root);
    const b={x0:bounds3.min.x,x1:bounds3.max.x,
      z0:bounds3.min.z,z1:bounds3.max.z};
    if(id==="garden"){
      if(root.position.x<35||root.position.x>46||
          root.position.z<13||root.position.z>23)return false;
      if(fenceToGardenClearance(FARM_PERIMETER,b)<=1)return false;
      if(nativeCoopProof.portal &&
        (aabbOverlap(b,nativeCoopProof.portal.coop)||
         aabbOverlap(b,nativeCoopProof.portal.run)))return false;
    }else if(!footprintInsideSite(b))return false;
    // Reserve the native animal enclosure even when its meshes are not editable.
    // Horizontal footprints prevent elevated foundations from bypassing collisions.
    if(id!=="garden"&&id!=="site-livestock-waterer"&&id!=="site-farm-barn"){
      const portal=nativeCoopProof.portal;
      if(portal&&(aabbOverlap(b,portal.coop)||aabbOverlap(b,portal.run)))return false;
    }
    for(const [otherId,other] of editableObjects){
      if(otherId===id)continue;
      other.root.updateWorldMatrix(true,true);
      const bounds=new THREE.Box3().setFromObject(other.root);
      if(aabbOverlap(b,{x0:bounds.min.x,x1:bounds.max.x,z0:bounds.min.z,z1:bounds.max.z}))return false;
    }
    return true;
  }
  function moveVisualObject(id,x,z,record=true){
    const obj=editableObjects.get(id);
    if(!obj||!Number.isFinite(x)||!Number.isFinite(z))
      throw new RangeError("Select an editable object and finite coordinates");
    if(!placementCenterInsideSite(x,z))return false;
    const old=obj.root.position.clone(),before=record?visualLayout():null;
    groundEditableRoot(obj.root,x,z);
    if(!insidePlacement(obj.root,id)){
      groundEditableRoot(obj.root,old.x,old.z);
      obj.root.updateMatrixWorld(true);
      return false;
    }
    if(record&&changedPlacement(old,obj.root.position))registerUndo(before);
    return true;
  }
  function selectVisualObject(id){
    if(!editableObjects.has(id))throw new RangeError("Unknown editable object");
    selectedEditId=id;const obj=editableObjects.get(id);
    return {id,type:obj.type,label:obj.root.userData.label,
      locked:obj.locked,site:Boolean(obj.site),
      x:obj.root.position.x,z:obj.root.position.z,angle:obj.root.rotation.y};
  }
  function placeVisualObjectAt(type,x,z){
    if(!PROP_TYPES.includes(type)||!Number.isFinite(x)||!Number.isFinite(z))
      throw new RangeError("Choose a real visual part and finite terrain position");
    if(!placementCenterInsideSite(x,z))throw new RangeError("Placement outside editable terrain");
    const before=visualLayout(),id="prop-"+(++serial);
    const root=freshVisualProp(type,id,x,z);
    if(!insidePlacement(root,id)){
      canvas.style.cursor="not-allowed";
      removeSelectable(root);scene.remove(root);editableObjects.delete(id);
      root.traverse(o=>{if(o.geometry)o.geometry.dispose()});
      throw new RangeError("Placement overlaps equipment, fence or another part");
    }
    registerUndo(before);
    return selectVisualObject(id);
  }
  function cancelPlacement(){
    const active=Boolean(pendingPlaceType||dragging||pointerMap.size);
    cancelDrag();pendingPlaceType=null;canvas.style.cursor="";
    if(active){gestureMoved=true;dragFeedback("Placement cancelled");}
    return active;
  }
  function beginPlaceVisualObject(type){
    if(!PROP_TYPES.includes(type))throw new RangeError("Unknown part type");
    cancelPlacement();pendingPlaceType=type;canvas.style.cursor="crosshair";return type;
  }
  // The original Water editor exits placement mode on Escape.
  document.addEventListener("keydown",e=>{
    if(e.defaultPrevented||e.target?.closest?.("input,textarea,select,button,[contenteditable]"))return;
    if(e.key==="Escape"){if(cancelPlacement())e.preventDefault();return;}
    if(e.altKey)return;
    if(!canvas.matches(":focus"))return;
    if(e.ctrlKey||e.metaKey){
      const key=e.key.toLowerCase();
      if(key!=="z"&&key!=="y")return;
      e.preventDefault();
      if(dragging||pendingPlaceType)return;
      const redo=key==="y"||e.shiftKey;
      if(redo?redoVisualEdit():undoVisualEdit()){
        const item=selectVisualObject(selectedEditId),obj=editableObjects.get(item.id);
        onSelect(obj.root.userData.kind||"farm",item.label,{silentInspector:true});
        dragFeedback(redo?"Layout change restored":"Layout change undone");
      }
      return;
    }
    const step=e.shiftKey?1:.25;
    const delta={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[e.key];
    const turn=e.key.toLowerCase()==="q"?-1:e.key.toLowerCase()==="e"?1:0;
    if(!delta&&!turn)return;
    e.preventDefault();
    if(dragging||pendingPlaceType)return;
    try{const item=delta?shiftVisualObject(...delta):rotateVisualObject(turn*Math.PI/(e.shiftKey?2:12));const obj=editableObjects.get(item.id);
      onSelect(obj.root.userData.kind||"farm",item.label,{silentInspector:true});
      dragFeedback(delta?"Moved "+item.label+" · "+item.x.toFixed(2)+", "+item.z.toFixed(2)+" m":"Rotated "+item.label+" · "+Math.round(item.angle*180/Math.PI)+"°");
    }catch(error){dragFeedback(error.message);}
  });
  function addVisualObject(type){
    cancelPlacement();
    if(!PROP_TYPES.includes(type))throw new RangeError("Invalid object replacement type");
    const before=visualLayout(),id="prop-"+(++serial);
    const root=freshVisualProp(type,id,7,25);
    // Search a bounded grid rather than failing at the first occupied slot.
    for(let z=25;z>=-33;z-=3.5){
      for(let x=7;x<=54;x+=3.5){
        groundEditableRoot(root,x,z);
        if(insidePlacement(root,id)){
          registerUndo(before);return selectVisualObject(id);
        }
      }
    }
    removeSelectable(root);scene.remove(root);editableObjects.delete(id);
    root.traverse(o=>{if(o.geometry)o.geometry.dispose()});
    throw new RangeError("No free space found; choose a location manually");
  }
  function swapVisualObject(type){
    cancelPlacement();
    if(!PROP_TYPES.includes(type))throw new RangeError("Invalid replacement");
    const obj=editableObjects.get(selectedEditId);
    if(!obj||obj.locked)throw new RangeError("Native equipment cannot be replaced by a decorative prop");
    const before=visualLayout();
    const prev=obj.type;
    if(prev===type)return selectVisualObject(selectedEditId);
    buildVisualProp(obj.root,type);obj.type=type;outlineSignature="";
    groundEditableRoot(obj.root,obj.root.position.x,obj.root.position.z);
    if(!insidePlacement(obj.root,selectedEditId)){
      buildVisualProp(obj.root,prev);obj.type=prev;
      groundEditableRoot(obj.root,obj.root.position.x,obj.root.position.z);
      outlineSignature="";
      throw new RangeError("Replacement would collide with another object");
    }
    registerUndo(before);
    return selectVisualObject(selectedEditId);
  }
  function rotateVisualObject(delta){
    cancelPlacement();
    if(!Number.isFinite(delta))throw new RangeError("Invalid rotation");
    const obj=editableObjects.get(selectedEditId);
    if(!obj)throw new RangeError("No object selected");
    if(Math.abs(delta)<1e-7)return selectVisualObject(selectedEditId);
    const before=visualLayout(),prior=obj.root.rotation.y;
    // Layout rotation is an edit, not a physical swept motion.
    obj.root.rotation.y=Math.atan2(Math.sin(prior+delta%(2*Math.PI)),Math.cos(prior+delta%(2*Math.PI)));
    groundEditableRoot(obj.root,obj.root.position.x,obj.root.position.z);
    if(!insidePlacement(obj.root,selectedEditId)){
      obj.root.rotation.y=prior;
      groundEditableRoot(obj.root,obj.root.position.x,obj.root.position.z);
      throw new RangeError("Choose a heading with a clear final footprint");
    }
    if(Math.abs(delta%(2*Math.PI))>=1e-7)registerUndo(before);
    return selectVisualObject(selectedEditId);
  }
  function shiftVisualObject(dx,dz){
    const obj=editableObjects.get(selectedEditId);
    if(!obj)throw new RangeError("No object selected");
    return moveSelectedTo(obj.root.position.x+dx,obj.root.position.z+dz);
  }
  function moveSelectedTo(x,z){
    cancelPlacement();
    const obj=editableObjects.get(selectedEditId);
    if(!obj||!Number.isFinite(x)||!Number.isFinite(z))throw new RangeError("Invalid placement coordinates");
    if(!placementCenterInsideSite(x,z))throw new RangeError("Placement outside editable terrain");
    const before=visualLayout(),old=obj.root.position.clone();
    if(!changedPlacement(old,{x,z}))return selectVisualObject(selectedEditId);
    if(!moveVisualObject(selectedEditId,x,z,false))
      throw new RangeError("Choose a clear destination on the terrain");
    registerUndo(before);
    return selectVisualObject(selectedEditId);
  }
  function removeVisualObject(){
    cancelPlacement();
    const obj=editableObjects.get(selectedEditId);
    if(!obj||obj.locked)throw new RangeError("Cannot remove original engine equipment");
    registerUndo();removeSelectable(obj.root);scene.remove(obj.root);
    obj.root.traverse(o=>{if(o.geometry)o.geometry.dispose()});
    editableObjects.delete(selectedEditId);
    selectedEditId="garden";
    return selectVisualObject("garden");
  }
  function undoVisualEdit(){
    cancelPlacement();
    const prior=undoHistory.pop();if(!prior)return false;
    redoHistory.push(visualLayout());
    applyVisualLayout(prior.snapshot||prior);return true;
  }
  function redoVisualEdit(){
    cancelPlacement();
    const next=redoHistory.pop();if(!next)return false;
    undoHistory.push(visualLayout());if(undoHistory.length>35)undoHistory.shift();
    applyVisualLayout(next);return true;
  }
  function restoreSavedLayout(value){
    if(dragging||pendingPlaceType)throw new Error("Finish current placement before loading");
    const next=validateLayout(value,[...siteRoots.keys()],PROP_TYPES);
    const before=visualLayout(),priorSelection=selectedEditId,priorSerial=serial;
    if(JSON.stringify(next)===JSON.stringify(before))return selectVisualObject(selectedEditId);
    try{
      applyVisualLayout(next);
      for(const [id,entry] of editableObjects){
        const previous=id==="garden"?before.garden:before.sites[id]||before.props.find(p=>p.id===id);
        const current=entry.root;
        if(previous&&previous.x===current.position.x&&previous.z===current.position.z&&previous.angle===current.rotation.y&&(!previous.type||previous.type===entry.type))continue;
        if(!insidePlacement(current,id))throw new RangeError("Saved layout collides or exceeds terrain: "+id);
      }
      serial=Math.max(serial,...next.props.map(p=>Number(p.id.slice(5))),0);
    }catch(error){
      applyVisualLayout(before);selectedEditId=priorSelection;serial=priorSerial;outlineSignature="";
      throw error;
    }
    registerUndo(before);outlineSignature="";
    return selectVisualObject(selectedEditId);
  }
  function resetVisualLayout(){
    cancelPlacement();undoHistory.length=0;redoHistory.length=0;
    applyVisualLayout({garden:{x:GARDEN_PLAN.x,z:GARDEN_PLAN.z,angle:0},
      sites:Object.fromEntries(initialSites),props:[]});
    serial=0;selectedEditId="garden";
  }
  function editableRoot(o){
    let item=o;while(item && !item.userData.editorId)item=item.parent;
    return item?.userData.editorId?item:null;
  }
  // Inventory/API expose visual scope honestly; physical equipment remains locked.
  function screenPoint(world){
    const rect=canvas.getBoundingClientRect(),v=world.clone().project(camera);
    return {x:rect.left+(v.x+1)*rect.width/2,
      y:rect.top+(1-v.y)*rect.height/2,
      visible:Math.abs(v.x)<=1&&Math.abs(v.y)<=1&&v.z>=-1&&v.z<=1};
  }
  const visualEditor=Object.freeze({
    setEditMode(on){
      editorEnabled=Boolean(on);
      if(!editorEnabled&&dragging){cancelDrag();gestureMoved=true;}
      return editorEnabled;
    },
    list:()=>[...editableObjects].map(([id,e])=>({id,label:e.root.userData.label,
      type:e.type,locked:e.locked,site:Boolean(e.site),
      x:e.root.position.x,z:e.root.position.z,angle:e.root.rotation.y})),
    selected:()=>selectVisualObject(selectedEditId),
    select:selectVisualObject,add:addVisualObject,beginPlace:beginPlaceVisualObject,cancelPlace:cancelPlacement,
    duplicate(){
      cancelPlacement();
      const source=editableObjects.get(selectedEditId);
      if(!source||source.locked)throw new RangeError("Only placed props can be duplicated");
      const before=visualLayout(),id="prop-"+(++serial),p=source.root.position;
      const root=freshVisualProp(source.type,id,p.x,p.z,source.root.rotation.y);
      for(let radius=1;radius<=12;radius++){
        for(let i=0;i<16;i++){
          const angle=i*Math.PI/8,x=Math.round((p.x+radius*Math.cos(angle))*4)/4,z=Math.round((p.z+radius*Math.sin(angle))*4)/4;
          if(!placementCenterInsideSite(x,z))continue;
          groundEditableRoot(root,x,z);
          if(insidePlacement(root,id)){registerUndo(before);return selectVisualObject(id);}
        }
      }
      removeSelectable(root);scene.remove(root);editableObjects.delete(id);
      root.traverse(o=>{if(o.geometry)o.geometry.dispose()});
      throw new RangeError("No free space near the selected prop");
    },
    swap:swapVisualObject,move:shiftVisualObject,rotate:rotateVisualObject,
    remove:removeVisualObject,undo:undoVisualEdit,redo:redoVisualEdit,reset:resetVisualLayout,
    moveTo:moveSelectedTo,
    layout:visualLayout,restoreLayout:restoreSavedLayout,
    focus(){
      const root=editableObjects.get(selectedEditId)?.root;
      if(!root)throw new RangeError('No object selected');
      const bounds=new THREE.Box3().setFromObject(root);
      const center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
      const radius=Math.max(1,size.length()/2);
      const direction=toEye.clone().sub(toLook).normalize();
      const halfFov=THREE.MathUtils.degToRad(camera.fov/2);
      const limiting=Math.min(halfFov,Math.atan(Math.tan(halfFov)*camera.aspect));
      const distance=Math.max(8,radius/Math.sin(limiting)*1.25);
      trackedAnimalId=null;toLook.copy(center);toEye.copy(center).addScaledVector(direction,distance);cameraFloor(toEye);
      return selectVisualObject(selectedEditId);
    },
    project:id=>{
      const entry=editableObjects.get(id);
      if(!entry)throw new RangeError("Unknown site object");
      return screenPoint(new THREE.Box3().setFromObject(entry.root).getCenter(new THREE.Vector3()));
    },
    projectGround:(x,z)=>{
      if(!Number.isFinite(x)||!Number.isFinite(z))throw new RangeError("Invalid ground coordinates");
      return screenPoint(at(x,z));
    },
    status:()=>({enabled:editorEnabled,selectedId:selectedEditId,
      pendingPlaceType,undoCount:undoHistory.length,redoCount:redoHistory.length,
      selectionOutlineVisible:selectionOutline.visible,
      props:[...editableObjects.values()].filter(e=>!e.site&&e.type!=="garden").length})
  });
  const observer=new ResizeObserver(()=>{
    const rect=canvas.getBoundingClientRect();
    const width=Math.max(1,rect.width),height=Math.max(1,rect.height);
    renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();
  });observer.observe(canvas);
  let data=null,disposed=false,playing=false,visualTime=0,lastModelHour=-1,visualTankFraction=0;
  function update(snapshot){
    // Physics/biology are read-only inputs. No animation can write into a model ledger.
    if(snapshot.clock.hours!==lastModelHour){
      if(lastModelHour>=0){visualTime+=.8;for(const f of flows)f.phase=(f.phase+.045)%1}
      lastModelHour=snapshot.clock.hours;
    }
    data=snapshot;syncNativeWaterDevices(snapshot.nativeWaterParts);syncAnimals(snapshot.farm);
    syncNativeEnclosures(snapshot.farm,snapshot.farmWorldOriginM);
    // Native farm-world motion is an explicit, read-only optional integration.
    // Never infer native agent positions from biological aggregates or invent them.
    // An actual WV.agents Map and calibrated origin must be supplied together.
    if(snapshot.farmWorld != null){
      const origin=snapshot.farmWorldOriginM;
      if(!origin || !["x","y","z"].every(k=>Number.isFinite(origin[k])))
        throw new TypeError("Native farm world requires finite farmWorldOriginM");
      const poses=nativeFarmWorldPoses(snapshot.farmWorld,origin);
      const next=new Map();
      for(const pose of poses){
        if(next.has(pose.id))throw new Error("Duplicate native farm agent ID: "+pose.id);
        next.set(pose.id,pose);
      }
      for(const rig of agents.children){
        const current=next.get(String(rig.userData.modelId));
        const prior=nativeAnimalPoses?.get(String(rig.userData.modelId));
        rig.userData.nativePoseChanged=Boolean(current&&(!prior||
          current.position.x!==prior.position.x||current.position.y!==prior.position.y||
          current.position.z!==prior.position.z));
      }
      nativeAnimalPoses=next;
    }else nativeAnimalPoses=null;
    const last=snapshot.last,c=snapshot.config;
    const ratio=c.waterStorageCapacityL>0?THREE.MathUtils.clamp(snapshot.waterStoredL/c.waterStorageCapacityL,0,1):0;
    visualTankFraction=ratio;
    const height=ratio*4.85;
    tankFill.visible=ratio>1e-8;tankRim.visible=tankFill.visible;
    tankFill.scale.y=Math.max(.001,height);
    tankFill.position.y=.40+height*.5;
    tankRim.position.y=.40+height;
    const tankMoving=(last?.water?.treatedL||0)>0 && ratio>1e-8;
    tankRipples.forEach(r=>{r.visible=tankMoving;r.position.y=.407+height});
    troughWater.visible=(last?.water?.consumedL||0)>1e-8; // Hourly modeled allocation, not a livestock behavior claim.
    const br=c.batteryCapacityWh>0?THREE.MathUtils.clamp(snapshot.batteryWh/c.batteryCapacityWh,0,1):0;
    chargeRail.scale.x=Math.max(.015,br);chargeRail.visible=br>1e-8;
    inverterLed.intensity=last?.energy?.servedBaseWh>0?.85:0;
    pumpLight.intensity=last?.energy?.servedPumpWh>0?1.0:0;
    setVisualClock(snapshot.clock.date,snapshot.clock.hourOfDay);
  }
  function setVisualClock(date,hour){
    if(!data)return;
    const snapshot=data,last=snapshot.last,c=snapshot.config;
    // Approximate local NOAA solar position, keyed to the actual scenario
    // calendar date and PA latitude/longitude. Separate from Solar dispatch.
    const sun=seasonalSun(date,hour);
    const sunLevel=sun.sunLevel,isDay=sun.daylight;
    const azimuth=sun.azimuthDeg*Math.PI/180;
    const elevation=sun.elevationDeg*Math.PI/180;
    const sunDistance=85;
    // The light vector must actually encode the computed solar altitude
    // and azimuth; an old 20m offset skewed winter shadows toward overhead.
    const horizontalSunDistance=sunDistance*Math.cos(elevation);
    direct.position.set(
      Math.sin(azimuth)*horizontalSunDistance,
      sunDistance*Math.sin(elevation),
      Math.cos(azimuth)*horizontalSunDistance
    );
    direct.target.position.set(0,0,0);
    direct.target.updateMatrixWorld();
    // Synthetic cloud factor is a scenario assumption, not observed weather.
    const syntheticClarity=THREE.MathUtils.clamp(c.cloudTransmittance,0,1);
    const twilight=1-sun.twilightLevel;
    // The site-level servedBaseWh is an aggregate, not a lamp circuit meter.
    // These lights are strictly illustrative: no consumption is subtracted.
    // Without supplied base energy the fixtures cannot imply powered lighting.
    const baseSupplyWh=Number(last?.energy?.servedBaseWh)||0;
    const darkness=1-sun.twilightLevel;
    const lampLevel=baseSupplyWh>0?darkness:0;
    for(const lamp of porchFixtures)lamp.intensity=lampLevel*1.55;
    fixtureGlass.emissiveIntensity=lampLevel*1.8;
    litWindowMaterial.emissiveIntensity=lampLevel*.75;
    // Low-level blue-grey sky bounce keeps the open-front coop readable at
    // night without pretending the sun or PV generation is active.
    skyLight.intensity=.36+sun.twilightLevel*.28+sunLevel*(1.05+.35*syntheticClarity);
    direct.intensity=isDay?(.06+2.8*sunLevel*syntheticClarity):0;
    direct.color.setHSL(.105-.045*sunLevel,.40+.08*twilight,.70+.19*sunLevel);
    skyLight.color.setHSL(.58,.24,.64+.24*sunLevel);
    scene.background.setHSL(.57+.025*twilight,.28+.16*sunLevel,
      .105+sun.twilightLevel*.24+sunLevel*.39);
    scene.fog.color.copy(scene.background);
    visualSunState={...sun,syntheticClarity,
      decorativeLighting:{lampCount:porchFixtures.length,intensity:porchFixtures[0].intensity,
        windowEmissive:litWindowMaterial.emissiveIntensity,baseSupplyWh,
        modeledLampLoad:false},
      // Expose actual Three.js light direction for independent visual QA.
      renderedElevationDeg:Math.asin(direct.position.y/direct.position.length())*180/Math.PI,
      renderedAzimuthDeg:(Math.atan2(direct.position.x,direct.position.z)*180/Math.PI+360)%360,
      directIntensity:direct.intensity};
  }
  let nativeAnimalPoses=null,nativeGeneration=null;
  let visualSunState=null;
  let previous=performance.now();
  function animate(now){
    if(disposed)return;
    requestAnimationFrame(animate);
    const gap=now-previous;
    const dt=frameDeltaSeconds(gap,document.hidden);previous=now;
    observeFrameGap(now,gap);
    // Advance the ORIGINAL visual-only Farm controller at its fixed 1/60 s step.
    // World agent IDs and physics positions are never fabricated by this renderer.
    if(data?.farmWorld&&farmVisual){
      const generation=farmVisual.stats().generation;
      if(nativeGeneration!==generation){
        nativeGeneration=generation;nativeAnimalPoses=null;
        for(const rig of agents.children){
          rig.userData.nativePoseInitialized=false;
          rig.userData.nativePoseChanged=false;
          rig.userData.travelM=0;
        }
      }
      farmVisual.frame(dt,playing,data.clock.hourOfDay);
      const sample=nativeFarmWorldPoses(data.farmWorld,data.farmWorldOriginM);
      const next=new Map();
      for(const pose of sample){
        if(next.has(pose.id))throw new Error("Duplicate Farm native pose "+pose.id);
        next.set(pose.id,pose);
      }
      for(const rig of agents.children){
        const id=String(rig.userData.modelId),current=next.get(id),prior=nativeAnimalPoses?.get(id);
        rig.userData.nativePoseChanged=Boolean(current&&(!prior||
          current.position.x!==prior.position.x||current.position.y!==prior.position.y||
          current.position.z!==prior.position.z));
      }
      nativeAnimalPoses=next;
    }
    if(playing)visualTime+=dt;
    // A clicked animal can be followed at eye level; drag/pinch/wheel releases
    // follow mode. No biological state or agent motion is driven by this camera.
    if(trackedAnimalId){
      const animalRig=animalById.get(trackedAnimalId);
      if(!animalRig)trackedAnimalId=null;
      else {
        const p=animalRig.position;
        toLook.set(p.x,p.y+Math.max(.24,animalRig.scale.x*.75),p.z);
        toEye.set(p.x+2.2,p.y+1.8,p.z+3.0);
        cameraFloor(toEye);
      }
    }
    // Exponential real-time camera easing is refresh-rate independent.
    const cameraBlend=smoothAlpha(6,dt);
    eye.lerp(toEye,cameraBlend);focus.lerp(toLook,cameraBlend);
    cameraFloor(eye);
    camera.position.copy(eye);camera.lookAt(focus);
    if(dragging?.rebaseCamera){
      const pointer=pointerMap.get(dragging.pointerId),root=editableObjects.get(dragging.id)?.root;
      if(pointer&&root){
        camera.updateMatrixWorld(true);
        const rect=canvas.getBoundingClientRect();
        ray.setFromCamera(new THREE.Vector2(
          (pointer.x-rect.left)/rect.width*2-1,
          -(pointer.y-rect.top)/rect.height*2+1),camera);
        const ground=ray.intersectObject(terrainMesh,true)[0];
        if(ground){dragging.offsetX=root.position.x-ground.point.x;dragging.offsetZ=root.position.z-ground.point.z;}
      }
      if(eye.distanceToSquared(toEye)<1e-6&&focus.distanceToSquared(toLook)<1e-6)dragging.rebaseCamera=false;
    }
    // Farm Simulator world/agents.js and world/physics.js inspired species-specific
    // movement: chickens step and peck, rabbits hop; at night they settle.
    // No visual dice are shared with the Farm biological RNG.
    // The original water simulator animates its pump rotor only when modeled
    // throughput is positive; here we require delivered pump electricity AND
    // modeled water throughput to avoid a false pumping claim.
    const pumpActive=playing&&(data?.last?.energy?.servedPumpWh??0)>0&&
      (data?.last?.water?.treatedL??0)>0;
    if(pumpActive)pumpFan.rotation.z+=dt*10;
    const modelHour=data?.clock?.hourOfDay??9;
    const awake=data?.clock?.date?seasonalSun(data.clock.date,modelHour).daylight:false;
    for(let i=0;i<agents.children.length;i++){
      const a=agents.children[i],s=a.userData,chicken=s.kind==="chicken";
      const healthSpeed=.35+.65*THREE.MathUtils.clamp(s.health/100,0,1);
      const youngKit=!chicken&&s.stage==="kit"&&s.age<10;
      const youngRest=!chicken&&youngKit;
      const nativeActive=nativeAnimalPoses?.get(String(s.modelId))?.moving;
      const active=Boolean(playing&&nativeAnimalPoses&&nativeActive);
      // The visual agent traverses genuine horizontal distance around the pen,
      // rather than moving a few centimeters around a fixed sine-wave anchor.
      const nativePose=nativeAnimalPoses?.get(String(s.modelId));
      // Native physics supplies the pose; no synthetic circular path remains. No interpolation
      // can write back into WV.agents or the farm biological model.
      if(nativeAnimalPoses){
        if(!nativePose){
          // Fail closed: an unmatched native ID must never be assigned a
          // fabricated route, gait, or position by the renderer.
          s.walking=false;
          s.torso.position.y=0;
          s.torso.rotation.z=0;
          if(chicken)stepChickenFeet(a,s,false);
          continue;
        }
        const dx=nativePose.position.x-a.position.x;
        const dz=nativePose.position.z-a.position.z;
        const distance=Math.hypot(dx,dz);
        // Travel is derived only from successive native physics snapshots.
        // It must not accumulate again on repeated render frames.
        // The first native sample establishes the pose baseline; the distance
        // from a legacy spawn point is a coordinate-frame jump, not walking.
        if(s.nativePoseChanged&&s.nativePoseInitialized)s.travelM+=distance;
        s.nativePoseInitialized=true;
        // Native rabbit height includes the original raised hutch floor of
        // 2.05 ft and any native hop. Preserve it even while playback is paused;
        // subtracting 0.625 m previously dropped rabbits through their decks.
        // Chickens remain terrain-grounded because the coop floor is illustrative.
        const nativeGround=terrainY(nativePose.position.x,nativePose.position.z);
        a.position.set(nativePose.position.x,
          nativeGround+(chicken?0:Math.max(0,nativePose.position.y)),
          nativePose.position.z);
        if(distance>1e-5)a.rotation.y=Math.atan2(dx,dz);
        s.nativePoseChanged=false;
      }
      // No native pose means stationary. Never generate a synthetic path.
      const phase=s.travelM*(chicken?19:11)+s.phase;
      const gait=gaitPose(playing,nativeAnimalPoses?active:awake,
        nativeAnimalPoses?false:youngRest,chicken,phase,i);
      const stepWave=gait.wave;
      // Chicken roots stay exactly on the triangulated ground; the torso bobs
      // over independently animated alternating feet (no helicopter movement).
      if(!nativePose)a.position.y=terrainY(a.position.x,a.position.z);
      // Weight shift follows the same distance-based stance cycle as the feet,
      // not the old high-frequency sinusoidal gait (which made hens vibrate).
      if(chicken){
        const stride=.25*Math.max(.12,a.scale.x/.44);
        const footCycle=chickenFootPhase(s.travelM,0,stride,
          s.footPhaseOffset*stride).phase;
        const loadShift=Math.sin(footCycle*Math.PI*2);
        s.torso.position.y=active?Math.abs(loadShift)*.014:0;
        s.torso.rotation.z=active?loadShift*.025:0;
      }else{
        s.torso.position.y=0;s.torso.rotation.z=0;
      }
      s.walking=active;
      s.head.rotation.x=active?(chicken?.08+Math.max(0,Math.sin(phase*.4+i))*.19:
        .035+Math.sin(phase*.45)*.065):-.04;
      s.head.rotation.y=active?Math.sin(phase*.18+i)*.07:0;
      // The original Farm controller selects its actions (peck, preen, dust,
      // groom, rest, huddle, roost); the 3D rig only illustrates that action.
      // These poses cannot change task choice, position or biological output.
      if(nativePose&&!active&&playing){
        const act=nativePose.action;
        const pulse=Math.sin(visualTime*5+i*1.13);
        if(act==="peck"||act==="eat"||act==="drink"){
          s.head.rotation.x=.44+.16*pulse;
        }else if(act==="preen"||act==="groom"){
          s.head.rotation.x=.18+.12*pulse;
          s.head.rotation.y=.2+.12*Math.sin(visualTime*2.7+i);
        }else if(act==="dust"||act==="flop"){
          s.torso.rotation.z=.13*Math.sin(visualTime*3+i);
          s.head.rotation.x=.17;
        }else if(act==="rest"||act==="huddle"||act==="roost"){
          s.head.rotation.x=-.14;
        }
      }
      if(chicken)stepChickenFeet(a,s,active);
      else for(let k=0;k<s.limbs.length;k++){
        const legPhase=k%2?-stepWave:stepWave;
        s.limbs[k].rotation.x=active?Math.max(0,legPhase)*-.18:0;
      }
      for(let k=0;k<s.wings.length;k++)
        s.wings[k].rotation.z=active?Math.sin(phase*.42+k)*.02*(k?1:-1):0;
      for(let k=0;k<s.ears.length;k++)
        s.ears[k].rotation.z=active?Math.sin(phase*.54+k)*.07:0;
    }
    // Rebuild changed routes before positioning particles, so both use the same path this frame.
    refreshUtilityRoutes();
    const e=data?.last?.energy,w=data?.last?.water;
    for(const f of flows){
      const amount=flowAmount(f.kind,e,w);
      const active=amount>1e-8;
      f.mesh.visible=active;f.sheath.visible=active;
      if(!active)continue;
      // Magnitudes are hourly Wh or L; never mislabel these as instantaneous W or L/min.
      const activity=THREE.MathUtils.clamp(Math.log1p(amount)/Math.log1p(
        f.kind==="pv"||f.kind==="buildingPower"||f.kind==="pumpPower"?2000:200),0,1);
      if(playing)f.phase=(f.phase+dt*(.055+.22*activity))%1;
      for(let i=0;i<f.n;i++){
        f.curve.getPointAt((f.phase+i/f.n)%1,flowDummy.position);
        const size=.65+.55*activity;
        flowDummy.scale.setScalar(size);
        flowDummy.updateMatrix();f.mesh.setMatrixAt(i,flowDummy.matrix);
      }
      f.mesh.instanceMatrix.needsUpdate=true;
    }
    for(let i=0;i<tankRipples.length;i++){
      const ring=tankRipples[i];if(!ring.visible)continue;
      const u=(visualTime*.26+i/tankRipples.length)%1;
      ring.scale.setScalar(.43+u*1.75);
      ring.material.opacity=.23*(1-u);
    }
    if(playing&&m.creek.map)m.creek.map.offset.y=(m.creek.map.offset.y+dt*.012)%1;
    updateSelectionOutline();renderer.render(scene,camera);
  }

  function facadeProbe(parent,front,solidX,solidY){
    const ray=new THREE.Raycaster(),dir=V(0,0,-1);
    parent.updateMatrixWorld(true);
    function count(x,y){
      ray.set(V(parent.position.x+x,parent.position.y+y,
        parent.position.z+front.z+1.5),dir);
      return ray.intersectObjects(front.parts,false).length;
    }
    return {wallSegments:front.parts.length,openingCount:front.openings.length,
      blockedOpenings:front.openings.filter(o=>count(o.x,o.y)>0).map(o=>o.name),
      solidWallHits:count(solidX,solidY)};
  }
  let groundingCache=null;
  function chickenFootReport(){
    let chickens=0,planted=0,swinging=0,maxSlipM=0,maxPenetrationM=0;
    for(const rig of agents.children){
      if(rig.userData.kind!=="chicken")continue;
      chickens++;rig.updateMatrixWorld(true);
      for(const leg of rig.userData.limbs){
        const u=leg.userData;
        if(!u.lastWorld)continue;
        const p=u.foot.getWorldPosition(V(0,0,0));
        const floor=terrainY(p.x,p.z);
        maxPenetrationM=Math.max(maxPenetrationM,Math.max(0,floor-p.y));
        if(u.grounded){
          planted++;
          maxSlipM=Math.max(maxSlipM,
            Math.hypot(p.x-u.anchor.x,p.z-u.anchor.z),Math.abs(p.y-floor));
        }else swinging++;
      }
    }
    return {chickens,planted,swinging,maxPlantedSlipM:maxSlipM,
      maxPenetrationM,unit:"m"};
  }
  function animalLifecycleReport(){
    return {active:animalById.size,added:animalAdded,removed:animalRemoved,
      ownedGeometries:ownedAnimalGeometry.size,
      gpuGeometries:renderer.info.memory.geometries,
      stableIds:[...animalById.keys()]};
  }
  function groundingReport(){
    if(groundingCache)return groundingCache;
    // Raycast the actual triangle mesh, not the analytic terrain source.
    const raycaster=new THREE.Raycaster(),down=V(0,-1,0);
    let maxRayResidualM=0,misses=0;
    for(const x of [-56,-28,0,28,56])for(const z of [-40,-20,0,20,40]){
      raycaster.set(V(x,100,z),down);
      const hit=raycaster.intersectObject(terrainMesh,false)[0];
      if(!hit){misses++;continue}
      maxRayResidualM=Math.max(maxRayResidualM,Math.abs(hit.point.y-terrainY(x,z)));
    }
    groundingCache={unit:terrainSpec.unit,raycastMisses:misses,maxRayResidualM,
      foundationCount:foundations.length,
      minimumEmbedM:Math.min(...foundations.map(f=>f.minimumEmbedM)),
      coverViolations:foundations.filter(f=>f.top+1e-9<f.maxTerrain).length,
      foundationAssets:foundations.map(f=>f.asset)};
    return groundingCache;
  }
  // Real raycasts against the rotated rack meshes: mathematical metadata alone
  // cannot reveal detached posts or a mistakenly mirrored transform.
  function solarMeshClearanceReport(){
    panels.updateMatrixWorld(true);
    const probe=new THREE.Raycaster(),up=V(0,1,0);
    let minActualGapM=Infinity,maxActualGapM=-Infinity,meshSamples=0,postPenetrations=0;
    for(const {leg,rack} of solarSupportMeshes){
      const h=leg.geometry.parameters.height;
      const tip=leg.localToWorld(V(0,h/2,0));
      probe.set(V(tip.x,tip.y-.5,tip.z),up);
      const hit=probe.intersectObject(rack,false)[0];
      if(!hit)continue;
      const gap=hit.point.y-tip.y;
      minActualGapM=Math.min(minActualGapM,gap);
      maxActualGapM=Math.max(maxActualGapM,gap);
      if(gap<0)postPenetrations++;
      meshSamples++;
    }
    return {meshSamples,missingSamples:solarSupportMeshes.length-meshSamples,
      minActualGapM,maxActualGapM,postPenetrations};
  }
  requestAnimationFrame(animate);
  return {
    update,go,setVisualClock,editor:visualEditor,setPlayback(on){
      playing=Boolean(on);
      if(!playing)for(const rig of agents.children){
        const pose=nativeAnimalPoses?.get(String(rig.userData.modelId));
        rig.position.y=terrainY(rig.position.x,rig.position.z)+
          (rig.userData.kind==="chicken"?0:Math.max(0,pose?.position.y??0));
        rig.userData.walking=false;
        if(rig.userData.kind==="chicken"){
          rig.userData.torso.position.y=0;
          stepChickenFeet(rig,rig.userData,false);
        }
      }
    },resize(){const r=canvas.getBoundingClientRect();renderer.setSize(r.width,r.height,false);camera.aspect=r.width/r.height;camera.updateProjectionMatrix()},
    dispose(){disposed=true;observer.disconnect();renderer.dispose();scene.traverse(obj=>{if(obj.geometry)obj.geometry.dispose()})},
    stats(){return {animals:agents.children.length,paths:flows.length,view,meshes:selectable.length,playing,
      utilityRoutes:utilityRouteAudit(),
      solarBatteryPickable:selectable.includes(batteryBox),
      solarBatteryPickTarget:(()=>{
       // Project the actual displayed model for desktop/mobile raycast acceptance.
       scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);
       const rect=canvas.getBoundingClientRect();
       const center=new THREE.Box3().setFromObject(batteryBox).getCenter(new THREE.Vector3());
       const p=center.project(camera);
       return {x:rect.left+(p.x+1)*rect.width/2,y:rect.top+(1-p.y)*rect.height/2,
        inView:p.z>=-1&&p.z<=1&&Math.abs(p.x)<1&&Math.abs(p.y)<1};
      })(),
      farmStudyPickable:selectable.includes(coopDoor),
      farmStudyPickTarget:(()=>{
       // Project actual Barn door geometry for real mouse/touch raycast acceptance.
       scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);
       const rect=canvas.getBoundingClientRect();
       const p=new THREE.Box3().setFromObject(coopDoor).getCenter(new THREE.Vector3()).project(camera);
       return {x:rect.left+(p.x+1)*rect.width/2,
        y:rect.top+(1-p.y)*rect.height/2,
        inView:p.z>=-1&&p.z<=1&&Math.abs(p.x)<1&&Math.abs(p.y)<1};
      })(),
      waterPickable:{pump:selectable.includes(motor),ro:skids.every(part=>selectable.includes(part)),tank:selectable.includes(tankShell)},
      waterPickTargets:(()=>{
        // Project actual rendered geometry into the live canvas for browser raycast
        // regression. This reports geometry, not a synthetic selection callback.
        scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);
        const rect=canvas.getBoundingClientRect();
        return [["pump",motor],["ro",skids[1]],["storage",tankShell]].map(([role,object])=>{
          const center=new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
          const projected=center.clone().project(camera);
          return {role,x:rect.left+(projected.x+1)*rect.width/2,
            y:rect.top+(1-projected.y)*rect.height/2,depth:projected.z,
            inView:projected.z>=-1&&projected.z<=1&&Math.abs(projected.x)<1&&Math.abs(projected.y)<1};
        });
      })(),
      visualEditor:visualEditor.status(),
      visualObjects:visualEditor.list(),
      solarMount:{supportCount:solarSupportProof.length,
        minTopClearanceM:Math.min(...solarSupportProof.map(p=>p.clearanceM)),
        maxAboveUndersideM:Math.max(...solarSupportProof.map(p=>p.postTopM-p.undersideM)),
        ...solarMeshClearanceReport()},
      rabbitHutchRoof:{source:"native-farm-components",decorativeCount:0},
      plumage:{sharedGeometry:true,sharedFeatherGeometryCount:1,
        chickens:agents.children.filter(a=>a.userData.kind==="chicken").length,
        decorativeFeathers:agents.children.reduce((n,a)=>n+(a.userData.plumageFeathers||0),0)},
      camera:{eyeX:eye.x,eyeTargetResidualM:eye.distanceTo(toEye),lookTargetResidualM:focus.distanceTo(toLook),
        coopRoofPanelsInFrustum:(()=>{
          camera.updateMatrixWorld(true);camera.updateProjectionMatrix();
          const frustum=new THREE.Frustum().setFromProjectionMatrix(
            new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
          nativeCoopHouses.updateMatrixWorld(true);
          return nativeCoopHouses.children.filter(o=>
            o.name.startsWith("Native coop pitched roof ")&&frustum.intersectsObject(o)).length;
        })(),
        hutchDecksInFrustum:(()=>{
          camera.updateMatrixWorld(true);camera.updateProjectionMatrix();
          const frustum=new THREE.Frustum().setFromProjectionMatrix(
            new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
          nativeHutchFloors.updateMatrixWorld(true);
          return nativeHutchFloors.children.filter(deck=>frustum.intersectsObject(deck)).length;
        })(),
        requestedDistanceM:toEye.distanceTo(toLook),actualDistanceM:eye.distanceTo(focus),
        heightAboveGroundM:eye.y-terrainY(eye.x,eye.z),
        requestedHeightAboveGroundM:toEye.y-terrainY(toEye.x,toEye.z),
        followAnimalId:trackedAnimalId},
      visualSun:visualSunState?{...visualSunState}:null,
      // Inspect actual rendered plant AND bed extents (including foliage), not
      // merely the authored plot rectangle: this catches fence penetrations.
      gardenLayout:(()=>{
        const box3=new THREE.Box3().setFromObject(garden);
        const bounds={x0:box3.min.x,x1:box3.max.x,z0:box3.min.z,z1:box3.max.z};
        return {bounds,planBounds:gardenBounds(),
          fenceClearanceM:fenceToGardenClearance(FARM_PERIMETER,bounds),
          runOverlap:nativeCoopProof.portal?
            aabbOverlap(bounds,nativeCoopProof.portal.run):null};
      })(),
      nativeCoopLayout:{...nativeCoopProof,meshCount:nativeCoopHouses.children.length},
      nativeEnclosureLayout:{count:nativeEnclosureCount,footprints:nativeEnclosureFootprints,renderedMeshes:nativeEnclosures.children.length,
        railEndpointResidualM:nativeRailEndpointResidualM,railCount:nativeRailCount, 
        // Derive rail/post centers from actual rendered meshes, not source metadata. 
        meshCenters:nativeEnclosures.children.map(o=>({x:o.position.x,y:o.position.y,z:o.position.z})),
        // Actual world-space AABBs include post radii and rotated rail thickness.
        meshBounds:nativeEnclosures.children.map(o=>{
          const b=new THREE.Box3().setFromObject(o);
          return {min:{x:b.min.x,y:b.min.y,z:b.min.z},
            max:{x:b.max.x,y:b.max.y,z:b.max.z}};
        })},
      nativeHutchFloors:{heightAboveTerrainM:NATIVE_HUTCH_FLOOR_M,
        count:nativeHutchFloors.children.filter(o=>o.isMesh).length,
        surfaces:nativeHutchFloors.children.filter(o=>o.isMesh).map(o=>{
          const b=new THREE.Box3().setFromObject(o);
          return {componentId:o.userData.nativeComponentId,visualOnly:true,
            min:{x:b.min.x,y:b.min.y,z:b.min.z},
            max:{x:b.max.x,y:b.max.y,z:b.max.z}};
        })},
      nativeHutchMeshContact:(()=>{
        // Independent acceptance probe: intersect the actual world-space deck
        // from each rendered support top, rather than trusting placement metadata.
        nativeHutchFloors.updateMatrixWorld(true);
        nativeHutchSupports.updateMatrixWorld(true);
        const ray=new THREE.Raycaster(),down=V(0,-1,0);
        let measured=0,missing=0,maxGapM=0;
        for(const leg of nativeHutchSupports.children){
          const deck=nativeHutchFloors.children.find(o=>
            o.userData.nativeComponentId===leg.userData.nativeComponentId);
          if(!deck){missing++;continue;}
          const top=leg.localToWorld(V(0,leg.geometry.parameters.height/2,0));
          ray.set(V(top.x,top.y+1,top.z),down);
          const hit=ray.intersectObject(deck,false)[0];
          if(!hit){missing++;continue;}
          maxGapM=Math.max(maxGapM,Math.abs(hit.point.y-top.y));
          measured++;
        }
        return {measured,missing,maxGapM};
      })(),
      nativeHutchSupports:{count:nativeHutchSupports.children.length,
        legs:nativeHutchSupports.children.map(o=>({
          componentId:o.userData.nativeComponentId,visualOnly:true,
          x:o.position.x,z:o.position.z,baseY:o.userData.baseY,
          groundY:o.userData.groundY,topY:o.userData.topY}))},
      rabbitElevation:agents.children.filter(o=>o.userData.kind==="rabbit").map(o=>{
        const p=nativeAnimalPoses?.get(String(o.userData.modelId));
        const nativeHeightM=Math.max(0,p?.position.y??0);
        return {id:String(o.userData.modelId),nativeHeightM,
          renderedHeightM:o.position.y-terrainY(o.position.x,o.position.z),
          errorM:Math.abs(o.position.y-terrainY(o.position.x,o.position.z)-nativeHeightM)};
      }),
      activeFlowPaths:flows.filter(f=>flowAmount(f.kind,data?.last?.energy,data?.last?.water)>1e-8).length,
      utilityRouting:utilityRoutingAudit,
      tankFillFraction:visualTankFraction,visualFarmHour:data?.clock?.hourOfDay??null,housingScreenCount,illustrativeCageDoors,qualityTier,qualityPixelRatio:pixelRatio(),qualityFps:Math.round(qualityFps),qualityChanges:quality.changes,grounding:groundingReport(),animalLifecycle:animalLifecycleReport(),
      structureAudit:{houseFacade:facadeProbe(homestead,houseFront,6,3),
        coopFacade:facadeProbe(barn,coopFront,4.1,2.7),
        houseDoorHeightM:frontDoor.geometry.parameters.height,
        coopServiceDoorHeightM:coopDoor.geometry.parameters.height,
        coopPopDoorHeightM:popDoor.geometry.parameters.height,
        coopHatchClearanceM:popDoor.position.y-popDoor.geometry.parameters.height/2-
          (1.24+.79/2),
        closedGables:closedGableCount,
        gateOpeningM:31.65-28.35,
        rampWidthM:ramp.geometry.parameters.width,
        hutchWestWorldX:Math.min(Infinity,...nativeEnclosureFootprints.filter(p=>p.type==="hutch").map(p=>p.x0)),
        westFenceMaxX:19,
        hasRampClearance:(31.65-28.35)>ramp.geometry.parameters.width,
        hutchFenceClearanceM:Math.min(Infinity,...nativeEnclosureFootprints.filter(p=>p.type==="hutch").map(p=>p.x0))-19},
      chickenFootContact:chickenFootReport(),
      nativeAnimalActions:nativeAnimalPoses?[...nativeAnimalPoses.values()].reduce((counts,p)=>{
        counts[p.action]=(counts[p.action]||0)+1;return counts;
      },{}):{},
      animalMotion:{walkingChickens:agents.children.filter(a=>a.userData.kind==="chicken"&&a.userData.walking).length,
        chickenTravelM:agents.children.filter(a=>a.userData.kind==="chicken").reduce((n,a)=>n+a.userData.travelM,0),
        maxRootGroundErrorM:agents.children.filter(a=>a.userData.kind==="chicken").reduce(
          (n,a)=>Math.max(n,Math.abs(a.position.y-terrainY(a.position.x,a.position.z))),0)},
      pausedGroundErrorM:playing?null:agents.children.reduce((e,a)=>{
        const p=nativeAnimalPoses?.get(String(a.userData.modelId));
        const elevated=a.userData.kind==="chicken"?0:Math.max(0,p?.position.y??0);
        return Math.max(e,Math.abs(a.position.y-terrainY(a.position.x,a.position.z)-elevated));
      },0)}}
  };
}
