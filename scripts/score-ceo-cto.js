/**
 * score-ceo-cto.js
 *
 * For each candidate, uses gpt-4o to score them on:
 *   7 CEO qualities  (weighted → ceo_score 0-10)
 *   6 CTO qualities  (weighted → cto_score 0-10)
 *
 * Based on multinational CEO/CTO research (McKinsey/HBR/EF patterns):
 *
 * CEO QUALITIES + WEIGHTS
 * ────────────────────────────────────────────────────────────────────
 * vision_strategy          0.22  Non-obvious 10-year bets, market timing, why-now thinking
 * business_acumen          0.18  Revenue, GTM, unit-economics, commercial instinct
 * execution_track          0.18  What actually built/shipped/sold/scaled with hard numbers
 * communication_storytelling 0.15  Investor/media clarity, rallying teams, narrative power
 * leadership_people        0.13  Team-building, inspiring others, managing up and down
 * resilience_adaptability  0.08  Handling failure, pivoting under pressure
 * network_credibility      0.06  Pedigree, prior investors/employers, reputation signal
 *
 * CTO QUALITIES + WEIGHTS
 * ────────────────────────────────────────────────────────────────────
 * technical_depth          0.25  Systems/architecture, beyond wrappers, low-level mastery
 * engineering_execution    0.22  Build fast & right, velocity, pragmatic delivery
 * systems_thinking         0.18  Scale, distributed systems, reliability abstractions
 * innovation_rd            0.15  Novel inventions, research, 0→1 technical contributions
 * technical_leadership     0.12  Mentoring engineers, code culture, technical hiring
 * product_eng_bridge       0.08  Translating user pain → architecture, product sense
 *
 * Runs 8 candidates concurrently. Writes:
 *   data/ceo_cto_scores.json
 */

import OpenAI from "openai";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const CEO_QUALITIES = {
  vision_strategy:           { w: 0.22, label: "Vision & Strategy",         desc: "Non-obvious 10yr bets, market timing, why-now thinking, strategic direction setting" },
  business_acumen:           { w: 0.18, label: "Business Acumen",           desc: "Revenue, GTM, unit-economics, pricing, commercial instinct, fundraising" },
  execution_track:           { w: 0.18, label: "Execution Track Record",     desc: "What actually built/shipped/sold/scaled with hard numbers and real impact" },
  communication_storytelling:{ w: 0.15, label: "Communication & Storytelling", desc: "Investor/media narrative clarity, rallying teams, public presence" },
  leadership_people:         { w: 0.13, label: "Leadership & People",       desc: "Team-building, inspiring, managing up and down, culture creation" },
  resilience_adaptability:   { w: 0.08, label: "Resilience & Adaptability", desc: "Grit under failure, pivoting smartly, learning from adversity" },
  network_credibility:       { w: 0.06, label: "Network & Credibility",     desc: "Pedigree, prior blue-chip employers/investors, reputation signal" },
};

const CTO_QUALITIES = {
  technical_depth:           { w: 0.25, label: "Technical Depth",           desc: "Systems/architecture mastery, beyond API wrappers, low-level command" },
  engineering_execution:     { w: 0.22, label: "Engineering Execution",     desc: "Build fast and right, velocity, pragmatic delivery, cutting technical debt" },
  systems_thinking:          { w: 0.18, label: "Systems Thinking",          desc: "Scale, distributed systems, reliability, clean abstractions, infra design" },
  innovation_rd:             { w: 0.15, label: "Innovation & R&D",          desc: "Novel 0→1 technical inventions, research contributions, patents/papers" },
  technical_leadership:      { w: 0.12, label: "Technical Leadership",      desc: "Mentoring engineers, code culture, technical hiring, engineering org building" },
  product_eng_bridge:        { w: 0.08, label: "Product-Engineering Bridge", desc: "Translating user pain → architecture decisions, product sense from code perspective" },
};

const CEO_SCHEMA = Object.keys(CEO_QUALITIES).map(k => `"${k}": {"score": 1-10, "reason": "1 sharp sentence"}`).join(", ");
const CTO_SCHEMA = Object.keys(CTO_QUALITIES).map(k => `"${k}": {"score": 1-10, "reason": "1 sharp sentence"}`).join(", ");

function buildPrompt(c) {
  const human = [
    c.depth_vs_bs    != null ? `depth_vs_bs:${c.depth_vs_bs}`       : null,
    c.communication  != null ? `communication:${c.communication}`   : null,
    c.coachability   != null ? `coachability:${c.coachability}`     : null,
    c.energy         != null ? `energy:${c.energy}`                 : null,
    c.founder_vibe   != null ? `founder_vibe:${c.founder_vibe}`     : null,
  ].filter(Boolean).join(", ");

  const flags = [
    c.founder_flag      ? "founder"   : null,
    c.prior_exit_flag   ? "prior-exit": null,
    c.is_technical      ? "technical" : null,
    c.is_sales_gtm      ? "sales-gtm" : null,
    c.is_pm_ops         ? "pm-ops"    : null,
    c.is_researcher     ? "researcher": null,
  ].filter(Boolean).join(", ");

  const metrics = [
    c.revenue_inr       ? `rev:₹${(c.revenue_inr/1e5).toFixed(1)}L` : null,
    c.revenue_usd       ? `rev:$${c.revenue_usd}`                   : null,
    c.active_users      ? `users:${c.active_users}`                  : null,
    c.funding_raised_usd? `raised:$${c.funding_raised_usd}`         : null,
    c.funding_raised_inr? `raised:₹${(c.funding_raised_inr/1e5).toFixed(1)}L` : null,
  ].filter(Boolean).join(", ");

  return `You are an expert talent assessor for multinational tech companies, evaluating candidates for future CEO and CTO potential.

Candidate: ${c.name}
Education: ${c.college_norm || c.college || "Unknown"} | ${c.dept_norm || c.department || "Unknown"} | ${c.degree_type || ""} | Tier: ${c.college_tier || "?"} | NIRF: ${c.nirf_rank || "?"}
Age / Exp: ${c.age ? `${c.age}yo` : "?"} / ${c.work_exp_years ? `${c.work_exp_years}y exp` : "?"}
Roles: ${[c.role_1, c.employer_1, c.role_2, c.employer_2, c.role_3, c.employer_3].filter(Boolean).join(" | ")}
Metrics: ${metrics || "none disclosed"}
Flags: ${flags || "none"}
Human scores (in-person, 1-5): ${human || "not met"}
Profile tokens: ${c.profile_tokens || ""}
Experience signal: ${c.exp_signal || ""}
Notable achievement: ${c.notable_achievement || ""}
Notes: ${c.notes || ""} ${c.green_flags ? "| Green: " + c.green_flags : ""} ${c.red_flags ? "| Red: " + c.red_flags : ""}

─── CEO QUALITIES TO SCORE (1-10) ───
${Object.entries(CEO_QUALITIES).map(([k,v])=>`${k}: ${v.desc}`).join("\n")}

─── CTO QUALITIES TO SCORE (1-10) ───
${Object.entries(CTO_QUALITIES).map(([k,v])=>`${k}: ${v.desc}`).join("\n")}

SCORING RULES:
- Score on available evidence only — do not reward credentials alone.
- 8-10 = rare, world-class signal. 5-7 = solid. 1-4 = weak or no evidence.
- If a quality cannot be assessed from the data, score 4 (insufficient evidence, not zero).
- CEO and CTO are DIFFERENT roles — the same person can score 8 CEO + 3 CTO or vice versa.
- Reasons must be SPECIFIC to this person (no generic phrases).

Reply ONLY with valid JSON:
{"ceo": {${CEO_SCHEMA}}, "cto": {${CTO_SCHEMA}}}`;
}

function weighted(scores, qualities) {
  let total = 0;
  for (const [k, meta] of Object.entries(qualities)) {
    total += (scores[k]?.score ?? 4) * meta.w;
  }
  return parseFloat(total.toFixed(3));
}

async function scoreCandidate(openai, c) {
  const res = await openai.chat.completions.create({
    model: "gpt-4o",
    temperature: 0.2,
    messages: [{ role: "user", content: buildPrompt(c) }],
    response_format: { type: "json_object" },
  });

  const raw = JSON.parse(res.choices[0].message.content);
  const ceo_total = weighted(raw.ceo, CEO_QUALITIES);
  const cto_total = weighted(raw.cto, CTO_QUALITIES);

  return {
    name:           c.name,
    college_id:     c.college_id   || null,
    college_norm:   c.college_norm || c.college || null,
    college_tier:   c.college_tier || null,
    nirf_rank:      c.nirf_rank    ?? null,
    dept_norm:      c.dept_norm    || c.department || null,
    age:            c.age          ?? null,
    work_exp_years: c.work_exp_years ?? null,
    founder_flag:   c.founder_flag ?? 0,
    prior_exit_flag:c.prior_exit_flag ?? 0,
    exp_signal:     c.exp_signal   || null,
    ceo_total,
    cto_total,
    ceo_scores: raw.ceo,
    cto_scores: raw.cto,
  };
}

async function runConcurrent(tasks, limit) {
  const results = [];
  let i = 0;
  async function next() {
    while (i < tasks.length) {
      const idx = i++;
      results[idx] = await tasks[idx]();
    }
  }
  await Promise.all(Array.from({ length: limit }, next));
  return results;
}

async function main() {
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const candidates = JSON.parse(readFileSync(path.join(ROOT, "candidates_compressed_norm.json"), "utf-8"));

  console.log(`Scoring ${candidates.length} candidates on CEO + CTO qualities…`);

  const tasks = candidates.map((c, idx) => async () => {
    try {
      const result = await scoreCandidate(openai, c);
      console.log(`  [${String(idx+1).padStart(2)}/${candidates.length}] ${c.name.padEnd(25)} CEO:${result.ceo_total.toFixed(2)}  CTO:${result.cto_total.toFixed(2)}`);
      return result;
    } catch (e) {
      console.error(`  [${idx+1}] ERROR ${c.name}: ${e.message}`);
      return { name: c.name, ceo_total: 0, cto_total: 0, ceo_scores: {}, cto_scores: {}, error: e.message };
    }
  });

  const scored = await runConcurrent(tasks, 8);

  // Sort and annotate ranks
  const ceoRanked = [...scored].sort((a, b) => b.ceo_total - a.ceo_total).map((r, i) => ({ ...r, ceo_rank: i + 1 }));
  const ctoRanked = [...scored].sort((a, b) => b.cto_total - a.cto_total).map((r, i) => ({ ...r, cto_rank: i + 1 }));

  // Merge ranks back into one array keyed by name
  const byName = {};
  for (const r of scored) byName[r.name] = { ...r };
  for (const r of ceoRanked) byName[r.name].ceo_rank = r.ceo_rank;
  for (const r of ctoRanked) byName[r.name].cto_rank = r.cto_rank;

  const final = Object.values(byName).sort((a, b) => a.ceo_rank - b.ceo_rank);

  mkdirSync(path.join(ROOT, "data"), { recursive: true });
  const OUT = path.join(ROOT, "data", "ceo_cto_scores.json");
  writeFileSync(OUT, JSON.stringify({
    meta: {
      generated: new Date().toISOString(),
      model: "gpt-4o",
      ceo_qualities: CEO_QUALITIES,
      cto_qualities: CTO_QUALITIES,
    },
    candidates: final,
    top_ceo: ceoRanked.slice(0, 15).map(r => ({ rank: r.ceo_rank, name: r.name, score: r.ceo_total, college: r.college_id })),
    top_cto: ctoRanked.slice(0, 15).map(r => ({ rank: r.cto_rank, name: r.name, score: r.cto_total, college: r.college_id })),
  }, null, 2), "utf-8");

  console.log(`\n✓ Wrote ${OUT}`);
  console.log("\n── TOP 10 CEO ─────────────────────────");
  ceoRanked.slice(0, 10).forEach(r => console.log(`  #${r.ceo_rank}  ${r.name.padEnd(25)} ${r.ceo_total.toFixed(2)}`));
  console.log("\n── TOP 10 CTO ─────────────────────────");
  ctoRanked.slice(0, 10).forEach(r => console.log(`  #${r.cto_rank}  ${r.name.padEnd(25)} ${r.cto_total.toFixed(2)}`));
}

main().catch(e => { console.error(e); process.exit(1); });
