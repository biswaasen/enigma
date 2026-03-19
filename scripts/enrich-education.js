/**
 * enrich-education.js
 * Reads candidates_compressed_norm.json and adds:
 *   nirf_rank       — NIRF 2024 Overall rank (999 = unranked Indian, 0 = International)
 *   college_tier    — T1 (IIT/AIIMS/top) | T2 (NIT/BITS/IIIT) | T3 (other Indian) | Intl | NA
 *   college_id      — short canonical ID (e.g. "IIT-DEL", "BITS-PIL", "INTL-US")
 *   college_norm    — clean canonical full name
 *   dept_norm       — normalized department (e.g. "Computer Science")
 *
 * No LLM needed — pure lookup + normalization.
 * Writes candidates_compressed_norm.json and candidates_compressed_norm.csv (updated in-place).
 */

import { readFileSync, writeFileSync } from "fs";
import { stringify } from "csv-stringify/sync";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const JSON_FILE = path.join(ROOT, "candidates_compressed_norm.json");
const CSV_FILE  = path.join(ROOT, "candidates_compressed_norm.csv");

// ─── NIRF Overall Rankings 2024 + metadata ────────────────────────────────────
// Source: NIRF 2024 Overall ranking (https://www.nirfindia.org)
const COLLEGE_DB = [
  // IITs — all Tier 1
  { id: "IIT-MAD", norm: "IIT Madras",         nirf: 1,  tier: "T1", aliases: ["iit madras", "indian institute of technology madras"] },
  { id: "IIT-DEL", norm: "IIT Delhi",           nirf: 2,  tier: "T1", aliases: ["iit delhi", "iitd", "indian institute of technology delhi"] },
  { id: "IIT-BOM", norm: "IIT Bombay",          nirf: 3,  tier: "T1", aliases: ["iit bombay", "iitb", "indian institute of technology bombay"] },
  { id: "IIT-KAN", norm: "IIT Kanpur",          nirf: 4,  tier: "T1", aliases: ["iit kanpur", "iitk", "indian institute of technology kanpur"] },
  { id: "IIT-RKE", norm: "IIT Roorkee",         nirf: 5,  tier: "T1", aliases: ["iit roorkee", "iitr", "indian institute of technology roorkee"] },
  { id: "IIT-KGP", norm: "IIT Kharagpur",       nirf: 6,  tier: "T1", aliases: ["iit kharagpur", "iitkgp", "indian institute of technology kharagpur"] },
  { id: "IIT-GUW", norm: "IIT Guwahati",        nirf: 7,  tier: "T1", aliases: ["iit guwahati", "iitg"] },
  { id: "IIT-HYD", norm: "IIT Hyderabad",       nirf: 8,  tier: "T1", aliases: ["iit hyderabad", "iith"] },
  { id: "IIT-RPR", norm: "IIT Ropar",           nirf: 32, tier: "T1", aliases: ["iit ropar", "indian institute of technology ropar"] },

  // AIIMS
  { id: "AIIMS-DEL", norm: "AIIMS New Delhi", nirf: 10, tier: "T1", aliases: ["aiims new delhi", "aiims delhi", "aiims"] },

  // IIMs
  { id: "IIM-BLR", norm: "IIM Bangalore", nirf: 15, tier: "T1", aliases: ["iim bangalore", "iimb", "indian institute of management bangalore"] },

  // NITs
  { id: "NIT-TRY", norm: "NIT Trichy",          nirf: 9,  tier: "T2", aliases: ["nit trichy", "nit tiruchirappalli"] },
  { id: "NIT-KAR", norm: "NITK Surathkal",      nirf: 24, tier: "T2", aliases: ["nitk", "nit karnataka", "national institute of technology karnataka", "surathkal", "nitk surathkal"] },

  // BITS
  { id: "BITS-PIL", norm: "BITS Pilani",  nirf: 28, tier: "T2", aliases: ["bits pilani", "bits", "birla institute of technology and science"] },

  // IIITs
  { id: "IIIT-HYD", norm: "IIIT Hyderabad", nirf: 52, tier: "T2", aliases: ["iiit hyderabad", "iiit-h", "international institute of information technology hyderabad"] },
  { id: "IIIT-BLR", norm: "IIIT Bangalore", nirf: 120, tier: "T2", aliases: ["iiit bangalore", "iiitb", "international institute of information technology bangalore"] },

  // Other Indian
  { id: "MIT-MNP", norm: "MIT Manipal",   nirf: 49, tier: "T3", aliases: ["mit manipal", "manipal institute of technology", "mit manipal karnataka"] },
  { id: "PICT-PUN", norm: "PICT Pune",    nirf: 150, tier: "T3", aliases: ["pict pune", "pict", "pune institute of computer technology"] },
  { id: "ASHOKA",  norm: "Ashoka University", nirf: 999, tier: "T3", aliases: ["ashoka university", "ashoka uni"] },

  // International
  { id: "INTL-US-WUSTL", norm: "Washington University in St. Louis", nirf: 0, tier: "Intl", aliases: ["washington university in st. louis", "wash u", "washu"] },
  { id: "INTL-CA-UW",    norm: "University of Waterloo",             nirf: 0, tier: "Intl", aliases: ["uwaterloo", "university of waterloo", "waterloo"] },
  { id: "INTL-US-UW",    norm: "University of Washington",           nirf: 0, tier: "Intl", aliases: ["university of washington seattle", "university of washington", "uw seattle"] },
  { id: "INTL-US-COLUM", norm: "Columbia University",                nirf: 0, tier: "Intl", aliases: ["columbia university", "columbia"] },
];

// ─── Department normalization map ─────────────────────────────────────────────
// canonical → list of aliases (all lowercase)
const DEPT_MAP = [
  { norm: "Computer Science",            aliases: ["cs", "computer science", "computer science and engineering", "cse", "comp sci", "computer science & engineering", "b.tech in computer science"] },
  { norm: "Mathematics & Computing",     aliases: ["mathematics and computing", "mathematics & computing", "maths and computing"] },
  { norm: "Mathematics & CS",            aliases: ["computer science and mathematics", "mathematics and computer science", "pure math", "math", "mathematics"] },
  { norm: "CS & Physics",                aliases: ["computer science and physics"] },
  { norm: "CS & Economics",              aliases: ["computer science and economics"] },
  { norm: "Electrical Engineering",      aliases: ["electrical engineering", "ee", "electrical and electronics engineering", "eee", "b.tech in electrical engineering"] },
  { norm: "Mechanical Engineering",      aliases: ["mechanical engineering", "me", "b.tech in mechanical engineering"] },
  { norm: "Engineering Design",          aliases: ["engineering design"] },
  { norm: "Chemical Engineering",        aliases: ["chemical engineering"] },
  { norm: "Aerospace Engineering",       aliases: ["aerospace engineering", "aerospace", "aeronautical engineering"] },
  { norm: "Energy Engineering",          aliases: ["energy engineering"] },
  { norm: "Cyber Physical Systems",      aliases: ["cyber physical systems", "cps"] },
  { norm: "Architecture",               aliases: ["architecture"] },
  { norm: "Automotive Engineering",      aliases: ["automotive engineering"] },
];

// ─── Lookup helpers ───────────────────────────────────────────────────────────

function normalizeKey(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

function lookupCollege(raw) {
  if (!raw) return null;
  const key = normalizeKey(raw);
  for (const c of COLLEGE_DB) {
    if (c.aliases.some(a => key.includes(a) || a.includes(key))) return c;
  }
  // Partial: check if any alias token appears
  for (const c of COLLEGE_DB) {
    if (c.aliases.some(a => key.split(" ").some(w => w.length > 3 && a.includes(w)))) return c;
  }
  return null;
}

function lookupDept(raw) {
  if (!raw) return null;
  const key = normalizeKey(raw);
  for (const d of DEPT_MAP) {
    if (d.aliases.some(a => a === key || key.includes(a))) return d.norm;
  }
  // Fallback partial
  for (const d of DEPT_MAP) {
    if (d.aliases.some(a => key.split(" ").some(w => w.length > 3 && a.includes(w)))) return d.norm;
  }
  return raw; // keep original if no match
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const candidates = JSON.parse(readFileSync(JSON_FILE, "utf-8"));

let matched = 0, unmatched = [];
for (const c of candidates) {
  const hit = lookupCollege(c.college);
  if (hit) {
    c.nirf_rank    = hit.nirf;
    c.college_tier = hit.tier;
    c.college_id   = hit.id;
    c.college_norm = hit.norm;
    matched++;
  } else {
    c.nirf_rank    = c.college ? 999 : null;
    c.college_tier = c.college ? "NA" : null;
    c.college_id   = null;
    c.college_norm = c.college || null;
    if (c.college) unmatched.push(c.college);
  }
  c.dept_norm = lookupDept(c.department);
}

// Report
console.log(`Colleges matched: ${matched}/${candidates.filter(c=>c.college).length}`);
if (unmatched.length) console.log(`Unmatched: ${[...new Set(unmatched)].join(", ")}`);

// Write JSON
writeFileSync(JSON_FILE, JSON.stringify(candidates, null, 2), "utf-8");
console.log(`✓ Updated ${JSON_FILE}`);

// Write CSV
const cols = Object.keys(candidates[0]);
writeFileSync(CSV_FILE, stringify(candidates, { header: true, columns: cols }), "utf-8");
console.log(`✓ Updated ${CSV_FILE}`);

// Quick summary table
console.log("\n── College → NIRF rank, tier, dept_norm ──────────────────────────────");
for (const c of candidates) {
  if (c.college) {
    console.log(
      String(c.name).padEnd(22),
      String(c.college_norm || c.college).padEnd(28),
      String(c.college_id || "?").padEnd(14),
      `NIRF:${c.nirf_rank ?? "?"}`.padEnd(10),
      `[${c.college_tier || "?"}]`.padEnd(6),
      c.dept_norm || ""
    );
  }
}
