"""
Ensemble prediction:
  40% Gradient Boosting (non-linear feature interactions)
  30% Logistic Regression (calibrated linear)
  30% Research-thesis composite (grounded in EF selection logic)

Output per candidate: acceptance_probability, strengths (advocate bullets),
concerns (skeptic bullets), verdict one-liner.
"""
import csv
import json
import sys
from pathlib import Path

import joblib
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
FEATURES_JSON = ROOT / "data" / "features.json"
OUT_JSON = ROOT / "data" / "predictions.json"
OUT_CSV = ROOT / "data" / "predictions.csv"
MODEL_DIR = ROOT / "data" / "models"
LR_PATH = MODEL_DIR / "logistic.joblib"
GBM_PATH = MODEL_DIR / "xgb.joblib"
SCALER_PATH = MODEL_DIR / "scaler.joblib"
FEATURE_NAMES_PATH = MODEL_DIR / "feature_names.json"

HUMAN_KEYS = ["human_depth_vs_bs", "human_communication", "human_coachability",
              "human_energy", "human_founder_vibe"]
PERSON_RUBRIC = ["adv_person_signal"]
TRACK_KEYS = ["adv_execution_evidence", "adv_velocity", "adv_technical_depth"]
IDEA_KEYS = ["adv_idea_insight"]


def composite_score(r):
    """Research-thesis composite (same formula as train get_target)."""
    conf = r.get("confidence_num") or 0
    has_human = bool(r.get("has_human"))
    human_vals = [r.get(k) for k in HUMAN_KEYS if r.get(k) is not None]
    person = float(np.mean(human_vals)) if has_human and human_vals else float(r.get("adv_person_signal") or 0)
    track = float(np.mean([r.get(k) or 0 for k in TRACK_KEYS]))
    idea = float(r.get("adv_idea_insight") or 0)
    bs = float(r.get("skp_bs_factor") or 3)
    coach_risk = float(r.get("skp_coachability_risk") or 3)
    skeptic_pen = (bs + coach_risk) / 2.0
    judge = float(r.get("vrd_final_score") or 0.3) * 5
    forecast = float(r.get("forecast_pct_norm") or 0.3) * 5
    shaurya  = float(r.get("shaurya_pick") or 0)
    return (conf * 0.5 + person * 2.0 + track * 1.0 + idea * 0.6
            + judge * 0.5 + forecast * 3.0 + shaurya * 1.5
            - (skeptic_pen - 3) * 0.5)


def main():
    for p in [FEATURES_JSON, GBM_PATH, LR_PATH, SCALER_PATH, FEATURE_NAMES_PATH]:
        if not Path(p).exists():
            print(f"Missing {p}. Run extract then train first."); sys.exit(1)

    with open(FEATURES_JSON, encoding="utf-8") as f:
        rows = json.load(f)
    with open(FEATURE_NAMES_PATH) as f:
        feature_cols = json.load(f)

    lr = joblib.load(LR_PATH)
    gbm = joblib.load(GBM_PATH)
    scaler = joblib.load(SCALER_PATH)

    X = np.array([[r.get(c) if r.get(c) is not None else 0 for c in feature_cols]
                  for r in rows], dtype=float)
    X = np.nan_to_num(X, nan=0.0)
    X_s = scaler.transform(X)

    lr_probs = lr.predict_proba(X_s)[:, 1]
    gbm_probs = gbm.predict_proba(X)[:, 1]

    raw_comp = np.array([composite_score(r) for r in rows])
    c_min, c_max = raw_comp.min(), raw_comp.max()
    comp_norm = (raw_comp - c_min) / (c_max - c_min + 1e-9)

    # Ensemble: 40% GBM + 30% LR + 30% composite
    probs = 0.40 * gbm_probs + 0.30 * lr_probs + 0.30 * comp_norm

    # GBM feature importance for "what drove this"
    gbm_imp = gbm.feature_importances_
    top_feature_indices = np.argsort(gbm_imp)[::-1][:5]
    global_top_features = [feature_cols[i] for i in top_feature_indices]

    out = []
    for i, r in enumerate(rows):
        out.append({
            "candidate_id": r.get("candidate_id", ""),
            "name": r.get("name", ""),
            "acceptance_probability": round(float(probs[i]), 4),
            "has_human": bool(r.get("has_human")),
            "strengths": r.get("adv_reasons") or [],
            "concerns": r.get("skp_reasons") or [],
            "verdict": r.get("vrd_one_liner") or "",
            "judge_score": round(float(r.get("vrd_final_score") or 0), 3),
            "top_features": global_top_features,
            # Sub-scores for viz — all guarded to avoid NaN/None in JSON
            "scores": {
                "person":     round(float(composite_score(r) * 0 + (np.mean([r.get(k) for k in HUMAN_KEYS if r.get(k) is not None]) if any(r.get(k) is not None for k in HUMAN_KEYS) else (r.get("adv_person_signal") or 0))), 2),
                "track":      round(float(np.nanmean([float(r.get(k) or 0) for k in TRACK_KEYS])), 2),
                "idea":       round(float(r.get("adv_idea_insight") or 0), 2),
                "bs_risk":    round(float(r.get("skp_bs_factor") or 3), 2),
                "coach_risk": round(float(r.get("skp_coachability_risk") or 3), 2),
            },
        })

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2)
    print(f"Wrote {len(out)} predictions → {OUT_JSON}")

    # CSV export
    with open(OUT_CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["rank", "name", "acceptance_probability", "judge_score",
                    "person_score", "track_score", "bs_risk", "verdict"])
        sorted_out = sorted(out, key=lambda x: -x["acceptance_probability"])
        for rank, r in enumerate(sorted_out, 1):
            w.writerow([rank, r["name"], r["acceptance_probability"], r["judge_score"],
                        r["scores"]["person"], r["scores"]["track"],
                        r["scores"]["bs_risk"], r["verdict"]])
    print(f"Wrote CSV → {OUT_CSV}")


if __name__ == "__main__":
    main()
