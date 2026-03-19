/**
 * compress-candidates.js
 * Reads candidates_normalized.csv and produces candidates_compressed_norm.csv.
 *
 * For each candidate:
 * - Drops the raw long text fields (background_raw, most_impressive_raw, skills_raw)
 * - Adds two compact fields:
 *     profile_tokens  : deterministic short token string from structured fields
 *     exp_signal      : ~80-token dense LLM-compressed experience string (gpt-4o, parallel)
 *
 * profile_tokens format (no LLM, just structured data):
 *   [edu: IIT-Delhi|CS|BTech|2023] [exp: 2y] [jobs: Blockflow/CTO, ...] [rev: ₹40L] [users: 1000]
 *   [funded: $4M] [flags: founder,exit,technical,sales] [domains: AI,web3] [skills: Blockchain,ML]
 *
 * exp_signal (LLM compressed):
 *   Dense 60-80 token string capturing what a judge would want to know from the experience.
 *   e.g. "IIT-Delhi CS dropout; built+sold Blockflow (blockchain infra, $4M raised, acquired 2025);
 *         arbitrage bot top-10 globally; now RAETH (AI finance infra); strong technical+speed signals"
 *
 * Uses gpt-4o (not o4-mini) for speed — compression doesn't need reasoning, just summarization.
 * Runs 8 candidates in parallel for ~1 min total.
 */

import { readFileSync, writeFileSync } from "fs";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import path from "path";
import { fileURLToPath } from "url";
import OpenAI from "openai";
import "dotenv/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const IN_CSV  = path.join(ROOT, "candidates_normalized.csv");
const OUT_CSV = path.join(ROOT, "candidates_compressed_norm.csv");
const CONCURRENCY = 8;

// ─── Deterministic profile_tokens from structured fields ─────────────────────

function fmt(v) { return v && String(v).trim() ? String(v).trim() : null; }
function fmtNum(v) {
  const n = parseFloat(v);
  if (isNaN(n)) return null;
  if (n >= 10_000_000) return `₹${(n/10_000_000).toFixed(1)}Cr`;
  if (n >= 100_000)    return `₹${(n/100_000).toFixed(0)}L`;
  return String(n);
}
function fmtUSD(v) {
  const n = parseFloat(v);
  if (isNaN(n)) return null;
  if (n >= 1_000_000) return `$${(n/1_000_000).toFixed(1)}M`;
  if (n >= 1_000)     return `$${(n/1_000).toFixed(0)}K`;
  return `$${n}`;
}
function fmtUsers(v) {
  const n = parseFloat(v);
  if (isNaN(n)) return null;
  if (n >= 1_000_000) return `${(n/1_000_000).toFixed(1)}M users`;
  if (n >= 1_000)     return `${(n/1_000).toFixed(0)}K users`;
  return `${n} users`;
}

function buildProfileTokens(r) {
  const parts = [];

  // Education
  const eduParts = [r.college, r.department, r.degree_type, r.grad_year].filter(fmt).map(fmt);
  if (eduParts.length) parts.push(`[edu: ${eduParts.join("|")}]`);

  // Age + exp
  const demo = [r.age ? `${r.age}yo` : null, r.work_exp_years ? `${r.work_exp_years}y-exp` : null].filter(Boolean);
  if (demo.length) parts.push(`[${demo.join("|")}]`);

  // Jobs (up to 3)
  const jobs = [];
  for (let i = 1; i <= 3; i++) {
    const e = fmt(r[`employer_${i}`]);
    const role = fmt(r[`role_${i}`]);
    if (e || role) jobs.push([e, role].filter(Boolean).join("/"));
  }
  if (jobs.length) parts.push(`[jobs: ${jobs.join(", ")}]`);

  // Traction
  const traction = [];
  const rev = fmtNum(r.revenue_inr) || fmtUSD(r.revenue_usd);
  if (rev) traction.push(`rev:${rev}`);
  const users = fmtUsers(r.active_users);
  if (users) traction.push(users);
  const fund = fmtUSD(r.funding_raised_usd) || fmtNum(r.funding_raised_inr);
  if (fund) traction.push(`raised:${fund}`);
  if (traction.length) parts.push(`[${traction.join(", ")}]`);

  // Flags
  const flags = [];
  if (r.founder_flag === "1" || r.founder_flag === 1)       flags.push("founder");
  if (r.prior_exit_flag === "1" || r.prior_exit_flag === 1) flags.push("exit");
  if (r.is_technical === "1" || r.is_technical === 1)       flags.push("technical");
  if (r.is_sales_gtm === "1" || r.is_sales_gtm === 1)       flags.push("sales");
  if (r.is_pm_ops === "1" || r.is_pm_ops === 1)             flags.push("pm-ops");
  if (r.is_researcher === "1" || r.is_researcher === 1)     flags.push("researcher");
  if (flags.length) parts.push(`[flags: ${flags.join(",")}]`);

  // Domains
  const domainMap = { domain_ai:"AI", domain_fintech:"fintech", domain_health:"health",
    domain_edtech:"edtech", domain_web3:"web3", domain_deeptech:"deeptech",
    domain_climate:"climate", domain_other:"other" };
  const domains = Object.entries(domainMap)
    .filter(([k]) => r[k] === "1" || r[k] === 1).map(([,v]) => v);
  if (domains.length) parts.push(`[domains: ${domains.join(",")}]`);

  // Top skills
  const skills = [r.top_skill_1, r.top_skill_2, r.top_skill_3].filter(fmt).map(fmt);
  if (skills.length) parts.push(`[skills: ${skills.join(",")}]`);

  return parts.join(" ");
}

// ─── LLM: compress experience into dense signal string ───────────────────────

async function compressExpSignal(openai, name, background, mostImpressive, notableAchievement) {
  const res = await openai.chat.completions.create({
    model: "gpt-4o",
    temperature: 0.1,
    max_tokens: 200,
    messages: [
      {
        role: "system",
        content: `You compress candidate profiles into a dense 60-80 token signal string for LLM judgment. 
Focus on: what they built (with real numbers), where (college/company), key outcomes (revenue/users/acquisition/funding), and 2-3 signal words about their style (e.g. "high-velocity", "deep-technical", "sales-driven", "researcher", "repeat-founder").
Output a SINGLE line of plain text. No JSON, no bullets, no markdown. No padding or generic phrases.`,
      },
      {
        role: "user",
        content: `Name: ${name}

Background: ${background}

Most impressive: ${mostImpressive}

Notable (structured): ${notableAchievement || ""}

Write the compressed signal string:`,
      },
    ],
  });
  return (res.choices[0]?.message?.content || "").trim().replace(/\n+/g, " ");
}

// ─── Parallel runner with concurrency limit ───────────────────────────────────

async function runConcurrent(tasks, limit) {
  const results = new Array(tasks.length);
  let i = 0;
  async function worker() {
    while (i < tasks.length) {
      const idx = i++;
      results[idx] = await tasks[idx]();
    }
  }
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) { console.error("Set OPENAI_API_KEY in .env"); process.exit(1); }
  const openai = new OpenAI({ apiKey });

  const rows = parse(readFileSync(IN_CSV, "utf-8"), { columns: true, relax_column_count: true });

  const done = new Array(rows.length).fill(null);
  const tasks = rows.map((r, idx) => async () => {
    const profileTokens = buildProfileTokens(r);
    const expSignal = await compressExpSignal(
      openai,
      r.name,
      r.background_raw || "",
      r.most_impressive_raw || "",
      r.notable_achievement || ""
    );
    console.log(`[${idx+1}/${rows.length}] ${r.name}`);
    done[idx] = { profileTokens, expSignal };
  });

  console.log(`Compressing ${rows.length} candidates (${CONCURRENCY} parallel, gpt-4o)...`);
  await runConcurrent(tasks, CONCURRENCY);

  // Build output rows: all structured columns (no raw text) + 2 new compact fields
  const SKIP = new Set(["background_raw", "most_impressive_raw", "skills_raw"]);
  const structuredCols = Object.keys(rows[0]).filter(c => !SKIP.has(c));
  const headers = [...structuredCols, "profile_tokens", "exp_signal"];

  const out = rows.map((r, idx) => {
    const row = {};
    for (const col of structuredCols) row[col] = r[col] ?? "";
    row["profile_tokens"] = done[idx].profileTokens;
    row["exp_signal"]     = done[idx].expSignal;
    return row;
  });

  writeFileSync(OUT_CSV, stringify(out, { header: true, columns: headers }), "utf-8");
  console.log(`\n✓ Wrote ${out.length} rows → ${OUT_CSV}`);
  console.log(`  Columns: ${headers.length} (dropped 3 raw text, added profile_tokens + exp_signal)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
