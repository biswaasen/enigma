# Research: Hackathon / Residency Selection — Insights for Tuning

Summary of what selectors (accelerators, residencies, hackathons) look for and typical cohort sizes, with implications for your predictor.

---

## 1. Main points committees consider

### A. Judging rubrics (hackathons / pitch competitions)

| Dimension | Typical weight | What they assess |
|-----------|----------------|------------------|
| **Innovation & originality** | 25% | Novelty, non-obvious ideas, “earned insight” vs. obvious/derivative. |
| **Technical execution** | 20–25% | Does it work? Code quality, architecture, prototype > pitch. |
| **Impact & scalability** | 20–25% | Market potential, real problem, path to scale. |
| **Design & UX** | 10–15% | Polish, usability. |
| **Presentation / communication** | 10–20% | Clarity, one-liner, “movie trailer” in 10 min. |
0
Sources: NexHacks, LayerX, DoraHacks, DVHacks-style rubrics.

### B. Accelerator / residency (a16z Speedrun, YC-style)

- **Team**
  - Co-founders who already have “reps” together (worked together, roommates, coded together).
  - Clear roles, evidence of having resolved conflict.
  - Founder chemistry in interviews (who speaks, who defers, defined roles).
- **Velocity (distinct from traction)**
  - Speed of: build → release → learn. At least one founder who can build core product.
- **Traction / validation**
  - Quality of traction: design partners / LOIs < short-term revenue < recurring revenue.
  - Customer discovery: volume of conversations, “excited” vs “had to beg” interest.
  - Knowing market history, why past attempts failed, who the players are.
- **Idea / insight**
  - Non-obvious idea; “why you” and “why now”; secret/earned insight.
  - Evidence of going deep (idea maze, competitive landscape, why others will fail).
- **Communication**
  - One-liner, pithy value prop; can “brag” in a way that builds conviction; 10‑minute “trailer.”

### C. Lossfunk-style residency (India, ~10 seats)

- **Who they want:** Coders/researchers with intermediate–advanced AI; would work on AI even unpaid.
- **Not for:** API wrappers only; people mainly looking for co-founder or “tangible outcome” like a classic accelerator.
- **Space:** ~10 people per batch (physical capacity), so selection is very tight when applicant pool is large.

---

## 2. How many get selected (52 applicants → how many spots?)

| Program type | Typical cohort size | Approx. acceptance rate |
|--------------|---------------------|--------------------------|
| **Lossfunk Residency** | ~10 people | Not published; space-limited. |
| **VAIA (India AI residency)** | Up to 8 builders | — |
| **a16z Speedrun** | 50–70 startups | &lt;0.4% (e.g. 19k → ~70). |
| **Y Combinator** | 100–400 per batch | ~1–2%. |
| **Techstars** | ~10–12 per program | &lt;2%. |

For **52 applicants** and a **Lossfunk-like** program (~10 seats):

- **Rough target:** ~10–12 selected → **~20% accept rate**.
- If the program is more accelerator-like (e.g. 20–30 spots), **~40–55%** could be accepted.

So for your predictor:

- **Calibrate P(accept)** so that the number of candidates above a threshold (e.g. 0.5) is in the right ballpark (e.g. 10–15 for “top 10”).
- You can tune the **decision threshold** (e.g. top 10 by score, or P(accept) > 0.6) to match “how many we actually take.”

---

## 3. Tuning suggestions for your model

### A. Features you already have (align with research)

- **technical_strength** ↔ Technical execution.
- **clarity_of_thought** ↔ Communication / “movie trailer” / one-liner.
- **ambition_level** ↔ Impact & scalability.
- **execution_speed** ↔ Velocity (build/release/learn).
- **product_quality** ↔ Working prototype, polish.
- **originality** ↔ Non-obvious idea, earned insight.
- **communication_quality** ↔ Presentation, conviction.
- **confidence** (0–1) ↔ Self-belief / “brag” that builds conviction.
- **team_size / solo_founder_flag** ↔ Team quality; selectors often prefer small, tight teams (2–3) with history.

So your rubric already maps well; the main lever is **how the LLM is prompted** and **how you aggregate** (e.g. weight originality and execution_speed a bit higher if you want to mimic accelerator criteria).

### B. Possible feature additions (from research)

- **Idea clarity / differentiation** (1–5): “One clear sentence; non-obvious; why this team.”
- **Validation depth** (1–5): Customer conversations, LOIs, design partners, revenue (even soft).
- **Team history** (0/1 or 1–5): Have founders worked together before? (You may not have this in text; infer from “we’ve been building together” etc.)
- **Market/competitive awareness** (1–5): “Knows landscape, why others fail.”

You can add these as extra LLM-output dimensions in `extract-features.js` and include them in the feature set for training.

### C. Calibration and threshold

- **Cohort size:** Decide “we take ~10” (or 15, or 20). Then:
  - Either: rank by **acceptance_probability** and take top K.
  - Or: set a **threshold** (e.g. P ≥ 0.6) and cap at K; or use threshold so that ~K candidates are above it (iteratively tune threshold on a validation set).
- **Labels:** When you have real accept/reject labels, retrain with **accepted** as target; your current proxy (e.g. confidence_num ≥ 0.65) is a stand-in.

### D. LLM prompt tweaks (extract-features.js)

- Ask the model to score **originality** and **execution_speed** with “accelerator judge” in mind: non-obvious idea, speed of shipping and learning.
- Ask for **communication_quality**: “Can they explain the idea in one sentence and build conviction?”
- Optionally add one more field: **idea_clarity** or **validation_depth** (1–5) from the application text.

---

## 4. References (short)

- Lossfunk Residency: https://lossfunk.com/residency/ (cohort ~10, Bangalore).
- a16z Speedrun – what we look for: https://speedrun.substack.com/p/what-we-look-for-in-applications (team, velocity, traction, idea, communication).
- Hackathon judging (NexHacks, LayerX, DoraHacks): innovation, technical execution, impact, design, presentation.
- Cohort sizes / acceptance: a16z &lt;0.4%, YC 1–2%, Techstars &lt;2%; VAIA 8, Lossfunk ~10.

Use this to tune: (1) rubric and prompt in `extract-features.js`, (2) feature set and target in `train.py`, (3) threshold or top-K in `predict.py` / viz so “how many selected” matches your program (e.g. ~10 out of 52).
