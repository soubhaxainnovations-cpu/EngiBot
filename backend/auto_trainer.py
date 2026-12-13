"""
EngiBot Automated Self-Learning & Training Pipeline Engine.
Handles candidate extraction from user positive feedback and resolved doubts,
quality filtering, deterministic deduplication, similarity-ranked few-shot retrieval,
and ChatML (.jsonl) dataset regeneration without hard DB dependencies.
"""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import sys
from typing import Any, Dict, List, Optional, Tuple

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from prompts import build_system_prompt, clean_chatbot_response
from training.build_dataset import (
    DATA_DIR,
    deduplicate_samples,
    get_curated_seed_samples,
    validate_sample,
    write_jsonl,
)


DEFAULT_AUTO_TRAINING_CONFIG: Dict[str, Any] = {
    "auto_train_enabled": True,
    "auto_collect_positive_feedback": True,
    "auto_learn_resolved_doubts": True,
    "inject_few_shot_examples": True,
    "max_few_shot_examples": 2,
    "min_answer_chars": 120,
    "auto_distill_on_run": False,
    "auto_ollama_sync": False,
}

_LOW_QUALITY_PATTERNS = (
    "branch boundary notice",
    "content moderation guard",
    "upstream temporarily unavailable",
    "custom model notice",
    "no ai provider responded",
    "i am **engibot**, built and owned by **soubhaxa innovations**",
)

_STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "can", "could", "do",
    "does", "explain", "find", "for", "from", "how", "i", "in", "is", "it",
    "me", "of", "on", "or", "please", "solve", "tell", "that", "the", "this",
    "to", "using", "what", "when", "where", "which", "why", "with", "write",
}

AUTO_LEARNED_JSONL_PATH = DATA_DIR / "engibot_auto_learned.jsonl"


def normalize_auto_training_config(raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Merge partial config overrides safely onto DEFAULT_AUTO_TRAINING_CONFIG."""
    cfg = dict(DEFAULT_AUTO_TRAINING_CONFIG)
    if not isinstance(raw, dict):
        return cfg
    for bool_key in (
        "auto_train_enabled",
        "auto_collect_positive_feedback",
        "auto_learn_resolved_doubts",
        "inject_few_shot_examples",
        "auto_distill_on_run",
        "auto_ollama_sync",
    ):
        if bool_key in raw and raw[bool_key] is not None:
            cfg[bool_key] = bool(raw[bool_key])
    if raw.get("max_few_shot_examples") is not None:
        cfg["max_few_shot_examples"] = max(1, min(4, int(raw["max_few_shot_examples"])))
    if raw.get("min_answer_chars") is not None:
        cfg["min_answer_chars"] = max(80, min(600, int(raw["min_answer_chars"])))
    return cfg


def compute_sample_hash(discipline: str, mode: str, question: str) -> str:
    """Stable hash for deduplicating auto-trained (discipline, mode, question) pairs."""
    norm_q = re.sub(r"\s+", " ", (question or "").strip().lower())
    norm_disc = (discipline or "general").strip().lower()
    norm_mode = "work" if (mode or "").strip().lower() == "work" else "learn"
    payload = f"{norm_disc}|{norm_mode}|{norm_q}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _tokenize_keywords(text: str) -> set[str]:
    tokens = set(re.findall(r"[a-z0-9]{2,}", (text or "").lower()))
    return tokens - _STOPWORDS


def prepare_training_candidate(
    question: str,
    answer: str,
    discipline: str = "general",
    mode: str = "learn",
    source: str = "positive_feedback",
    min_answer_chars: int = 120,
) -> Tuple[Optional[Dict[str, Any]], str]:
    """
    Validate and normalize a Q&A pair for automatic training and few-shot learning.
    Returns (candidate_dict, reason).
    """
    clean_q = re.sub(r"\s+", " ", (question or "").strip())
    if len(clean_q) < 10:
        return None, "Question is too short (<10 chars)."

    clean_a = clean_chatbot_response(answer or "").strip()
    if len(clean_a) < max(80, int(min_answer_chars)):
        return None, f"Answer is shorter than {min_answer_chars} characters."

    low_a = clean_a.lower()
    if any(pat in low_a for pat in _LOW_QUALITY_PATTERNS):
        return None, "Excluded system notice or boundary refusal."

    norm_disc = (discipline or "general").strip().lower()
    norm_mode = "work" if (mode or "").strip().lower() == "work" else "learn"

    # Reject raw answers missing structured sections unless resolved doubt with technical substance
    chatml_sample = {
        "metadata": {"discipline": norm_disc, "mode": norm_mode, "source": source},
        "messages": [
            {"role": "system", "content": build_system_prompt(discipline=norm_disc, mode=norm_mode)},
            {"role": "user", "content": clean_q},
            {"role": "assistant", "content": clean_a},
        ],
    }
    ok, reason = validate_sample(chatml_sample)
    if not ok:
        if source == "resolved_doubt" and len(clean_a) >= 120 and clean_a.count("```") % 2 == 0:
            clean_a = f"### Verified Engineering Resolution\n\n{clean_a}"
            chatml_sample["messages"][2]["content"] = clean_a
        else:
            return None, reason

    # Score candidate quality cleanly in [0.5, 1.0]
    score = 0.65
    if "$$" in clean_a or "$" in clean_a:
        score += 0.1
    if "```" in clean_a:
        score += 0.1
    if "|" in clean_a and "---" in clean_a:
        score += 0.08
    if len(clean_a) >= 400:
        score += 0.07
    if source == "resolved_doubt":
        score = min(1.0, score + 0.05)

    return {
        "sample_hash": compute_sample_hash(norm_disc, norm_mode, clean_q),
        "discipline": norm_disc,
        "mode": norm_mode,
        "source": source,
        "question": clean_q[:2000],
        "answer": clean_a[:8000],
        "quality_score": round(min(1.0, score), 3),
        "chatml": chatml_sample,
    }, "ok"


def rank_few_shot_examples(
    query: str,
    discipline: str,
    mode: str,
    candidates: List[Dict[str, Any]],
    max_examples: int = 2,
) -> List[Dict[str, Any]]:
    """Rank enabled auto-trained Q&A examples by lexical relevance, branch match, and quality."""
    if not candidates or max_examples <= 0:
        return []

    q_tokens = _tokenize_keywords(query)
    if not q_tokens:
        return []

    target_disc = (discipline or "general").strip().lower()
    target_mode = "work" if (mode or "").strip().lower() == "work" else "learn"
    scored: List[Tuple[float, Dict[str, Any]]] = []

    for item in candidates:
        if not item.get("enabled", 1):
            continue
        item_q = (item.get("question") or "").strip()
        if item_q.lower() == (query or "").strip().lower():
            # Avoid echoing the exact duplicate prompt blindly; boost still if exact Q exists
            overlap = 1.0
        else:
            c_tokens = _tokenize_keywords(item_q)
            if not c_tokens:
                continue
            union = q_tokens | c_tokens
            inter = q_tokens & c_tokens
            if not inter:
                continue
            overlap = len(inter) / max(1, len(union))

        branch_bonus = 0.25 if (item.get("discipline") or "").lower() == target_disc else 0.0
        mode_bonus = 0.08 if (item.get("mode") or "").lower() == target_mode else 0.0
        qual_bonus = 0.15 * float(item.get("quality_score") or 0.7)
        total = overlap + branch_bonus + mode_bonus + qual_bonus
        if total >= 0.28:
            scored.append((total, item))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [pair[1] for pair in scored[:max_examples]]


def format_few_shot_prompt_block(examples: List[Dict[str, Any]]) -> str:
    """Format ranked verified solutions into a compact in-context guidance block."""
    if not examples:
        return ""

    lines = [
        "[AUTO-TRAINED VERIFIED EXAMPLES]",
        "Match the structural rigor, unit discipline, and clarity of these top-rated verified EngiBot solutions when solving the user's current request:",
    ]
    for idx, ex in enumerate(examples, 1):
        q_text = (ex.get("question") or "").strip()[:280]
        a_text = (ex.get("answer") or "").strip()
        if len(a_text) > 900:
            a_text = a_text[:900].rstrip() + "\n... [truncated]"
        disc = (ex.get("discipline") or "general").upper()
        lines.append(
            f"--- Example {idx} ({disc} | {ex.get('mode', 'learn')}) ---\n"
            f"Q: {q_text}\n"
            f"Verified Solution Structure:\n{a_text}"
        )
    return "\n\n".join(lines)


def convert_auto_example_to_chatml(example: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Convert an AutoTrainedExample dict into a validated ChatML record."""
    disc = (example.get("discipline") or "general").strip().lower()
    mode = "work" if (example.get("mode") or "").strip().lower() == "work" else "learn"
    question = (example.get("question") or "").strip()
    answer = (example.get("answer") or "").strip()
    if not question or not answer:
        return None
    sample = {
        "metadata": {
            "discipline": disc,
            "mode": mode,
            "source": example.get("source", "auto_learned"),
            "quality_score": float(example.get("quality_score") or 0.75),
        },
        "messages": [
            {"role": "system", "content": build_system_prompt(discipline=disc, mode=mode)},
            {"role": "user", "content": question},
            {"role": "assistant", "content": answer},
        ],
    }
    ok, _ = validate_sample(sample)
    return sample if ok else None


def collect_merged_chatml_samples(auto_examples: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Combine curated seed samples, optional synthetic samples, and auto-learned DB samples."""
    merged: List[Dict[str, Any]] = list(get_curated_seed_samples())

    synth_path = DATA_DIR / "engibot_synthetic.jsonl"
    if synth_path.exists():
        for line in synth_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                try:
                    item = json.loads(line)
                    ok, _ = validate_sample(item)
                    if ok:
                        merged.append(item)
                except Exception:
                    continue

    for ex in auto_examples:
        if not ex.get("enabled", 1):
            continue
        chatml = convert_auto_example_to_chatml(ex)
        if chatml:
            merged.append(chatml)

    return deduplicate_samples(merged)


def rebuild_training_jsonl_files(
    auto_examples: List[Dict[str, Any]],
    eval_ratio: float = 0.15,
    seed: int = 42,
) -> Dict[str, Any]:
    """Regenerate auto-learned, train, and eval JSONL datasets cleanly from live examples."""
    import random

    auto_chatml = [
        item for ex in auto_examples
        if ex.get("enabled", 1)
        for item in [convert_auto_example_to_chatml(ex)]
        if item is not None
    ]
    write_jsonl(AUTO_LEARNED_JSONL_PATH, deduplicate_samples(auto_chatml))

    merged = collect_merged_chatml_samples(auto_examples)
    shuffled = list(merged)
    random.Random(seed).shuffle(shuffled)

    eval_count = max(1, int(len(shuffled) * eval_ratio)) if len(shuffled) > 3 else 0
    eval_rows = shuffled[:eval_count]
    train_rows = shuffled[eval_count:] if eval_count else shuffled

    write_jsonl(DATA_DIR / "engibot_seed.jsonl", merged)
    write_jsonl(DATA_DIR / "engibot_train.jsonl", train_rows)
    write_jsonl(DATA_DIR / "engibot_eval.jsonl", eval_rows)

    return {
        "auto_learned_count": len(auto_chatml),
        "total_valid_samples": len(merged),
        "train_count": len(train_rows),
        "eval_count": len(eval_rows),
        "updated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }


def render_jsonl_text(samples: List[Dict[str, Any]]) -> str:
    """Serialize ChatML samples into JSONL string for authenticated Admin export."""
    return "\n".join(json.dumps(row, ensure_ascii=False) for row in samples) + ("\n" if samples else "")
