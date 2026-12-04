/* Homestead-only offline caching, isolated from other Worldline Muse Pages repos. */
const NAME="homestead-3d-2026-12-02-v15",PREFIX="homestead-3d-";
const FILES=[
 "./","./index.html",
 "./src/coordinator.js","./src/main.js","./src/scene.js",
 "./src/ui-polish.css","./src/resource-contract.js",
 "./src/sim-clock.mjs","./src/visual-layout.mjs","./src/visual-layout-storage.mjs","./src/seasonal-sun.mjs",
 "./src/visual-motion.mjs","./src/plot-layout.mjs","./src/coop-roof-geometry.mjs",
 "./src/native-ledger.mjs","./src/utility-registry.mjs",
 "./src/native-minute-exchange.mjs","./src/native-solar-minute.mjs",
 "./src/native-water-minute.mjs","./src/native-farm-minute.mjs",
 "./src/native-coupled-runtime.mjs","./src/native-solar-browser.mjs",
 "./src/native-browser-homestead.mjs","./src/native-world-console.mjs",
 "./src/native-hydraulic-controls.mjs","./src/native-world-view-binding.mjs","./src/native-scene-bridge.mjs",
 "./src/native-scene-projection.mjs","./src/native-3d-mode.mjs",
 "./src/native-solar-calendar.mjs","./src/native-equipment-edits.mjs",
 "./vendor/solar-original-runtime.html",
 "./src/water-preset-utility.mjs","./src/solar-battery-utility.mjs",
 "./src/farm-native-study.mjs","./src/farm-study-ui.mjs","./src/farm-study-worker.js",
 "./src/upstream/farm-world/pose-adapter.mjs",
 "./vendor/solar-next-core.js","./vendor/solar-battery-native.js",
 "./vendor/water-engine.js","./vendor/farm-core.js","./vendor/three.module.min.js"
];
self.addEventListener("install",ev=>{ev.waitUntil(caches.open(NAME).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener("activate",ev=>{ev.waitUntil(caches.keys().then(xs=>Promise.all(xs.filter(x=>x.startsWith(PREFIX)&&x!==NAME).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",ev=>{
 const req=ev.request;if(req.method!=="GET")return;
 const url=new URL(req.url),scope=new URL(self.registration.scope);
 if(url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
 ev.respondWith(fetch(req).then(res=>{if(res.ok){const copy=res.clone();ev.waitUntil(caches.open(NAME).then(c=>c.put(req,copy)).catch(()=>{}))}return res}).catch(async()=>{
 const c=await caches.open(NAME),cached=await c.match(req,{ignoreSearch:true});
 if(cached)return cached;
 if(req.mode==="navigate")return (await c.match("./index.html"))||Response.error();
 return Response.error();
 }));
});
