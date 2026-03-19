/**
 * build-network-viz.js
 * White-theme causal graph: D3 force-directed, curved edges with arrowheads.
 * Merges predictions + compressed_norm + ceo_cto_scores.
 */

import { readFileSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const predictions = JSON.parse(readFileSync(path.join(ROOT, "data/predictions.json"), "utf-8"));
const compressed  = JSON.parse(readFileSync(path.join(ROOT, "candidates_compressed_norm.json"), "utf-8"));
const ceoCtoDB    = JSON.parse(readFileSync(path.join(ROOT, "data/ceo_cto_scores.json"), "utf-8"));

const byName = {};
for (const c of compressed)          byName[c.name] = { ...byName[c.name], ...c };
for (const p of predictions)         byName[p.name] = { ...byName[p.name], ...p };
for (const r of ceoCtoDB.candidates) byName[r.name] = { ...byName[r.name],
  ceo_total: r.ceo_total, cto_total: r.cto_total,
  ceo_rank: r.ceo_rank, cto_rank: r.cto_rank,
  ceo_scores: r.ceo_scores, cto_scores: r.cto_scores };

const candidates = Object.values(byName).filter(c => c.acceptance_probability != null);
const sorted = [...candidates].sort((a, b) => b.acceptance_probability - a.acceptance_probability);
sorted.forEach((c, i) => { byName[c.name].rank = i + 1; c.rank = i + 1; });

const SELECT_TOP = 20;

// Directed links: only same-college edges (same-tier removed — too crowded)
// Arrow: higher prob (lower rank) → lower prob (higher rank)
const links = [];
for (let i = 0; i < candidates.length; i++) {
  for (let j = i + 1; j < candidates.length; j++) {
    const a = candidates[i], b = candidates[j];
    if (!a.college_id || a.college_id !== b.college_id) continue;
    const src = a.rank < b.rank ? a : b;
    const tgt = a.rank < b.rank ? b : a;
    links.push({ source: src.name, target: tgt.name, type: "same_college", strength: 0.15 });
  }
}

const graphData = JSON.stringify({ nodes: candidates, links });

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Candidate Causal Web — EF Hackathon</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{background:#07090f;color:#e2e8f0;font-family:'Segoe UI',system-ui,sans-serif;overflow:hidden;height:100vh}
#canvas{width:100vw;height:100vh;display:block;cursor:default}

#tooltip{
  position:fixed;pointer-events:none;
  background:#0f1624f0;border:1px solid #1e3a5f;
  border-radius:10px;padding:11px 15px;font-size:11px;
  max-width:230px;line-height:1.5;
  box-shadow:0 4px 24px #000a;
  opacity:0;transition:opacity .12s;z-index:10;color:#e2e8f0;
}
#tooltip .tt-name{font-size:13px;font-weight:700;color:#f8fafc;margin-bottom:3px}
#tooltip .tt-prob{font-size:21px;font-weight:900;margin-bottom:3px}
#tooltip .tt-line{color:#4a6080;font-size:10px}

#panel{
  position:fixed;right:0;top:0;width:350px;height:100vh;
  background:#0c1220;border-left:1px solid #1a2e4a;
  overflow-y:auto;padding:22px 20px;
  transform:translateX(100%);transition:transform .28s cubic-bezier(.4,0,.2,1);
  z-index:20;box-shadow:-8px 0 40px #00000060;
}
#panel.open{transform:translateX(0)}
#panel::-webkit-scrollbar{width:3px}
#panel::-webkit-scrollbar-thumb{background:#1e3a5f;border-radius:2px}
.panel-close{position:absolute;top:14px;right:16px;cursor:pointer;color:#4a6080;font-size:18px}
.panel-close:hover{color:#f8fafc}
.p-name{font-size:16px;font-weight:800;color:#f8fafc;margin-bottom:2px}
.p-sub{font-size:11px;color:#4a6080;margin-bottom:12px}
.p-prob{font-size:38px;font-weight:900;line-height:1;margin-bottom:4px}
.p-verdict{font-size:11px;color:#8ba0b8;line-height:1.7;border-left:3px solid #1a2e4a;padding-left:9px;margin-bottom:14px;font-style:italic}
.section{margin-bottom:13px}
.section-title{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#4a6080;margin-bottom:6px}
.score-row{display:flex;align-items:center;gap:6px;margin:3px 0}
.score-label{font-size:10px;color:#6a85a0;flex:1}
.score-bar-wrap{width:86px;height:5px;background:#111c2e;border-radius:3px}
.score-bar{height:100%;border-radius:3px}
.score-val{font-size:10px;font-weight:700;min-width:26px;text-align:right}
.badge{display:inline-block;font-size:9px;font-weight:700;padding:2px 8px;border-radius:4px;letter-spacing:.4px;margin:2px 2px 2px 0}
.badge-green{background:#00ff8822;color:#00ff88;border:1px solid #00ff8855}
.badge-blue{background:#38bdf822;color:#38bdf8;border:1px solid #38bdf855}
.badge-purple{background:#c084fc22;color:#c084fc;border:1px solid #c084fc55}
.badge-yellow{background:#fbbf2422;color:#fbbf24;border:1px solid #fbbf2455}
.badge-gray{background:#1e293b;color:#64748b;border:1px solid #2a3a50}
.reason-list{list-style:none;padding:0}
.reason-list li{font-size:10.5px;color:#8ba0b8;line-height:1.6;padding:4px 0;border-bottom:1px solid #111c2e}
.reason-list li:last-child{border-bottom:none}
.strength-li::before{content:"✦ ";color:#00ff88}
.concern-li::before{content:"⚠ ";color:#ff4d6d}

#legend{
  position:fixed;left:16px;bottom:16px;
  background:#0c1220ee;border:1px solid #1a2e4a;
  border-radius:10px;padding:12px 16px;font-size:10px;
  box-shadow:0 2px 16px #00000040;z-index:5;
}
.leg-title{font-size:9px;font-weight:700;color:#4a6080;letter-spacing:1px;text-transform:uppercase;margin-bottom:7px}
.leg-row{display:flex;align-items:center;gap:8px;margin:4px 0;color:#6a85a0}
.leg-dot{width:11px;height:11px;border-radius:50%;flex-shrink:0}
.leg-sep{border:none;border-top:1px solid #1a2e4a;margin:6px 0}

#topbar{
  position:fixed;top:0;left:0;right:0;
  padding:10px 20px;display:flex;align-items:center;gap:10px;
  background:linear-gradient(#07090ff5 72%,#07090f00);
  z-index:5;pointer-events:none;
}
#topbar h1{font-size:14px;font-weight:800;letter-spacing:-.3px;color:#f8fafc}
#topbar .sub{font-size:11px;color:#4a6080;margin-right:6px}
.filter-btn{pointer-events:all;background:#0f1624;border:1px solid #1a2e4a;color:#6a85a0;
  padding:4px 13px;border-radius:20px;font-size:10px;cursor:pointer;font-weight:600;
  transition:all .15s;box-shadow:0 1px 4px #00000030}
.filter-btn:hover{border-color:#38bdf8;color:#38bdf8}
.filter-btn.active{background:#0ea5e9;color:#fff;border-color:#0ea5e9;box-shadow:0 0 12px #0ea5e960}
</style>
</head>
<body>

<div id="topbar">
  <h1>Candidate Causal Web</h1>
  <span class="sub">52 candidates · drag · click to inspect</span>
  <button class="filter-btn active" onclick="setFilter('all',this)">All</button>
  <button class="filter-btn" onclick="setFilter('selected',this)">Selected (top 20)</button>
  <button class="filter-btn" onclick="setFilter('human',this)">In-person</button>
  <button class="filter-btn" onclick="setFilter('ceo',this)">CEO top 10</button>
  <button class="filter-btn" onclick="setFilter('cto',this)">CTO top 10</button>
  <span style="width:1px;height:16px;background:#e2e8f0;display:inline-block;margin:0 4px"></span>
  <button class="filter-btn" id="edge-toggle" onclick="toggleEdges(this)">Hide edges</button>
</div>

<svg id="canvas"></svg>

<div id="tooltip">
  <div class="tt-name" id="tt-name"></div>
  <div class="tt-prob" id="tt-prob"></div>
  <div class="tt-line" id="tt-line"></div>
</div>

<div id="panel">
  <span class="panel-close" onclick="closePanel()">✕</span>
  <div id="panel-content"></div>
</div>

<div id="legend">
  <div class="leg-title">Legend</div>
  <div class="leg-row"><div class="leg-dot" style="background:#001a0d;border:2.5px solid #00ff88;box-shadow:0 0 6px #00ff8866"></div> Selected (top 20)</div>
  <div class="leg-row"><div class="leg-dot" style="background:#001020;border:2px solid #38bdf8"></div> In contention</div>
  <div class="leg-row"><div class="leg-dot" style="background:#0d1220;border:1.5px solid #2a3a50"></div> Not selected</div>
  <div class="leg-row"><div class="leg-dot" style="background:none;border:2px dashed #fbbf24;width:11px;height:11px"></div> Met in-person</div>
  <hr class="leg-sep">
  <div class="leg-title">Tier arc (top of node)</div>
  <div class="leg-row"><div class="leg-dot" style="background:#00ff88;border-radius:2px;height:5px"></div> T1 (IIT/AIIMS)</div>
  <div class="leg-row"><div class="leg-dot" style="background:#38bdf8;border-radius:2px;height:5px"></div> T2 (NIT/BITS)</div>
  <div class="leg-row"><div class="leg-dot" style="background:#fbbf24;border-radius:2px;height:5px"></div> T3 (Other)</div>
  <div class="leg-row"><div class="leg-dot" style="background:#c084fc;border-radius:2px;height:5px"></div> Intl</div>
  <hr class="leg-sep">
  <div class="leg-row" style="font-size:9.5px">
    <svg width="28" height="12" style="background:transparent"><path d="M2,6 Q11,2 20,6" fill="none" stroke="#2a5080" stroke-width="1.5"/><polygon points="20,3 27,6 20,9" fill="#2a5080"/></svg>
    Same college →
  </div>
  <div style="font-size:9px;color:#2a3a50;margin-top:6px">Node size = acceptance prob</div>
</div>

<script src="https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js"></script>
<script>
const RAW = ${graphData};
const SELECT_TOP = ${SELECT_TOP};

const esc = s => String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");

function nodeRadius(d) { return 6 + (d.acceptance_probability || 0) * 34; }
function nodeFill(d) {
  if (d.rank <= SELECT_TOP)     return "#001a0d";   // deep dark green
  if (d.rank <= SELECT_TOP * 2) return "#001020";   // deep dark blue
  return "#0d1220";
}
function nodeStroke(d) {
  if (d.rank <= SELECT_TOP)     return "#00ff88";   // bright neon green
  if (d.rank <= SELECT_TOP * 2) return "#38bdf8";   // bright sky blue
  return "#2a3a50";
}
function nodeStrokeW(d) { return d.rank <= SELECT_TOP ? 2.5 : 1.5; }
function probColor(p) {
  if (p >= .55) return "#00ff88";
  if (p >= .35) return "#fbbf24";
  return "#ff4d6d";
}
function barColor(v, max) {
  const r = v/max;
  if (r >= .7) return "#00ff88";
  if (r >= .5) return "#fbbf24";
  return "#ff4d6d";
}
const TIER_COLOR = { T1:"#00ff88", T2:"#38bdf8", T3:"#fbbf24", Intl:"#c084fc" };

// ── Filter ────────────────────────────────────────────────────────
let activeFilter = "all";
function setFilter(f, btn) {
  activeFilter = f;
  document.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  updateVisibility();
}
function isVisible(d) {
  if (activeFilter === "all")      return true;
  if (activeFilter === "selected") return d.rank <= SELECT_TOP;
  if (activeFilter === "human")    return !!d.has_human;
  if (activeFilter === "ceo")      return d.ceo_rank <= 10;
  if (activeFilter === "cto")      return d.cto_rank <= 10;
  return true;
}
function updateVisibility() {
  nodeG.selectAll(".ngroup").attr("opacity", d => isVisible(d) ? 1 : 0.07);
  linkG.selectAll("path.edge").each(function(d) {
    const sn = d.source, tn = d.target;
    d3.select(this).attr("opacity", (isVisible(sn) && isVisible(tn)) ? (d.type==="same_college"?0.6:0.3) : 0.03);
  });
}

// ── SVG ──────────────────────────────────────────────────────────
const W = window.innerWidth, H = window.innerHeight;
const svg = d3.select("#canvas").attr("width", W).attr("height", H);

// ── Defs: arrowhead markers + glow ───────────────────────────────
const defs = svg.append("defs");

// Neon glow for selected nodes
const glow = defs.append("filter").attr("id","sel-glow").attr("x","-60%").attr("y","-60%").attr("width","220%").attr("height","220%");
glow.append("feGaussianBlur").attr("in","SourceGraphic").attr("stdDeviation","6").attr("result","blur");
const gm = glow.append("feMerge");
gm.append("feMergeNode").attr("in","blur");
gm.append("feMergeNode").attr("in","SourceGraphic");

[
  { id:"arr-college", color:"#2a5080", size:7 },
].forEach(({ id, color, size }) => {
  defs.append("marker")
    .attr("id", id)
    .attr("viewBox","0 -4 10 8")
    .attr("refX", 9).attr("refY", 0)
    .attr("markerWidth", size).attr("markerHeight", size)
    .attr("orient","auto")
    .append("path")
      .attr("d","M0,-4L10,0L0,4")
      .attr("fill", color);
});

// Subtle shadow for non-selected nodes
const filt = defs.append("filter").attr("id","nshadow").attr("x","-30%").attr("y","-30%").attr("width","160%").attr("height","160%");
filt.append("feDropShadow").attr("dx","0").attr("dy","2").attr("stdDeviation","4").attr("flood-color","#00000080");

// Subtle dot grid background
const gridG = svg.append("g").attr("pointer-events","none");
for (let x=0; x<W; x+=38) for (let y=0; y<H; y+=38)
  gridG.append("circle").attr("cx",x).attr("cy",y).attr("r",0.8).attr("fill","#1a2e4a").attr("opacity","0.6");

const linkG = svg.append("g");
const nodeG = svg.append("g");

// ── Simulation ────────────────────────────────────────────────────
const SEL = SELECT_TOP;

const nodes = RAW.nodes.map((d, i) => {
  // Selected: seed in inner cluster; others: seed in outer ring
  const isSelected = d.rank <= SEL;
  const angle = (i / RAW.nodes.length) * 2 * Math.PI;
  const radius = isSelected
    ? 40 + Math.random() * 120          // inner cluster
    : 240 + Math.random() * Math.min(W, H) * 0.28; // outer ring
  return { ...d, x: W/2 + Math.cos(angle)*radius, y: H/2 + Math.sin(angle)*radius };
});
const links = RAW.links.map(d => ({...d}));

// Separate x/y targets: selected → center zone, others → outer ring
const CX = W / 2, CY = H / 2;
const INNER_R = Math.min(W, H) * 0.18;  // selected cluster radius
const OUTER_R = Math.min(W, H) * 0.40;  // non-selected ring radius

function targetX(d) {
  if (d.rank <= SEL) return CX;
  const angle = (d.rank / RAW.nodes.length) * 2 * Math.PI;
  return CX + Math.cos(angle) * OUTER_R;
}
function targetY(d) {
  if (d.rank <= SEL) return CY;
  const angle = (d.rank / RAW.nodes.length) * 2 * Math.PI;
  return CY + Math.sin(angle) * OUTER_R;
}

const sim = d3.forceSimulation(nodes)
  .force("link", d3.forceLink(links).id(d=>d.name).distance(100).strength(0.1))
  .force("charge", d3.forceManyBody().strength(-480).distanceMax(520))
  .force("x", d3.forceX(d => targetX(d)).strength(d => d.rank <= SEL ? 0.14 : 0.06))
  .force("y", d3.forceY(d => targetY(d)).strength(d => d.rank <= SEL ? 0.14 : 0.06))
  .force("collision", d3.forceCollide().radius(d => nodeRadius(d) + 20).strength(0.9))
  .alphaDecay(0.016);

// ── Curved directed edges ─────────────────────────────────────────
const linkSel = linkG.selectAll("path.edge").data(links).join("path")
  .attr("class","edge")
  .attr("fill","none")
  .attr("stroke","#1e3a5f")
  .attr("stroke-width", 1.4)
  .attr("marker-end","url(#arr-college)")
  .attr("opacity", 0.55);

// ── Node groups ───────────────────────────────────────────────────
const nodeGroup = nodeG.selectAll("g.ngroup").data(nodes).join("g")
  .attr("class","ngroup")
  .attr("cursor","pointer")
  .call(d3.drag()
    .on("start",(evt,d)=>{ if(!evt.active) sim.alphaTarget(.3).restart(); d.fx=d.x; d.fy=d.y; })
    .on("drag", (evt,d)=>{ d.fx=evt.x; d.fy=evt.y; })
    .on("end",  (evt,d)=>{ if(!evt.active) sim.alphaTarget(0); d.fx=null; d.fy=null; }))
  .on("mouseover", onHover)
  .on("mousemove", onMove)
  .on("mouseout",  onOut)
  .on("click",     onClick);

// In-person dashed ring — bright amber
nodeGroup.filter(d=>d.has_human).append("circle")
  .attr("r", d=>nodeRadius(d)+5)
  .attr("fill","none")
  .attr("stroke","#fbbf24")
  .attr("stroke-width",1.8)
  .attr("stroke-dasharray","3,3")
  .attr("opacity",0.8);

// Main circle
nodeGroup.append("circle")
  .attr("r", nodeRadius)
  .attr("fill", nodeFill)
  .attr("stroke", nodeStroke)
  .attr("stroke-width", nodeStrokeW)
  .attr("filter", d => d.rank <= SELECT_TOP ? "url(#sel-glow)" : "url(#nshadow)");

// College tier arc (bright curved top stripe)
nodeGroup.filter(d=>d.college_tier && TIER_COLOR[d.college_tier]).append("path")
  .attr("fill", d => TIER_COLOR[d.college_tier])
  .attr("opacity", 1.0)
  .attr("pointer-events","none")
  .attr("d", d => {
    const r = nodeRadius(d);
    const a0 = -Math.PI*0.75, a1 = -Math.PI*0.25;
    return \`M\${Math.cos(a0)*r},\${Math.sin(a0)*r} A\${r},\${r} 0 0,1 \${Math.cos(a1)*r},\${Math.sin(a1)*r}\`;
  });

// Rank text (top 20) — bright
nodeGroup.filter(d=>d.rank<=SELECT_TOP).append("text")
  .attr("text-anchor","middle").attr("dy","0.35em")
  .attr("font-size", d => nodeRadius(d)>17 ? "10px" : "8.5px")
  .attr("font-weight","900")
  .attr("fill","#00ff88")
  .attr("pointer-events","none")
  .text(d => "#"+d.rank);

// Name label — bright for selected, muted for others
nodeGroup.append("text")
  .attr("text-anchor","middle")
  .attr("dy", d => nodeRadius(d)+13)
  .attr("font-size","9.5px")
  .attr("fill", d => d.rank<=SELECT_TOP ? "#00ff88" : "#3a5070")
  .attr("font-weight", d => d.rank<=SELECT_TOP ? "700" : "400")
  .attr("pointer-events","none")
  .text(d => d.name.split(" ")[0]);

// ── Tick: curved path edges ───────────────────────────────────────
function edgePath(d) {
  const dx = d.target.x - d.source.x, dy = d.target.y - d.source.y;
  const dist = Math.sqrt(dx*dx + dy*dy) || 1;
  const rS = nodeRadius(d.source)+4, rT = nodeRadius(d.target)+9;
  const sx = d.source.x+(dx/dist)*rS, sy = d.source.y+(dy/dist)*rS;
  const tx = d.target.x-(dx/dist)*rT, ty = d.target.y-(dy/dist)*rT;
  const mx = (sx+tx)/2 - dy*0.18, my = (sy+ty)/2 + dx*0.18;
  return \`M\${sx},\${sy} Q\${mx},\${my} \${tx},\${ty}\`;
}

sim.on("tick", () => {
  linkSel.attr("d", edgePath);
  nodeGroup.attr("transform", d => \`translate(\${d.x},\${d.y})\`);
});

// ── Tooltip ───────────────────────────────────────────────────────
const tt = document.getElementById("tooltip");
function onHover(evt, d) {
  document.getElementById("tt-name").textContent = d.name;
  document.getElementById("tt-prob").textContent = (d.acceptance_probability*100).toFixed(1)+"%";
  document.getElementById("tt-prob").style.color = probColor(d.acceptance_probability);
  document.getElementById("tt-line").innerHTML =
    (d.college_id||d.college_norm||"–") + " · " + (d.college_tier||"") +
    " · Rank #"+d.rank+(d.ceo_rank?" · CEO#"+d.ceo_rank+" CTO#"+d.cto_rank:"");
  tt.style.opacity = 1;
}
function onMove(evt) { tt.style.left=(evt.clientX+16)+"px"; tt.style.top=(evt.clientY-10)+"px"; }
function onOut()     { tt.style.opacity=0; }

// ── Side panel ────────────────────────────────────────────────────
function onClick(evt, d) {
  document.getElementById("panel-content").innerHTML = buildPanel(d);
  document.getElementById("panel").classList.add("open");
  evt.stopPropagation();
}
svg.on("click", () => document.getElementById("panel").classList.remove("open"));
function closePanel() { document.getElementById("panel").classList.remove("open"); }

function sBar(val, max, col) {
  const pct = Math.min(100, Math.round((val/max)*100));
  return \`<div class="score-bar-wrap"><div class="score-bar" style="width:\${pct}%;background:\${col}"></div></div>\`;
}

function buildPanel(d) {
  const prob = d.acceptance_probability||0;
  const sel  = d.rank <= SELECT_TOP;
  const s    = d.scores || {};

  const badges = [
    sel ? \`<span class="badge badge-green">Selected</span>\` : \`<span class="badge badge-gray">Not selected</span>\`,
    d.has_human ? \`<span class="badge badge-yellow">In-person</span>\` : \`<span class="badge badge-gray">Inferred</span>\`,
    d.college_tier ? \`<span class="badge badge-blue">\${esc(d.college_tier)} \${esc(d.college_id||"")}</span>\` : "",
    d.founder_flag    ? \`<span class="badge badge-purple">Founder</span>\`   : "",
    d.prior_exit_flag ? \`<span class="badge badge-green">Prior exit</span>\` : "",
  ].join("");

  const subScores = [
    ["Person signal", s.person,    5],
    ["Track record",  s.track,     5],
    ["Idea insight",  s.idea,      5],
    ["BS risk",       s.bs_risk,   5],
    ["Coach risk",    s.coach_risk,5],
  ].map(([label,val,max]) => {
    if (val==null) return "";
    const col = label.includes("risk") ? (val>=3.5?"#dc2626":"#16a34a") : barColor(val,max);
    return \`<div class="score-row">
      <span class="score-label">\${esc(label)}</span>
      \${sBar(val,max,col)}
      <span class="score-val" style="color:\${col}">\${Number(val).toFixed(1)}</span>
    </div>\`;
  }).join("");

  const roleSection = d.ceo_total != null ? \`
    <div class="section">
      <div class="section-title">Role potential</div>
      <div class="score-row">
        <span class="score-label" style="color:#0ea5e9">CEO</span>
        \${sBar(d.ceo_total,10,"#0ea5e9")}
        <span class="score-val" style="color:#0ea5e9">\${d.ceo_total.toFixed(2)}</span>
      </div>
      <div class="score-row">
        <span class="score-label" style="color:#8b5cf6">CTO</span>
        \${sBar(d.cto_total,10,"#8b5cf6")}
        <span class="score-val" style="color:#8b5cf6">\${d.cto_total.toFixed(2)}</span>
      </div>
      <div style="font-size:10px;color:#94a3b8;margin-top:4px">CEO rank #\${d.ceo_rank} · CTO rank #\${d.cto_rank}</div>
    </div>\` : "";

  const edu = [d.college_norm||d.college, d.dept_norm||d.department, d.degree_type,
    d.nirf_rank>0?"NIRF #"+d.nirf_rank:d.nirf_rank===0?"International":null
  ].filter(Boolean).join(" · ");

  const meta = [
    d.age?d.age+"yo":null, d.work_exp_years?d.work_exp_years+"y exp":null,
    d.revenue_inr?"₹"+(d.revenue_inr/1e5).toFixed(0)+"L rev":null,
    d.revenue_usd?"$"+d.revenue_usd+" rev":null,
    d.active_users?d.active_users+" users":null,
    d.funding_raised_usd?"$"+d.funding_raised_usd+" raised":null,
  ].filter(Boolean).join(" · ");

  const strengths = (d.strengths||[]).map(t=>\`<li class="strength-li">\${esc(t)}</li>\`).join("");
  const concerns  = (d.concerns ||[]).map(t=>\`<li class="concern-li">\${esc(t)}</li>\`).join("");

  let ceoTop="", ctoTop="";
  if (d.ceo_scores) ceoTop = Object.entries(d.ceo_scores).sort((a,b)=>b[1].score-a[1].score).slice(0,2)
    .map(([k,v])=>\`<div style="font-size:10px;color:#475569;margin:2px 0"><span style="color:#0ea5e9;font-weight:600">\${k.replace(/_/g," ")}</span>: \${esc(v.reason)}</div>\`).join("");
  if (d.cto_scores) ctoTop = Object.entries(d.cto_scores).sort((a,b)=>b[1].score-a[1].score).slice(0,2)
    .map(([k,v])=>\`<div style="font-size:10px;color:#475569;margin:2px 0"><span style="color:#8b5cf6;font-weight:600">\${k.replace(/_/g," ")}</span>: \${esc(v.reason)}</div>\`).join("");

  return \`
    <div class="p-prob" style="color:\${probColor(prob)}">\${(prob*100).toFixed(1)}%</div>
    <div class="p-name">\${esc(d.name)}</div>
    <div class="p-sub">Rank #\${d.rank} of 52</div>
    <div style="margin-bottom:12px">\${badges}</div>
    <div class="p-verdict">\${esc(d.verdict||"")}</div>
    \${edu?\`<div class="section"><div class="section-title">Education</div><div style="font-size:11px;color:#475569">\${esc(edu)}</div></div>\`:""}
    \${meta?\`<div class="section"><div class="section-title">Profile</div><div style="font-size:11px;color:#475569">\${esc(meta)}</div></div>\`:""}
    \${d.exp_signal?\`<div class="section"><div class="section-title">Experience signal</div><div style="font-size:10.5px;color:#64748b;line-height:1.6">\${esc(d.exp_signal)}</div></div>\`:""}
    <div class="section"><div class="section-title">Prediction scores</div>\${subScores}</div>
    \${roleSection}
    \${ceoTop||ctoTop?\`<div class="section"><div class="section-title">Top role signals</div>\${ceoTop}\${ctoTop}</div>\`:""}
    \${strengths?\`<div class="section"><div class="section-title" style="color:#16a34a">Strengths</div><ul class="reason-list">\${strengths}</ul></div>\`:""}
    \${concerns ?\`<div class="section"><div class="section-title" style="color:#dc2626">Concerns</div><ul class="reason-list">\${concerns}</ul></div>\`:""}
    \${d.notable_achievement?\`<div class="section"><div class="section-title">Notable</div><div style="font-size:10.5px;color:#64748b;line-height:1.6">\${esc(d.notable_achievement)}</div></div>\`:""}
  \`;
}

let edgesVisible = true;
function toggleEdges(btn) {
  edgesVisible = !edgesVisible;
  linkG.style("display", edgesVisible ? null : "none");
  btn.textContent = edgesVisible ? "Hide edges" : "Show edges";
}

window.setFilter   = setFilter;
window.closePanel  = closePanel;
window.toggleEdges = toggleEdges;
</script>
</body>
</html>`;

const OUT = path.join(ROOT, "data", "candidate-network.html");
writeFileSync(OUT, html, "utf-8");
console.log(`✓ Wrote ${OUT}`);
