"""
Multi-model training.
Features: advocate scores + skeptic scores + human in-person + structural.
Target: top ~30% (15/52) by research-thesis composite.
Models: LR + GradientBoosting → both saved for ensemble.
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import joblib
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import StratifiedKFold, cross_val_score
from sklearn.ensemble import GradientBoostingClassifier

ROOT = Path(__file__).resolve().parent.parent
FEATURES_JSON = ROOT / "data" / "features.json"
MODEL_DIR = ROOT / "data" / "models"
SCALER_PATH = MODEL_DIR / "scaler.joblib"
LR_PATH = MODEL_DIR / "logistic.joblib"
GBM_PATH = MODEL_DIR / "xgb.joblib"
FEATURE_NAMES_PATH = MODEL_DIR / "feature_names.json"

TARGET_SELECT_PCT = 0.40
N_SELECT = 20

# Advocate scores (FOR)
ADV_KEYS = ["adv_execution_evidence", "adv_velocity", "adv_technical_depth",
            "adv_idea_insight", "adv_person_signal"]
# Skeptic scores (AGAINST — higher = worse)
SKP_KEYS = ["skp_execution_gaps", "skp_bs_factor", "skp_coachability_risk",
            "skp_commitment_risk", "skp_idea_risk"]
# Judge
VRD_KEYS = ["vrd_final_score", "vrd_conviction"]
# Human in-person
HUMAN_KEYS = ["human_depth_vs_bs", "human_communication", "human_coachability",
              "human_energy", "human_founder_vibe"]
# Structural
STRUCTURAL_KEYS = ["team_size", "solo_founder_flag", "confidence_num", "has_human"]
# New human forecast signals
FORECAST_KEYS = ["shaurya_pick", "forecast_pct_norm"]


def load_features():
    with open(FEATURES_JSON, encoding="utf-8") as f:
        return json.load(f)


def build_df(rows):
    all_keys = ADV_KEYS + SKP_KEYS + VRD_KEYS + HUMAN_KEYS + STRUCTURAL_KEYS + FORECAST_KEYS
    records = []
    for r in rows:
        vec = {k: (r.get(k) if r.get(k) is not None else np.nan) for k in all_keys}
        vec["candidate_id"] = r.get("candidate_id", "")
        vec["name"] = r.get("name", "")
        records.append(vec)
    return pd.DataFrame(records)


def get_target(df):
    """
    Research-thesis composite:
    - Person signal: in-person when present, else adv_person_signal (LLM-inferred from exp)
    - Counter-thought: penalise high skeptic scores (bs_factor, coachability_risk)
    - Track: execution_evidence + velocity + technical_depth
    - Structural: team confidence, judge verdict
    """
    if "accepted" in df.columns and df["accepted"].notna().any():
        print("  Using real accepted labels.")
        return df["accepted"].fillna(0).astype(int)

    n = len(df)
    k = min(max(1, int(n * TARGET_SELECT_PCT)), N_SELECT)

    conf = df["confidence_num"].fillna(0).values
    has_human = df["has_human"].fillna(0).values.astype(bool)

    human_mean = df[HUMAN_KEYS].mean(axis=1).fillna(0).values
    adv_person = df["adv_person_signal"].fillna(0).values
    person_score = np.where(has_human, human_mean, adv_person)

    track = df[["adv_execution_evidence", "adv_velocity", "adv_technical_depth"]].mean(axis=1).fillna(0).values
    idea = df[["adv_idea_insight"]].mean(axis=1).fillna(0).values

    # Counter-thought penalty: skeptic concerns reduce score
    bs = df["skp_bs_factor"].fillna(3).values          # 3 = neutral
    coach_risk = df["skp_coachability_risk"].fillna(3).values
    skeptic_penalty = (bs + coach_risk) / 2.0

    # Judge's direct calibrated view
    judge_score = df["vrd_final_score"].fillna(0.3).values * 5  # scale 0-1 → 0-5

    # Human forecast signals (strongest available signal — explicit human probability + binary pick)
    forecast = df["forecast_pct_norm"].fillna(0.3).values * 5   # scale 0-1 → 0-5
    shaurya  = df["shaurya_pick"].fillna(0).values               # 0/1 binary

    score = (
        conf * 0.5
        + person_score * 2.0
        + track * 1.0
        + idea * 0.6
        + judge_score * 0.5
        + forecast * 3.0       # human probability forecast — highest weight
        + shaurya  * 1.5       # binary human pick bonus
        - (skeptic_penalty - 3) * 0.5
    )

    rank = np.argsort(np.argsort(-score))
    y = (rank < k).astype(int)
    selected = [df["name"].iloc[i] for i in range(n) if y[i] == 1]
    print(f"  Top {k} selected: {', '.join(selected)}")
    return pd.Series(y, index=df.index)


def main():
    if not FEATURES_JSON.exists():
        print("Run npm run extract first"); sys.exit(1)

    rows = load_features()
    df = build_df(rows)

    feature_cols = [c for c in (ADV_KEYS + SKP_KEYS + VRD_KEYS + HUMAN_KEYS + STRUCTURAL_KEYS + FORECAST_KEYS)
                    if c in df.columns]
    X = df[feature_cols].fillna(0).astype(float)
    y = get_target(df)
    n_pos = int(y.sum())
    print(f"Target: {n_pos}/{len(df)} labeled as selected (~{100*n_pos/len(df):.0f}%)")

    # Up-weight solos with y=1 so model respects strong-background solo founders
    solo = df["solo_founder_flag"].fillna(0).values
    sample_weight = np.where((solo == 1) & (y.values == 1), 2.5, 1.0)

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    with open(FEATURE_NAMES_PATH, "w") as f:
        json.dump(feature_cols, f, indent=2)

    scaler = StandardScaler()
    X_s = scaler.fit_transform(X)
    joblib.dump(scaler, SCALER_PATH)

    # Model 1: Logistic Regression (calibrated; lower C + saga solver for stability)
    lr = LogisticRegression(max_iter=2000, C=0.3, solver="saga", class_weight="balanced", random_state=42)
    lr.fit(X_s, y, sample_weight=sample_weight)
    joblib.dump(lr, LR_PATH)
    cv_lr = cross_val_score(lr, X_s, y, cv=StratifiedKFold(3, shuffle=True, random_state=42), scoring="roc_auc")
    print(f"LR  CV AUC: {cv_lr.mean():.3f} ± {cv_lr.std():.3f}")

    # Model 2: Gradient Boosting (captures non-linear interactions)
    gbm = GradientBoostingClassifier(n_estimators=150, max_depth=3, learning_rate=0.05,
                                     subsample=0.8, random_state=42)
    gbm.fit(X, y, sample_weight=sample_weight)
    joblib.dump(gbm, GBM_PATH)
    cv_gbm = cross_val_score(gbm, X, y, cv=StratifiedKFold(3, shuffle=True, random_state=42), scoring="roc_auc")
    print(f"GBM CV AUC: {cv_gbm.mean():.3f} ± {cv_gbm.std():.3f}")

    # Feature importance from GBM
    imp = dict(zip(feature_cols, gbm.feature_importances_))
    top5 = sorted(imp.items(), key=lambda x: -x[1])[:5]
    print("Top features (GBM):", ", ".join(f"{k}={v:.3f}" for k, v in top5))
    print(f"Models saved → {MODEL_DIR}")


if __name__ == "__main__":
    main()
