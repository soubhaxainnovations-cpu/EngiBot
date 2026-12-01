"""
EngiBot Synthetic Teacher-Distillation Generator
Expands your fine-tuning dataset across all 6 engineering branches (CSE, Civil,
ECE, EEE, Mechanical, General) and both Learn/Work modes by generating structured
ChatGPT-style Q&A examples via your configured Groq/OpenRouter API keys,
validating every output, and saving to data/engibot_synthetic.jsonl.

Usage:
    python backend/training/generate_synthetic_dataset.py --per-topic 2
    python backend/training/build_dataset.py
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional
import requests
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from prompts import build_system_prompt, clean_chatbot_response
from training.build_dataset import validate_sample, DATA_DIR, write_jsonl

SYLLABUS_TOPICS: Dict[str, List[str]] = {
    "cse": [
        "Dijkstra's shortest path algorithm with Python implementation and Big-O complexity",
        "Database normalization from 1NF to BCNF with concrete table decomposition example",
        "Deadlock necessary conditions and Banker's algorithm example in Operating Systems",
        "TCP 3-way handshake vs UDP header structure and real-time trade-offs",
        "Dynamic Programming 0/1 Knapsack problem with recurrence relation and code",
    ],
    "civil": [
        "Singly reinforced RCC rectangular beam design under IS 456:2000 Limit State Method",
        "Terzaghi's bearing capacity equation for shallow strip and square footings",
        "Slump test workability ranges and concrete mix design water-cement ratio per IS 456",
        "SFD and BMD derivation for a cantilever beam with concentrated and UDL loads",
        "Theodolite traversing and Bowditch rule closing error adjustment in surveying",
    ],
    "mech": [
        "Air-standard Otto cycle thermal efficiency derivation and P-V / T-S analysis",
        "Torsion equation for circular shafts and polar section modulus design problem",
        "LMTD method for counter-flow vs parallel-flow heat exchanger sizing",
        "ASME Section VIII Div 1 UG-27 cylindrical pressure vessel shell thickness calculation",
        "Taylor's tool life equation numerical problem and cutting speed optimization",
    ],
    "eee": [
        "3-phase transformer efficiency and condition for maximum efficiency numerical problem",
        "3-phase induction motor slip, rotor frequency, and torque-slip characteristics",
        "Power factor improvement using shunt capacitor bank calculation in kVAR",
        "XLPE cable sizing and voltage drop verification per IS 7098 / IEC 60364",
        "Buck converter continuous conduction mode duty cycle and inductor sizing",
    ],
    "ece": [
        "Inverting and non-inverting 741 Op-Amp closed-loop gain and input impedance design",
        "4-variable Karnaugh Map (K-map) Boolean minimization with SOP expression",
        "Nyquist sampling theorem, aliasing, and minimum sampling rate calculation",
        "Common-emitter BJT voltage-divider biasing Q-point stability analysis",
        "555 Timer astable multivibrator frequency and duty cycle design calculation",
    ],
    "general": [
        "Eigenvalues and eigenvectors of a 3x3 symmetric matrix step-by-step",
        "First-order linear ODE solving via integrating factor with engineering boundary condition",
        "Coplanar concurrent force system equilibrium using Lami's theorem",
        "First-angle vs third-angle orthographic projection standards under BIS IS 962",
        "Reynolds number laminar vs turbulent pipe flow regime calculation and dimensional analysis",
    ],
}


def call_teacher_api(
    system_prompt: str,
    user_prompt: str,
    provider: str,
    model_id: str,
    api_key: str,
) -> Optional[str]:
    if provider == "groq":
        url = "https://api.groq.com/openai/v1/chat/completions"
        headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    else:
        url = "https://openrouter.ai/api/v1/chat/completions"
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": "https://engibot.pages.dev",
            "X-Title": "EngiBot Dataset Distillation",
        }

    resp = requests.post(
        url,
        headers=headers,
        json={
            "model": model_id,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": 0.25,
            "top_p": 0.9,
            "max_tokens": 2500,
        },
        timeout=45,
    )
    if resp.status_code != 200:
        print(f"[TEACHER WARNING] HTTP {resp.status_code}: {resp.text[:160]}")
        return None
    choices = resp.json().get("choices", [])
    if not choices:
        return None
    return choices[0]["message"]["content"]


def main():
    load_dotenv(BACKEND_DIR / ".env", override=False)

    parser = argparse.ArgumentParser(description="Distill ChatGPT-style engineering training data")
    parser.add_argument("--provider", choices=["groq", "openrouter"], default="groq")
    parser.add_argument("--model", type=str, default=None)
    parser.add_argument("--per-topic", type=int, default=1, help="Questions to generate per topic")
    parser.add_argument("--output", type=str, default=str(DATA_DIR / "engibot_synthetic.jsonl"))
    args = parser.parse_args()

    if args.provider == "groq":
        api_key = os.getenv("GROQ_API_KEY", "").split(",")[0].strip()
        model_id = args.model or os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
    else:
        api_key = os.getenv("OPENROUTER_API_KEY", "").split(",")[0].strip()
        model_id = args.model or os.getenv("OPENROUTER_MODEL", "nvidia/nemotron-3.5-lightning:free")

    if not api_key:
        raise RuntimeError(f"Missing API key for provider '{args.provider}' in backend/.env")

    output_path = Path(args.output)
    existing: List[dict] = []
    if output_path.exists():
        existing = [json.loads(line) for line in output_path.read_text(encoding="utf-8").splitlines() if line.strip()]

    generated: List[dict] = list(existing)

    for disc, topics in SYLLABUS_TOPICS.items():
        for topic in topics:
            for idx in range(args.per_topic):
                mode = "learn" if idx % 2 == 0 else "work"
                role = "student" if mode == "learn" else "professional"

                # Step 1: Generate a realistic student/engineer question for the topic
                q_prompt = (
                    f"Create 1 realistic, specific university or field engineering question for branch '{disc.upper()}' "
                    f"on the topic: '{topic}'. Include realistic numerical values where appropriate. "
                    f"Return ONLY the question text with no preamble."
                )
                question = call_teacher_api(
                    "You write crisp engineering exam and field engineering problems.",
                    q_prompt,
                    args.provider,
                    model_id,
                    api_key,
                )
                if not question:
                    continue
                question = question.strip().strip('"')

                # Step 2: Generate the gold-standard solution using EngiBot's exact inference system prompt
                sys_prompt = build_system_prompt(discipline=disc, mode=mode, role=role)
                raw_answer = call_teacher_api(sys_prompt, question, args.provider, model_id, api_key)
                if not raw_answer:
                    continue
                clean_ans = clean_chatbot_response(raw_answer)

                sample = {
                    "metadata": {"discipline": disc, "mode": mode, "role": role, "topic": topic},
                    "messages": [
                        {"role": "system", "content": sys_prompt},
                        {"role": "user", "content": question},
                        {"role": "assistant", "content": clean_ans},
                    ],
                }
                ok, reason = validate_sample(sample)
                if ok:
                    generated.append(sample)
                    print(f"[OK] {disc.upper()} ({mode}): {question[:65]}...")
                else:
                    print(f"[REJECTED] {disc.upper()}: {reason}")
                time.sleep(0.6)

    write_jsonl(output_path, generated)
    print(f"[DONE] Saved {len(generated)} total synthetic samples to {output_path}")


if __name__ == "__main__":
    main()
