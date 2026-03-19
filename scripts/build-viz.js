import { readFileSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const PRED_PATH = path.join(ROOT, "data", "predictions.json");
const VERSION = "3.0";
const OUT_HTML = path.join(ROOT, "data", `predictions-viz-v${VERSION}.html`);

const raw = JSON.parse(readFileSync(PRED_PATH, "utf-8"));
const data = [...raw].sort((a, b) => b.acceptance_probability - a.acceptance_probability);

const SELECT_TOP = 20;

function esc(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function scoreDots(val, max = 5, colorClass = "green") {
  const filled = Math.round(val || 0);
  let html = '<span class="dots">';
  for (let i = 1; i <= max; i++) {
    html += `<span class="dot ${i <= filled ? colorClass : "empty"}"></span>`;
  }
  return html + "</span>";
}

function probBar(p) {
  const pct = Math.round(p * 100);
  const col = p >= 0.65 ? "#22c55e" : p >= 0.4 ? "#eab308" : "#f87171";
  return `<div class="prob-bar-wrap"><div class="prob-bar" style="width:${pct}%;background:${col}"></div><span class="prob-val" style="color:${col}">${pct}%</span></div>`;
}

function card(d, rank) {
  const isSelected = rank <= SELECT_TOP;
  const s = d.scores || {};
  const strengths = (d.strengths || []).map(t => `<li>✦ ${esc(t)}</li>`).join("");
  const concerns  = (d.concerns  || []).map(t => `<li>⚠ ${esc(t)}</li>`).join("");
  return `
<div class="card ${isSelected ? "selected" : ""}">
  <div class="card-header">
    <div class="rank-badge ${isSelected ? "sel" : ""}">${rank}</div>
    <div class="card-name">
      <span class="name">${esc(d.name)}</span>
      ${isSelected ? '<span class="badge">Selected</span>' : ""}
      ${d.has_human ? '<span class="badge human">In-person</span>' : '<span class="badge inferred">Inferred</span>'}
    </div>
    ${probBar(d.acceptance_probability)}
  </div>
  <div class="verdict">${esc(d.verdict)}</div>
  <div class="scores-row">
    <div class="score-item">
      <span class="score-label">Person</span>
      ${scoreDots(s.person, 5, "green")}
    </div>
    <div class="score-item">
      <span class="score-label">Track</span>
      ${scoreDots(s.track, 5, "blue")}
    </div>
    <div class="score-item">
      <span class="score-label">Idea</span>
      ${scoreDots(s.idea, 5, "purple")}
    </div>
    <div class="score-item">
      <span class="score-label">BS risk</span>
      ${scoreDots(s.bs_risk, 5, "red")}
    </div>
    <div class="score-item">
      <span class="score-label">Coach risk</span>
      ${scoreDots(s.coach_risk, 5, "red")}
    </div>
  </div>
  <div class="reasons-row">
    <div class="reasons-col">
      <div class="reasons-title green-title">Strengths</div>
      <ul class="reasons-list">${strengths}</ul>
    </div>
    <div class="reasons-col">
      <div class="reasons-title red-title">Concerns</div>
      <ul class="reasons-list">${concerns}</ul>
    </div>
  </div>
</div>`;
}

const cards = data.map((d, i) => card(d, i + 1)).join("\n");
const nSelected = data.filter((_, i) => i < SELECT_TOP).length;
const nHuman = data.filter(d => d.has_human).length;

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Candidate Predictions v${VERSION}</title>
  <style>
    :root {
      --bg: #0a0a0f;
      --surface: #13131a;
      --surface2: #1c1c26;
      --border: #2a2a38;
      --text: #e2e2f0;
      --muted: #6b6b8a;
      --green: #22c55e;
      --blue: #60a5fa;
      --purple: #a78bfa;
      --red: #f87171;
      --yellow: #fbbf24;
      --sel-glow: rgba(34,197,94,0.08);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, "Segoe UI", sans-serif; background: var(--bg); color: var(--text); min-height: 100vh; }
    .page { max-width: 960px; margin: 0 auto; padding: 2rem 1rem 4rem; }

    /* Header */
    .header { margin-bottom: 2rem; border-bottom: 1px solid var(--border); padding-bottom: 1.5rem; }
    .header h1 { font-size: 1.4rem; font-weight: 700; letter-spacing: -0.02em; }
    .meta { margin-top: 0.75rem; display: flex; flex-direction: column; gap: 0.3rem; }
    .meta-section { font-size: 0.8rem; color: var(--muted); }
    .meta-section strong { color: var(--text); }
    .meta-bullets { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.3rem; }
    .meta-tag { background: var(--surface2); border: 1px solid var(--border); border-radius: 4px; padding: 0.15rem 0.55rem; font-size: 0.75rem; color: var(--muted); }

    /* Stats */
    .stats { display: flex; gap: 1rem; flex-wrap: wrap; margin-bottom: 2rem; }
    .stat { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 0.9rem 1.2rem; }
    .stat-val { font-size: 1.8rem; font-weight: 700; }
    .stat-val.green { color: var(--green); }
    .stat-label { font-size: 0.75rem; color: var(--muted); margin-top: 0.2rem; }

    /* Cards */
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 1.2rem; margin-bottom: 0.9rem; }
    .card.selected { border-color: var(--green); background: var(--sel-glow); box-shadow: 0 0 0 1px rgba(34,197,94,0.2); }
    .card-header { display: flex; align-items: center; gap: 0.8rem; margin-bottom: 0.7rem; flex-wrap: wrap; }
    .rank-badge { width: 28px; height: 28px; border-radius: 6px; background: var(--surface2); border: 1px solid var(--border); display: flex; align-items: center; justify-content: center; font-size: 0.75rem; font-weight: 700; color: var(--muted); flex-shrink: 0; }
    .rank-badge.sel { background: rgba(34,197,94,0.15); border-color: var(--green); color: var(--green); }
    .card-name { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; flex: 1; min-width: 0; }
    .name { font-weight: 600; font-size: 0.97rem; }
    .badge { font-size: 0.65rem; border-radius: 3px; padding: 0.1rem 0.4rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
    .badge { background: rgba(34,197,94,0.15); color: var(--green); border: 1px solid rgba(34,197,94,0.3); }
    .badge.human { background: rgba(96,165,250,0.15); color: var(--blue); border-color: rgba(96,165,250,0.3); }
    .badge.inferred { background: rgba(167,139,250,0.1); color: var(--purple); border-color: rgba(167,139,250,0.2); }

    /* Prob bar */
    .prob-bar-wrap { display: flex; align-items: center; gap: 0.5rem; margin-left: auto; flex-shrink: 0; }
    .prob-bar { height: 6px; border-radius: 3px; min-width: 2px; transition: width 0.3s; }
    .prob-val { font-size: 0.85rem; font-weight: 700; font-variant-numeric: tabular-nums; min-width: 36px; text-align: right; }

    /* Verdict */
    .verdict { font-size: 0.85rem; color: var(--muted); margin-bottom: 0.9rem; font-style: italic; border-left: 2px solid var(--border); padding-left: 0.7rem; line-height: 1.5; }

    /* Score dots */
    .scores-row { display: flex; gap: 1rem; flex-wrap: wrap; margin-bottom: 0.9rem; }
    .score-item { display: flex; flex-direction: column; gap: 0.25rem; }
    .score-label { font-size: 0.65rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
    .dots { display: flex; gap: 3px; }
    .dot { width: 8px; height: 8px; border-radius: 2px; }
    .dot.empty { background: var(--border); }
    .dot.green { background: var(--green); }
    .dot.blue { background: var(--blue); }
    .dot.purple { background: var(--purple); }
    .dot.red { background: var(--red); }

    /* Reasons */
    .reasons-row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
    .reasons-col {}
    .reasons-title { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 700; margin-bottom: 0.4rem; }
    .green-title { color: var(--green); }
    .red-title { color: var(--red); }
    .reasons-list { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 0.25rem; }
    .reasons-list li { font-size: 0.78rem; color: var(--muted); line-height: 1.45; }

    /* Filter bar */
    .filter-bar { display: flex; gap: 0.5rem; margin-bottom: 1.5rem; flex-wrap: wrap; align-items: center; }
    .filter-btn { background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: 0.35rem 0.8rem; font-size: 0.8rem; color: var(--muted); cursor: pointer; transition: all 0.15s; }
    .filter-btn:hover, .filter-btn.active { border-color: var(--green); color: var(--green); background: rgba(34,197,94,0.08); }

    @media (max-width: 600px) {
      .reasons-row { grid-template-columns: 1fr; }
      .prob-bar-wrap { display: none; }
    }
  </style>
</head>
<body>
<div class="page">
  <div class="header">
    <h1>Candidate Selection Predictions — v${VERSION}</h1>
    <div class="meta">
      <div class="meta-section"><strong>Core:</strong> Judgment + Research thesis + Statistical ensemble</div>
      <div class="meta-bullets">
        <span class="meta-tag">Multi-LLM: Advocate + Skeptic + Judge per candidate</span>
        <span class="meta-tag">Counter-thought: skeptic penalises BS + coachability risk</span>
        <span class="meta-tag">Ensemble: 40% GBM + 30% LR + 30% composite</span>
        <span class="meta-tag">In-person scores anchor; exp-inferred when missing</span>
        <span class="meta-tag">Base rate: 30% (~15/52)</span>
      </div>
    </div>
  </div>

  <div class="stats">
    <div class="stat"><div class="stat-val">${data.length}</div><div class="stat-label">Candidates</div></div>
    <div class="stat"><div class="stat-val green">${nSelected}</div><div class="stat-label">Selected (top 30%)</div></div>
    <div class="stat"><div class="stat-val">${nHuman}</div><div class="stat-label">With in-person scores</div></div>
    <div class="stat"><div class="stat-val">${data.length - nHuman}</div><div class="stat-label">Inferred from exp</div></div>
  </div>

  <div class="filter-bar">
    <button class="filter-btn active" onclick="filter('all')">All</button>
    <button class="filter-btn" onclick="filter('selected')">Selected only</button>
    <button class="filter-btn" onclick="filter('human')">In-person only</button>
    <button class="filter-btn" onclick="filter('inferred')">Inferred only</button>
  </div>

  <div id="cards">
    ${cards}
  </div>
</div>
<script>
  const allCards = document.querySelectorAll('.card');
  function filter(type) {
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    event.target.classList.add('active');
    allCards.forEach(c => {
      const isSel = c.classList.contains('selected');
      const isHuman = c.querySelector('.badge.human');
      if (type === 'all') c.style.display = '';
      else if (type === 'selected') c.style.display = isSel ? '' : 'none';
      else if (type === 'human') c.style.display = isHuman ? '' : 'none';
      else if (type === 'inferred') c.style.display = !isHuman ? '' : 'none';
    });
  }
</script>
</body>
</html>`;

writeFileSync(OUT_HTML, html, "utf-8");
console.log(`Wrote ${OUT_HTML}\nOpen: file://${OUT_HTML}`);
