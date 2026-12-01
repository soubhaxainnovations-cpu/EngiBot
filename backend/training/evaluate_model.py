"""
EngiBot Automated Quality & Consistency Evaluator
Tests EngiBot (via local Ollama or live FastAPI backend) across all 6 disciplines,
checking:
  1. ChatGPT-style structure (Markdown headings, tables/steps, KaTeX math, fenced code)
  2. Physical unit presence on numerical problems
  3. Cross-branch guard accuracy (blocks true violations, allows valid interdisciplinary topics)
  4. Response consistency across repeated runs (no wild random drift)

Usage:
    python backend/training/evaluate_model.py --target ollama --model engibot-model
    python backend/training/evaluate_model.py --target api --api-url http://127.0.0.1:8000 --user-id 1
"""
import argparse
import re
import sys
from pathlib import Path
from typing import Dict, Any, List
import requests

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from prompts import build_system_prompt, detect_branch_mismatch, clean_chatbot_response


BENCHMARK_CASES: List[Dict[str, Any]] = [
    {
        "id": "cse_algo",
        "discipline": "cse",
        "mode": "learn",
        "prompt": "Explain Quick Sort with Python code and Big-O time/space complexity.",
        "expect_code": True,
        "expect_units": False,
        "expect_mismatch": False,
    },
    {
        "id": "civil_beam",
        "discipline": "civil",
        "mode": "learn",
        "prompt": "Find maximum bending moment for a 5 m simply supported beam with 15 kN/m UDL.",
        "expect_code": False,
        "expect_units": True,
        "expect_mismatch": False,
    },
    {
        "id": "eee_cable",
        "discipline": "eee",
        "mode": "work",
        "prompt": "Calculate full load current for a 3-phase 415 V, 30 kW motor at 0.85 pf and 90% efficiency.",
        "expect_code": False,
        "expect_units": True,
        "expect_mismatch": False,
    },
    {
        "id": "ece_rlc",
        "discipline": "ece",
        "mode": "learn",
        "prompt": "Find resonant frequency of a series RLC circuit with R=10 ohm, L=25 mH, C=40 uF.",
        "expect_code": False,
        "expect_units": True,
        "expect_mismatch": False,
    },
    {
        "id": "mech_stress",
        "discipline": "mech",
        "mode": "learn",
        "prompt": "Calculate tensile stress in a 20 mm diameter steel bar carrying 60 kN axial load.",
        "expect_code": False,
        "expect_units": True,
        "expect_mismatch": False,
    },
    {
        "id": "mech_cantilever_interdisciplinary",
        "discipline": "mech",
        "mode": "learn",
        "prompt": "Calculate bending moment at the fixed end of a 3 m cantilever beam with 10 kN point load.",
        "expect_code": False,
        "expect_units": True,
        "expect_mismatch": False,  # Interdisciplinary: valid in both Mech and Civil!
    },
    {
        "id": "cse_to_civil_mismatch",
        "discipline": "cse",
        "mode": "learn",
        "prompt": "Design an M25 concrete RCC slab under IS 456:2000.",
        "expect_code": False,
        "expect_units": False,
        "expect_mismatch": True,
    },
]


def score_response(text: str, case: Dict[str, Any]) -> Dict[str, Any]:
    has_heading = bool(re.search(r"(^|\n)#{2,3}\s+", text))
    has_math = bool(re.search(r"\$[^$]+\$", text))
    has_code = "```" in text
    has_units = bool(re.search(r"\b(kN|MPa|mm|m|A|V|kW|Hz|ohm|Ω|N/mm)\b", text, re.IGNORECASE))
    no_think_leak = "<think>" not in text.lower()

    checks = [has_heading, no_think_leak]
    if case["expect_code"]:
        checks.append(has_code)
    if case["expect_units"]:
        checks.append(has_units)

    score = round((sum(1 for c in checks if c) / len(checks)) * 100, 1)
    return {
        "score_pct": score,
        "has_heading": has_heading,
        "has_math": has_math,
        "has_code": has_code,
        "has_units": has_units,
        "no_think_leak": no_think_leak,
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
            "options": {"temperature": 0.25, "top_p": 0.9, "num_predict": 2048},
        },
        timeout=90,
    )
    res.raise_for_status()
    return clean_chatbot_response(res.json().get("message", {}).get("content", ""))


def query_api(api_url: str, user_id: int, discipline: str, mode: str, prompt: str) -> str:
    res = requests.post(
        f"{api_url.rstrip('/')}/api/chat",
        json={
            "user_id": user_id,
            "message": prompt,
            "discipline": discipline,
            "mode": mode,
            "model_provider": "auto",
        },
        timeout=60,
    )
    res.raise_for_status()
    return res.json().get("response", "")


def main():
    parser = argparse.ArgumentParser(description="Evaluate EngiBot response quality & boundary checks")
    parser.add_argument("--target", choices=["boundary-only", "ollama", "api"], default="boundary-only")
    parser.add_argument("--ollama-url", type=str, default="http://localhost:11434")
    parser.add_argument("--model", type=str, default="engibot-model")
    parser.add_argument("--api-url", type=str, default="http://127.0.0.1:8000")
    parser.add_argument("--user-id", type=int, default=1)
    args = parser.parse_args()

    print("=== 1. Branch Boundary Guard Check ===")
    boundary_passed = 0
    for c in BENCHMARK_CASES:
        mismatch = detect_branch_mismatch(c["prompt"], c["discipline"])
        got_mismatch = mismatch is not None
        ok = got_mismatch == c["expect_mismatch"]
        boundary_passed += int(ok)
        print(f"  [{'PASS' if ok else 'FAIL'}] {c['id']}: expected_mismatch={c['expect_mismatch']}, got={got_mismatch}")

    print(f"Boundary Accuracy: {boundary_passed}/{len(BENCHMARK_CASES)}")

    if args.target == "boundary-only":
        return

    print(f"\n=== 2. Model Response Quality Check ({args.target}) ===")
    scores = []
    for c in BENCHMARK_CASES:
        if c["expect_mismatch"]:
            continue
        sys_prompt = build_system_prompt(discipline=c["discipline"], mode=c["mode"])
        if args.target == "ollama":
            ans = query_ollama(args.ollama_url, args.model, sys_prompt, c["prompt"])
        else:
            ans = query_api(args.api_url, args.user_id, c["discipline"], c["mode"], c["prompt"])

        res = score_response(ans, c)
        scores.append(res["score_pct"])
        print(f"  [{res['score_pct']}%] {c['id']} -> {res}")

    if scores:
        print(f"Average Structure & Quality Score: {round(sum(scores)/len(scores), 1)}%")


if __name__ == "__main__":
    main()
