import {events, branches, sources, kinds, statuses, linkAudit} from "./history.js";

const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const byId = new Map(events.map(event => [event.id,event]));
const branchById = new Map(branches.map(branch => [branch.id,branch]));
const minYear = 1900, maxYear = Math.max(...events.map(event => event.year));
const years = [...new Set(events.map(event => event.year))].sort((a,b) => a-b);
const locationKey = event => event.coords?.join(",");
const clamp = (n,min,max) => Math.min(max,Math.max(min,n));
const initialHash = new URLSearchParams(location.hash.slice(1));
const initialEvent = byId.get(initialHash.get("event")) || byId.get("riga-1934");
const initialYear = initialHash.has("year") ? Number(initialHash.get("year")) : maxYear;
const state = {
    year: Number.isFinite(initialYear) ? clamp(Math.round(initialYear),minYear,maxYear) : maxYear,
    selected: initialEvent.id,
    view: ["globe","lineage","catalogue"].includes(initialHash.get("view")) ? initialHash.get("view") : "globe",
    tradition:"all", evidence:"all", query:"", hypothesis:"unknown", country:null,
    playing:false, follow:true, mode:"story"
};
state.year = Math.max(state.year,initialHash.has("event") ? initialEvent.year : minYear);
if (initialEvent.year > state.year) state.selected = null;

const canvas = $("globe");
const ctx = canvas.getContext("2d");
const mapColor = d3.scaleLinear().domain([1908,1950,maxYear]).range(["#bd303b","#eb7d36","#efd067"]).clamp(true);
const firstByCountry = new Map();
for (const event of events) {
    if (!event.anchor || !event.country || event.status === "tentative") continue;
    firstByCountry.set(event.country,Math.min(firstByCountry.get(event.country) ?? Infinity,event.year));
}
const projection = d3.geoOrthographic().clipAngle(90).precision(.4);
const path = d3.geoPath(projection,ctx);
const sphere = {type:"Sphere"};
const graticule = d3.geoGraticule10();
const camera = {lon:10,lat:36,zoom:1.04};
let cameraTween = null, countries = [], countryById = new Map(), mapGroups = [], hitMarkers = [];
let frame = 0, width = 0, height = 0, radius = 0, cx = 0, cy = 0, pixelRatio = 1;
const pulses = new Map();
let timer = null, timelineDots = new Map(), lastDetailKey = "";
let lastGraphHypothesis = "", graphEvents = [], lastCatalogueKey = "", lastYearList = "";
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

function matches(event) {
    if (state.tradition !== "all" && branchById.get(event.branch).name !== state.tradition) return false;
    switch (state.evidence) {
        case "documented": return event.status === "documented";
        case "recording": return event.kind === "recording";
        case "printed": return ["score","text"].includes(event.kind);
        case "performed": return ["performance","film","context"].includes(event.kind);
        case "uncertain": return event.status !== "documented";
        default: return true;
    }
}
const filtered = () => events.filter(matches);
const visible = () => filtered().filter(event => event.year <= state.year);
const visibleYears = () => [...new Set(filtered().map(event => event.year))].sort((a,b) => a-b);
const selectedEvent = () => byId.get(state.selected);

function syncHash() {
    const params = new URLSearchParams({year:String(state.year),view:state.view});
    if (state.selected) params.set("event",state.selected);
    history.replaceState(null,"","#"+params);
}

function countryName(code) {
    return countryById.get(code)?.properties.name || ({TUR:"Türkiye",USA:"United States",GBR:"United Kingdom",RUS:"Russia",GRC:"Greece",SRB:"Serbia",GEO:"Georgia",HRV:"Croatia",LVA:"Latvia",DEU:"Germany",ESP:"Spain",ISR:"Israel",FRA:"France"}[code]) || code;
}

function resolveLink(label,url) {
    const audit=linkAudit[url];
    return audit ? (audit[1]?[audit[0]||label,audit[1]]:null) : [label,url];
}

function sourceLink(key) {
    const source=sources[key]&&resolveLink(...sources[key]);
    return source ? `<li><a href="${esc(source[1])}" target="_blank" rel="noopener noreferrer">${esc(source[0])} ↗</a></li>` : "";
}

function mediaLinks(event) {
    const links=new Map();
    for(const entry of event.media||[]){
        const link=resolveLink(...entry);
        if(link&&!links.has(link[1]))links.set(link[1],link[0]);
    }
    return [...links].map(([url,label])=>`<a class="media-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><span class="media-icon">${event.kind==="score"?"▤":"▶"}</span><span>${esc(label)}</span><span class="external" aria-hidden="true">↗</span></a>`).join("");
}

function eventButton(event, className = "location-event") {
    const branch = branchById.get(event.branch);
    return `<button class="${className}${state.selected === event.id ? " selected" : ""}" data-event="${esc(event.id)}"><strong>${event.year}</strong><span style="--branch:${branch.color}" class="branch-dot"></span><span>${esc(event.title)} · ${esc(event.artist)}</span></button>`;
}

function renderDetails(force = false) {
    const event = selectedEvent();
    const available = visible();
    const key = [state.selected,state.country,state.tradition,state.evidence,available.map(e=>e.id).join(",")].join("|");
    if (!force && key === lastDetailKey) return;
    lastDetailKey = key;
    const panel = $("event-panel");
    const scroll = panel.scrollTop;
    const sameSelection = panel.dataset.event === (event?.id || "");
    panel.dataset.event = event?.id || "";
    if (!event) {
        const name = state.country ? countryName(state.country) : "";
        panel.innerHTML = `<div class="empty-state"><h2>${esc(name || "Explore the melody")}</h2><p>${name ? "No occurrences in this country match the current date and filters." : "Select a point, an occurrence in the catalogue, or a marker on the timeline."}</p></div>`;
        return;
    }
    const branch = branchById.get(event.branch);
    const siblings = available.filter(e => e.id !== event.id && (state.country ? e.country === state.country : event.coords && locationKey(e) === locationKey(event))).sort((a,b)=>a.year-b.year);
    let countryGroup = state.country ? `Occurrences in ${countryName(state.country)}` : "More at this location";
    const sourceItems = [...new Set(event.sources)].map(sourceLink).join("");
    const media = mediaLinks(event);
    const audio = event.publicAudio ? `<audio controls preload="none" src="${esc(event.publicAudio)}" aria-label="Public-domain historical recording"></audio><p class="audio-credit">${esc(event.audioCredit)}</p>` : "";
    panel.innerHTML = `
        <p class="event-overline"><span class="event-date">${esc(event.date)}</span><span>·</span><span>${esc(event.place)}</span></p>
        <h2>${esc(event.title)}</h2>
        <p class="event-artist">${esc(event.artist)}</p>
        <div class="event-tags"><span class="chip"><span class="branch-dot" style="--branch:${branch.color}"></span>${esc(branch.name)}</span><span class="chip">${esc(kinds[event.kind])}</span><span class="chip status-${event.status}">${statuses[event.status]}</span>${event.approximate ? '<span class="chip">Country-level location</span>' : ""}${!event.coords ? '<span class="chip">Not precisely mapped</span>' : ""}</div>
        ${event.catalog ? `<p class="event-catalogue">${esc(event.catalog)}</p>` : ""}
        ${audio || media ? `<div class="media-list">${audio}${media}</div>` : ""}
        <p class="event-note">${esc(event.note)}</p>
        <h3>Sources</h3>${sourceItems ? `<ul class="event-sources">${sourceItems}</ul>` : '<p class="event-note">No currently verified source link available.</p>'}
        <div class="event-actions"><button id="share-event" type="button">Copy link to occurrence ↗</button>${event.coords && state.view !== "globe" ? '<button id="show-on-globe" type="button">Show on globe</button>' : ""}</div>
        ${siblings.length ? `<div class="location-list"><h3>${esc(countryGroup)} · ${siblings.length+1}</h3>${siblings.map(e=>eventButton(e)).join("")}</div>` : ""}`;
    if (sameSelection) panel.scrollTop = scroll; else panel.scrollTop = 0;
    $("share-event").addEventListener("click", async () => {
        syncHash();
        try { await navigator.clipboard.writeText(location.href); $("share-event").textContent="Link copied"; }
        catch { const url=location.href; window.prompt("Copy this link",url); }
    });
    $("show-on-globe")?.addEventListener("click",()=>{changeView("globe"); if (event.coords) focusCamera(event.coords);});
}

function renderRecent() {
    const list = visible().slice().sort((a,b)=>b.year-a.year).slice(0,4);
    $("recent-heading").textContent = state.year === maxYear ? "Latest occurrences" : "Recent occurrences";
    $("recent-events").innerHTML = list.length ? list.map(e=>`<button class="recent-event" data-event="${esc(e.id)}"><b>${e.year}</b> <span>${esc(e.city || e.place.split(",")[0])} — ${esc(e.title)}</span></button>`).join("") : '<span class="more-locations">No matching occurrences by this year.</span>';
}

function updateTimeline() {
    $("current-year").textContent=state.year;
    $("year-range").value=state.year;
    $("timeline-progress").style.width=(state.year-minYear)/(maxYear-minYear)*100+"%";
    const selected = selectedEvent();
    for (const [year,dot] of timelineDots) {
        const filterMatches = filtered().some(e=>e.year===year);
        dot.hidden=!filterMatches;
        dot.classList.toggle("future",year>state.year);
        dot.classList.toggle("active",year===selected?.year && year<=state.year);
        dot.setAttribute("aria-current",year===selected?.year?"true":"false");
    }
    layoutTimelineDots();
    const atYear=filtered().filter(e=>e.year===state.year);
    const listKey=state.year+"|"+state.selected+"|"+atYear.map(e=>e.id).join(",");
    if(listKey!==lastYearList){
        lastYearList=listKey;
        $("year-occurrences").hidden=!atYear.length;
        $("year-occurrences").innerHTML=atYear.length?`<span>${state.year} · ${atYear.length} occurrence${atYear.length===1?"":"s"}</span>${atYear.map(e=>eventButton(e)).join("")}`:"";
    }
    const p = $("play");
    p.setAttribute("aria-label",state.playing?"Pause timeline":"Play timeline");
    p.title=state.playing?"Pause timeline":"Play timeline";
    $("play-icon").className="transport-icon "+(state.playing?"pause":"play");
    $("step-back").disabled=!visibleYears().some(y=>y<state.year);
    $("step-forward").disabled=!visibleYears().some(y=>y>state.year);
}

function layoutTimelineDots() {
    const layer=$("timeline-dots"),w=layer.clientWidth;
    if(!w)return;
    const lanes=[];
    for(const [year,dot] of timelineDots){
        if(dot.hidden)continue;
        const x=(year-minYear)/(maxYear-minYear)*w;
        let lane=lanes.findIndex(last=>x-last>=19);
        if(lane===-1)lane=lanes.length;
        lanes[lane]=x;dot.style.top=lane*18+"px";
    }
    layer.style.height=Math.max(18,lanes.length*18)+"px";
}

function processMarkers() {
    const groups = new Map();
    const list = visible();
    for (const event of list) {
        if (!event.coords) continue;
        const key = locationKey(event);
        let group = groups.get(key);
        if (!group) {
            group={key,coords:event.coords,events:[],label:event.city||event.place.split(",")[0],approximate:true};
            groups.set(key,group);
        }
        group.events.push(event);
        if (event.city) group.label=event.city;
        if (event.anchor && !event.approximate) group.approximate=false;
    }
    if(state.playing&&!reducedMotion){
        const previousKeys=new Set(mapGroups.map(group=>group.key));
        for(const key of groups.keys())if(!previousKeys.has(key))pulses.set(key,performance.now());
    }
    mapGroups=[...groups.values()];
    const anchoredCountries = [...firstByCountry.values()].filter(y=>y<=state.year).length;
    $("globe-summary").textContent=`${list.length} occurrence${list.length===1?"":"s"} · ${mapGroups.length} location${mapGroups.length===1?"":"s"}`;
    $("globe-summary").title=`${anchoredCountries} countries with dated musical evidence, irrespective of active filters.`;
    requestDraw();
}

function updateUI(force = false) {
    updateTimeline();
    processMarkers();
    renderDetails(force);
    renderRecent();
    if (state.view==="lineage") renderLineage();
    if (state.view==="catalogue") renderCatalogue();
    syncHash();
}

function chooseAtYear(year) {
    const items = visible().filter(e=>e.year===year);
    const same = items.find(e=>e.id===state.selected);
    if (same) return same;
    return items.find(e=>e.anchor && e.coords) || items.find(e=>e.coords) || items[0] || visible().at(-1);
}

function selectEvent(id,{move=true,stop=true,keepCountry=false}={}) {
    const event=byId.get(id);
    if (!event) return;
    if (stop) stopPlayback();
    if (event.year>state.year) state.year=event.year;
    if (!matches(event)) {state.tradition="all";state.evidence="all"; $("tradition-filter").value="all";$("evidence-filter").value="all";}
    if (!keepCountry) state.country=null;
    state.selected=event.id;
    if (event.coords) {
        pulses.set(locationKey(event),performance.now());
        if (move && state.follow) focusCamera(event.coords);
    }
    updateUI(true);
}

function setYear(year,{pick=true,move=true}={}) {
    const oldYear=state.year;
    state.year=clamp(Math.round(year),minYear,maxYear);
    const event=pick ? chooseAtYear(state.year) : selectedEvent();
    const previous=state.selected;
    if (!event || event.year>state.year || !matches(event)) state.selected=null;
    else if (pick) state.selected=event.id;
    if (oldYear!==state.year) state.country=null;
    if (event && state.selected!==previous && event.coords) {
        pulses.set(locationKey(event),performance.now());
        if (move && state.follow) focusCamera(event.coords);
    }
    updateUI();
}

function stopPlayback() {
    state.playing=false;
    clearTimeout(timer); timer=null;
    updateTimeline();
}

function schedulePlayback() {
    if (!state.playing) return;
    const eventYears=visibleYears();
    if (!eventYears.length) {stopPlayback();return;}
    const end=eventYears.at(-1);
    if (state.year>=end) {stopPlayback();return;}
    const next=state.mode==="story" ? eventYears.find(y=>y>state.year) : state.year+1;
    timer=setTimeout(()=>{
        setYear(next,{pick:true,move:true});
        schedulePlayback();
    },state.mode==="story" ? 1150 : 175);
}

function togglePlayback() {
    if (state.playing) {stopPlayback();return;}
    const list=visibleYears();
    if (!list.length) return;
    if (state.year>=list.at(-1)) setYear(Math.max(minYear,list[0]-1));
    state.playing=true;
    updateTimeline();
    schedulePlayback();
}

function step(direction) {
    stopPlayback();
    const list=visibleYears();
    const year=direction>0 ? list.find(y=>y>state.year) : list.slice().reverse().find(y=>y<state.year);
    if (year!==undefined) setYear(year);
}

function changeView(view) {
    state.view=view;
    document.querySelector(".workspace").dataset.view=view;
    for (const button of document.querySelectorAll(".tab")) {
        const active=button.dataset.view===view;
        button.classList.toggle("active",active);
        button.setAttribute("aria-selected",active?"true":"false");
        button.tabIndex=active?0:-1;
        $("view-"+button.dataset.view).hidden=!active;
    }
    if (view==="globe") requestAnimationFrame(resizeGlobe);
    if (view==="lineage") scheduleLineageLayout();
    updateUI(true);
}

function resetSelection() {
    const event=selectedEvent();
    if (!event || !matches(event) || event.year>state.year) state.selected=visible().at(-1)?.id||null;
    state.country=null;
    updateUI(true);
}

function resizeGlobe() {
    if (state.view!=="globe") return;
    const rect=canvas.getBoundingClientRect();
    if (!rect.width||!rect.height) return;
    width=rect.width;height=rect.height;
    pixelRatio=Math.min(devicePixelRatio||1,2);
    canvas.width=Math.round(width*pixelRatio); canvas.height=Math.round(height*pixelRatio);
    cx=width/2;cy=height*.5;
    radius=Math.min(width*.47,height*(width<500?.465:.59));
    requestDraw();
}

function focusCamera(coords) {
    const now=performance.now();
    const lon=camera.lon + ((((coords[0]-camera.lon)+180)%360+360)%360-180);
    const lat=clamp(coords[1],-75,75);
    if (reducedMotion) {camera.lon=lon;camera.lat=lat;cameraTween=null;}
    else cameraTween={start:now,duration:760,from:{...camera},to:{lon,lat,zoom:Math.max(camera.zoom,1.04)}};
    requestDraw();
}

function resetCamera() {
    cameraTween=null;
    camera.lon=10;camera.lat=36;camera.zoom=1.04;
    requestDraw();
}

function requestDraw() {
    if (!frame && state.view==="globe") frame=requestAnimationFrame(drawGlobe);
}

function drawShape(shape,fill,stroke,lineWidth=1) {
    ctx.beginPath();path(shape);
    if(fill){ctx.fillStyle=fill;ctx.fill();}
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=lineWidth;ctx.stroke();}
}

function drawGlobe(now) {
    frame=0;
    if (!width || !height || state.view!=="globe") return;
    if (cameraTween) {
        const t=clamp((now-cameraTween.start)/cameraTween.duration,0,1);
        const ease=1-Math.pow(1-t,3);
        for (const key of ["lon","lat","zoom"]) camera[key]=cameraTween.from[key]+(cameraTween.to[key]-cameraTween.from[key])*ease;
        if(t===1) cameraTween=null;
    }
    const r=radius*camera.zoom;
    projection.rotate([-camera.lon,-camera.lat,0]).scale(r).translate([cx,cy]);
    ctx.setTransform(pixelRatio,0,0,pixelRatio,0,0);
    ctx.clearRect(0,0,width,height);
    const ocean=ctx.createRadialGradient(cx-r*.26,cy-r*.28,r*.05,cx,cy,r);
    ocean.addColorStop(0,"#293f52");ocean.addColorStop(.67,"#1d3345");ocean.addColorStop(1,"#112330");
    ctx.save();
    ctx.shadowColor="#0007";ctx.shadowBlur=23;
    drawShape(sphere,ocean,"#718fa64a",1.3);
    ctx.restore();
    ctx.save();ctx.beginPath();path(sphere);ctx.clip();
    drawShape(graticule,null,"rgba(174,209,221,.075)",.6);
    for(const feature of countries){
        const year=firstByCountry.get(feature.id);
        drawShape(feature,year!=null&&year<=state.year?mapColor(year):"#78828b","rgba(218,230,236,.58)",.65);
    }
    if(state.country&&countryById.has(state.country)) drawShape(countryById.get(state.country),null,"#f2d472",1.7);
    const shade=ctx.createRadialGradient(cx-r*.2,cy-r*.27,r*.12,cx+r*.03,cy+r*.05,r);
    shade.addColorStop(0,"rgba(237,246,255,.07)");shade.addColorStop(.63,"rgba(13,23,36,0)");shade.addColorStop(1,"rgba(4,13,24,.4)");
    ctx.beginPath();path(sphere);ctx.fillStyle=shade;ctx.fill();
    ctx.restore();

    hitMarkers=[];
    const selected=selectedEvent();
    const center=[camera.lon,camera.lat];
    const markers=mapGroups.map(group=>({group,point:projection(group.coords),distance:d3.geoDistance(center,group.coords)}))
        .filter(m=>m.distance<Math.PI/2-.012&&m.point[0]>=-12&&m.point[0]<=width+12&&m.point[1]>=-12&&m.point[1]<=height+12)
        .sort((a,b)=>a.distance-b.distance);
    const chosen=markers.find(m=>m.group.events.some(e=>e.id===selected?.id));
    const drawnLabels=[];
    for(const marker of markers){
        const {group,point:[x,y]}=marker;
        const active=group===chosen?.group;
        const size=group.events.length>1?5.2:4.2;
        ctx.save();
        if(pulses.has(group.key)&&!reducedMotion){
            const t=(now-pulses.get(group.key))/750;
            if(t<1){ctx.beginPath();ctx.arc(x,y,size+23*t,0,Math.PI*2);ctx.strokeStyle=`rgba(255,215,101,${1-t})`;ctx.lineWidth=1.5;ctx.stroke();}
        }
        ctx.shadowColor=active?"#ffce57":"#0009";ctx.shadowBlur=active?10:4;
        ctx.beginPath();ctx.arc(x,y,size,0,Math.PI*2);
        ctx.fillStyle=active?"#f6d46c":group.approximate?"#172333":"#eff4f4";
        ctx.strokeStyle=active?"#fff0b4":"#e0e9ed";ctx.lineWidth=active?1.8:1.05;
        if(group.approximate&&!active)ctx.setLineDash([2,2]);
        ctx.fill();ctx.stroke();ctx.setLineDash([]);
        if(active){ctx.beginPath();ctx.arc(x,y,size+5,0,Math.PI*2);ctx.lineWidth=1.8;ctx.strokeStyle="#f6cf60";ctx.stroke();}
        ctx.restore();
        hitMarkers.push({group,x,y,r:active?13:10});
    }
    const labelsToDraw=chosen?[chosen,...markers.filter(m=>m!==chosen)]:markers;
    ctx.font=`600 ${width<500?10.5:12.5}px Futura, "Century Gothic", system-ui, sans-serif`;
    ctx.textBaseline="middle";
    for(const {group,point:[x,y]} of labelsToDraw){
        const active=group===chosen?.group;
        if(group.approximate&&!active&&!group.events.some(e=>e.anchor))continue;
        const label=group.label+(group.events.length>1?` · ${group.events.length}`:"");
        const tw=ctx.measureText(label).width+8,tx=x+10+tw>width?x-tw-8:x+9,ty=y-1;
        const box={x:tx-3,y:ty-8,w:tw,h:16};
        if(box.x<1||box.y<0||box.y+box.h>height||box.x+box.w>width)continue;
        if(!active&&drawnLabels.some(b=>box.x<b.x+b.w&&box.x+box.w>b.x&&box.y<b.y+b.h&&box.y+box.h>b.y))continue;
        drawnLabels.push(box);
        ctx.lineWidth=3.5;ctx.strokeStyle="#14212bdc";ctx.strokeText(label,tx,ty);
        ctx.fillStyle=active?"#ffe09a":"#f0f3f5";ctx.fillText(label,tx,ty);
    }
    for(const [key,start] of pulses)if(now-start>=750)pulses.delete(key);
    if(cameraTween||pulses.size&&!reducedMotion)requestDraw();
}

function markerAt(x,y) {
    let best=null, distance=Infinity;
    for(const marker of hitMarkers){
        const d=Math.hypot(x-marker.x,y-marker.y);
        if(d<=marker.r&&d<distance){best=marker;distance=d;}
    }
    return best?.group||null;
}
function countryAt(x,y) {
    if(Math.hypot(x-cx,y-cy)>radius*camera.zoom)return null;
    const pos=projection.invert([x,y]);
    return pos&&countries.find(feature=>d3.geoContains(feature,pos));
}
function showTooltip(text,x,y) {
    const tooltip=$("map-tooltip");
    if(!text){tooltip.hidden=true;return;}
    tooltip.textContent=text;tooltip.hidden=false;
    tooltip.style.left=clamp(x+13,5,width-tooltip.offsetWidth-5)+"px";
    tooltip.style.top=clamp(y-39,5,height-tooltip.offsetHeight-5)+"px";
}
function mapClick(x,y) {
    if(!countries.length)return;
    const group=markerAt(x,y);
    if(group) {
        const event=group.events.find(e=>e.id===state.selected)||group.events.slice().reverse().find(e=>e.status==="documented")||group.events.at(-1);
        selectEvent(event.id,{move:false});return;
    }
    const country=countryAt(x,y);
    if(country){
        stopPlayback();
        const items=visible().filter(e=>e.country===country.id);
        const event=items.find(e=>e.id===state.selected)||items.at(-1);
        state.country=country.id;state.selected=event?.id||null;
        updateUI(true);
    }
}
const pointers=new Map();
let down=null, moved=false, pinch=null,lastHover=0;
canvas.addEventListener("pointerdown",e=>{
    if(e.button!==0&&e.pointerType==="mouse")return;
    canvas.setPointerCapture(e.pointerId);
    const p={x:e.clientX,y:e.clientY};
    pointers.set(e.pointerId,p);
    cameraTween=null;
    $("map-tooltip").hidden=true;
    if(pointers.size===1){down=p;moved=false;}
    else if(pointers.size===2){
        const [a,b]=[...pointers.values()];pinch={distance:Math.hypot(a.x-b.x,a.y-b.y),zoom:camera.zoom};moved=true;
    }
    canvas.classList.add("dragging");
});
canvas.addEventListener("pointermove",e=>{
    const current={x:e.clientX,y:e.clientY};
    if(pointers.has(e.pointerId)){
        const old=pointers.get(e.pointerId);
        pointers.set(e.pointerId,current);
        if(pointers.size>=2&&pinch){
            const [a,b]=[...pointers.values()];
            camera.zoom=clamp(pinch.zoom*Math.hypot(a.x-b.x,a.y-b.y)/Math.max(1,pinch.distance),.75,3.8);
        } else if(pointers.size===1&&down) {
            const dx=current.x-old.x,dy=current.y-old.y;
            if(Math.hypot(current.x-down.x,current.y-down.y)>4)moved=true;
            const degrees=180/(Math.PI*Math.max(1,radius*camera.zoom));
            camera.lon-=dx*degrees/Math.max(.5,Math.cos(camera.lat*Math.PI/180));
            camera.lat=clamp(camera.lat+dy*degrees,-85,85);
        }
        requestDraw();return;
    }
    if(e.pointerType!=="mouse"||performance.now()-lastHover<65)return;
    lastHover=performance.now();
    const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
    const marker=markerAt(x,y);
    if(marker){canvas.style.cursor="pointer";showTooltip(`${marker.label} · ${marker.events.length} occurrence${marker.events.length===1?"":"s"}`,x,y);return;}
    const country=countryAt(x,y);
    if(country){
        canvas.style.cursor="pointer";
        const year=firstByCountry.get(country.id);
        showTooltip(`${country.properties.name} · ${year&&year<=state.year?"First evidence: "+year:"No dated musical evidence by "+state.year}`,x,y);
    }else{canvas.style.cursor="grab";showTooltip(null);}
});
function endPointer(e) {
    if(!pointers.has(e.pointerId))return;
    pointers.delete(e.pointerId);
    if(pointers.size===0){
        canvas.classList.remove("dragging");
        if(!moved&&e.type==="pointerup"){
            const rect=canvas.getBoundingClientRect();
            mapClick(e.clientX-rect.left,e.clientY-rect.top);
        }
        down=null;pinch=null;
    }else{down=[...pointers.values()][0];pinch=null;moved=true;}
}
canvas.addEventListener("pointerup",endPointer);
canvas.addEventListener("pointercancel",endPointer);
canvas.addEventListener("lostpointercapture",endPointer);
canvas.addEventListener("pointerleave",()=>showTooltip(null));
function zoomBy(multiplier){cameraTween=null;camera.zoom=clamp(camera.zoom*multiplier,.75,3.8);requestDraw();}
canvas.addEventListener("wheel",e=>{e.preventDefault();zoomBy(Math.exp(-clamp(e.deltaY,-150,150)*.002));},{passive:false});
canvas.addEventListener("keydown",e=>{
    const keys=["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","+","=","-","Home"];
    if(!keys.includes(e.key))return;e.preventDefault();cameraTween=null;
    if(e.key==="ArrowLeft")camera.lon-=10;
    if(e.key==="ArrowRight")camera.lon+=10;
    if(e.key==="ArrowUp")camera.lat=clamp(camera.lat+7,-85,85);
    if(e.key==="ArrowDown")camera.lat=clamp(camera.lat-7,-85,85);
    if(e.key==="+"||e.key==="=")zoomBy(1.2);
    if(e.key==="-")zoomBy(1/1.2);
    if(e.key==="Home")resetCamera();
    requestDraw();
});
$("zoom-in").addEventListener("click",()=>zoomBy(1.25));
$("zoom-out").addEventListener("click",()=>zoomBy(.8));
$("reset-camera").addEventListener("click",resetCamera);

const laneOrder=["russian","hebrew","georgian","greek","margarit","sevgili","menderes","zar","tamo","latvian","ladino"];
const graphNotes={
    unknown:"The shared antecedent is unknown. The Serbian tunes are separate early recordings; a dotted link marks their partial melodic relationship.",
    russian:"A Russian-origin hypothesis is plausible from the earliest recordings, but the dashed links are not proven borrowing routes.",
    slavic:"An older common Slavic tune could explain the parallel versions without making the Russian romance the original composition.",
    hub:"Constantinople may have been a transmission hub for Greek, Turkish, Sephardic and Balkan repertoire. The routes remain hypothetical."
};
const branchEntries=new Map(branches.map(b=>[b.id,events.filter(e=>e.branch===b.id).sort((a,c)=>a.year-c.year)]));
let graphScale=1,graphFit="width",graphBranches=[],graphRows=[],graphLayoutFrame=0;

function inlineEventDetails(e) {
    const links=[...new Set(e.sources)].map(sourceLink).join("");
    const media=mediaLinks(e);
    return `<div class="graph-detail"><p><strong>${esc(e.title)}</strong></p><p>${esc(e.date)} · ${esc(e.place)}<br>${esc(statuses[e.status])} · ${esc(kinds[e.kind])}</p>${e.catalog?`<p>${esc(e.catalog)}</p>`:""}<p>${esc(e.note)}</p>${media}${links?`<ul class="event-sources">${links}</ul>`:""}${e.coords?`<button data-globe-event="${esc(e.id)}">Show on globe</button>`:""}</div>`;
}

function buildLineage() {
    const graph=$("lineage-graph");
    const rootName={unknown:"Unknown antecedent",russian:"Russian antecedent?",slavic:"Common Slavic ancestor?",hub:"Early circulation hub?"}[state.hypothesis];
    const openNodes=new Set([...graph.querySelectorAll("details[open]")].map(e=>e.id));
    const cells=years.map((year,i)=>{
        const inner=laneOrder.map(id=>{
            const b=branchById.get(id), entries=branchEntries.get(id), first=entries[0];
            const header=first.year===year?`<details class="graph-node graph-branch" id="branch-${id}" data-branch="${id}" style="--branch:${b.color}" ${openNodes.has("branch-"+id)?"open":""}>
                <summary>${esc(b.label)}<small>${esc(b.name)} · ${esc(first.date)}</small></summary>
                <div class="graph-detail"><p>Earliest catalogue witness: ${esc(first.date)}. ${entries.length} occurrences, ${first.year}–${entries.at(-1).year}.</p><p>${esc(first.note)}</p><ul class="event-sources">${first.sources.map(sourceLink).join("")}</ul></div></details>`:"";
            const list=entries.filter(e=>e.year===year).map(e=>`<details class="graph-node graph-event" id="node-${e.id}" data-event-id="${e.id}" style="--branch:${b.color}" ${openNodes.has("node-"+e.id)?"open":""}><summary title="${esc(e.date+" · "+e.title+" · "+e.artist)}"><i class="branch-dot"></i><span>${esc(e.artist)}</span></summary>${inlineEventDetails(e)}</details>`).join("");
            return `<div class="graph-cell" data-lane="${id}">${header}${list}</div>`;
        }).join("");
        const gap=i===years.length-1?0:Math.min(42,(years[i+1]-year-1)*3);
        return `<div class="lineage-year" data-year="${year}" style="margin-bottom:${gap}px"><time>${year}</time>${inner}</div>`;
    }).join("");
    graph.innerHTML=`<svg class="lineage-svg" id="lineage-edges" aria-hidden="true"></svg><div class="lineage-root-row"><details class="graph-node graph-root-node" id="lineage-root" ${openNodes.has("lineage-root")?"open":""}><summary>${rootName}</summary><div class="graph-detail">${esc(graphNotes[state.hypothesis])}</div></details></div>${cells}`;
    graphEvents=[...graph.querySelectorAll(".graph-event")];
    graphBranches=[...graph.querySelectorAll(".graph-branch")];
    graphRows=[...graph.querySelectorAll(".lineage-year")];
    for(const node of graph.querySelectorAll("details")){
        node.addEventListener("toggle",scheduleLineageLayout);
        node.querySelector("summary").addEventListener("click",()=>{
            if(node.open)return;
            if(node.dataset.eventId)selectEvent(node.dataset.eventId,{move:false});
            if(graphScale<.85){
                zoomLineage(1/graphScale);
                requestAnimationFrame(()=>node.scrollIntoView({block:"nearest",inline:"nearest"}));
            }
        });
    }
    lastGraphHypothesis=state.hypothesis;
    $("hypothesis-note").textContent=graphNotes[state.hypothesis];
    scheduleLineageLayout();
}

function layoutLineage() {
    graphLayoutFrame=0;
    if(state.view!=="lineage")return;
    const graph=$("lineage-graph"),scroll=$("lineage-scroll"),svg=$("lineage-edges");
    if(!svg||!scroll.clientWidth)return;
    const W=graph.offsetWidth,H=graph.offsetHeight,box=graph.getBoundingClientRect();
    const rect=node=>{
        const r=node.getBoundingClientRect();
        return {x:(r.left-box.left+r.width/2)/graphScale,y:(r.top-box.top)/graphScale,bottom:(r.bottom-box.top)/graphScale};
    };
    const roots=new Map(graphBranches.map(n=>[n.dataset.branch,rect(n)]));
    const root=rect($("lineage-root"));
    const paths=[];
    const edge=(x1,y1,x2,y2,color,solid)=>{
        const mid=Math.min(y2-4,y1+Math.max(8,(y2-y1)*.52));
        paths.push(`<path d="M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="1.7" opacity=".8" ${solid?"":'stroke-dasharray="4 4"'}/>`);
    };
    for(const b of branches){
        const p=roots.get(b.id),entries=branchEntries.get(b.id);
        const end=rect($("node-"+entries.at(-1).id)).bottom;
        paths.push(`<path d="M ${p.x} ${p.bottom} V ${Math.max(end,p.bottom)}" stroke="${b.color}" stroke-opacity=".38" stroke-width="1.5" fill="none"/>`);
        let parent=b.parent;
        if(state.hypothesis==="russian"&&parent==="root"&&b.id!=="russian")parent="russian";
        if(state.hypothesis==="hub"&&["margarit","ladino","zar","tamo"].includes(b.id))parent="greek";
        const from=parent==="root"?root:roots.get(parent);
        const y1=parent==="root"?from.bottom:Math.max(from.bottom,Math.min(p.y-14,rect($("node-"+branchEntries.get(parent).at(-1).id)).bottom));
        edge(from.x,Math.min(y1,p.y-4),p.x,p.y,b.color,b.relation==="adaptation");
    }
    const zar=roots.get("zar"),tamo=roots.get("tamo");
    paths.push(`<path d="M ${zar.x} ${zar.y+12} H ${tamo.x} V ${tamo.y+12}" fill="none" stroke="#89b7df" stroke-dasharray="4 3" stroke-width="1.5"><title>Partial melodic relationship</title></path>`);
    svg.setAttribute("width",W);svg.setAttribute("height",H);
    svg.innerHTML=paths.join("");
    if(graphFit)graphScale=clamp(graphFit==="all"?Math.min(scroll.clientWidth/W,scroll.clientHeight/H):scroll.clientWidth/W,graphFit==="all"?.08:.5,1.3);
    graph.style.transform=`scale(${graphScale})`;
    $("lineage-size").style.width=Math.ceil(W*graphScale)+"px";
    $("lineage-size").style.height=Math.ceil(H*graphScale)+"px";
    $("lineage-zoom").textContent=Math.round(graphScale*100)+"%";
}

function scheduleLineageLayout() {
    if(!graphLayoutFrame)graphLayoutFrame=requestAnimationFrame(layoutLineage);
}

function zoomLineage(factor) {
    const scroll=$("lineage-scroll");
    const oldScale=graphScale,x=(scroll.scrollLeft+scroll.clientWidth/2)/oldScale,y=(scroll.scrollTop+scroll.clientHeight/2)/oldScale;
    graphFit=null;graphScale=clamp(graphScale*factor,.08,2.2);
    // Keep coordinates consistent while measuring the old transformed diagram.
    $("lineage-graph").style.transform=`scale(${graphScale})`;
    layoutLineage();
    scroll.scrollLeft=x*graphScale-scroll.clientWidth/2;scroll.scrollTop=y*graphScale-scroll.clientHeight/2;
}

function renderLineage() {
    if(lastGraphHypothesis!==state.hypothesis||!graphEvents.length)buildLineage();
    for(const node of graphEvents){
        const e=byId.get(node.dataset.eventId);
        node.classList.toggle("future",e.year>state.year);
        node.classList.toggle("filtered",!matches(e));
        node.classList.toggle("uncertain",e.status!=="documented");
        node.classList.toggle("selected",e.id===state.selected);
    }
    for(const node of graphBranches){
        const entries=branchEntries.get(node.dataset.branch);
        node.classList.toggle("future",entries[0].year>state.year);
        node.classList.toggle("filtered",!entries.some(matches));
    }
    for(const row of graphRows)row.classList.toggle("current",+row.dataset.year===state.year);
}

function renderCatalogue() {
    const query=state.query.toLocaleLowerCase().trim();
    const result=filtered().filter(e=>!query||[e.title,e.artist,e.place,e.date,e.catalog,e.note,branchById.get(e.branch).name].some(s=>s?.toLocaleLowerCase().includes(query)));
    const key=result.map(e=>e.id).join(",")+"|"+state.year+"|"+state.selected;
    if(lastCatalogueKey===key)return;
    lastCatalogueKey=key;
    $("catalogue-count").textContent=`${result.length} matches · ${result.filter(e=>e.year<=state.year).length} by ${state.year} · Select a future occurrence to jump to its year`;
    const list=$("catalogue-list"),scroll=list.scrollTop;
    list.innerHTML=result.length?result.map(e=>{
        const b=branchById.get(e.branch);
        return `<button class="catalogue-item ${e.id===state.selected?"selected":""} ${e.year>state.year?"future":""}" data-event="${esc(e.id)}"><span class="catalogue-year">${e.year}</span><span><strong>${esc(e.title)}</strong><small>${esc(e.artist)} · ${esc(e.place)}</small></span><span class="catalogue-type"><span class="branch-dot" style="--branch:${b.color}"></span> ${esc(b.name)}<small>${esc(kinds[e.kind])}</small></span></button>`;
    }).join(""):'<p class="empty-state">No matching entries. Try a different filter or search.</p>';
    list.scrollTop=scroll;
}

for(const name of new Set(branches.map(b=>b.name))){
    const option=document.createElement("option");option.value=name;option.textContent=name;$("tradition-filter").append(option);
}
for(const year of years){
    const button=document.createElement("button");
    button.className="timeline-dot";button.style.left=(year-minYear)/(maxYear-minYear)*100+"%";
    const entries=events.filter(e=>e.year===year);
    button.title=entries.map(e=>e.date+" — "+e.title).join("\n");
    button.setAttribute("aria-label",year+": "+entries.length+" occurrence"+(entries.length===1?"":"s"));
    button.addEventListener("click",()=>{
        stopPlayback();setYear(year);
        if(state.view==="lineage"){
            const node=state.selected&&$("node-"+state.selected);
            if(node){node.open=true;scheduleLineageLayout();requestAnimationFrame(()=>node.scrollIntoView({block:"nearest",inline:"nearest"}));}
        }
    });
    $("timeline-dots").append(button);timelineDots.set(year,button);
}
const bibliographyURLs=new Set();
$("bibliography").innerHTML=Object.keys(sources).filter(key=>{
    const link=resolveLink(...sources[key]);
    if(!link||bibliographyURLs.has(link[1]))return false;
    bibliographyURLs.add(link[1]);return true;
}).map(sourceLink).join("");
$("year-range").addEventListener("input",e=>{const year=+e.target.value;stopPlayback();setYear(year,{move:false});});
$("year-range").addEventListener("change",()=>{const event=selectedEvent();if(event?.coords&&state.follow)focusCamera(event.coords);});
$("play").addEventListener("click",togglePlayback);
$("step-back").addEventListener("click",()=>step(-1));
$("step-forward").addEventListener("click",()=>step(1));
$("follow-camera").addEventListener("change",e=>{state.follow=e.target.checked;if(!state.follow)cameraTween=null;});
$("play-mode").addEventListener("change",e=>{state.mode=e.target.value;if(state.playing){clearTimeout(timer);schedulePlayback();}});
$("tradition-filter").addEventListener("change",e=>{stopPlayback();state.tradition=e.target.value;resetSelection();});
$("evidence-filter").addEventListener("change",e=>{stopPlayback();state.evidence=e.target.value;resetSelection();});
$("hypothesis").addEventListener("change",e=>{state.hypothesis=e.target.value;renderLineage();});
$("lineage-zoom-in").addEventListener("click",()=>zoomLineage(1.25));
$("lineage-zoom-out").addEventListener("click",()=>zoomLineage(.8));
$("lineage-fit-width").addEventListener("click",()=>{graphFit="width";layoutLineage();});
$("lineage-fit-all").addEventListener("click",()=>{graphFit="all";layoutLineage();$("lineage-scroll").scrollTo(0,0);});
$("lineage-scroll").addEventListener("wheel",e=>{if(e.ctrlKey||e.metaKey){e.preventDefault();zoomLineage(e.deltaY<0?1.12:1/1.12);}},{passive:false});
new ResizeObserver(scheduleLineageLayout).observe($("lineage-scroll"));
new ResizeObserver(layoutTimelineDots).observe($("timeline-dots"));
$("catalogue-search").addEventListener("input",e=>{state.query=e.target.value;renderCatalogue();});
for(const button of document.querySelectorAll(".tab")){
    button.addEventListener("click",()=>changeView(button.dataset.view));
    button.addEventListener("keydown",e=>{
        if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
        e.preventDefault();const views=["globe","lineage","catalogue"],index=views.indexOf(state.view);
        const view=e.key==="Home"?views[0]:e.key==="End"?views[2]:views[(index+(e.key==="ArrowRight"?1:2))%3];
        changeView(view);$("tab-"+view).focus();
    });
}
document.addEventListener("click",e=>{
    const globeButton=e.target.closest("[data-globe-event]");
    if(globeButton){changeView("globe");selectEvent(globeButton.dataset.globeEvent);return;}
    const button=e.target.closest("[data-event]");
    if(button){
        selectEvent(button.dataset.event,{keepCountry:!!button.closest("#event-panel")});
        if(state.view==="lineage"){const node=$("node-"+button.dataset.event);if(node){node.open=true;scheduleLineageLayout();requestAnimationFrame(()=>node.scrollIntoView({block:"nearest",inline:"nearest"}));}}
    }
});
new ResizeObserver(resizeGlobe).observe($("view-globe"));
changeView(state.view);
fetch("countries.json").then(response=>{
    if(!response.ok)throw new Error("Country data unavailable");
    return response.json();
}).then(data=>{
    countries=data.features;countryById=new Map(countries.map(f=>[f.id,f]));
    $("globe-loading").hidden=true;resizeGlobe();
}).catch(error=>{
    console.error(error);
    $("globe-loading").textContent="Country borders could not load. The lineage and catalogue are still available.";
});
