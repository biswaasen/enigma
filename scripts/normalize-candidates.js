/**
 * normalize-candidates.js
 * Uses o4-mini to parse each candidate's unstructured text fields into
 * higher-dimensional structured columns, then writes candidates_normalized.csv.
 *
 * New columns extracted (all from background + most_impressive + skills):
 *   college, department, grad_year, degree_type,
 *   age,
 *   work_exp_years, employer_1, role_1, employer_2, role_2, employer_3, role_3,
 *   founder_flag, prior_exit_flag, revenue_inr, revenue_usd, active_users,
 *   funding_raised_inr, funding_raised_usd,
 *   is_technical, is_sales_gtm, is_pm_ops, is_researcher,
 *   domain_ai, domain_fintech, domain_health, domain_edtech, domain_web3,
 *   domain_deeptech, domain_climate, domain_other,
 *   top_skill_1, top_skill_2, top_skill_3,
 *   notable_achievement (1 sentence)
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
const IN_CSV = path.join(ROOT, "candidates.csv");
const OUT_CSV = path.join(ROOT, "candidates_normalized.csv");

const SCHEMA = `{
  "college": "string | null",
  "department": "string | null",
  "grad_year": "number | null",
  "degree_type": "BTech|MTech|MBA|PhD|Dropout|Other | null",
  "age": "number | null",
  "work_exp_years": "number | null",
  "employer_1": "string | null",
  "role_1": "string | null",
  "employer_2": "string | null",
  "role_2": "string | null",
  "employer_3": "string | null",
  "role_3": "string | null",
  "founder_flag": 0 or 1,
  "prior_exit_flag": 0 or 1,
  "revenue_inr": "number (INR, e.g. 4000000 for ₹40L) | null",
  "revenue_usd": "number | null",
  "active_users": "number | null",
  "funding_raised_inr": "number | null",
  "funding_raised_usd": "number | null",
  "is_technical": 0 or 1,
  "is_sales_gtm": 0 or 1,
  "is_pm_ops": 0 or 1,
  "is_researcher": 0 or 1,
  "domain_ai": 0 or 1,
  "domain_fintech": 0 or 1,
  "domain_health": 0 or 1,
  "domain_edtech": 0 or 1,
  "domain_web3": 0 or 1,
  "domain_deeptech": 0 or 1,
  "domain_climate": 0 or 1,
  "domain_other": 0 or 1,
  "top_skill_1": "string | null",
  "top_skill_2": "string | null",
  "top_skill_3": "string | null",
  "notable_achievement": "1 tight sentence, specific numbers if available | null"
}`;

const OUTPUT_KEYS = [
  "college","department","grad_year","degree_type","age",
  "work_exp_years","employer_1","role_1","employer_2","role_2","employer_3","role_3",
  "founder_flag","prior_exit_flag",
  "revenue_inr","revenue_usd","active_users","funding_raised_inr","funding_raised_usd",
  "is_technical","is_sales_gtm","is_pm_ops","is_researcher",
  "domain_ai","domain_fintech","domain_health","domain_edtech",
  "domain_web3","domain_deeptech","domain_climate","domain_other",
  "top_skill_1","top_skill_2","top_skill_3",
  "notable_achievement",
];

async function extractStructured(openai, name, background, mostImpressive, skills) {
  const res = await openai.chat.completions.create({
    model: "o4-mini",
    messages: [
      {
        role: "user",
        content: `Extract structured information about this person from their application. Be precise with numbers (revenue, users, funding). If something is not mentioned, use null — do not guess.

Name: ${name}

Background:
${background}

Most Impressive:
${mostImpressive}

Skills listed:
${skills}

Reply ONLY with a single valid JSON object. No markdown, no explanation.
Schema:
${SCHEMA}`,
      },
    ],
  });

  const raw = (res.choices[0]?.message?.content || "{}").trim();
  const cleaned = raw.replace(/```json?\s*|\s*```/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    console.error(`  ⚠ JSON parse failed for ${name}`);
    return {};
  }
}

async function main() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) { console.error("Set OPENAI_API_KEY in .env"); process.exit(1); }
  const openai = new OpenAI({ apiKey });

  const text = readFileSync(IN_CSV, "utf-8");
  const rows = parse(text, { columns: true, skip_empty_lines: true, relax_column_count: true });

  // Original columns to keep as-is (up to linkedin)
  const BASE_COLS = ["name","linkedin","team_id","idea","confidence",
                     "depth_vs_bs","communication","coachability","energy",
                     "founder_vibe","red_flags","green_flags","notes","override"];

  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const name = r.name || "";
    console.log(`[${i+1}/${rows.length}] ${name}`);

    let structured = {};
    try {
      structured = await extractStructured(
        openai,
        name,
        r.background || "",
        r.most_impressive || "",
        r.skills || ""
      );
    } catch (e) {
      console.error(`  LLM error: ${e.message}`);
    }

    const row = {};
    for (const col of BASE_COLS) row[col] = r[col] ?? "";
    for (const col of OUTPUT_KEYS) {
      const val = structured[col];
      row[col] = val === null || val === undefined ? "" : val;
    }
    // Keep raw fields for reference
    row["background_raw"] = r.background || "";
    row["most_impressive_raw"] = r.most_impressive || "";
    row["skills_raw"] = r.skills || "";
    out.push(row);
  }

  const headers = [...BASE_COLS, ...OUTPUT_KEYS, "background_raw","most_impressive_raw","skills_raw"];
  const csv = stringify(out, { header: true, columns: headers });
  writeFileSync(OUT_CSV, csv, "utf-8");
  console.log(`\n✓ Wrote ${out.length} rows → ${OUT_CSV}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
