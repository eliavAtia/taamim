"use strict";
const byId = id => document.getElementById(id);
const modelNames = ["A", "I", "J", "K", "Hybrid", "Hybrid-DBA"];
const fieldNames = {direction:"כיוון",range:"מנעד",warp:"עיוות יישור",endpoints:"פתיחה וסיום",middle:"אמצע",opening:"פתיחה",ending:"סיום",transition:"מעברים",coverage:"כיסוי",derivative:"שינוי גובה",turning:"נקודות מפנה",guard:"שער קיצור"};
const palette = {attempt:"#ffad92",reference:"#77ded3",alternate:"#c5baff"};
let library, result, active = "I", selectedCase = [], serial = 0;

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function selectRows(select, entries, chosen) {
  select.replaceChildren(...entries.map(item => {
    const opt = el("option", item.name);
    opt.value = item.id;
    return opt;
  }));
  if (chosen && entries.some(item => item.id === chosen)) select.value = chosen;
}
function say(text) {
  byId("message").hidden = !text;
  byId("message").textContent = text || "";
}
function tropeName(id) { return library.tropes.find(item => item.id === id)?.name || id || "מקומי"; }
function matchesDataset(item, filter) {
  if (filter === "all") return true;
  if (filter === "independent:valid") return item.dataset === "independent" && item.label === "valid";
  if (filter === "independent:invalid") return item.dataset === "independent" && item.label === "invalid";
  return item.dataset === filter;
}
function formatAttemptLabel(item) {
  if (item.dataset === "independent") {
    const tag = item.label === "invalid" ? "שגוי" : "תקין";
    return `${item.name} · ${tropeName(item.trope)} · ${tag} (${item.category || ""})`;
  }
  return `${item.name} · ${tropeName(item.trope)}`;
}
function choices(preserve) {
  const trope = byId("trope").value;
  const dataset = byId("dataset") ? byId("dataset").value : "all";
  const ref = preserve ? byId("reference").value : "frozen";
  const attempt = preserve ? byId("attempt").value : null;
  const pool = library.attempts.filter(item => matchesDataset(item, dataset));
  const sorted = [...pool].sort((a,b) => Number(b.trope === trope) - Number(a.trope === trope) || Number(b.dataset === "independent") - Number(a.dataset === "independent") || Number(b.partition === "test") - Number(a.partition === "test"));
  selectRows(byId("reference"), library.references[trope], ref);
  selectRows(byId("attempt"), sorted.length ? sorted.map(item => ({id:item.id, name:formatAttemptLabel(item)})) : [{id:"", name:"אין הקלטות במאגר שנבחר"}], attempt);
  filterCases();
}
function filterCases() {
  const type = byId("case-type").value;
  const target = byId("trope").value;
  const dataset = byId("dataset") ? byId("dataset").value : "all";
  const wantDataset = dataset.startsWith("independent") ? "independent" : (dataset === "owner-split" ? "owner-split" : null);
  selectedCase = library.cases.filter(item => item.type === type && item.targetTropeId === target && item.configuration === active && (!wantDataset || item.dataset === wantDataset));
  const entries = selectedCase.map((item, index) => ({id:String(index),name:`${item.segmentId} · ${item.dataset === "independent" ? "עצמאי" : "מקורי"} · ${tropeName(item.actualTropeId)} · ${item.score}`}));
  selectRows(byId("case"), entries.length ? entries : [{id:"",name:"אין מקרים בתצורה ובטעם שנבחרו"}]);
  byId("open-case").disabled = !entries.length;
}
async function get(path) {
  const response = await fetch(path);
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(typeof payload.detail === "string" ? payload.detail : "הבקשה לא הושלמה");
  }
  return response.json();
}
async function run() {
  const token = ++serial;
  byId("run").disabled = true;
  say("מחשב השוואה");
  const params = {trope:byId("trope").value, reference:byId("reference").value, attempt:byId("attempt").value};
  try {
    const data = await get(`/api/analysis?${new URLSearchParams(params)}`);
    if (token !== serial) return;
    result = data;
    byId("attempt-audio").src = `/audio/attempt?${new URLSearchParams({attempt:params.attempt})}`;
    if (data.referenceAudioAvailable) byId("reference-audio").src = `/audio/reference?${new URLSearchParams({trope:params.trope,reference:params.reference})}`;
    else { byId("reference-audio").removeAttribute("src"); byId("reference-audio").load(); }
    byId("audio-note").textContent = data.referenceAudioAvailable ? "" : "אין הקלטה לימודית מקושרת";
    say(""); render();
  } catch (error) {
    if (token === serial) { result = null; say(error.message); render(); }
  } finally { if (token === serial) byId("run").disabled = false; }
}
function tabs() {
  byId("models").replaceChildren(...modelNames.map(name => {
    const button = el("button",name); button.type = "button";
    button.setAttribute("aria-pressed", String(active === name));
    button.onclick = () => { active = name; tabs(); filterCases(); render(); };
    return button;
  }));
}
function series(points, key, progress) {
  const duration = Math.max(1,points.at(-1)?.timestampMs || 0);
  return points.map((p,index) => [progress ? (p.timestampMs ?? index * 23) / duration : (p.timestampMs ?? index * 23) / 1000,
    (p.isVoiced ?? true) ? p[key] : null]);
}
function draw(id, lines, options) {
  const canvas = byId(id), rect = canvas.getBoundingClientRect(), scale = window.devicePixelRatio || 1;
  const w = Math.round(rect.width), h = Math.round(rect.height), ctx = canvas.getContext("2d");
  if (!w || !h) return;
  canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale); ctx.scale(scale,scale);
  const margin = {left:43,right:12,top:13,bottom:26}, xs = w - margin.left - margin.right, ys = h - margin.top - margin.bottom;
  const {dark=false, xMax=1, yMin=0, yMax=1, xTitle="", percent=false}=options;
  const tx = x => margin.left + x / xMax * xs, ty = y => margin.top + (yMax-y)/(yMax-yMin) * ys;
  ctx.direction = "ltr"; ctx.font = "11px Arial"; ctx.fillStyle = dark ? "#d1e6ea" : "#46636d";
  ctx.strokeStyle = dark ? "#2d525e" : "#dce7e4"; ctx.lineWidth=1;
  for (let i=0;i<=4;i++) {
    const v=yMin+(yMax-yMin)*i/4, y=ty(v); ctx.beginPath();ctx.moveTo(margin.left,y);ctx.lineTo(w-margin.right,y);ctx.stroke();
    ctx.textAlign="right";ctx.fillText(v.toFixed(percent || yMax-yMin<=2 ? 2 : 0),margin.left-7,y+4);
  }
  for(let i=0;i<=5;i++) {
    const v=i*xMax/5,x=tx(v);ctx.beginPath();ctx.moveTo(x,margin.top);ctx.lineTo(x,h-margin.bottom);ctx.stroke();
    ctx.textAlign="center";ctx.fillText(percent ? `${i*20}%` : v.toFixed(1),x,h-9);
  }
  if(xTitle){ctx.textAlign="left";ctx.fillText(xTitle,2,h-9);}
  ctx.save();ctx.beginPath();ctx.rect(margin.left,margin.top,xs,ys);ctx.clip();
  for (const line of lines) {
    ctx.strokeStyle=line.color;ctx.lineWidth=line.width||2;ctx.setLineDash(line.dash||[]);
    ctx.beginPath();let gap=true;
    for (const [x,y] of line.data) {
      if (!Number.isFinite(y) || !Number.isFinite(x)) { gap=true; continue; }
      if(gap) ctx.moveTo(tx(x),ty(y)); else ctx.lineTo(tx(x),ty(y)); gap=false;
    }
    ctx.stroke();
  }
  ctx.restore();
}
function bars(host, entries, limit) {
  host.replaceChildren(...entries.map(([name,value]) => {
    const row=el("div",undefined,"meter-row"), progress=el("progress");
    progress.max=limit; progress.value=value===null ? 0 : value;
    progress.setAttribute("aria-label",name);
    row.append(el("span",name),progress,el("b",value===null ? "—" : limit===1 ? `${Math.round(value*100)}%` : value.toFixed(1)));
    return row;
  }));
}
function render() {
  if (!result) {
    ["metrics","coverage","penalties","scores"].forEach(id=>byId(id).replaceChildren());
    ["pitch","alignment","confidence"].forEach(id=>draw(id,[],{dark:id==="pitch"}));
    return;
  }
  const score=result.scores[active], guide=result.views[score.method], other=result.views[score.method==="single"?"dba":"single"];
  const key=byId("units").value, overlay=byId("overlay").checked && key==="semitoneRel";
  byId("alternative-legend").hidden=!overlay;
  const points=result.attemptContour.points;
  const curves=[{data:series(points,key,true),color:palette.attempt},{data:series(guide.referencePoints,key,true),color:palette.reference}];
  if(overlay && other) curves.push({data:series(other.referencePoints,key,true),color:palette.alternate,dash:[5,4],width:1.6});
  const y=curves.flatMap(line=>line.data.map(point=>point[1])).filter(Number.isFinite);
  const min=y.length?Math.min(...y):0,max=y.length?Math.max(...y):1,padding=Math.max(1,(max-min)*.1);
  draw("pitch",curves,{dark:true,yMin:min-padding,yMax:max+padding,percent:true,xTitle:key==="f0Hz"?"Hz":"ST"});
  draw("alignment",[{data:[[0,0],[1,1]],color:"#8ea0a8",dash:[4,4]},
    {data:guide.coverage.path.map(([x,y])=>[y,x]),color:"#00786f"}],{percent:true});
  draw("confidence",[{data:points.map((p,i)=>[(p.timestampMs??i*23)/1000,p.confidence]),color:"#00786f"}],
    {xMax:Math.max(1,(points.at(-1)?.timestampMs||0)/1000),xTitle:"s",yMax:1});
  const metrics=[["ציון DTW",score.production.accuracyScore],["ציון ניסויי",score.score],["דיוק קצב",score.production.timingAccuracy],["מרחק DTW",score.production.dtwDistance]];
  byId("metrics").replaceChildren(...metrics.map(([label,v])=>{const d=el("div",label,"metric");d.append(el("strong",String(v)));return d;}));
  bars(byId("coverage"),guide.coverage.sections.map(s=>[fieldNames[s.section],s.support]),1);
  const penalties=Object.entries(score.penalties);
  if(score.guardPenalty)penalties.push(["guard",score.guardPenalty]);
  if(penalties.length) bars(byId("penalties"),penalties.map(([k,v])=>[fieldNames[k]||k,v]),Math.max(20,...penalties.map(x=>x[1])));
  else byId("penalties").replaceChildren(el("span","אין ניכוי נוסף בתצורה הזו","muted"));
  byId("scores").replaceChildren(...modelNames.map(name=>{
    const item=result.scores[name], tr=el("tr");
    [name,item.method==="dba"?"DBA":"יחיד",item.production.accuracyScore,item.score,item.threshold].forEach(v=>tr.append(el("td",v)));
    tr.append(el("td",item.passed?"עבר":"נדחה",item.passed?"passed":"failed"));return tr;
  }));
}
async function initialize() {
  tabs();
  try {
    library=await get("/api/library");
    selectRows(byId("trope"),library.tropes);
    choices(false);
    byId("health").textContent=`${library.attempts.length} ביצועים בספרייה`;
    byId("trope").onchange=()=>choices(false);
    if(byId("dataset")) byId("dataset").onchange=()=>choices(false);
    byId("case-type").onchange=filterCases;
    byId("run").onclick=run;
    ["units","overlay"].forEach(id=>byId(id).onchange=render);
    byId("open-case").onclick=()=>{const row=selectedCase[Number(byId("case").value)];if(row){if(byId("dataset")&&!byId("attempt").querySelector(`option[value="${row.segmentId}"]`)){byId("dataset").value="all";choices(false);}byId("attempt").value=row.segmentId;byId("reference").value="frozen";run();}};
    new ResizeObserver(()=>render()).observe(byId("pitch"));
    await run();
  } catch (error) { byId("health").textContent="הספרייה לא זמינה"; say(error.message); }
}
initialize();
