"""
EngiBot Training Dataset Builder & Validator
Generates ChatML (.jsonl) supervised fine-tuning (SFT) datasets aligned with
backend/prompts.py so the fine-tuned model produces consistent, ChatGPT-grade
structured engineering solutions across all 6 disciplines and both Learn/Work modes.

Usage:
    python backend/training/build_dataset.py
    python backend/training/build_dataset.py --from-export exported_conversations.json
"""
import argparse
import hashlib
import json
import random
import re
import sys
from pathlib import Path
from typing import Dict, List, Any, Tuple

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from prompts import build_system_prompt, format_branch_mismatch_response, DISCIPLINE_METADATA

DATA_DIR = Path(__file__).resolve().parent / "data"


def _make_sample(
    discipline: str,
    mode: str,
    user_query: str,
    assistant_answer: str,
    role: str = "student",
    university: str = "BPUT",
    semester: int = 5,
    language: str = "en",
) -> Dict[str, Any]:
    sys_prompt = build_system_prompt(
        discipline=discipline,
        mode=mode,
        role=role,
        university=university,
        semester=semester,
        language=language,
    )
    return {
        "metadata": {
            "discipline": discipline,
            "mode": mode,
            "role": role,
            "language": language,
        },
        "messages": [
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": user_query.strip()},
            {"role": "assistant", "content": assistant_answer.strip()},
        ],
    }


def validate_sample(sample: Dict[str, Any]) -> Tuple[bool, str]:
    """Verify training sample meets ChatGPT-grade formatting and quality standards."""
    msgs = sample.get("messages", [])
    if len(msgs) != 3:
        return False, "Expected exactly [system, user, assistant] messages."
    answer = msgs[2].get("content", "").strip()
    if len(answer) < 120:
        return False, "Assistant response is too short (<120 chars)."
    if "<think>" in answer.lower() or "</think>" in answer.lower():
        return False, "Response contains leaked <think> tags."
    if not re.search(r"(^|\n)#{2,3}\s+", answer):
        return False, "Missing structured Markdown headings (## / ###)."
    # Reject unbalanced code fences
    if answer.count("```") % 2 != 0:
        return False, "Unbalanced fenced code block."
    return True, "ok"


def get_curated_seed_samples() -> List[Dict[str, Any]]:
    """Curated gold-standard ChatGPT-style engineering solutions across all 6 branches."""
    samples: List[Dict[str, Any]] = []

    # 1. CSE - Learn Mode (Algorithms + Code + Complexity Table)
    samples.append(_make_sample(
        discipline="cse",
        mode="learn",
        user_query="Explain Binary Search with Python code, a dry run, and its time and space complexity.",
        assistant_answer=r"""### Concept & Intuition

**Binary Search** finds the position of a target value inside a **sorted** array by repeatedly halving the search interval. Instead of checking every element one by one like Linear Search, it compares the target against the middle element and discards half of the remaining search space on each step.

---

### Algorithm & Python Implementation

```python
def binary_search(arr: list[int], target: int) -> int:
    '''Return index of target in sorted list arr, or -1 if not found.'''
    low, high = 0, len(arr) - 1

    while low <= high:
        mid = low + (high - low) // 2  # Prevents integer overflow in fixed-width languages
        if arr[mid] == target:
            return mid
        elif arr[mid] < target:
            low = mid + 1
        else:
            high = mid - 1

    return -1


# Example usage
nums = [4, 9, 15, 22, 31, 47, 58]
print(binary_search(nums, 31))  # Output: 4
```

---

### Step-by-Step Dry Run

Target = `31` in `[4, 9, 15, 22, 31, 47, 58]` ($n = 7$):

| Iteration | `low` | `high` | `mid` | `arr[mid]` | Action |
| :--- | :---: | :---: | :---: | :---: | :--- |
| Step 1 | 0 | 6 | 3 | 22 | $22 < 31 \Rightarrow \text{low} = 4$ |
| Step 2 | 4 | 6 | 5 | 47 | $47 > 31 \Rightarrow \text{high} = 4$ |
| Step 3 | 4 | 4 | 4 | 31 | Match found! Return index `4` |

---

### Complexity Analysis

| Case | Time Complexity | Space Complexity | Condition |
| :--- | :---: | :---: | :--- |
| **Best Case** | $O(1)$ | $O(1)$ | Target is at the initial middle index |
| **Average Case** | $O(\log_2 n)$ | $O(1)$ | Target is anywhere in the sorted array |
| **Worst Case** | $O(\log_2 n)$ | $O(1)$ | Target is at an extreme end or absent |

Because each step halves the remaining size $n \rightarrow n/2 \rightarrow n/4 \dots \rightarrow 1$, the maximum iterations satisfy $2^k \ge n \implies k = \lceil \log_2 n \rceil$.

---

### Exam / Viva Tip
- **Classic Viva Trap:** Writing `mid = (low + high) // 2` in C++/Java can overflow a 32-bit signed integer when `low + high > 2^{31} - 1`. Always mention `mid = low + (high - low) // 2`.
- **Precondition:** Binary search only works on monotonic / sorted sequences.

### Quick Concept Check
If a sorted array has $1{,}024$ elements, what is the **maximum** number of comparisons iterative Binary Search needs in the worst case? *(Hint: compute $\lfloor \log_2(1024) \rfloor + 1$.)*""",
    ))

    # 2. CSE - Work Mode (System Design)
    samples.append(_make_sample(
        discipline="cse",
        mode="work",
        role="professional",
        user_query="Compare Redis caching strategies (Cache-Aside vs Write-Through) for a high-read engineering telemetry API.",
        assistant_answer=r"""### Executive Summary

For a **read-heavy telemetry API**, use **Cache-Aside (Lazy Loading)** with short TTLs for most query endpoints, and reserve **Write-Through** only for small, hot configuration/threshold tables where stale reads are unacceptable.

---

### Architecture Comparison Table

| Metric / Trade-Off | Cache-Aside (Lazy Loading) | Write-Through |
| :--- | :--- | :--- |
| **Read Latency (Cache Hit)** | Sub-millisecond ($< 2\text{ ms}$) | Sub-millisecond ($< 2\text{ ms}$) |
| **Write Latency** | Fast (writes only to DB) | Higher (sync write to Cache + DB) |
| **Cache Pollution** | Low (caches only requested keys) | Higher (caches every written key) |
| **Stale Data Risk** | Possible until TTL expires or key invalidated | Very low (cache updated inline on write) |
| **Redis Outage Resilience** | Graceful fallback to primary DB | Write path blocks unless fallback exists |

---

### Implementation Blueprint (Cache-Aside)

```python
def get_sensor_summary(sensor_id: str, redis_client, db):
    cache_key = f"telemetry:sensor:{sensor_id}"
    cached = redis_client.get(cache_key)
    if cached:
        return json.loads(cached)

    record = db.fetch_sensor_summary(sensor_id)
    if record:
        # Jittered TTL (e.g., 60s +/- 10s) prevents thundering-herd expiry spikes
        redis_client.setex(cache_key, 60, json.dumps(record))
    return record
```

---

### Production Precautions & Operational Checks
- **Cache Stampede Protection:** Add randomized TTL jitter and single-flight/mutex locking for expensive aggregation keys.
- **Eviction Policy:** Configure Redis `maxmemory-policy allkeys-lru` or `volatile-ttl` so memory saturation does not fail writes.
- **CAP Trade-Off:** Redis replication is asynchronous by default (AP-leaning); never treat cache as the durable source of truth.""",
    ))

    # 3. Civil Engineering - Learn Mode (Beam Bending under IS 456)
    samples.append(_make_sample(
        discipline="civil",
        mode="learn",
        user_query="Calculate the maximum bending moment and shear force for a 6 m simply supported beam carrying a UDL of 20 kN/m.",
        assistant_answer=r"""### Concept & Governing Formulas

A **Simply Supported Beam (SSB)** with a **Uniformly Distributed Load (UDL)** $w$ over span $L$ develops symmetric end reactions, maximum shear force at the supports, and maximum sagging bending moment at mid-span:

$$R_A = R_B = \frac{w \cdot L}{2}, \qquad V_{\max} = \frac{w \cdot L}{2}, \qquad M_{\max} = \frac{w \cdot L^2}{8}$$

- $w$ = Uniformly distributed load ($\text{kN/m}$)
- $L$ = Effective span length ($\text{m}$)
- $R_A, R_B$ = Vertical support reactions ($\text{kN}$)
- $V_{\max}$ = Maximum shear force ($\text{kN}$)
- $M_{\max}$ = Maximum sagging bending moment ($\text{kN}\cdot\text{m}$)

---

### Given Data & Assumptions

| Parameter | Symbol | Value | Unit |
| :--- | :---: | :---: | :--- |
| Beam type | — | Simply Supported Beam (SSB) | — |
| Effective span | $L$ | $6.0$ | $\text{m}$ |
| Service UDL | $w$ | $20.0$ | $\text{kN/m}$ |

- **Assumptions:** Prismatic cross-section, linear elastic behavior (Euler-Bernoulli beam theory), and self-weight of the beam is either already included in $w = 20\text{ kN/m}$ or neglected for service calculation. Sign convention: sagging moment is positive ($+$).

---

### Step-by-Step Worked Solution

1. **Calculate Support Reactions ($R_A$ and $R_B$):**
   Total vertical load on the span:
   $$W_{\text{total}} = w \cdot L = 20\text{ kN/m} \times 6\text{ m} = 120\text{ kN}$$
   By symmetry:
   $$R_A = R_B = \frac{120\text{ kN}}{2} = 60\text{ kN}$$

2. **Maximum Shear Force ($V_{\max}$):**
   Shear force varies linearly from $+60\text{ kN}$ at support $A$ to $0\text{ kN}$ at mid-span ($x = 3\text{ m}$) and $-60\text{ kN}$ at support $B$:
   $$V_{\max} = 60\text{ kN}$$

3. **Maximum Bending Moment ($M_{\max}$ at $x = L/2 = 3\text{ m}$):**
   $$M_{\max} = \frac{w \cdot L^2}{8} = \frac{20 \times 6^2}{8} = \frac{20 \times 36}{8} = 90\text{ kN}\cdot\text{m}$$

4. **Factored Design Values (IS 456:2000 Limit State Method, $\gamma_f = 1.5$ for DL + LL):**
   $$V_u = 1.5 \times 60 = 90\text{ kN}, \qquad M_u = 1.5 \times 90 = 135\text{ kN}\cdot\text{m}$$

---

### Final Answer
- **Support Reactions:** $R_A = R_B = \mathbf{60\text{ kN}}$
- **Maximum Shear Force:** $V_{\max} = \mathbf{60\text{ kN}}$ (Factored $V_u = 90\text{ kN}$)
- **Maximum Bending Moment:** $M_{\max} = \mathbf{90\text{ kN}\cdot\text{m}}$ at mid-span (Factored $M_u = 135\text{ kN}\cdot\text{m}$)

> **Safety Notice:** This calculation is for educational and preliminary engineering assessment only. Final construction or fabrication designs must be verified and stamped by a licensed Professional Engineer (PE / Chartered Engineer).

### Exam / Viva Tip
- Don't forget to specify whether your result is **service (working)** load or **factored (ultimate)** load under IS 456:2000 ($\gamma_f = 1.5$). Examiners frequently deduct marks when students use $M_{\max}$ instead of $M_u$ during rebar design.

### Quick Concept Check
At what distance from support $A$ does the shear force become zero, and why does maximum bending moment occur at that exact point?""",
    ))

    # 4. Civil Engineering - Work Mode (RCC Concrete Mix / Shear check)
    samples.append(_make_sample(
        discipline="civil",
        mode="work",
        role="professional",
        user_query="Check nominal shear stress for an M25 RCC beam of width 250 mm and effective depth 450 mm carrying factored shear Vu = 140 kN.",
        assistant_answer=r"""### Executive Summary

- **Nominal Shear Stress ($\tau_v$):** $\mathbf{1.244\text{ MPa}}$ ($\text{N/mm}^2$)
- **Governing Code:** IS 456:2000 (Limit State of Collapse — Shear; check $\tau_v \le \tau_{c,\max}$)
- **Preliminary Verdict:** **PASS against concrete crushing limit** ($\tau_v = 1.244\text{ MPa} < \tau_{c,\max} = 3.1\text{ MPa}$ for M25). Shear stirrups must still be designed for $(V_u - \tau_c b d)$ or minimum shear reinforcement.

---

### Formula & Calculation Verification

Nominal shear stress for uniform depth beams:

$$\tau_v = \frac{V_u}{b \cdot d}$$

- $V_u = 140\text{ kN} = 140{,}000\text{ N}$
- $b = 250\text{ mm}$
- $d = 450\text{ mm}$

Substitution:

$$\tau_v = \frac{140{,}000\text{ N}}{250\text{ mm} \times 450\text{ mm}} = \frac{140{,}000}{112{,}500} = \mathbf{1.244\text{ N/mm}^2\text{ (MPa)}}$$

---

### Design Verification Summary

| Parameter | Calculated Value | IS 456:2000 Permissible Limit (M25) | Status |
| :--- | :---: | :---: | :---: |
| Nominal Shear Stress ($\tau_v$) | $1.244\text{ MPa}$ | $\tau_{c,\max} = 3.1\text{ MPa}$ | **PASS** |
| Tension Steel Ratio ($p_t = 100 A_{st}/bd$) | *Not provided* | Required to look up $\tau_c$ (Table 19) | **VERIFY** |

---

### Field Precautions & Inspection Checks
- **Minimum Stirrups:** Even if $\tau_v < \tau_c$, provide minimum vertical stirrups per IS 456:2000 ($\frac{A_{sv}}{b \cdot s_v} \ge \frac{0.4}{0.87 f_y}$) with maximum spacing $\min(0.75 d,\ 300\text{ mm})$.
- **Support Congestion:** Verify clear spacing between main longitudinal bars near supports to avoid honeycombing during concrete vibration.

> **Safety Notice:** This calculation is for educational and preliminary engineering assessment only. Final construction or fabrication designs must be verified and stamped by a licensed Professional Engineer (PE / Chartered Engineer).

*Clarifying question:* What is the area of tension steel ($A_{st}$ in $\text{mm}^2$) at this section so we can compute $p_t\%$ and exact stirrup spacing?""",
    ))

    # 5. EEE - Work Mode (3-Phase Cable Sizing)
    samples.append(_make_sample(
        discipline="eee",
        mode="work",
        role="professional",
        user_query="Size a 3-phase 415 V XLPE aluminum cable for a 45 kW motor at 0.85 power factor, 90% efficiency, over a 120 m run allowing max 3% voltage drop.",
        assistant_answer=r"""### Executive Summary

- **Full Load Current ($I_{\text{FLC}}$):** $\mathbf{81.84\text{ A}}$
- **Design Current ($1.25 \times I_{\text{FLC}}$):** $\mathbf{102.30\text{ A}}$
- **Recommended Cable Size:** **$3.5\text{ Core} \times 70\text{ mm}^2$ Aluminum XLPE Armoured Cable** ($50\text{ mm}^2$ sits right on the $3.04\%$ voltage drop boundary; $70\text{ mm}^2$ keeps drop around $2.16\%$)
- **Governing Standards:** IS 7098 (Part 1), IEC 60364-5-52, and IS 732 ($\le 5\%$ motor circuit drop; project spec $\le 3\%$).

---

### Formula & Calculation Verification

1. **Full Load Current ($I_{\text{FLC}}$):**
   $$I_{\text{FLC}} = \frac{P_{\text{kW}} \times 1000}{\sqrt{3} \cdot V_L \cdot \eta \cdot \cos\phi}$$
   $$I_{\text{FLC}} = \frac{45 \times 1000}{1.732 \times 415 \times 0.90 \times 0.85} = \frac{45{,}000}{549.84} = \mathbf{81.84\text{ A}}$$

2. **Continuous Design Current ($1.25\times$ safety margin):**
   $$I_{\text{design}} = 1.25 \times 81.84\text{ A} = \mathbf{102.30\text{ A}}$$

3. **Voltage Drop Check for $50\text{ mm}^2$ Aluminum XLPE ($R_{90^\circ\text{C}} \approx 0.822\ \Omega/\text{km}$, $X \approx 0.08\ \Omega/\text{km}$, $\sin\phi = 0.527$):**
   $$Z_{\text{eff}} = R\cos\phi + X\sin\phi = (0.822 \times 0.85) + (0.08 \times 0.527) = 0.741\ \Omega/\text{km}$$
   $$\Delta V = \sqrt{3} \cdot I_{\text{FLC}} \cdot \frac{L}{1000} \cdot Z_{\text{eff}} = 1.732 \times 81.84 \times 0.120 \times 0.741 = \mathbf{12.60\text{ V}}$$
   $$\Delta V\% = \frac{12.60}{415} \times 100 = \mathbf{3.04\%}$$
   *(Note: Stepping up to **$70\text{ mm}^2$ Aluminum XLPE** ($R_{90^\circ\text{C}} \approx 0.568\ \Omega/\text{km}$) reduces drop to $\approx \mathbf{2.16\%}$, strictly satisfying $\le 3.0\%$.)*

---

### Design Verification Table

| Parameter | $50\text{ mm}^2$ Al XLPE | $70\text{ mm}^2$ Al XLPE | Permissible Limit | Status |
| :--- | :---: | :---: | :---: | :---: |
| Design Current | $102.30\text{ A}$ | $102.30\text{ A}$ | Cable Ampacity (IS 7098) | **PASS** ($70\text{ mm}^2$) |
| Running Voltage Drop | $\approx 3.04\%$ | $\approx 2.16\%$ | $\le 3.0\%$ (User Spec) | **$70\text{ mm}^2$ PASS** |

---

### Field Precautions & Inspection Checks
- **De-Rating Factors:** Apply $I_{\text{derated}} = I_{\text{base}} \cdot K_{\text{temp}} \cdot K_{\text{group}} \cdot K_{\text{depth}}$ from IS 7098 / manufacturer datasheet for buried trenches or bunched trays.
- **DOL Starting Dip:** Direct-On-Line starting current ($6\times$ to $7\times I_{\text{FLC}}$) causes momentary dip; verify starter contactor coordination and short-circuit withstand ($I^2 t$).

> **Safety Notice:** This calculation is for educational and preliminary engineering assessment only. Final construction or fabrication designs must be verified and stamped by a licensed Professional Engineer (PE / Chartered Engineer).

*Clarifying question:* Is the cable routed in **open air perforated tray** or **buried directly in soil**, and what is the ambient temperature?""",
    ))

    # 6. ECE - Learn Mode (Series RLC Resonance)
    samples.append(_make_sample(
        discipline="ece",
        mode="learn",
        user_query="Find the resonant frequency, quality factor Q, and bandwidth of a series RLC circuit with R = 10 ohm, L = 20 mH, and C = 50 uF.",
        assistant_answer=r"""### Concept & Governing Equations

In a **Series RLC circuit**, resonance occurs when the inductive reactance ($X_L$) equals the capacitive reactance ($X_C$), leaving purely resistive total impedance ($Z = R$):

$$f_0 = \frac{1}{2\pi\sqrt{L C}}, \qquad Q = \frac{1}{R}\sqrt{\frac{L}{C}}, \qquad \text{BW} = \frac{f_0}{Q}$$

- $f_0$ = Resonant frequency ($\text{Hz}$)
- $L$ = Inductance ($\text{H}$)
- $C$ = Capacitance ($\text{F}$)
- $R$ = Resistance ($\Omega$)
- $Q$ = Quality factor (dimensionless)
- $\text{BW}$ = Half-power ($-3\text{ dB}$) bandwidth ($\text{Hz}$)

---

### Given Data (Converted to Base SI Units)

| Quantity | Given Value | Base SI Value |
| :--- | :---: | :---: |
| Resistance ($R$) | $10\ \Omega$ | $10\ \Omega$ |
| Inductance ($L$) | $20\text{ mH}$ | $20 \times 10^{-3}\text{ H} = 0.02\text{ H}$ |
| Capacitance ($C$) | $50\ \mu\text{F}$ | $50 \times 10^{-6}\text{ F} = 5 \times 10^{-5}\text{ F}$ |

---

### Step-by-Step Solution

1. **Calculate Resonant Frequency ($f_0$):**
   $$L C = 0.02 \times (5 \times 10^{-5}) = 1 \times 10^{-6}\text{ s}^2$$
   $$\sqrt{L C} = 1 \times 10^{-3}\text{ s}$$
   $$f_0 = \frac{1}{2\pi \times 10^{-3}} = \frac{1000}{6.2832} \approx \mathbf{159.15\text{ Hz}}$$

2. **Calculate Quality Factor ($Q$):**
   $$\frac{L}{C} = \frac{0.02}{5 \times 10^{-5}} = 400\ \Omega^2 \implies \sqrt{\frac{L}{C}} = 20\ \Omega$$
   $$Q = \frac{20}{10} = \mathbf{2.0}$$

3. **Calculate Bandwidth ($\text{BW}$):**
   $$\text{BW} = \frac{f_0}{Q} = \frac{159.15\text{ Hz}}{2.0} \approx \mathbf{79.58\text{ Hz}}$$

---

### Final Results Summary

| Metric | Value | Unit |
| :--- | :---: | :---: |
| Resonant Frequency ($f_0$) | $\mathbf{159.15}$ | $\text{Hz}$ |
| Quality Factor ($Q$) | $\mathbf{2.0}$ | dimensionless |
| Bandwidth ($\text{BW}$) | $\mathbf{79.58}$ | $\text{Hz}$ |

---

### Exam / Viva Tip
- **Unit Trap:** Always convert **$\text{mH} \rightarrow 10^{-3}\text{ H}$** and **$\mu\text{F} \rightarrow 10^{-6}\text{ F}$** before substituting into $f_0 = \frac{1}{2\pi\sqrt{LC}}$. Using milli/micro directly causes a $10^4\times$ error!

### Quick Concept Check
If resistance $R$ is doubled from $10\ \Omega$ to $20\ \Omega$ while keeping $L$ and $C$ fixed, what happens to $f_0$, $Q$, and $\text{BW}$?""",
    ))

    # 7. Mechanical Engineering - Learn Mode (Tensile Stress & FOS)
    samples.append(_make_sample(
        discipline="mech",
        mode="learn",
        user_query="A circular steel rod of diameter 20 mm carries an axial tensile load of 80 kN. Find the tensile stress and factor of safety if yield strength is 350 MPa.",
        assistant_answer=r"""### Concept & Governing Formulas

Under **uniaxial tension**, the axial force $P$ acts uniformly across the cross-sectional area $A$, producing normal tensile stress $\sigma$:

$$A = \frac{\pi d^2}{4}, \qquad \sigma = \frac{P}{A}, \qquad \text{FOS} = \frac{\sigma_y}{\sigma}$$

- $d$ = Rod diameter ($\text{mm}$)
- $P$ = Applied axial tensile load ($\text{N}$)
- $\sigma$ = Working tensile stress ($\text{MPa} = \text{N/mm}^2$)
- $\sigma_y$ = Material yield strength ($\text{MPa}$)
- $\text{FOS}$ = Factor of Safety (dimensionless)

---

### Given Data & Assumptions

| Parameter | Symbol | Value | Unit |
| :--- | :---: | :---: | :--- |
| Rod diameter | $d$ | $20$ | $\text{mm}$ |
| Axial tensile force | $P$ | $80\text{ kN} = 80{,}000$ | $\text{N}$ |
| Yield strength | $\sigma_y$ | $350$ | $\text{MPa}$ |

- **Assumptions:** Static uniaxial loading, homogeneous isotropic ductile steel, negligible stress concentration ($K_t = 1.0$).

---

### Step-by-Step Solution

1. **Cross-Sectional Area ($A$):**
   $$A = \frac{\pi \times (20\text{ mm})^2}{4} = 100\pi \approx \mathbf{314.16\text{ mm}^2}$$

2. **Normal Tensile Stress ($\sigma$):**
   $$\sigma = \frac{80{,}000\text{ N}}{314.16\text{ mm}^2} \approx \mathbf{254.65\text{ MPa}}$$

3. **Factor of Safety ($\text{FOS}$):**
   $$\text{FOS} = \frac{350\text{ MPa}}{254.65\text{ MPa}} \approx \mathbf{1.37}$$

---

### Final Answer
- **Cross-Sectional Area:** $A = \mathbf{314.16\text{ mm}^2}$
- **Tensile Stress:** $\sigma = \mathbf{254.65\text{ MPa}}$
- **Factor of Safety:** $\text{FOS} = \mathbf{1.37}$ *(Relatively low for structural/machine design where $\text{FOS} \ge 1.5$ to $2.0$ is typically preferred.)*

> **Safety Notice:** This calculation is for educational and preliminary engineering assessment only. Final construction or fabrication designs must be verified and stamped by a licensed Professional Engineer (PE / Chartered Engineer).

### Exam / Viva Tip
- Remember the golden Strength of Materials shortcut: **$1\text{ N/mm}^2 = 1\text{ MPa}$**. Keeping force in $\text{N}$ and area in $\text{mm}^2$ gives stress directly in $\text{MPa}$ without extra unit conversions.

### Quick Concept Check
If the diameter of the rod is doubled from $20\text{ mm}$ to $40\text{ mm}$ under the same $80\text{ kN}$ load, by what factor does the Factor of Safety increase?""",
    ))

    # 8. General Engineering - Learn Mode (First Angle vs Third Angle Projection)
    samples.append(_make_sample(
        discipline="general",
        mode="learn",
        user_query="Differentiate between First Angle Projection and Third Angle Projection in Engineering Drawing.",
        assistant_answer=r"""### Concept & Intuition

Orthographic projection represents a 3D object in 2D views (Front, Top, Side). The difference between **First Angle** and **Third Angle** projection comes from which quadrant of the reference planes the object sits in relative to the observer and the projection plane.

---

### Comparison Table

| Feature | First Angle Projection (BIS / ISO Standard) | Third Angle Projection (ASME / ANSI Standard) |
| :--- | :--- | :--- |
| **Quadrant Used** | First Quadrant | Third Quadrant |
| **Relative Order** | Observer $\rightarrow$ Object $\rightarrow$ Plane | Observer $\rightarrow$ Plane $\rightarrow$ Object |
| **Plane Assumption** | Opaque projection plane | Transparent glass box plane |
| **Top View Position** | **Below** the Front View | **Above** the Front View |
| **Left Side View** | Drawn on the **Right** of Front View | Drawn on the **Left** of Front View |
| **Right Side View** | Drawn on the **Left** of Front View | Drawn on the **Right** of Front View |
| **Usage Region** | India (BIS IS 962 / SP 46), Europe | USA, Canada |

---

### Quick Memory Rule
- **First Angle ("Project through"):** Think of shining a flashlight onto the object—its shadow lands **behind/opposite** on the wall (so looking from the top projects **below** the front view).
- **Third Angle ("Glass box"):** You view directly through transparent walls, so each view stays on the **same side** you look from (top stays **on top**, left stays **on left**).

---

### Exam / Viva Tip
- Always draw the official **truncated cone + concentric circles projection symbol** inside the title block of your drawing sheet. For Indian university exams (e.g., BPUT) and BIS SP 46, **First Angle Projection** is standard unless stated otherwise.""",
    ))

    # 9. Branch Boundary Refusal Example (CSE user asking Civil RCC question)
    samples.append(_make_sample(
        discipline="cse",
        mode="learn",
        user_query="Design an M25 concrete RCC beam according to IS 456:2000 for a 5 m span.",
        assistant_answer=format_branch_mismatch_response({
            "current_discipline": "cse",
            "current_name": DISCIPLINE_METADATA["cse"]["name"],
            "target_discipline": "civil",
            "target_name": DISCIPLINE_METADATA["civil"]["name"],
            "current_examples": DISCIPLINE_METADATA["cse"]["examples"],
            "target_examples": DISCIPLINE_METADATA["civil"]["examples"],
        }),
    ))

    # 10. CSE - Learn Mode (Dijkstra Shortest Path)
    samples.append(_make_sample(
        discipline="cse",
        mode="learn",
        user_query="Explain Dijkstra's shortest path algorithm with Python heapq code and time complexity.",
        assistant_answer=r"""### Complexity & Intuition

Dijkstra's algorithm finds single-source shortest paths on graphs with **non-negative edge weights** by greedily settling the closest unvisited vertex using a min-priority queue.
- **Time Complexity (Binary Heap):** $O((V + E)\log V)$
- **Auxiliary Space:** $O(V + E)$

```python
import heapq

def dijkstra(graph: dict[int, list[tuple[int, int]]], src: int) -> dict[int, float]:
    dist = {node: float('inf') for node in graph}
    dist[src] = 0.0
    pq = [(0.0, src)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist[u]:
            continue
        for v, w in graph[u]:
            if d + w < dist[v]:
                dist[v] = d + w
                heapq.heappush(pq, (dist[v], v))
    return dist
```

### Exam / Viva Tip
- Dijkstra fails when negative-weight edges exist; use Bellman-Ford ($O(V \cdot E)$) for negative weights.""",
    ))

    # 11. Civil - Work Mode (Shallow Footing Bearing Capacity per IS 6403 / Terzaghi)
    samples.append(_make_sample(
        discipline="civil",
        mode="work",
        role="professional",
        user_query="Compute ultimate bearing capacity of a 2 m wide strip footing at 1.2 m depth in cohesive-frictional soil with c=15 kPa, unit weight 18 kN/m3, Nc=17.7, Nq=7.4, Ngamma=5.0.",
        assistant_answer=r"""### Executive Summary

Using Terzaghi's general shear equation for a shallow strip footing:
- **Ultimate Bearing Capacity:** $q_u = \mathbf{515.34\text{ kPa}}$
- **Safe Bearing Capacity ($\text{FOS} = 2.5$):** $q_{\text{safe}} \approx \mathbf{219.10\text{ kPa}}$ (with $\gamma D_f$ overburden restoration).

### Formula & Calculation Verification

$$q_u = c N_c + \gamma D_f N_q + 0.5 \gamma B N_\gamma$$

1. Cohesion term: $15 \times 17.7 = 265.50\text{ kPa}$
2. Surcharge term: $18 \times 1.2 \times 7.4 = 159.84\text{ kPa}$
3. Width term: $0.5 \times 18 \times 2.0 \times 5.0 = 90.00\text{ kPa}$
4. Total: $q_u = 265.50 + 159.84 + 90.00 = \mathbf{515.34\text{ kPa}}$

> **Safety Notice:** This calculation is for educational and preliminary engineering assessment only. Final construction designs must be verified and stamped by a licensed Professional Engineer.""",
    ))

    # 12. Mechanical - Learn Mode (Otto Cycle Thermal Efficiency)
    samples.append(_make_sample(
        discipline="mech",
        mode="learn",
        user_query="Find the air-standard Otto cycle thermal efficiency for a compression ratio of 9 with gamma = 1.4.",
        assistant_answer=r"""### Concept & Formula

For an ideal air-standard Otto cycle with compression ratio $r$ and ratio of specific heats $\gamma$:

$$\eta_{\text{Otto}} = 1 - \frac{1}{r^{\gamma - 1}}$$

### Step-by-Step Solution

1. Compute exponent: $\gamma - 1 = 1.4 - 1 = 0.4$
2. Substitute $r = 9$: $r^{0.4} = 9^{0.4} \approx 2.4082$
3. Evaluate efficiency:
   $$\eta_{\text{Otto}} = 1 - \frac{1}{2.4082} = 0.5848 = \mathbf{58.48\%}$$

### Exam / Viva Tip
- Otto efficiency depends purely on compression ratio $r$ and $\gamma$, independent of heat added in the ideal air-standard model.""",
    ))

    # 13. EEE - Learn Mode (3-Phase Transformer & Power Efficiency Condition)
    samples.append(_make_sample(
        discipline="eee",
        mode="learn",
        user_query="A 100 kVA, 11 kV / 415 V transformer has iron loss of 1.2 kW and full-load copper loss of 1.8 kW. Find its kVA load for maximum efficiency.",
        assistant_answer=r"""### Concept & Formula

Maximum transformer efficiency occurs when **variable copper loss equals constant core (iron) loss**:

$$S_{\max\eta} = S_{\text{rated}} \sqrt{\frac{P_i}{P_{cu,\text{fl}}}}$$

### Step-by-Step Solution

1. Ratio of losses: $\frac{P_i}{P_{cu,\text{fl}}} = \frac{1.2\text{ kW}}{1.8\text{ kW}} = 0.6667$
2. Load at maximum efficiency:
   $$S_{\max\eta} = 100\text{ kVA} \times \sqrt{0.6667} = 100 \times 0.8165 = \mathbf{81.65\text{ kVA}}$$

### Exam / Viva Tip
- Efficiency rises with power factor and peaks at $x = \sqrt{P_i / P_{cu,\text{fl}}}$ per-unit load.""",
    ))

    # 14. ECE - Learn Mode (Inverting Op-Amp Gain & Input Impedance)
    samples.append(_make_sample(
        discipline="ece",
        mode="learn",
        user_query="Design an ideal inverting operational amplifier with closed-loop gain of -10 and input resistance of 10 kOhm.",
        assistant_answer=r"""### Concept & Formula

In an ideal inverting op-amp, the inverting terminal sits at virtual ground ($v_- \approx 0\text{ V}$):
$$R_{\text{in}} = R_1, \qquad A_v = -\frac{R_f}{R_1}$$

### Design Values

1. Set input resistor to match requested input impedance: **$R_1 = 10\text{ k}\Omega$**.
2. Compute feedback resistor:
   $$R_f = |A_v| \cdot R_1 = 10 \times 10\text{ k}\Omega = \mathbf{100\text{ k}\Omega}$$

### Exam / Viva Tip
- Non-ideal finite open-loop gain $A_{OL}$ introduces a gain error factor $\approx 1 + (1 + R_f/R_1)/A_{OL}$.""",
    ))

    # 15. General Engineering - Learn Mode (Eigenvalues of 2x2 Symmetric Matrix)
    samples.append(_make_sample(
        discipline="general",
        mode="learn",
        user_query="Find the eigenvalues of the 2x2 symmetric matrix A = [[4, 2], [2, 4]].",
        assistant_answer=r"""### Concept & Formula

Eigenvalues $\lambda$ satisfy the characteristic equation $\det(A - \lambda I) = 0$.

### Step-by-Step Solution

1. Form $(A - \lambda I)$:
   $$(4 - \lambda)^2 - 4 = 0$$
2. Solve for $\lambda$:
   $$\lambda^2 - 8\lambda + 12 = (\lambda - 6)(\lambda - 2) = 0$$
3. **Eigenvalues:** **$\lambda_1 = 6$, $\lambda_2 = 2$**

### Verification Check
- Trace $= 4 + 4 = 8 = 6 + 2$ and $\det(A) = 16 - 4 = 12 = 6 \times 2$.""",
    ))

    return samples


def stratified_train_eval_split(
    samples: List[Dict[str, Any]],
    eval_ratio: float = 0.25,
    seed: int = 42,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Split samples cleanly by (discipline, mode) bucket so every engineering branch appears in
    both training and held-out evaluation splits instead of overfitting on a tiny single-sample eval set.
    """
    if len(samples) <= 3 or eval_ratio <= 0:
        return list(samples), []

    rng = random.Random(seed)
    buckets: Dict[str, List[Dict[str, Any]]] = {}
    for s in samples:
        meta = s.get("metadata") or {}
        disc = str(meta.get("discipline") or "general").lower().strip()
        buckets.setdefault(disc, []).append(s)

    eval_rows: List[Dict[str, Any]] = []
    train_rows: List[Dict[str, Any]] = []
    for disc_key in sorted(buckets.keys()):
        group = list(buckets[disc_key])
        rng.shuffle(group)
        if len(group) >= 2:
            n_eval = max(1, min(len(group) - 1, round(len(group) * eval_ratio)))
            eval_rows.extend(group[:n_eval])
            train_rows.extend(group[n_eval:])
        else:
            train_rows.extend(group)

    if not eval_rows and len(train_rows) > 3:
        eval_rows.append(train_rows.pop())

    rng.shuffle(train_rows)
    rng.shuffle(eval_rows)
    return train_rows, eval_rows


def convert_exported_conversations(export_path: Path) -> List[Dict[str, Any]]:
    """Convert exported EngiBot conversation JSON into validated ChatML training samples."""
    data = json.loads(export_path.read_text(encoding="utf-8"))
    convs = data.get("conversations", data if isinstance(data, list) else [])
    extracted: List[Dict[str, Any]] = []
    for conv in convs:
        disc = conv.get("discipline", "general")
        msgs = conv.get("messages", [])
        for i in range(len(msgs) - 1):
            if msgs[i].get("role") == "user" and msgs[i + 1].get("role") == "ai":
                sample = _make_sample(
                    discipline=disc,
                    mode="learn",
                    user_query=msgs[i].get("content", ""),
                    assistant_answer=msgs[i + 1].get("content", ""),
                )
                ok, _ = validate_sample(sample)
                if ok:
                    extracted.append(sample)
    return extracted


def deduplicate_samples(samples: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    seen = set()
    unique = []
    for s in samples:
        msgs = s["messages"]
        key = hashlib.sha256((msgs[1]["content"] + "||" + msgs[2]["content"]).encode("utf-8")).hexdigest()
        if key not in seen:
            seen.add(key)
            unique.append(s)
    return unique


def write_jsonl(path: Path, rows: List[Dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def main():
    parser = argparse.ArgumentParser(description="Build EngiBot ChatML SFT dataset")
    parser.add_argument("--from-export", type=str, default=None, help="Optional exported conversations JSON file")
    parser.add_argument("--eval-ratio", type=float, default=0.25, help="Fraction of samples reserved per branch for evaluation")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    samples = get_curated_seed_samples()

    synth_path = DATA_DIR / "engibot_synthetic.jsonl"
    if synth_path.exists():
        for line in synth_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                samples.append(json.loads(line))

    if args.from_export:
        export_file = Path(args.from_export)
        if export_file.exists():
            samples.extend(convert_exported_conversations(export_file))

    valid_samples = []
    rejected = 0
    for s in samples:
        ok, reason = validate_sample(s)
        if ok:
            valid_samples.append(s)
        else:
            rejected += 1
            print(f"[SKIPPED SAMPLE] {reason}")

    valid_samples = deduplicate_samples(valid_samples)
    train_samples, eval_samples = stratified_train_eval_split(
        valid_samples,
        eval_ratio=args.eval_ratio,
        seed=args.seed,
    )

    write_jsonl(DATA_DIR / "engibot_seed.jsonl", valid_samples)
    write_jsonl(DATA_DIR / "engibot_train.jsonl", train_samples)
    write_jsonl(DATA_DIR / "engibot_eval.jsonl", eval_samples)

    print(f"[DATASET READY] Total valid: {len(valid_samples)} | Train: {len(train_samples)} | Eval: {len(eval_samples)} | Rejected: {rejected}")
    print(f"Saved to: {DATA_DIR}")


if __name__ == "__main__":
    main()
