"""
EngiBot Scheduled Automated Training Runner
Automates the complete self-learning loop end to end:
  1. Harvests verified positive-feedback Q&A pairs and resolved doubts from the database
  2. Optionally expands branch coverage via teacher distillation (--distill)
  3. Rebuilds & deduplicates engibot_auto_learned.jsonl, engibot_train.jsonl, and engibot_eval.jsonl
  4. Optionally runs QLoRA fine-tuning + GGUF / LiteRT export when CUDA is present (--train-lora)
  5. Optionally updates local Ollama `engibot-model` (--deploy-ollama)

Designed for one-shot cron / Render Cron / Windows Task Scheduler runs or `--daemon` loops.
"""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from typing import Any, Dict, List, Optional

TRAINING_DIR = Path(__file__).resolve().parent
BACKEND_DIR = TRAINING_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _has_cuda_gpu() -> bool:
    try:
        import torch
        return bool(torch.cuda.is_available())
    except Exception:
        return False


def build_lora_subprocess_cmd(
    *,
    python_exe: Optional[str] = None,
    epochs: int = 2,
    edge_preset: bool = False,
    export_gguf: bool = False,
    export_litert: bool = False,
) -> List[str]:
    """Build deterministic CLI invocation for automated QLoRA fine-tuning."""
    exe = python_exe or sys.executable
    cmd = [
        exe,
        str(TRAINING_DIR / "train_engibot.py"),
        "--epochs",
        str(max(1, int(epochs))),
    ]
    if edge_preset:
        cmd.append("--edge-preset")
    if export_gguf:
        cmd.append("--export-gguf")
    if export_litert:
        cmd.append("--export-litert")
    return cmd


def sync_ollama_model(modelfile_dir: Optional[Path] = None, model_name: Optional[str] = None) -> bool:
    """Update local Ollama model when `ollama` CLI and exported custom-model.gguf are available."""
    ollama_bin = shutil.which("ollama")
    models_dir = modelfile_dir or (BACKEND_DIR / "models")
    modelfile = models_dir / "Modelfile"
    gguf_file = models_dir / "custom-model.gguf"
    if not (ollama_bin and modelfile.exists() and gguf_file.exists()):
        return False
    target_model = (model_name or os.getenv("OLLAMA_MODEL", "engibot-model")).strip() or "engibot-model"
    proc = subprocess.run(
        [ollama_bin, "create", target_model, "-f", str(modelfile)],
        cwd=str(models_dir),
        capture_output=True,
        text=True,
        timeout=180,
    )
    return proc.returncode == 0


def run_once(args: argparse.Namespace) -> Dict[str, Any]:
    """Execute one full harvest -> rebuild -> optional fine-tune/deploy cycle."""
    import main as app_main

    app_main.init_db()
    with app_main.SessionLocal() as db:
        result = app_main.run_automated_training_cycle(
            db,
            trigger_type="scheduled_cli",
            triggered_by="auto_train.py",
            distill=bool(args.distill),
            distill_per_topic=int(args.per_topic or 1),
            sync_ollama=bool(args.deploy_ollama),
        )

    lora_ran = False
    if args.train_lora:
        if _has_cuda_gpu():
            cmd = build_lora_subprocess_cmd(
                epochs=args.epochs,
                edge_preset=args.edge_preset,
                export_gguf=args.export_gguf,
                export_litert=args.export_litert,
            )
            proc = subprocess.run(cmd, cwd=str(BACKEND_DIR.parent), check=False)
            lora_ran = proc.returncode == 0
            if lora_ran and args.deploy_ollama:
                result["ollama_synced"] = sync_ollama_model()
        else:
            print("[AUTO TRAIN] Skipping QLoRA GPU fine-tuning (no CUDA GPU detected). Dataset JSONL updated cleanly.")

    result["lora_trained"] = lora_ran
    print(f"[AUTO TRAIN COMPLETE] {result['summary']} (lora_trained={lora_ran}, ollama_synced={result['ollama_synced']})")
    return result


def main():
    parser = argparse.ArgumentParser(description="Automated Scheduled Training Runner for EngiBot")
    parser.add_argument("--distill", action="store_true", help="Distill additional teacher Q&A examples")
    parser.add_argument("--per-topic", type=int, default=1, help="Distilled examples per branch when --distill is set")
    parser.add_argument("--train-lora", action="store_true", help="Run QLoRA fine-tuning when a CUDA GPU is available")
    parser.add_argument("--epochs", type=int, default=2, help="Epochs for --train-lora")
    parser.add_argument("--edge-preset", action="store_true", help="Use Google Gemma 4 Edge preset for QLoRA")
    parser.add_argument("--export-gguf", action="store_true", help="Export quantized GGUF after QLoRA training")
    parser.add_argument("--export-litert", action="store_true", help="Export .litertlm bundle after QLoRA training")
    parser.add_argument("--deploy-ollama", action="store_true", help="Refresh local Ollama engibot-model if GGUF exists")
    parser.add_argument("--daemon", action="store_true", help="Keep running periodically every --interval-hours")
    parser.add_argument("--interval-hours", type=float, default=24.0, help="Hours between daemon runs")
    args = parser.parse_args()

    if not args.daemon:
        run_once(args)
        return

    sleep_secs = max(60.0, float(args.interval_hours) * 3600.0)
    while True:
        try:
            run_once(args)
        except Exception as exc:
            print(f"[AUTO TRAIN DAEMON ERROR] {exc}")
        time.sleep(sleep_secs)


if __name__ == "__main__":
    main()
