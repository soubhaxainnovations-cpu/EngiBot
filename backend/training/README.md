# EngiBot Custom Model Training & Evaluation Guide

This directory contains everything needed to train and continuously auto-improve a **custom, ChatGPT-quality engineering model** (`engibot-model`) and run it locally via Ollama or deploy it alongside EngiBot.

## 0. Automated Self-Learning & Scheduled Training
EngiBot automatically learns from verified thumbs-up feedback (`feedback = +1`, respecting each user's model-improvement opt-out toggle) and resolved Admin doubts:
- **Live Few-Shot Learning:** Approved solutions are ranked at query time and injected cleanly into the system context.
- **One-Command / Scheduled Dataset + Training Cycle:**

```cmd
backend\.venv\Scripts\python.exe backend\training\auto_train.py --distill --train-lora --export-gguf --deploy-ollama
```

Pass `--daemon --interval-hours 24` for continuous daily retraining, or trigger syncs and export merged JSONL archives directly inside the **Admin Control Center -> Auto-Training** tab.

## 1. Build the Curated Dataset
Generates `backend/training/data/engibot_train.jsonl` and `engibot_eval.jsonl` using the exact `build_system_prompt()` format used at runtime:

```cmd
backend\.venv\Scripts\python.exe backend\training\build_dataset.py
```

### Optional: Expand Dataset Using Teacher Distillation
Generate additional validated Q&A examples across all 6 branches using your Groq or OpenRouter key in `backend/.env`:

```cmd
backend\.venv\Scripts\python.exe backend\training\generate_synthetic_dataset.py --provider groq --per-topic 2
backend\.venv\Scripts\python.exe backend\training\build_dataset.py
```

### Optional: Include Exported Chat Logs
Export conversations from the Admin Portal (`/api/admin/export/conversations`) and merge validated pairs:

```cmd
backend\.venv\Scripts\python.exe backend\training\build_dataset.py --from-export conversations.json
```

## 2. Fine-Tune with QLoRA (GPU / Google Colab)
On a CUDA GPU environment (e.g., Google Colab T4 16GB or local NVIDIA GPU):

```bash
pip install -r backend/training/requirements-train.txt
# Optional for fastest training + automatic GGUF quantization:
pip install unsloth

python backend/training/train_engibot.py \
  --base-model Qwen/Qwen2.5-3B-Instruct \
  --epochs 3 \
  --export-gguf

# Or train a Google Gemma Edge Gallery core model and export BOTH GGUF + .litertlm:
python backend/training/train_engibot.py \
  --edge-preset \
  --epochs 3 \
  --export-gguf \
  --export-litert
```

This writes `backend/models/custom-model.gguf` (for Ollama) and `backend/models/litert/*.litertlm` (for Google AI Edge Gallery on Android/iOS).

> **Note:** On Colab / Linux CUDA, install `pip install litert-torch` when using `--export-litert`. For larger edge devices (6–8 GB RAM), you can pass `--base-model google/gemma-4-E2B-it --export-litert`.

## 3. Import into Ollama
1. Install Ollama from https://ollama.com/download and start `ollama serve`.
2. Create the model using the tuned Modelfile (`temperature 0.25`, `top_p 0.9`, `num_ctx 8192`):

```cmd
cd backend\models
ollama create engibot-model -f Modelfile
```

3. Set `AI_PROVIDER=ollama` in `backend/.env` (or choose **EngiBot Custom (Local Ollama)** directly in the model selector).

## 4. Evaluate Consistency & Structure
Test branch boundaries locally:

```cmd
backend\.venv\Scripts\python.exe backend\training\evaluate_model.py --target boundary-only
```

Or evaluate live Ollama / FastAPI responses:

```cmd
backend\.venv\Scripts\python.exe backend\training\evaluate_model.py --target ollama --model engibot-model
```
