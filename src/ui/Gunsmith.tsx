import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import * as THREE from "three";
import { buildCarbine, buildEagle, buildPistol } from "../game/gun";
import type { Attachment, GunBuilds, WeaponId, AttachCategory } from "../game/gunsmith";
import { buildStats, CATEGORIES, CATEGORY_LABEL, GUNSMITH, WEAPON_LABEL } from "../game/gunsmith";
import { legacyCarbine, legacyEagle, legacyPistol, visualsFor } from "../game/gunsmith";
import { cn } from "../utils/cn";

const BASE_STATS = {
  k4: {damage:61,range:54,accuracy:59,recoil:55,mobility:62,handling:65},
  p2: {damage:58,range:38,accuracy:62,recoil:45,mobility:85,handling:82},
  eagle: {damage:94,range:49,accuracy:55,recoil:28,mobility:67,handling:58},
} as const;
const STAT_LABELS = [["damage","Damage"],["range","Range"],["accuracy","Accuracy"],["recoil","Recoil Control"],["mobility","Mobility"],["handling","Handling"]] as const;
const CATEGORY_ICON: Record<AttachCategory,string> = {optic:"◉",muzzle:"⊙",barrel:"╱",underbarrel:"⌁",ammunition:"▤",rearGrip:"▥",stock:"⌑",laser:"⌖",perk:"✦",trigger:"⌁"};

function GunPreview({ weapon, builds }: { weapon: WeaponId; builds: GunBuilds }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const drag = useRef<{x:number;y:number;rot:number;tilt:number}|null>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const renderer = new THREE.WebGLRenderer({canvas:el,alpha:true,antialias:true,powerPreference:"low-power"});
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
    renderer.setSize(el.clientWidth || 600,el.clientHeight || 260,false);
    renderer.setClearColor(0x000000,0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xe1e8ed,0x302c25,2.2));
    const key = new THREE.DirectionalLight(0xffe1bd,3.2); key.position.set(2,3,4); scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc8e3,2.3); rim.position.set(-3,1,-3); scene.add(rim);
    const camera = new THREE.PerspectiveCamera(35,1,0.01,20); camera.position.set(0,0.18,1.6); camera.lookAt(0,0,0);
    const gun = weapon === "k4" ? buildCarbine(legacyCarbine(builds.k4), visualsFor("k4", builds.k4)) : weapon === "p2" ? buildPistol(legacyPistol(builds.p2), visualsFor("p2", builds.p2)) : buildEagle(legacyEagle(builds.eagle), visualsFor("eagle", builds.eagle));
    const box = new THREE.Box3().setFromObject(gun.root);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    gun.root.position.sub(center);
    const max = Math.max(size.x,size.y,size.z);
    gun.root.scale.setScalar(0.78/max);
    const pivot = new THREE.Group(); pivot.add(gun.root); pivot.rotation.y = Math.PI / 2; scene.add(pivot); groupRef.current = pivot;
    const resize = new ResizeObserver(() => {
      const w = el.clientWidth || 600, h = el.clientHeight || 260;
      renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix();
    }); resize.observe(el);
    let raf = 0;
    const render = () => { renderer.render(scene,camera); raf=requestAnimationFrame(render); };
    render();
    return () => {
      cancelAnimationFrame(raf); resize.disconnect(); groupRef.current=null;
      gun.root.traverse((o) => { const m=o as THREE.Mesh; m.geometry?.dispose(); if (Array.isArray(m.material)) m.material.forEach((x)=>x.dispose()); else m.material?.dispose(); });
      renderer.dispose();
    };
  },[weapon,builds]);
  const down = (e: PointerEvent<HTMLCanvasElement>) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current={x:e.clientX,y:e.clientY,rot:groupRef.current?.rotation.y??0,tilt:groupRef.current?.rotation.x??0}; };
  const move = (e: PointerEvent<HTMLCanvasElement>) => { if(!drag.current||!groupRef.current)return; groupRef.current.rotation.y=drag.current.rot+(e.clientX-drag.current.x)*0.009; groupRef.current.rotation.x=drag.current.tilt+(e.clientY-drag.current.y)*0.008; };
  const up = () => { drag.current=null; };
  return <canvas ref={canvas} className="h-full w-full cursor-grab touch-none active:cursor-grabbing" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label={`Rotatable ${WEAPON_LABEL[weapon]} preview`} />;
}

function modLine(a: Attachment) {
  const names: Record<string,string> = {damage:"Damage",range:"Range",accuracy:"Accuracy",recoil:"Recoil Control",mobility:"Mobility",handling:"Handling",reserve:"Reserve Ammo"};
  const parts: string[]=[];
  for(const [key,value] of Object.entries(a.mods)){
    if(!value)continue;
    if(names[key])parts.push(`${value>0?"+":"−"}${Math.abs(value)} ${names[key]}`);
    else if(key==="mag")parts.push(`+${value} rounds`);
    else if(key==="rate")parts.push(`${value<1?"+":"−"}${Math.round(Math.abs(1-value)*100)}% Fire Rate`);
    else if(key==="reload")parts.push(`${value<1?"+":"−"}${Math.round(Math.abs(1-value)*100)}% Reload Speed`);
    else if(key==="fov")parts.push(`${value<0?"+":"−"}ADS Zoom`);
  }
  return parts.length ? parts.join(" · ") : "Factory configuration";
}

export function Gunsmith({ builds, onBuildChange, onClose }: { builds: GunBuilds; onBuildChange: (b:GunBuilds)=>void; onClose:()=>void }) {
  const [weapon,setWeapon]=useState<WeaponId>("k4");
  const [category,setCategory]=useState<AttachCategory>("optic");
  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown",close);
    return () => window.removeEventListener("keydown",close);
  },[onClose]);
  const rows=useMemo(()=>GUNSMITH[weapon].filter((a)=>a.category===category),[weapon,category]);
  const current=buildStats(weapon,builds[weapon]);
  const change=(id:string)=>{
    const next={...builds[weapon]};
    if(next[category]===id) delete next[category]; else next[category]=id;
    const equipped=Object.keys(next).length;
    if(equipped>5)return;
    onBuildChange({...builds,[weapon]:next});
  };
  const clear=()=>onBuildChange({...builds,[weapon]:{}});
  const categoryCount=(cat:AttachCategory)=>builds[weapon][cat]?1:0;
  return <section className="absolute inset-0 z-30 overflow-y-auto bg-[#101417]/[.97] text-bone" aria-label="Gunsmith">
    <div className="mx-auto flex min-h-full max-w-[1480px] flex-col px-[max(16px,env(safe-area-inset-left))] py-[max(14px,env(safe-area-inset-top))] pr-[max(16px,env(safe-area-inset-right))] pb-[max(14px,env(safe-area-inset-bottom))] pl-[max(16px,env(safe-area-inset-left))]">
      <header className="flex items-center justify-between gap-3 border-b border-bone/15 pb-3">
        <div><p className="text-xs font-bold uppercase tracking-[.24em] text-paint">Weapon Workbench</p><h1 className="mt-0.5 text-3xl font-black uppercase sm:text-4xl">Gunsmith</h1></div>
        <button className="min-h-11 rounded-sm border border-bone/30 px-5 font-bold uppercase hover:bg-bone/10" onClick={onClose}>Back</button>
      </header>
      <nav className="mt-3 flex gap-2 overflow-x-auto" aria-label="Choose weapon">
        {(["k4","p2","eagle"] as WeaponId[]).map((id)=><button key={id} onClick={()=>{setWeapon(id);setCategory(CATEGORIES[id][0]);}} aria-pressed={weapon===id} className={cn("min-h-11 shrink-0 border-b-2 px-4 text-sm font-bold uppercase tracking-wide",weapon===id?"border-paint bg-bone/10 text-paint":"border-transparent text-ash hover:bg-bone/5")}>{WEAPON_LABEL[id]}</button>)}
      </nav>
      <div className="mt-4 grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(400px,.9fr)]">
        <div className="flex min-h-0 flex-col gap-3">
          <div className="relative min-h-[190px] flex-1 overflow-hidden border border-bone/15 bg-[radial-gradient(ellipse_at_center,rgba(74,84,88,.46),rgba(16,20,23,.88)_70%)] sm:min-h-[280px]">
            <div className="absolute left-4 top-3 z-10"><p className="text-xs font-bold uppercase tracking-[.2em] text-ash">Preview · drag to rotate</p><p className="mt-1 text-xl font-extrabold uppercase">{WEAPON_LABEL[weapon]}</p></div>
            <GunPreview weapon={weapon} builds={builds}/>
            <div className="pointer-events-none absolute bottom-3 left-4 text-xs uppercase tracking-widest text-ash">{Object.keys(builds[weapon]).length}/5 attachments equipped</div>
          </div>
          <div className="border border-bone/15 bg-bone/[.035] p-3 sm:p-4">
            <div className="flex items-center justify-between"><h2 className="text-sm font-black uppercase tracking-widest">Weapon Statistics</h2><button onClick={clear} className="min-h-9 px-3 text-xs font-bold uppercase text-paint hover:bg-bone/10">Clear build</button></div>
            <div className="mt-2 grid grid-cols-2 gap-x-5 gap-y-2 sm:grid-cols-3">
              {STAT_LABELS.map(([id,label])=>{const val=current[id],base=BASE_STATS[weapon][id],diff=val-base;return <div key={id}><div className="flex justify-between text-xs font-bold uppercase"><span>{label}</span><span className={diff>0?"text-emerald-300":diff<0?"text-rose-300":"text-ash"}>{diff===0?val:`${val} ${diff>0?"+":""}${diff}`}</span></div><div className="mt-1 h-1.5 bg-bone/15"><div className="h-full bg-paint transition-[width]" style={{width:`${val}%`}}/></div></div>;})}
            </div>
          </div>
        </div>
        <div className="flex min-h-0 flex-col gap-3">
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4">
            {CATEGORIES[weapon].map((cat)=><button key={cat} onClick={()=>setCategory(cat)} aria-pressed={category===cat} className={cn("flex min-h-14 items-center gap-2 border px-2 text-left text-xs font-bold uppercase",category===cat?"border-paint bg-paint/10 text-paint":"border-bone/15 bg-bone/[.035] hover:bg-bone/10")}><span className="text-lg">{CATEGORY_ICON[cat]}</span><span className="min-w-0 flex-1 truncate">{CATEGORY_LABEL[cat]}</span><span className="text-ash">{categoryCount(cat)?"1":"—"}</span></button>)}
          </div>
          <div className="min-h-[210px] flex-1 overflow-y-auto border border-bone/15 bg-bone/[.025]">
            <div className="sticky top-0 z-10 flex items-center justify-between bg-[#151b1f] px-3 py-2"><h2 className="font-black uppercase tracking-wide">{CATEGORY_LABEL[category]}</h2><span className="text-xs uppercase text-ash">Choose one · max five total</span></div>
            <button onClick={()=>{const next={...builds[weapon]};delete next[category];onBuildChange({...builds,[weapon]:next});}} aria-pressed={!builds[weapon][category]} className={cn("flex w-full items-center justify-between border-b border-bone/10 px-3 py-3 text-left",!builds[weapon][category]?"bg-paint/10":"hover:bg-bone/5")}><span><b className="block text-sm uppercase">Default / None</b><small className="text-ash">Keep the factory configuration</small></span><span className="text-xs font-bold uppercase text-paint">{!builds[weapon][category]?"Equipped":"Equip"}</span></button>
            {rows.map((attachment)=>{const selected=builds[weapon][category]===attachment.id;const full=Object.keys(builds[weapon]).length>=5&&!builds[weapon][category]&&!selected;return <button key={attachment.id} disabled={full} onClick={()=>change(attachment.id)} aria-pressed={selected} className={cn("flex w-full items-center justify-between gap-3 border-b border-bone/10 px-3 py-3 text-left disabled:cursor-not-allowed disabled:opacity-40",selected?"bg-paint/10":"hover:bg-bone/5")}><span className="min-w-0"><b className="block text-sm uppercase">{attachment.name}</b><small className="block truncate text-ash">{modLine(attachment)}</small></span><span className={cn("shrink-0 text-xs font-bold uppercase",selected?"text-paint":"text-ash")}>{selected?"Equipped":"Equip"}</span></button>;})}
          </div>
          <p className="text-xs leading-relaxed text-ash">Builds save independently for each weapon. Equipped attachments change weapon handling and the live 3D model.</p>
        </div>
      </div>
    </div>
  </section>;
}
