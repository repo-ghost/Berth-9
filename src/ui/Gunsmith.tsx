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

function AttachmentThumb({ item }: { item: Attachment }) {
  const c = item.category;
  const isSuppressor = item.visual === "suppressor";
  return <div className="grid h-16 w-24 shrink-0 place-items-center overflow-hidden rounded-sm border border-bone/10 bg-[#0c1114] sm:h-[72px] sm:w-[104px]" aria-hidden="true">
    <svg viewBox="0 0 120 72" className="h-full w-full" fill="none" stroke="#c7c5bc" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 56h104" stroke="#363e41" strokeWidth="1" />
      {c === "optic" && (item.visual === "scope" ? <g><path d="M29 31h62v10H29zM21 27h13v18H21zM88 25h13v22H88z" fill="#343b3f"/><path d="M41 30v12M78 30v12M54 24v-7h13v7M60 17v-5"/><path d="M58 32l4 4-4 4m4-4h8" stroke="#d0a767"/></g> : item.visual === "holo" ? <g><path d="M35 49h51l-3-8H39zM43 40V20h35v20M47 24h27v12H47z" fill="#353c40"/><path d="M50 29h21M60 25v9"/><circle cx="60" cy="30" r="2" fill="#da6051" stroke="none"/></g> : item.visual === "irons" ? <g><path d="M28 45h64M38 44V28l6-8h8v24M79 44V29h7v15"/><path d="M45 21v6m37 2h4" stroke="#d0a767"/></g> : <g><path d="M34 48h52l-3-7H37zM41 40V22h38v18M46 25h28v12H46z" fill="#343b3f"/><circle cx="60" cy="31" r="2" fill="#de6554" stroke="none"/><path d="M53 22v-3h14v3"/></g>)}
      {c === "muzzle" && (isSuppressor ? <g><path d="M22 29h75v14H22z" fill="#343b3f"/><path d="M28 27v18m7-16v14m46-14v14m7-16v18"/><path d="M97 32h8v8h-8" stroke="#d0a767"/></g> : item.visual === "flash" ? <g><path d="M31 30h52v12H31z" fill="#343b3f"/><path d="M83 28l11 2v12l-11 2M91 31l8 1v7l-8 1M42 31v10m8-10v10m8-10v10"/></g> : <g><path d="M35 29h48v14H35z" fill="#343b3f"/><path d="M83 27h11v18H83zM44 28v5m12-5v5m12-5v5m-24 9v-5m12 5v-5m12 5v-5"/></g>)}
      {c === "barrel" && <g><path d="M17 32h86v9H17z" fill="#343b3f"/><path d="M26 29h56v3H26m-4 12h66v3H22"/>{[34,44,54,64,74].map((x)=><path key={x} d={`M${x} 32v9`} stroke="#797c7d"/>)}<path d="M102 34h8v5h-8" stroke="#d0a767"/></g>}
      {c === "underbarrel" && (item.visual === "bipod" ? <g><path d="M37 24h46v7H37zM54 31l-14 20h8l13-17m6-3 13 20h-8L62 34" fill="#343b3f"/><path d="M36 51h12m27 0h12"/></g> : <g><path d="M38 21h44v8H38zM51 29h18v23H51z" fill="#343b3f"/><path d="M54 35h12m-12 5h12m-12 5h12m-12 5h12"/></g>)}
      {c === "ammunition" && <g><path d={item.id.includes("mag60")||item.id.includes("mag30")?"M47 17h27l8 36-8 4H47l-8-4z":"M48 23h24l8 30-7 4H47l-7-4z"} fill="#343b3f"/><path d="M48 22h24M46 49h28"/>{[31,38,45].map((y)=><circle key={y} cx="60" cy={y} r="2" stroke="#d0a767"/>)}</g>}
      {c === "rearGrip" && <g><path d="M45 20h30l-4 33-8 4H51l-7-5z" fill="#343b3f"/>{[28,34,40,46].map((y)=><path key={y} d={`M49 ${y}h21`} stroke={item.id.includes("rubber")?"#d0a767":"#757a7b"}/>)}</g>}
      {c === "stock" && (item.visual === "no-stock" ? <g><path d="M33 35h54v8H33zM33 31h7v16h-7" fill="#343b3f"/><path d="M87 33v12"/></g> : item.visual === "stock" ? <g><path d="M31 32h40l13 5v7l-14 3H31z" fill="#343b3f"/><path d="M43 35v8m9-8v8m9-8v8"/></g> : <g><path d="M31 32h46l12 5v7l-13 3H31z" fill="#343b3f"/><path d="M39 35h33l8 5-8 4H39z"/></g>)}
      {c === "laser" && <g><path d="M37 30h44v16H37z" fill="#343b3f"/><path d="M81 34h9v8h-9M28 38h9"/><path d="M18 38h-9m10-5-8-5m8 15-8 5" stroke="#e56b60"/><circle cx="87" cy="38" r="2" fill="#e56b60" stroke="none"/></g>}
      {c === "trigger" && <g><path d="M43 20h34v9H43zM48 29v17c0 7 7 10 13 6 4-3 3-9-1-10l-5 2" fill="#343b3f"/><path d="M53 37v7m6-5v5"/></g>}
      {c === "perk" && <g><path d="M44 18h32l8 9v24l-8 5H44l-8-5V27z" fill="#343b3f"/><path d="M60 26l3 8 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1z" stroke="#d0a767"/></g>}
      <path d="M19 58h82" stroke="#687174" strokeWidth="1.3"/>
    </svg>
  </div>;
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
            <button onClick={()=>{const next={...builds[weapon]};delete next[category];onBuildChange({...builds,[weapon]:next});}} aria-pressed={!builds[weapon][category]} className={cn("flex min-h-16 w-full items-center justify-between border-b border-bone/10 px-3 py-3 text-left",!builds[weapon][category]?"bg-paint/10":"hover:bg-bone/5")}><span><b className="block text-sm uppercase">Factory / None</b><small className="text-ash">Keep the original configuration</small></span><span className="text-xs font-bold uppercase text-paint">{!builds[weapon][category]?"Equipped":"Equip"}</span></button>
            <div className="grid grid-cols-1 gap-2 p-2 sm:grid-cols-2">
              {rows.map((attachment)=>{const selected=builds[weapon][category]===attachment.id;const full=Object.keys(builds[weapon]).length>=5&&!builds[weapon][category]&&!selected;return <button key={attachment.id} disabled={full} onClick={()=>change(attachment.id)} aria-pressed={selected} className={cn("relative flex min-h-[88px] items-center gap-2 border p-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40",selected?"border-paint bg-paint/10":"border-bone/10 bg-bone/[.025] hover:border-bone/30 hover:bg-bone/5")}><AttachmentThumb item={attachment}/><span className="min-w-0 flex-1"><b className="block text-xs leading-tight font-extrabold uppercase sm:text-sm">{attachment.name}</b><small className="mt-1 block text-[10px] leading-snug text-ash sm:text-xs">{modLine(attachment)}</small><span className={cn("mt-1.5 block text-[9px] font-bold uppercase tracking-widest",selected?"text-paint":"text-ash")}>{selected?"Equipped":"Select"}</span></span></button>;})}
            </div>
          </div>
          <p className="text-xs leading-relaxed text-ash">Builds save independently for each weapon. Equipped attachments change weapon handling and the live 3D model.</p>
        </div>
      </div>
    </div>
  </section>;
}
