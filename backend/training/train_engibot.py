"""
EngiBot QLoRA Fine-Tuning & Dual Edge Export Pipeline (GGUF + LiteRT-LM)
Fine-tunes an open-weights instruction model (Qwen3.5-4B for Ollama desktop/server
or Google Gemma 4 Edge Core via --edge-preset) on backend/training/data/engibot_train.jsonl so it
adopts EngiBot's structured engineering format, KaTeX math, tables, and SI units.

Exports:
1. Q4_K_M .gguf to backend/models/custom-model.gguf for Ollama (`--export-gguf`)
2. .litertlm bundle to backend/models/litert/ for Google AI Edge Gallery (`--export-litert`)

Requires a CUDA GPU (works cleanly on Google Colab T4 16GB or local NVIDIA GPU).

Usage:
    python backend/training/train_engibot.py --base-model unsloth/Qwen3.5-4B --epochs 3 --export-gguf
    python backend/training/train_engibot.py --edge-preset --epochs 3 --export-litert
"""
import argparse
import json
import shutil
import subprocess
from pathlib import Path
from typing import List, Optional

TRAINING_DIR = Path(__file__).resolve().parent
DEFAULT_TRAIN_FILE = TRAINING_DIR / "data" / "engibot_train.jsonl"
DEFAULT_EVAL_FILE = TRAINING_DIR / "data" / "engibot_eval.jsonl"
DEFAULT_OUTPUT_DIR = TRAINING_DIR / "checkpoints" / "engibot-lora"
DEFAULT_MERGED_DIR = TRAINING_DIR / "checkpoints" / "engibot-merged"
DEFAULT_GGUF_DIR = TRAINING_DIR.parent / "models"
DEFAULT_LITERT_DIR = TRAINING_DIR.parent / "models" / "litert"
DEFAULT_BASE_MODEL = "unsloth/Qwen3.5-4B"
EDGE_GALLERY_BASE_MODEL = "google/gemma-4-E4B-it"


def resolve_base_model(base_model: str, edge_preset: bool = False) -> str:
    """Resolve effective Hugging Face model ID when --edge-preset is requested."""
    if edge_preset and (not base_model or base_model == DEFAULT_BASE_MODEL):
        return EDGE_GALLERY_BASE_MODEL
    return base_model


def build_litert_export_command(
    merged_dir: Path,
    litert_dir: Path,
    quantization_recipe: str = "dynamic_wi4_afp32",
    externalize_embedder: bool = True,
) -> List[str]:
    """Build the `litert-torch export_hf` CLI command to compile a .litertlm edge bundle."""
    cmd = [
        "litert-torch",
        "export_hf",
        f"--model={merged_dir}",
        f"--output_dir={litert_dir}",
        f"--quantization_recipe={quantization_recipe}",
    ]
    if externalize_embedder:
        cmd.append("--externalize_embedder")
    return cmd


def merge_lora_to_hf(
    adapter_dir: Path,
    base_model: str,
    merged_dir: Path,
    unsloth_model=None,
    tokenizer=None,
) -> Path:
    """Merge trained LoRA adapters into standalone 16-bit Hugging Face weights for LiteRT/GGUF export."""
    merged_path = Path(merged_dir)
    merged_path.mkdir(parents=True, exist_ok=True)
    if unsloth_model is not None and tokenizer is not None:
        print(f"[MERGING] Saving merged 16-bit weights via Unsloth -> {merged_path} ...")
        unsloth_model.save_pretrained_merged(
            str(merged_path),
            tokenizer,
            save_method="merged_16bit",
        )
        return merged_path

    import torch
    from peft import AutoPeftModelForCausalLM
    from transformers import AutoTokenizer

    print(f"[MERGING] Loading LoRA adapter from {adapter_dir} onto {base_model} ...")
    merged_tok = tokenizer or AutoTokenizer.from_pretrained(str(adapter_dir), trust_remote_code=True)
    peft_model = AutoPeftModelForCausalLM.from_pretrained(
        str(adapter_dir),
        torch_dtype=torch.bfloat16 if _supports_bf16() else torch.float16,
        device_map="auto",
        trust_remote_code=True,
    )
    merged_model = peft_model.merge_and_unload()
    merged_model.save_pretrained(str(merged_path), safe_serialization=True)
    merged_tok.save_pretrained(str(merged_path))
    print(f"[MERGED READY] Saved 16-bit Hugging Face checkpoint to {merged_path}")
    return merged_path


def export_litert_edge_bundle(
    merged_dir: Path,
    litert_dir: Path,
    quantization_recipe: str = "dynamic_wi4_afp32",
    externalize_embedder: bool = True,
) -> Optional[Path]:
    """Convert merged HF weights into a .litertlm bundle for Google AI Edge Gallery."""
    out_dir = Path(litert_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    cmd = build_litert_export_command(
        Path(merged_dir),
        out_dir,
        quantization_recipe=quantization_recipe,
        externalize_embedder=externalize_embedder,
    )
    cli_path = shutil.which("litert-torch")
    if not cli_path:
        print("[LITERT WARNING] `litert-torch` CLI not found in PATH.")
        print("Install it (`pip install litert-torch`) and run:")
        print("  " + " ".join(cmd))
        return None

    cmd[0] = cli_path
    print(f"[EXPORTING LITERT] Compiling .litertlm ({quantization_recipe}) into {out_dir} ...")
    subprocess.run(cmd, check=True)
    bundles = sorted(out_dir.glob("*.litertlm"), key=lambda p: p.stat().st_mtime, reverse=True)
    if bundles:
        print(f"[LITERT READY] On-device Edge Gallery bundle: {bundles[0]}")
        print("Next step: Import this .litertlm file into Google AI Edge Gallery (Android/iOS).")
        return bundles[0]
    print(f"[LITERT COMPLETE] Exported LiteRT artifacts to {out_dir}")
    return out_dir


def load_jsonl(path: Path):
    rows = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            if line.strip():
                rows.append(json.loads(line))
    return rows


def train_with_unsloth(args, train_rows, eval_rows):
    from datasets import Dataset
    from unsloth import FastLanguageModel
    from trl import SFTTrainer
    from transformers import EarlyStoppingCallback, TrainingArguments

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=args.base_model,
        max_seq_length=args.max_seq_len,
        dtype=None,
        load_in_4bit=True,
    )

    model = FastLanguageModel.get_peft_model(
        model,
        r=args.lora_r,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        lora_alpha=args.lora_alpha,
        lora_dropout=0.0,
        bias="none",
        use_gradient_checkpointing="unsloth",
        random_state=42,
    )

    def format_chat(example):
        text = tokenizer.apply_chat_template(
            example["messages"],
            tokenize=False,
            add_generation_prompt=False,
        )
        return {"text": text}

    train_ds = Dataset.from_list(train_rows).map(format_chat)
    eval_ds = Dataset.from_list(eval_rows).map(format_chat) if eval_rows else None
    has_eval = bool(eval_ds and len(eval_rows) > 0)

    train_args = TrainingArguments(
        output_dir=args.output_dir,
        per_device_train_batch_size=args.batch_size,
        gradient_accumulation_steps=args.grad_accum,
        warmup_ratio=0.08,
        num_train_epochs=args.epochs,
        learning_rate=args.lr,
        fp16=not _supports_bf16(),
        bf16=_supports_bf16(),
        logging_steps=5,
        save_strategy="epoch",
        eval_strategy="epoch" if has_eval else "no",
        load_best_model_at_end=has_eval,
        metric_for_best_model="eval_loss" if has_eval else None,
        greater_is_better=False if has_eval else None,
        save_total_limit=2,
        optim="adamw_8bit",
        weight_decay=args.weight_decay,
        lr_scheduler_type="cosine",
        seed=42,
        report_to="none",
    )
    callbacks = [EarlyStoppingCallback(early_stopping_patience=args.early_stopping_patience)] if has_eval else []

    trainer = SFTTrainer(
        model=model,
        tokenizer=tokenizer,
        train_dataset=train_ds,
        eval_dataset=eval_ds,
        dataset_text_field="text",
        max_seq_length=args.max_seq_len,
        dataset_num_proc=2,
        packing=False,
        neftune_noise_alpha=args.neftune_noise if args.neftune_noise > 0 else None,
        callbacks=callbacks,
        args=train_args,
    )

    trainer.train()
    model.save_pretrained(args.output_dir)
    tokenizer.save_pretrained(args.output_dir)
    print(f"[TRAIN COMPLETE] Saved LoRA adapter to {args.output_dir}")

    if args.export_gguf:
        gguf_dir = Path(args.gguf_dir)
        gguf_dir.mkdir(parents=True, exist_ok=True)
        print(f"[EXPORTING GGUF] Quantizing ({args.quantization}) into {gguf_dir} ...")
        model.save_pretrained_gguf(
            str(gguf_dir),
            tokenizer,
            quantization_method=args.quantization,
        )
        # Ensure Modelfile target filename `custom-model.gguf` exists
        gguf_files = sorted(gguf_dir.glob("*.gguf"), key=lambda p: p.stat().st_mtime, reverse=True)
        target_gguf = gguf_dir / "custom-model.gguf"
        if gguf_files and not target_gguf.exists():
            gguf_files[0].rename(target_gguf)
        print(f"[GGUF READY] Model exported for Ollama: {target_gguf}")
        print("Next step: cd backend/models && ollama create engibot-model -f Modelfile")

    if args.export_litert:
        merged_path = merge_lora_to_hf(
            Path(args.output_dir),
            args.base_model,
            Path(args.merged_dir),
            unsloth_model=model,
            tokenizer=tokenizer,
        )
        export_litert_edge_bundle(
            merged_path,
            Path(args.litert_dir),
            quantization_recipe=args.litert_quantization,
            externalize_embedder=not args.no_externalize_embedder,
        )


def train_with_trl_fallback(args, train_rows, eval_rows):
    import torch
    from datasets import Dataset
    from peft import LoraConfig
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig, EarlyStoppingCallback, TrainingArguments
    from trl import SFTTrainer

    bnb_config = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=torch.bfloat16 if _supports_bf16() else torch.float16,
        bnb_4bit_use_double_quant=True,
    )

    tokenizer = AutoTokenizer.from_pretrained(args.base_model, trust_remote_code=True)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    model = AutoModelForCausalLM.from_pretrained(
        args.base_model,
        quantization_config=bnb_config,
        device_map="auto",
        trust_remote_code=True,
    )

    peft_config = LoraConfig(
        r=args.lora_r,
        lora_alpha=args.lora_alpha,
        lora_dropout=args.lora_dropout,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    )

    def format_chat(example):
        return {
            "text": tokenizer.apply_chat_template(
                example["messages"], tokenize=False, add_generation_prompt=False
            )
        }

    train_ds = Dataset.from_list(train_rows).map(format_chat)
    eval_ds = Dataset.from_list(eval_rows).map(format_chat) if eval_rows else None
    has_eval = bool(eval_ds and len(eval_rows) > 0)

    train_args = TrainingArguments(
        output_dir=args.output_dir,
        per_device_train_batch_size=args.batch_size,
        gradient_accumulation_steps=args.grad_accum,
        warmup_ratio=0.08,
        num_train_epochs=args.epochs,
        learning_rate=args.lr,
        fp16=not _supports_bf16(),
        bf16=_supports_bf16(),
        logging_steps=5,
        save_strategy="epoch",
        eval_strategy="epoch" if has_eval else "no",
        load_best_model_at_end=has_eval,
        metric_for_best_model="eval_loss" if has_eval else None,
        greater_is_better=False if has_eval else None,
        save_total_limit=2,
        weight_decay=args.weight_decay,
        lr_scheduler_type="cosine",
        seed=42,
        report_to="none",
    )
    callbacks = [EarlyStoppingCallback(early_stopping_patience=args.early_stopping_patience)] if has_eval else []

    trainer = SFTTrainer(
        model=model,
        tokenizer=tokenizer,
        train_dataset=train_ds,
        eval_dataset=eval_ds,
        peft_config=peft_config,
        dataset_text_field="text",
        max_seq_length=args.max_seq_len,
        neftune_noise_alpha=args.neftune_noise if args.neftune_noise > 0 else None,
        callbacks=callbacks,
        args=train_args,
    )

    trainer.train()
    trainer.save_model(args.output_dir)
    tokenizer.save_pretrained(args.output_dir)
    print(f"[TRAIN COMPLETE] Saved LoRA adapter to {args.output_dir}")
    if args.export_gguf:
        print(
            "[INFO] Install `unsloth` or convert via `llama.cpp/convert_hf_to_gguf.py` "
            "after merging LoRA weights to produce backend/models/custom-model.gguf."
        )
    if args.export_litert:
        merged_path = merge_lora_to_hf(
            Path(args.output_dir),
            args.base_model,
            Path(args.merged_dir),
            tokenizer=tokenizer,
        )
        export_litert_edge_bundle(
            merged_path,
            Path(args.litert_dir),
            quantization_recipe=args.litert_quantization,
            externalize_embedder=not args.no_externalize_embedder,
        )


def _supports_bf16() -> bool:
    try:
        import torch
        return torch.cuda.is_available() and torch.cuda.is_bf16_supported()
    except Exception:
        return False


def main():
    parser = argparse.ArgumentParser(description="Fine-tune EngiBot with QLoRA (GGUF + LiteRT Edge Export)")
    parser.add_argument("--base-model", type=str, default=DEFAULT_BASE_MODEL)
    parser.add_argument("--edge-preset", action="store_true", help=f"Use Google Gemma Edge Gallery preset ({EDGE_GALLERY_BASE_MODEL})")
    parser.add_argument("--train-file", type=str, default=str(DEFAULT_TRAIN_FILE))
    parser.add_argument("--eval-file", type=str, default=str(DEFAULT_EVAL_FILE))
    parser.add_argument("--output-dir", type=str, default=str(DEFAULT_OUTPUT_DIR))
    parser.add_argument("--merged-dir", type=str, default=str(DEFAULT_MERGED_DIR))
    parser.add_argument("--gguf-dir", type=str, default=str(DEFAULT_GGUF_DIR))
    parser.add_argument("--litert-dir", type=str, default=str(DEFAULT_LITERT_DIR))
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--batch-size", type=int, default=2)
    parser.add_argument("--grad-accum", type=int, default=4)
    parser.add_argument("--lr", type=float, default=1.5e-4)
    parser.add_argument("--lora-dropout", type=float, default=0.05)
    parser.add_argument("--weight-decay", type=float, default=0.05)
    parser.add_argument("--neftune-noise", type=float, default=5.0)
    parser.add_argument("--early-stopping-patience", type=int, default=2)
    parser.add_argument("--max-seq-len", type=int, default=4096)
    parser.add_argument("--lora-r", type=int, default=16)
    parser.add_argument("--lora-alpha", type=int, default=32)
    parser.add_argument("--quantization", type=str, default="q4_k_m")
    parser.add_argument("--litert-quantization", type=str, default="dynamic_wi4_afp32")
    parser.add_argument("--no-externalize-embedder", action="store_true")
    parser.add_argument("--export-gguf", action="store_true")
    parser.add_argument("--export-litert", action="store_true")
    args = parser.parse_args()
    args.base_model = resolve_base_model(args.base_model, args.edge_preset)
    print(f"[BASE MODEL] {args.base_model}")

    train_path = Path(args.train_file)
    if not train_path.exists():
        raise FileNotFoundError(
            f"Training file not found: {train_path}. Run `python backend/training/build_dataset.py` first."
        )

    train_rows = load_jsonl(train_path)
    eval_path = Path(args.eval_file)
    eval_rows = load_jsonl(eval_path) if eval_path.exists() else []
    print(f"[DATASET] Loaded {len(train_rows)} train samples, {len(eval_rows)} eval samples.")

    try:
        import unsloth  # noqa: F401
        print("[ENGINE] Using Unsloth fast QLoRA + GGUF exporter.")
        train_with_unsloth(args, train_rows, eval_rows)
    except ImportError:
        print("[ENGINE] Unsloth not found; falling back to standard PEFT + TRL SFTTrainer.")
        train_with_trl_fallback(args, train_rows, eval_rows)


if __name__ == "__main__":
    main()
