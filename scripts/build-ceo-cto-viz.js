/**
 * build-ceo-cto-viz.js
 * Reads data/ceo_cto_scores.json and generates data/ceo-cto-viz.html
 */

import { readFileSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const { meta, candidates } = JSON.parse(
  readFileSync(path.join(ROOT, "data", "ceo_cto_scores.json"), "utf-8")
);

const CEO_ORDER = ["vision_strategy","business_acumen","execution_track","communication_storytelling","leadership_people","resilience_adaptability","network_credibility"];
const CTO_ORDER = ["technical_depth","engineering_execution","systems_thinking","innovation_rd","technical_leadership","product_eng_bridge"];

const ceoSorted = [...candidates].sort((a, b) => b.ceo_total - a.ceo_total);
const ctoSorted = [...candidates].sort((a, b) => b.cto_total - a.cto_total);

function esc(s) { return String(s ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }

const TIER_COLOR = { T1: "#22c55e", T2: "#3b82f6", T3: "#f59e0b", Intl: "#a78bfa", NA: "#6b7280" };

function tierBadge(tier) {
  const c = TIER_COLOR[tier] || "#6b7280";
  return `<span style="background:${c}22;color:${c};border:1px solid ${c}44;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700;letter-spacing:.5px">${esc(tier)}</span>`;
}

function scoreDot(score, max = 10) {
  const pct = Math.round((score / max) * 100);
  const col = score >= 7.5 ? "#22c55e" : score >= 5.5 ? "#eab308" : "#ef4444";
  return `<div style="display:flex;align-items:center;gap:6px;margin:3px 0">
    <div style="flex:1;height:5px;background:#1e293b;border-radius:3px">
      <div style="width:${pct}%;height:100%;background:${col};border-radius:3px;transition:width .4s"></div>
    </div>
    <span style="font-size:11px;color:${col};font-weight:700;width:22px;text-align:right">${score.toFixed(1)}</span>
  </div>`;
}

function qualLabel(key, meta_qualities) {
  return meta_qualities[key]?.label || key;
}

function card(d, rank, role) {
  const isRole = role === "ceo";
  const total = isRole ? d.ceo_total : d.cto_total;
  const scores = isRole ? d.ceo_scores : d.cto_scores;
  const order  = isRole ? CEO_ORDER : CTO_ORDER;
  const qualMeta = isRole ? meta.ceo_qualities : meta.cto_qualities;
  const topColor = rank <= 3 ? ["#FFD700","#C0C0C0","#CD7F32"][rank-1] : null;
  const highlight = rank <= 5;

  const qualRows = order.map(k => {
    const s = scores[k];
    if (!s) return "";
    return `<div style="margin-bottom:4px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1px">
        <span style="font-size:10px;color:#94a3b8;letter-spacing:.3px">${esc(qualLabel(k, qualMeta))}</span>
      </div>
      ${scoreDot(s.score)}
      <div style="font-size:10px;color:#64748b;line-height:1.4;margin-top:2px">${esc(s.reason)}</div>
    </div>`;
  }).join("");

  return `<div class="cand-card ${highlight ? "highlight" : ""}" style="${topColor ? `border-top:3px solid ${topColor}` : ""}">
    <div style="display:flex;align-items:flex-start;gap:10px;margin-bottom:10px">
      <div style="min-width:36px;height:36px;border-radius:50%;background:${highlight ? (isRole ? "#0ea5e920" : "#8b5cf620") : "#1e293b"};
           border:2px solid ${highlight ? (isRole ? "#0ea5e9" : "#8b5cf6") : "#334155"};
           display:flex;align-items:center;justify-content:center;font-weight:900;font-size:14px;
           color:${highlight ? (isRole ? "#0ea5e9" : "#8b5cf6") : "#64748b"}">${rank}</div>
      <div style="flex:1;min-width:0">
        <div style="font-size:13px;font-weight:700;color:#f1f5f9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(d.name)}</div>
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:3px">
          ${tierBadge(d.college_tier)}
          <span style="font-size:10px;color:#64748b">${esc(d.college_id || d.college_norm || "")}</span>
          ${d.nirf_rank > 0 ? `<span style="font-size:10px;color:#475569">NIRF #${d.nirf_rank}</span>` : d.nirf_rank === 0 ? `<span style="font-size:10px;color:#a78bfa">Intl</span>` : ""}
        </div>
      </div>
      <div style="text-align:right;flex-shrink:0">
        <div style="font-size:22px;font-weight:900;color:${isRole ? "#0ea5e9" : "#8b5cf6"};line-height:1">${total.toFixed(2)}</div>
        <div style="font-size:9px;color:#475569;margin-top:1px">/ 10</div>
      </div>
    </div>
    ${d.exp_signal ? `<div style="font-size:10.5px;color:#94a3b8;line-height:1.5;border-left:2px solid #334155;padding-left:8px;margin-bottom:10px">${esc(d.exp_signal)}</div>` : ""}
    <div style="border-top:1px solid #1e293b;padding-top:8px">${qualRows}</div>
  </div>`;
}

const ceoCards = ceoSorted.map((d, i) => card(d, i + 1, "ceo")).join("\n");
const ctoCards = ctoSorted.map((d, i) => card(d, i + 1, "cto")).join("\n");

// Radar chart data (top 5)
function radarData(sorted, role) {
  const qualOrder = role === "ceo" ? CEO_ORDER : CTO_ORDER;
  const qualMeta  = role === "ceo" ? meta.ceo_qualities : meta.cto_qualities;
  const top5 = sorted.slice(0, 5);
  const labels = qualOrder.map(k => qualMeta[k]?.label || k);
  const colors = ["#0ea5e9","#22c55e","#f59e0b","#ef4444","#a78bfa"];
  const datasets = top5.map((d, i) => {
    const scores_obj = role === "ceo" ? d.ceo_scores : d.cto_scores;
    return {
      label: d.name.split(" ")[0],
      data: qualOrder.map(k => scores_obj[k]?.score ?? 4),
      borderColor: colors[i],
      backgroundColor: colors[i] + "18",
      borderWidth: 2,
      pointRadius: 3,
    };
  });
  return { labels, datasets };
}

const ceoRadar = JSON.stringify(radarData(ceoSorted, "ceo"));
const ctoRadar = JSON.stringify(radarData(ctoSorted, "cto"));

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CEO / CTO Predictor — EF Hackathon Cohort</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.min.js"></script>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#0a0f1a;color:#e2e8f0;font-family:'Segoe UI',system-ui,sans-serif;min-height:100vh}
  .page{max-width:1400px;margin:0 auto;padding:28px 20px}
  h1{font-size:26px;font-weight:900;letter-spacing:-0.5px;color:#f8fafc}
  .subtitle{font-size:13px;color:#64748b;margin-top:6px;line-height:1.6}
  .legend-row{display:flex;gap:24px;flex-wrap:wrap;margin-top:14px}
  .legend-item{display:flex;align-items:center;gap:6px;font-size:11px;color:#94a3b8}
  .legend-dot{width:10px;height:10px;border-radius:2px}
  .columns{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:24px}
  @media(max-width:900px){.columns{grid-template-columns:1fr}}
  .col-header{font-size:14px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;padding:10px 14px;border-radius:8px 8px 0 0;display:flex;align-items:center;gap:8px}
  .ceo-header{background:#0ea5e918;color:#0ea5e9;border:1px solid #0ea5e930}
  .cto-header{background:#8b5cf618;color:#8b5cf6;border:1px solid #8b5cf630}
  .col-body{border:1px solid #1e293b;border-top:none;border-radius:0 0 8px 8px;overflow:hidden;max-height:calc(100vh - 260px);overflow-y:auto}
  .col-body::-webkit-scrollbar{width:4px}
  .col-body::-webkit-scrollbar-track{background:#0a0f1a}
  .col-body::-webkit-scrollbar-thumb{background:#334155;border-radius:2px}
  .cand-card{padding:14px 16px;border-bottom:1px solid #0f172a;transition:background .15s}
  .cand-card:hover{background:#111827}
  .cand-card.highlight{background:#0d1526}
  .radar-section{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:20px}
  @media(max-width:900px){.radar-section{grid-template-columns:1fr}}
  .radar-box{background:#0d1526;border:1px solid #1e293b;border-radius:10px;padding:20px}
  .radar-title{font-size:12px;font-weight:700;color:#94a3b8;letter-spacing:.5px;text-transform:uppercase;margin-bottom:14px}
  .stats-row{display:flex;gap:16px;flex-wrap:wrap;margin-top:16px}
  .stat-box{background:#0d1526;border:1px solid #1e293b;border-radius:8px;padding:12px 18px;flex:1;min-width:120px}
  .stat-num{font-size:24px;font-weight:900}
  .stat-label{font-size:11px;color:#64748b;margin-top:3px}
  .weights-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:20px}
  @media(max-width:900px){.weights-grid{grid-template-columns:1fr}}
  .weights-box{background:#0d1526;border:1px solid #1e293b;border-radius:10px;padding:16px}
  .weights-title{font-size:12px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;margin-bottom:10px}
  .wrow{display:flex;align-items:center;gap:8px;margin:5px 0;font-size:11px;color:#94a3b8}
  .wbar{height:4px;border-radius:2px}
</style>
</head>
<body>
<div class="page">

  <!-- Header -->
  <h1>CEO &amp; CTO Potential Rankings</h1>
  <div class="subtitle">
    Multi-quality LLM evaluation — each candidate scored on 7 CEO + 6 CTO dimensions via gpt-4o &nbsp;·&nbsp;
    Weighted composite score out of 10 &nbsp;·&nbsp; 
    ${candidates.length} candidates &nbsp;·&nbsp; Generated ${new Date(meta.generated).toLocaleString("en-IN", {dateStyle:"medium",timeStyle:"short"})}
  </div>

  <!-- Stats -->
  <div class="stats-row">
    <div class="stat-box"><div class="stat-num" style="color:#0ea5e9">${candidates.length}</div><div class="stat-label">Total Candidates</div></div>
    <div class="stat-box"><div class="stat-num" style="color:#22c55e">${[...new Set(candidates.map(c=>c.college_tier).filter(Boolean))].length} tiers</div><div class="stat-label">College tiers</div></div>
    <div class="stat-box"><div class="stat-num" style="color:#0ea5e9">${ceoSorted[0]?.name?.split(" ")[0] || "—"}</div><div class="stat-label">Top CEO pick</div></div>
    <div class="stat-box"><div class="stat-num" style="color:#8b5cf6">${ctoSorted[0]?.name?.split(" ")[0] || "—"}</div><div class="stat-label">Top CTO pick</div></div>
    <div class="stat-box"><div class="stat-num" style="color:#f59e0b">${candidates.filter(c=>c.founder_flag).length}</div><div class="stat-label">Prior founders</div></div>
    <div class="stat-box"><div class="stat-num" style="color:#ef4444">${candidates.filter(c=>c.prior_exit_flag).length}</div><div class="stat-label">Prior exits</div></div>
  </div>

  <!-- Quality weight reference -->
  <div class="weights-grid">
    <div class="weights-box">
      <div class="weights-title" style="color:#0ea5e9">CEO Quality Weights</div>
      ${CEO_ORDER.map(k => {
        const q = meta.ceo_qualities[k];
        const w = Math.round(q.w * 100);
        return `<div class="wrow">
          <div class="wbar" style="width:${w*2.5}px;background:#0ea5e9;opacity:${0.4+q.w*2}"></div>
          <span style="min-width:22px;font-weight:700;color:#0ea5e9">${w}%</span>
          <span>${esc(q.label)}</span>
        </div>`;
      }).join("")}
    </div>
    <div class="weights-box">
      <div class="weights-title" style="color:#8b5cf6">CTO Quality Weights</div>
      ${CTO_ORDER.map(k => {
        const q = meta.cto_qualities[k];
        const w = Math.round(q.w * 100);
        return `<div class="wrow">
          <div class="wbar" style="width:${w*2.5}px;background:#8b5cf6;opacity:${0.4+q.w*2}"></div>
          <span style="min-width:22px;font-weight:700;color:#8b5cf6">${w}%</span>
          <span>${esc(q.label)}</span>
        </div>`;
      }).join("")}
    </div>
  </div>

  <!-- Radar charts: top 5 -->
  <div class="radar-section">
    <div class="radar-box">
      <div class="radar-title" style="color:#0ea5e9">Top 5 CEO — Quality Radar</div>
      <canvas id="ceoRadar" height="260"></canvas>
    </div>
    <div class="radar-box">
      <div class="radar-title" style="color:#8b5cf6">Top 5 CTO — Quality Radar</div>
      <canvas id="ctoRadar" height="260"></canvas>
    </div>
  </div>

  <!-- Dual ranked columns -->
  <div class="columns">
    <div>
      <div class="col-header ceo-header">
        <span>🏢</span> CEO Rankings <span style="font-size:11px;opacity:.6;margin-left:auto">Score / 10</span>
      </div>
      <div class="col-body">
        ${ceoCards}
      </div>
    </div>
    <div>
      <div class="col-header cto-header">
        <span>⚙️</span> CTO Rankings <span style="font-size:11px;opacity:.6;margin-left:auto">Score / 10</span>
      </div>
      <div class="col-body">
        ${ctoCards}
      </div>
    </div>
  </div>

</div>

<script>
const ceoData = ${ceoRadar};
const ctoData = ${ctoRadar};

function makeRadar(id, data, color) {
  new Chart(document.getElementById(id), {
    type: 'radar',
    data: data,
    options: {
      responsive: true,
      scales: {
        r: {
          min: 0, max: 10, ticks: { stepSize: 2, color: '#475569', font:{size:9} },
          grid: { color: '#1e293b' },
          angleLines: { color: '#1e293b' },
          pointLabels: { color: '#94a3b8', font: { size: 9 } }
        }
      },
      plugins: {
        legend: { labels: { color: '#94a3b8', font:{size:10}, boxWidth:10 } },
        tooltip: { backgroundColor:'#1e293b', titleColor:'#f1f5f9', bodyColor:'#94a3b8' }
      }
    }
  });
}

makeRadar('ceoRadar', ceoData, '#0ea5e9');
makeRadar('ctoRadar', ctoData, '#8b5cf6');
</script>
</body>
</html>`;

const OUT = path.join(ROOT, "data", "ceo-cto-viz.html");
writeFileSync(OUT, html, "utf-8");
console.log(`✓ Wrote ${OUT}`);
