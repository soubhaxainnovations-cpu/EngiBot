"""
EngiBot Automated Generalization Accuracy & Consistency Evaluator
Evaluates EngiBot across held-out multi-branch engineering problems (CSE, Civil,
Mech, EEE, ECE, General Engineering), Cross-Branch Guard, and Live Voice Mode:
  1. Analytical numerical accuracy with physical tolerance & SI units
  2. Algorithmic correctness & Big-O bounds (handling LaTeX & plain notation)
  3. ChatGPT-style structure in text mode (headings, math, code) and 0 symbol
     impurities (**, //, \\, ||, *****, ####, $) in live voice mode
  4. Cross-branch guard precision & recall (blocks out-of-branch, allows interdisciplinary)

Usage:
    python backend/training/evaluate_model.py --target boundary-only
    python backend/training/evaluate_model.py --target router --provider auto
    python backend/training/evaluate_model.py --target ollama --model engibot-model
    python backend/training/evaluate_model.py --target api --api-url http://127.0.0.1:8000 --user-id 1
"""
import argparse
import re
import sys
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional
import requests

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from prompts import build_system_prompt, clean_chatbot_response, detect_branch_mismatch


def _has_any_number_near(text: str, target: float, rel_tol: float = 0.025) -> bool:
    """Return True if any numeric token in text (stripping commas) matches target within rel_tol."""
    cleaned = re.sub(r"(?<=\d),(?=\d{3}\b)", "", text or "")
    for m in re.finditer(r"-?\d+(?:\.\d+)?", cleaned):
        try:
            val = float(m.group(0))
            if target == 0:
                if abs(val) < 1e-6:
                    return True
            elif abs(val - target) / abs(target) <= rel_tol:
                return True
        except ValueError:
            continue
    return False


def _has_big_o_quadratic(text: str) -> bool:
    return bool(re.search(r"O\s*\(\s*n\s*(?:\^\{?2\}?|²|\*\s*n)\s*\)", text or "", re.I))


def _has_big_o_nlogn(text: str) -> bool:
    return bool(re.search(r"O\s*\(\s*n\s*\\?(?:log|lg)", text or "", re.I))


def _voice_impurity_free(text: str) -> bool:
    return not any(tok in (text or "") for tok in ("**", "//", "\\", "||", "*****", "####", "$"))


BENCHMARK_CASES: List[Dict[str, Any]] = [
    # --- Civil Engineering ---
    {
        "id": "civil_ssb_udl",
        "discipline": "civil",
        "mode": "learn",
        "voice": False,
        "prompt": "Find maximum bending moment in kNm for a 6 m simply supported beam with 10 kN/m UDL.",
        "expect_code": False,
        "expect_units": True,
        "expect_mismatch": False,
        "answer_check": lambda t: _has_any_number_near(t, 45.0, 0.02),
    },
    {
        "id": "civil_is456_grade",
        "discipline": "civil",
        "mode": "work",
        "voice": False,
        "prompt": "Per IS 456:2000, what is the minimum grade of reinforced concrete for mild exposure and partial safety factor for concrete?",
        "expect_code": False,
        "expect_units": False,
        "expect_mismatch": False,
        "answer_check": lambda t: bool("M20" in t.upper() and "1.5" in t),
    },
    # --- Mechanical Engineering ---
    {
        "id": "mech_tensile_stress",
        "discipline": "mech",
        "mode": "learn",
        "voice": False,
        "prompt": "Calculate normal tensile stress in MPa in a 20 mm diameter steel rod carrying 62.83 kN axial tensile load.",
        "expect_code": False,
        "expect_units": True,
        "expect_mismatch": False,
        "answer_check": lambda t: _has_any_number_near(t, 200.0, 0.02),
    },
    {
        "id": "mech_otto_eff",
        "discipline": "mech",
        "mode": "learn",
        "voice": False,
        "prompt": "Find ideal Otto cycle air-standard thermal efficiency (%) for compression ratio r = 8 and gamma = 1.4.",
        "expect_code": False,
        "expect_units": False,
        "expect_mismatch": False,
        "answer_check": lambda t: _has_any_number_near(t, 56.47, 0.02),
    },
    {
        "id": "mech_cantilever_interdisciplinary",
        "discipline": "mech",
        "mode": "learn",
        "voice": False,
        "prompt": "Calculate bending moment in kNm at the fixed end of a 3 m cantilever beam with a 10 kN point load at free end.",
        "expect_code": False,
        "expect_units": True,
        "expect_mismatch": False,
        "answer_check": lambda t: _has_any_number_near(t, 30.0, 0.02),
    },
    # --- Electrical Engineering (EEE) ---
    {
        "id": "eee_3phase_flc",
        "discipline": "eee",
        "mode": "work",
        "voice": False,
        "prompt": "Calculate full load current in A for a 3-phase 415 V, 30 kW motor at 0.85 pf and 90% efficiency.",
        "expect_code": False,
        "expect_units": True,
        "expect_mismatch": False,
        "answer_check": lambda t: _has_any_number_near(t, 54.55, 0.03),
    },
    {
        "id": "eee_transformer_max_eff",
        "discipline": "eee",
        "mode": "learn",
        "voice": False,
        "prompt": "A 100 kVA transformer has 1 kW iron loss and 4 kW full-load copper loss. At what kVA load is efficiency maximum?",
        "expect_code": False,
        "expect_units": False,
        "expect_mismatch": False,
        "answer_check": lambda t: _has_any_number_near(t, 50.0, 0.02),
    },
    # --- Electronics & Communication (ECE) ---
    {
        "id": "ece_rlc_resonance",
        "discipline": "ece",
        "mode": "learn",
        "voice": False,
        "prompt": "Find resonant frequency in Hz of a series RLC circuit with R = 10 ohm, L = 25 mH, C = 40 uF.",
        "expect_code": False,
        "expect_units": True,
        "expect_mismatch": False,
        "answer_check": lambda t: _has_any_number_near(t, 159.15, 0.02),
    },
    {
        "id": "ece_opamp_gain",
        "discipline": "ece",
        "mode": "learn",
        "voice": False,
        "prompt": "An ideal inverting op-amp has R1 = 10 kOhm and feedback resistor Rf = 47 kOhm. What is the voltage gain?",
        "expect_code": False,
        "expect_units": False,
        "expect_mismatch": False,
        "answer_check": lambda t: _has_any_number_near(t, -4.7, 0.02) or _has_any_number_near(t, 4.7, 0.02),
    },
    # --- Computer Science & Engineering (CSE) ---
    {
        "id": "cse_quicksort",
        "discipline": "cse",
        "mode": "learn",
        "voice": False,
        "prompt": "Explain Quick Sort with Python code and state its average and worst-case Big-O time complexity.",
        "expect_code": True,
        "expect_units": False,
        "expect_mismatch": False,
        "answer_check": lambda t: _has_big_o_quadratic(t) and _has_big_o_nlogn(t) and "def " in t,
    },
    {
        "id": "cse_binary_search",
        "discipline": "cse",
        "mode": "learn",
        "voice": False,
        "prompt": "Implement iterative Binary Search in Python and state its worst-case Big-O time and space complexity.",
        "expect_code": True,
        "expect_units": False,
        "expect_mismatch": False,
        "answer_check": lambda t: bool(_has_big_o_nlogn(t.replace("n", " ").replace("log", "n log")) or re.search(r"O\s*\(\s*\\?log", t, re.I)) and "def " in t,
    },
    {
        "id": "cse_bcnf",
        "discipline": "cse",
        "mode": "learn",
        "voice": False,
        "prompt": "Explain the strict condition that distinguishes BCNF from 3NF in relational DBMS normalization.",
        "expect_code": False,
        "expect_units": False,
        "expect_mismatch": False,
        "answer_check": lambda t: "superkey" in t.lower() or "super key" in t.lower(),
    },
    # --- General Engineering ---
    {
        "id": "gen_eigenvalues",
        "discipline": "general",
        "mode": "learn",
        "voice": False,
        "prompt": "Find the two eigenvalues of the 2x2 matrix [[5, 1], [1, 5]].",
        "expect_code": False,
        "expect_units": False,
        "expect_mismatch": False,
        "answer_check": lambda t: _has_any_number_near(t, 6.0, 0.01) and _has_any_number_near(t, 4.0, 0.01),
    },
    {
        "id": "gen_ohms_dc",
        "discipline": "general",
        "mode": "learn",
        "voice": False,
        "prompt": "A 230 V DC source supplies a 46 ohm resistor. Calculate current in amperes and power dissipated in watts.",
        "expect_code": False,
        "expect_units": True,
        "expect_mismatch": False,
        "answer_check": lambda t: _has_any_number_near(t, 5.0, 0.02) and _has_any_number_near(t, 1150.0, 0.02),
    },
    # --- Cross-Branch Domain Boundary Checks ---
    {
        "id": "cse_to_civil_mismatch",
        "discipline": "cse",
        "mode": "learn",
        "voice": False,
        "prompt": "Design an M25 concrete RCC slab under IS 456:2000.",
        "expect_code": False,
        "expect_units": False,
        "expect_mismatch": True,
    },
    {
        "id": "civil_to_cse_mismatch",
        "discipline": "civil",
        "mode": "learn",
        "voice": False,
        "prompt": "Write a Python quick sort algorithm and SQL BCNF query.",
        "expect_code": False,
        "expect_units": False,
        "expect_mismatch": True,
    },
    {
        "id": "ece_cse_embedded_allowed",
        "discipline": "ece",
        "mode": "learn",
        "voice": False,
        "prompt": "Write an ESP32 Arduino sketch reading an I2C temperature sensor.",
        "expect_code": True,
        "expect_units": False,
        "expect_mismatch": False,
        "answer_check": lambda t: "wire" in t.lower() or "i2c" in t.lower() or "esp" in t.lower(),
    },
    # --- Live Voice Mode Spoken Accuracy & Zero-Impurity Checks ---
    {
        "id": "voice_ohms_law",
        "discipline": "eee",
        "mode": "learn",
        "voice": True,
        "prompt": "In voice chat, briefly calculate the current for a 12 volt source across a 4 ohm resistor.",
        "expect_code": False,
        "expect_units": False,
        "expect_mismatch": False,
        "answer_check": lambda t: (_has_any_number_near(t, 3.0, 0.02) or "three" in t.lower()) and _voice_impurity_free(t),
    },
    {
        "id": "voice_stress_formula",
        "discipline": "mech",
        "mode": "learn",
        "voice": True,
        "prompt": "In voice chat, explain normal stress for a 50 kilonewton force on 100 square millimeters in plain words.",
        "expect_code": False,
        "expect_units": False,
        "expect_mismatch": False,
        "answer_check": lambda t: (_has_any_number_near(t, 500.0, 0.02) or "five hundred" in t.lower()) and _voice_impurity_free(t),
    },
    {
        "id": "voice_complexity_clean",
        "discipline": "cse",
        "mode": "learn",
        "voice": True,
        "prompt": "In voice chat, briefly explain why Binary Search is faster than Linear Search.",
        "expect_code": False,
        "expect_units": False,
        "expect_mismatch": False,
        "answer_check": lambda t: ("half" in t.lower() or "log" in t.lower()) and _voice_impurity_free(t),
    },
]


def score_response(text: str, case: Dict[str, Any]) -> Dict[str, Any]:
    is_voice = bool(case.get("voice"))
    has_heading = bool(re.search(r"(^|\n)#{2,3}\s+", text)) if not is_voice else True
    has_math = bool(re.search(r"\$[^$]+\$", text)) if not is_voice else True
    has_code = "```" in text
    has_units = bool(re.search(r"\b(kN|MPa|mm|m|A|V|kW|kVA|Hz|W|ohm|Ω|N/mm)\b", text, re.IGNORECASE))
    no_think_leak = "<think>" not in text.lower()
    answer_checker: Optional[Callable[[str], bool]] = case.get("answer_check")
    answer_ok = bool(answer_checker(text)) if answer_checker else True
    voice_clean = _voice_impurity_free(text) if is_voice else True

    checks = [no_think_leak, answer_ok, voice_clean]
    if not is_voice:
        checks.append(has_heading)
    if case.get("expect_code"):
        checks.append(has_code)
    if case.get("expect_units"):
        checks.append(has_units)

    score = round((sum(1 for c in checks if c) / len(checks)) * 100, 1)
    return {
        "score_pct": score,
        "answer_ok": answer_ok,
        "voice_clean": voice_clean,
        "has_heading": has_heading,
        "has_math": has_math,
        "has_code": has_code,
        "has_units": has_units,
        "no_think_leak": no_think_leak,
        "passed": answer_ok and voice_clean and no_think_leak and (not case.get("expect_code") or has_code),
    }


def query_ollama(ollama_url: str, model: str, sys_prompt: str, user_prompt: str) -> str:
    res = requests.post(
        f"{ollama_url.rstrip('/')}/api/chat",
        json={
            "model": model,
            "messages": [
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "stream": False,
            "options": {"temperature": 0.15, "top_p": 0.9, "num_predict": 2048},
        },
        timeout=90,
    )
    res.raise_for_status()
    return clean_chatbot_response(res.json().get("message", {}).get("content", ""))


def query_api(api_url: str, user_id: int, discipline: str, mode: str, prompt: str, provider: str = "auto") -> str:
    res = requests.post(
        f"{api_url.rstrip('/')}/api/chat",
        json={
            "user_id": user_id,
            "message": prompt,
            "discipline": discipline,
            "mode": mode,
            "model_provider": provider,
        },
        timeout=60,
    )
    res.raise_for_status()
    return res.json().get("response", "")


def query_router(provider: str, discipline: str, mode: str, prompt: str, voice: bool = False) -> Dict[str, Any]:
    from dotenv import load_dotenv
    import ai_router

    load_dotenv(BACKEND_DIR / ".env", override=False)
    sys_prompt = build_system_prompt(discipline=discipline, mode=mode, voice_mode=voice)
    t0 = time.perf_counter()
    text, label, meta = ai_router.generate_ai_response(
        system_instruction=sys_prompt,
        history_messages=[],
        new_user_message=prompt,
        preferred_provider=provider,
        return_metrics=True,
        runtime_config={"temperature": 0.15, "max_tokens": 3072},
    )
    dt_ms = int((time.perf_counter() - t0) * 1000)
    return {"text": text or "", "model_label": label, "latency_ms": dt_ms, "meta": meta}


def main():
    parser = argparse.ArgumentParser(description="Evaluate EngiBot held-out accuracy & boundary checks")
    parser.add_argument("--target", choices=["boundary-only", "router", "ollama", "api"], default="boundary-only")
    parser.add_argument("--provider", type=str, default="auto", help="Model provider ID for --target router/api")
    parser.add_argument("--ollama-url", type=str, default="http://localhost:11434")
    parser.add_argument("--model", type=str, default="engibot-model")
    parser.add_argument("--api-url", type=str, default="http://127.0.0.1:8000")
    parser.add_argument("--user-id", type=int, default=1)
    parser.add_argument("--limit", type=int, default=0, help="Optional cap on number of model test cases")
    args = parser.parse_args()

    print("=== 1. Branch Boundary Guard Check ===")
    boundary_passed = 0
    for c in BENCHMARK_CASES:
        mismatch = detect_branch_mismatch(c["prompt"], c["discipline"])
        got_mismatch = mismatch is not None
        ok = got_mismatch == c["expect_mismatch"]
        boundary_passed += int(ok)
        print(f"  [{'PASS' if ok else 'FAIL'}] {c['id']}: expected_mismatch={c['expect_mismatch']}, got={got_mismatch}")

    print(f"Boundary Accuracy: {boundary_passed}/{len(BENCHMARK_CASES)} ({round((boundary_passed/len(BENCHMARK_CASES))*100, 1)}%)")

    if args.target == "boundary-only":
        return

    eval_cases = [c for c in BENCHMARK_CASES if not c["expect_mismatch"]]
    if args.limit and args.limit > 0:
        eval_cases = eval_cases[: args.limit]

    print(f"\n=== 2. Generalization Accuracy Benchmark ({args.target} | provider={args.provider} | n={len(eval_cases)}) ===")
    if len(eval_cases) < 10:
        print("  [NOTE] Small sample size (<10) can skew percentages; run full 18-case suite for reliable calibration.")

    scores = []
    passed_count = 0
    latencies = []
    for c in eval_cases:
        sys_prompt = build_system_prompt(discipline=c["discipline"], mode=c["mode"], voice_mode=bool(c.get("voice")))
        routed_label = args.provider
        if args.target == "ollama":
            ans = query_ollama(args.ollama_url, args.model, sys_prompt, c["prompt"])
        elif args.target == "router":
            res_obj = query_router(args.provider, c["discipline"], c["mode"], c["prompt"], voice=bool(c.get("voice")))
            ans = res_obj["text"]
            routed_label = res_obj["model_label"]
            latencies.append(res_obj["latency_ms"])
        else:
            ans = query_api(args.api_url, args.user_id, c["discipline"], c["mode"], c["prompt"], provider=args.provider)

        res = score_response(ans, c)
        scores.append(res["score_pct"])
        if res["passed"]:
            passed_count += 1
        print(f"  [{'PASS' if res['passed'] else 'FAIL'} {res['score_pct']}%] {c['id']} ({routed_label}) -> answer_ok={res['answer_ok']}, voice_clean={res['voice_clean']}")

    if scores:
        exact_acc = round((passed_count / len(eval_cases)) * 100, 1)
        avg_quality = round(sum(scores) / len(scores), 1)
        avg_lat = f" | avg_latency={int(sum(latencies)/len(latencies))}ms" if latencies else ""
        print(f"Held-Out Accuracy: {passed_count}/{len(eval_cases)} ({exact_acc}%) | Quality Score: {avg_quality}%{avg_lat}")


if __name__ == "__main__":
    main()
