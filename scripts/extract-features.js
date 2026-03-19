import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { parse } from "csv-parse/sync";
import path from "path";
import { fileURLToPath } from "url";
import OpenAI from "openai";
import "dotenv/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const CANDIDATES_CSV = path.join(ROOT, "candidates.csv");
const TEAMS_CSV = path.join(ROOT, "teams.csv");
const OUT_DIR = path.join(ROOT, "data");
const FEATURES_JSON = path.join(OUT_DIR, "features.json");

// Multi-perspective schema:
// advocate  = strongest case FOR (scores + 3 bullets)
// skeptic   = strongest case AGAINST (risk scores + 3 bullets)
// verdict   = judge's calibrated view after seeing both sides
const SCHEMA = `{
  "advocate": {
    "execution_evidence": 1-5,
    "velocity": 1-5,
    "technical_depth": 1-5,
    "idea_insight": 1-5,
    "person_signal": 1-5,
    "reasons": ["<strength 1>", "<strength 2>", "<strength 3>"]
  },
  "skeptic": {
    "execution_gaps": 1-5,
    "bs_factor": 1-5,
    "coachability_risk": 1-5,
    "commitment_risk": 1-5,
    "idea_risk": 1-5,
    "reasons": ["<concern 1>", "<concern 2>", "<concern 3>"]
  },
  "verdict": {
    "final_score": 0.0-1.0,
    "conviction": 1-5,
    "one_liner": "<1 sentence>"
  }
}`;

function loadCandidates() {
  const text = readFileSync(CANDIDATES_CSV, "utf-8");
  return parse(text, { columns: true, skip_empty_lines: true, relax_column_count: true });
}

function loadTeams() {
  const text = readFileSync(TEAMS_CSV, "utf-8");
  const rows = parse(text, { columns: true, skip_empty_lines: true, relax_column_count: true });
  const map = {};
  for (const r of rows) {
    const id = (r["team id"] || r["team_id"] || "").trim();
    const members = (r.members || "").trim();
    const count = members ? members.split(/[_,]/).filter(Boolean).length : 0;
    map[id] = { team_size: count || 1, idea: r.idea || "", confidence: r.confidence || "" };
  }
  return map;
}

function parseConfidence(s) {
  if (!s || typeof s !== "string") return null;
  const m = s.match(/(\d+(?:\.\d+)?)\s*\/\s*3/);
  if (m) return Number(m[1]) / 3;
  const n = parseFloat(s);
  return isNaN(n) ? null : Math.min(1, Math.max(0, n));
}

function parseHumanScore(s) {
  if (s === undefined || s === null || s === "") return null;
  const n = parseInt(String(s).trim(), 10);
  return Number.isNaN(n) ? null : Math.min(5, Math.max(1, n));
}

async function evaluateCandidate(openai, text, humanContext, hasHuman) {
  const personNote = hasHuman
    ? `In-person scores we recorded: ${humanContext}. Align advocate.person_signal and skeptic.coachability_risk to these numbers.`
    : `We have NOT met this person. Infer person_signal from how they write and what they've built. Predict how they'd come across in person.`;

  // o4-mini is a reasoning model — it internally chain-of-thoughts before responding.
  // No temperature param supported on reasoning models.
  const res = await openai.chat.completions.create({
    model: "o4-mini",
    messages: [
      {
        role: "user",
        content: `You are a panel of three EF-style selectors evaluating a candidate for a competitive residency/accelerator (top 30% acceptance).

Role 1 — ADVOCATE: Make the STRONGEST case FOR selecting this person. Score 1-5 on execution_evidence (tangible built/shipped/sold with numbers), velocity (build→ship→learn speed), technical_depth (beyond API wrappers), idea_insight (non-obvious, earned, why now), person_signal (predicted in-person impression). Give 3 short specific bullet reasons — no generic praise.

Role 2 — SKEPTIC: Make the STRONGEST case AGAINST. Score 1-5 on execution_gaps (5=major gap), bs_factor (5=lots of buzzwords, thin substance), coachability_risk (5=hard to work with), commitment_risk (5=seems distracted), idea_risk (5=derivative/weak idea). Give 3 short specific bullet concerns — be honest, not diplomatic.

Role 3 — JUDGE: After genuinely weighing both sides, give a calibrated final_score (0.0–1.0, base rate is 0.30 so most should be below 0.5), conviction (1-5 how sure you are), and one_liner (1 sharp honest sentence verdict — not a summary, a judgment).

${personNote}

Candidate:\n\n${text}

Reply ONLY with a single valid JSON object matching the schema. No markdown, no extra text.
Schema: ${SCHEMA}`,
      },
    ],
  });

  const raw = res.choices[0]?.message?.content?.trim() || "{}";
  const cleaned = raw.replace(/```json?\s*|\s*```/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return { advocate: {}, skeptic: {}, verdict: {} };
  }
}

async function main() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) { console.error("Set OPENAI_API_KEY in .env"); process.exit(1); }

  const openai = new OpenAI({ apiKey });
  const candidates = loadCandidates();
  const teams = loadTeams();
  if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true });

  const features = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const name = c.name || "";
    const teamId = (c.team_id || "").trim();
    const team = teams[teamId] || { team_size: 1, idea: c.idea || "", confidence: "" };
    const teamSize = team.team_size || 1;
    const confidenceNum = parseConfidence(c.confidence || team.confidence);

    const humanDepth    = parseHumanScore(c.depth_vs_bs);
    const humanComm     = parseHumanScore(c.communication);
    const humanCoach    = parseHumanScore(c.coachability);
    const humanEnergy   = parseHumanScore(c.energy);
    const humanVibe     = parseHumanScore(c.founder_vibe);

    // New signals: shaurya pick (0/1) and human forecast probability (0-100)
    const shauryaRaw = c.shaurya != null && c.shaurya !== "" ? parseInt(String(c.shaurya).trim(), 10) : null;
    const shauryaPick = (shauryaRaw === 0 || shauryaRaw === 1) ? shauryaRaw : null;
    const forecastPctRaw = c.forecast_pct != null && c.forecast_pct !== "" ? parseFloat(String(c.forecast_pct).trim()) : null;
    const forecastPctNorm = (forecastPctRaw != null && !isNaN(forecastPctRaw)) ? Math.min(1, Math.max(0, forecastPctRaw / 100)) : null;

    const humanParts    = [];
    if (humanDepth  != null) humanParts.push(`depth_vs_bs=${humanDepth}`);
    if (humanComm   != null) humanParts.push(`communication=${humanComm}`);
    if (humanCoach  != null) humanParts.push(`coachability=${humanCoach}`);
    if (humanEnergy != null) humanParts.push(`energy=${humanEnergy}`);
    if (humanVibe   != null) humanParts.push(`founder_vibe=${humanVibe}`);
    if (shauryaPick != null) humanParts.push(`shaurya_pick=${shauryaPick}`);
    if (forecastPctNorm != null) humanParts.push(`human_forecast=${(forecastPctNorm*100).toFixed(0)}%`);
    const humanContext = humanParts.join(", ");
    const hasHuman = humanParts.length > 0;

    const text = [
      `Name: ${name}`,
      `Background: ${c.background || ""}`,
      `Most impressive: ${c.most_impressive || ""}`,
      `Skills: ${c.skills || ""}`,
      `Idea / team idea: ${c.idea || team.idea || ""}`,
      confidenceNum != null ? `Team confidence (0-1): ${confidenceNum.toFixed(2)}` : "",
      c.notes ? `Notes: ${c.notes}` : "",
    ].filter(Boolean).join("\n\n");

    console.log(`[${i + 1}/${candidates.length}] ${name}${hasHuman ? " (has in-person)" : ""}`);
    let eval_ = { advocate: {}, skeptic: {}, verdict: {} };
    try {
      eval_ = await evaluateCandidate(openai, text, humanContext, hasHuman);
    } catch (e) {
      console.error(`  LLM error: ${e.message}`);
    }

    const adv = eval_.advocate || {};
    const skp = eval_.skeptic || {};
    const vrd = eval_.verdict || {};

    features.push({
      candidate_id: `candidate_${i + 1}`,
      name,
      team_id: teamId || null,
      team_size: teamSize,
      solo_founder_flag: teamSize === 1 ? 1 : 0,
      confidence_num: confidenceNum,
      idea: c.idea || team.idea || "",
      has_human: hasHuman ? 1 : 0,
      // In-person numbers (null when missing, preserved so model can use absence as signal)
      human_depth_vs_bs:    humanDepth,
      human_communication:  humanComm,
      human_coachability:   humanCoach,
      human_energy:         humanEnergy,
      human_founder_vibe:   humanVibe,
      // Advocate scores
      adv_execution_evidence: adv.execution_evidence ?? null,
      adv_velocity:           adv.velocity ?? null,
      adv_technical_depth:    adv.technical_depth ?? null,
      adv_idea_insight:       adv.idea_insight ?? null,
      adv_person_signal:      adv.person_signal ?? null,
      adv_reasons:            adv.reasons || [],
      // Skeptic scores
      skp_execution_gaps:    skp.execution_gaps ?? null,
      skp_bs_factor:         skp.bs_factor ?? null,
      skp_coachability_risk: skp.coachability_risk ?? null,
      skp_commitment_risk:   skp.commitment_risk ?? null,
      skp_idea_risk:         skp.idea_risk ?? null,
      skp_reasons:           skp.reasons || [],
      // Judge verdict
      vrd_final_score: vrd.final_score ?? null,
      vrd_conviction:  vrd.conviction ?? null,
      vrd_one_liner:   vrd.one_liner ?? "",
      // New human signals
      shaurya_pick:      shauryaPick,
      forecast_pct_norm: forecastPctNorm,
    });
  }

  writeFileSync(FEATURES_JSON, JSON.stringify(features, null, 2), "utf-8");
  console.log(`\nWrote ${features.length} rows to ${FEATURES_JSON}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
