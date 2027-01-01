"""
EngiBot Multi-Provider AI Router (Cloud + Google AI Studio / Gemma Edge + Local Ollama + Bedrock)
Zero database dependency so it runs cleanly in both production FastAPI and unit-test environments.
"""
from typing import Any, Dict, List, Optional
import json
import os
import socket
import time
import boto3
import requests
from requests.adapters import HTTPAdapter
import urllib3
from urllib3.poolmanager import PoolManager

try:
    from prompts import (
        is_voice_mode_instruction,
        apply_voice_mode_system_prompt,
        clean_voice_response,
    )
except ImportError:
    def is_voice_mode_instruction(system_instruction: Optional[str]) -> bool:
        return bool(system_instruction and "[live voice conversation mode]" in system_instruction.lower())

    def apply_voice_mode_system_prompt(system_instruction: Optional[str]) -> str:
        return (system_instruction or "").strip()

    def clean_voice_response(text: str) -> str:
        return (text or "").strip()


ADMIN_CONFIG_MODELS = [
    {"id": "auto", "name": "Auto Smart-Route (Cascade with Failover)", "speed": "Adaptive", "type": "Recommended"},
    {"id": "groq", "name": "Groq 120B (openai/gpt-oss-120b)", "speed": "Sub-second", "type": "Deterministic Flagship"},
    {"id": "qwen", "name": "Qwen 3.8 27B Deep Reasoning", "speed": "Fast", "type": "Math & Proofs"},
    {"id": "gemma", "name": "Google Gemma 4 (Edge Gallery Core)", "speed": "Fast Cloud / Edge", "type": "Edge Gallery + LiteRT"},
    {"id": "nemotron-ultra", "name": "Nemotron 3 Ultra 550B", "speed": "~1.5s", "type": "OpenRouter Flagship"},
    {"id": "nemotron-omni", "name": "Nemotron 3 Nano Omni 30B Reasoning", "speed": "~1.2s", "type": "Chain-of-Thought"},
    {"id": "cohere-code", "name": "GLM 5.3 Code & Reasoning (Agents)", "speed": "~1.2s", "type": "Coding & Algorithms"},
    {"id": "openrouter", "name": "Nemotron 3.5 Cloud (Super VL / Ultra)", "speed": "~2.5s", "type": "Cloud Backup"},
    {"id": "ollama", "name": "Local Ollama (engibot-model)", "speed": "Local GPU/CPU", "type": "Custom Trained GGUF"},
]


def estimate_tokens(text: str) -> int:
    if not text:
        return 0
    return max(1, (len(text) + 3) // 4)


def build_gemma_status() -> Dict[str, Any]:
    """Build /api/model/status metadata for Google Gemma Edge Gallery cloud/edge models."""
    has_google_key = bool(os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY"))
    has_hf_key = bool(os.getenv("HF_TOKEN") or os.getenv("HUGGINGFACE_API_KEY"))
    has_nvidia_key = bool(os.getenv("NVIDIA_API_KEY"))
    has_openrouter_key = bool(
        os.getenv("OPENROUTER_API_KEY")
        or any(os.getenv(f"OPENROUTER_API_KEY_{i}") for i in range(1, 10))
    )
    default_model = "gemma-4-31b-it" if has_google_key else ("google/gemma-4-31B-it" if has_hf_key else "google/gemma-4-31b-it:free")
    return {
        "configured": has_google_key or has_hf_key or has_nvidia_key or has_openrouter_key,
        "direct_google_key": has_google_key,
        "huggingface_configured": has_hf_key,
        "nvidia_configured": has_nvidia_key,
        "model": os.getenv("GEMMA_MODEL", default_model),
        "edge_formats": [".litertlm", ".gguf"],
    }


class _StreamingThinkStripper:
    """Filters <think>...</think> reasoning traces out of a live token stream without delaying visible text."""

    OPEN_TAG = "<think>"
    CLOSE_TAG = "</think>"

    def __init__(self):
        self.in_think = False
        self.buf = ""

    def feed(self, chunk: str) -> str:
        if not chunk:
            return ""
        self.buf += chunk
        out = []

        while self.buf:
            lower = self.buf.lower()
            if self.in_think:
                close_idx = lower.find(self.CLOSE_TAG)
                if close_idx != -1:
                    self.buf = self.buf[close_idx + len(self.CLOSE_TAG):]
                    self.in_think = False
                    continue
                keep_len = len(self.CLOSE_TAG) - 1
                if len(self.buf) > keep_len:
                    self.buf = self.buf[-keep_len:]
                break
            else:
                open_idx = lower.find(self.OPEN_TAG)
                if open_idx != -1:
                    if open_idx > 0:
                        out.append(self.buf[:open_idx])
                    self.buf = self.buf[open_idx + len(self.OPEN_TAG):]
                    self.in_think = True
                    continue

                # Preserve any trailing partial prefix of "<think>" across chunk boundaries
                hold = 0
                max_check = min(len(self.buf), len(self.OPEN_TAG) - 1)
                for k in range(max_check, 0, -1):
                    if lower.endswith(self.OPEN_TAG[:k]):
                        hold = k
                        break
                emit_end = len(self.buf) - hold
                if emit_end > 0:
                    out.append(self.buf[:emit_end])
                    self.buf = self.buf[emit_end:]
                break

        return "".join(out)

    def flush(self) -> str:
        if self.in_think or not self.buf:
            self.buf = ""
            return ""
        rem = self.buf
        self.buf = ""
        return rem


def _collect_api_keys(primary_env: str, prefix_env: str, user_key: Optional[str] = None) -> List[str]:
    keys: List[str] = []
    if user_key and user_key.strip():
        keys.append(user_key.strip())
    raw = os.getenv(primary_env, "").strip()
    if raw:
        for k in raw.split(","):
            k = k.strip()
            if k and k not in keys:
                keys.append(k)
    for i in range(1, 10):
        k = os.getenv(f"{prefix_env}_{i}", "").strip()
        if k and k not in keys:
            keys.append(k)
    return keys


def _build_normalized_chat_messages(system_instruction: str, history_messages: list, new_user_message: str, include_system: bool = True) -> list:
    msgs = []
    if include_system and system_instruction:
        msgs.append({"role": "system", "content": system_instruction})

    turns = []
    for msg in history_messages or []:
        raw_content = (getattr(msg, "content", "") or "").strip()
        if not raw_content:
            continue
        role = "user" if getattr(msg, "role", "user") == "user" else "assistant"
        if turns and turns[-1]["role"] == role:
            turns[-1]["content"] = f"{turns[-1]['content']}\n\n{raw_content}"
        else:
            turns.append({"role": role, "content": raw_content})

    new_msg = (new_user_message or "").strip()
    if turns and turns[-1]["role"] == "user":
        if turns[-1]["content"] != new_msg:
            turns[-1]["content"] = f"{turns[-1]['content']}\n\n{new_msg}"
    elif new_msg:
        turns.append({"role": "user", "content": new_msg})

    msgs.extend(turns)
    return msgs


def _extract_text_from_content(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return " ".join(
            str(part.get("text", ""))
            for part in content
            if isinstance(part, dict) and part.get("type") == "text"
        )
    return str(content or "")


_VIDEO_NATIVE_MODELS = {
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    "google/gemma-4-31b-it:free",
    "google/gemma-4-26b-a4b-it:free",
    "gemma-4-31b-it",
    "gemma-4-26b-a4b-it",
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
}


def _build_openai_multimodal_messages(
    base_messages: List[Dict[str, Any]],
    media_attachments: Optional[List[Dict[str, Any]]],
    *,
    provider: str,
    model_name: str,
) -> List[Dict[str, Any]]:
    if not media_attachments or not base_messages:
        return base_messages

    m_low = (model_name or "").lower()
    image_items = [m for m in media_attachments if m.get("kind") == "image" and m.get("data_url")]
    video_items = [m for m in media_attachments if m.get("kind") == "video" and m.get("data_url")]

    max_images = 3 if provider == "groq" else 4
    parts: List[Dict[str, Any]] = []
    last_content = _extract_text_from_content(base_messages[-1].get("content", ""))
    parts.append({"type": "text", "text": last_content})

    for img in image_items[:max_images]:
        parts.append({"type": "image_url", "image_url": {"url": img["data_url"]}})

    if video_items and not image_items and (m_low in _VIDEO_NATIVE_MODELS or "vl" in m_low or "omni" in m_low or "gemma-4" in m_low):
        if provider != "groq":
            parts.append({"type": "video_url", "video_url": {"url": video_items[0]["data_url"]}})

    if len(parts) == 1:
        return base_messages

    cloned = [dict(m) for m in base_messages]
    cloned[-1] = {"role": cloned[-1]["role"], "content": parts}
    return cloned


def _iter_media_inline_parts(media_attachments: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
    inline_parts: List[Dict[str, Any]] = []
    for item in (media_attachments or [])[:5]:
        data_url = item.get("data_url") or ""
        mime_type = item.get("mime_type") or ""
        if ";base64," not in data_url:
            continue
        hdr, b64_data = data_url.split(";base64,", 1)
        if not mime_type and hdr.startswith("data:"):
            mime_type = hdr[5:]
        if mime_type and b64_data:
            inline_parts.append({"inlineData": {"mimeType": mime_type, "data": b64_data}})
    return inline_parts


def _is_google_api_key(key: Optional[str]) -> bool:
    clean = (key or "").strip()
    return clean.startswith(("AIza", "AQ."))


class _IPv4HTTPSConnection(urllib3.connection.HTTPSConnection):
    """Forces IPv4 DNS resolution so container IPv6 ranges don't trigger Google GeoIP blocks."""

    def _new_conn(self) -> socket.socket:
        addrs = socket.getaddrinfo(self._dns_host, self.port, socket.AF_INET, socket.SOCK_STREAM)
        last_err: Optional[Exception] = None
        for _, _, _, _, sockaddr in addrs:
            try:
                sock = socket.create_connection((sockaddr[0], sockaddr[1]), self.timeout, source_address=self.source_address)
                if self.socket_options:
                    for opt in self.socket_options:
                        sock.setsockopt(*opt)
                return sock
            except OSError as exc:
                last_err = exc
        raise urllib3.exceptions.NewConnectionError(self, f"IPv4 connection failed: {last_err}")


class _IPv4HTTPSConnectionPool(urllib3.connectionpool.HTTPSConnectionPool):
    ConnectionCls = _IPv4HTTPSConnection


class _IPv4HTTPAdapter(HTTPAdapter):
    def init_poolmanager(self, connections, maxsize, block=False, **pool_kwargs):
        self._pool_connections = connections
        self._pool_maxsize = maxsize
        self._pool_block = block
        self.poolmanager = PoolManager(num_pools=connections, maxsize=maxsize, block=block, **pool_kwargs)
        self.poolmanager.pool_classes_by_scheme = {
            **self.poolmanager.pool_classes_by_scheme,
            "https": _IPv4HTTPSConnectionPool,
        }


def _post_google_ipv4(url: str, headers: dict, payload: dict, timeout: Any, stream: bool):
    session = requests.Session()
    session.mount("https://", _IPv4HTTPAdapter())
    return session.post(url, headers=headers, json=payload, timeout=timeout, stream=stream)


def _format_gemma_error_summary(gemma_errors: List[str]) -> str:
    if not gemma_errors:
        return "No Google, Hugging Face, NVIDIA, or OpenRouter API key configured for Gemma."
    cleaned: List[str] = []
    for err in dict.fromkeys(gemma_errors):
        low = err.lower()
        if "user location is not supported" in low:
            cleaned.append("Google AI Studio blocked this server's region (HTTP 400: User location is not supported).")
        elif "429" in low or "rate-limit" in low or "rate limited" in low:
            cleaned.append("OpenRouter free Gemma pool is temporarily rate-limited upstream (HTTP 429).")
        else:
            cleaned.append(err)
    return " | ".join(cleaned)


def _iter_utf8_lines(res):
    """Decode streaming HTTP lines strictly as UTF-8 instead of requests' ISO-8859-1 fallback."""
    try:
        res.encoding = "utf-8"
    except Exception:
        pass
    for raw_line in res.iter_lines(decode_unicode=False):
        if raw_line is None:
            continue
        if isinstance(raw_line, bytes):
            yield raw_line.decode("utf-8", errors="replace")
        else:
            yield str(raw_line)


def _format_provider_label(provider: str, model_name: str) -> str:
    m_lower = (model_name or "").lower()
    if provider == "groq":
        if "120b" in m_lower:
            return "Groq 120B Flagship"
        if "qwen" in m_lower:
            return "Qwen 3.8 27B Reasoning"
        return f"Groq ({model_name})"
    if provider in ("gemini", "google", "gemma"):
        if "gemma-4" in m_lower:
            return f"Google Gemma 4 Edge ({model_name})"
        if "gemma" in m_lower:
            return f"Google Gemma Edge ({model_name})"
        if "flash-lite" in m_lower:
            return f"Google Gemini Edge ({model_name})"
        return f"Google AI Studio ({model_name})"
    if provider in ("huggingface", "hf"):
        if "gemma-4-31b" in m_lower:
            return "Gemma 4 31B (Hugging Face)"
        if "gemma-4-26b" in m_lower:
            return "Gemma 4 26B (Hugging Face)"
        return f"Hugging Face ({model_name})"
    if provider in ("nvidia", "nim"):
        if "gemma" in m_lower:
            return f"Google Gemma (NVIDIA NIM: {model_name})"
        return f"NVIDIA NIM ({model_name})"
    if "gemma-4-31b" in m_lower:
        return "Gemma 4 31B (Edge Core)"
    if "gemma-4-26b" in m_lower:
        return "Gemma 4 26B (Edge Core)"
    if "gemma-3-27b" in m_lower:
        return "Gemma 3 27B (Edge Core)"
    if "nano-omni-30b" in m_lower:
        return "Nemotron 30B Omni Reasoning"
    if "ultra-550b" in m_lower:
        return "Nemotron 550B Ultra"
    if "glm-5" in m_lower:
        return "GLM 5.3 Code & Reasoning"
    if "muse-ember" in m_lower:
        return "Meta Muse Ember 1.1 Code"
    if "north-mini-code" in m_lower:
        return "Cohere Mini Code"
    if "nemotron-3.5-super-vl" in m_lower:
        return "Nemotron 3.5 Super VL"
    if "nemotron-3.5" in m_lower:
        return "Nemotron 3.5 Cloud"
    if model_name == "openrouter/free":
        return "OpenRouter Free Router"
    return f"OpenRouter ({model_name})"


def iter_ai_response(
    system_instruction: str,
    history_messages: list,
    new_user_message: str,
    preferred_provider: Optional[str] = "auto",
    custom_model_id: Optional[str] = None,
    custom_api_key: Optional[str] = None,
    custom_provider: Optional[str] = None,
    stream: bool = True,
    runtime_config: Optional[Dict[str, Any]] = None,
    media_attachments: Optional[List[Dict[str, Any]]] = None,
):
    """
    Unified AI router yielding real-time token deltas:
      - ("delta", text_chunk)
      - ("done", full_text, model_label, metrics_meta)
    Automatically falls back across providers/keys if a failure occurs before tokens stream.
    """
    ai_provider = os.getenv("AI_PROVIDER", "auto").strip().lower()
    ollama_model = os.getenv("OLLAMA_MODEL", "engibot-model").strip()
    ollama_base_url = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")

    runtime_cfg = runtime_config or {}
    runtime_temp = float(runtime_cfg.get("temperature", 0.15))
    runtime_top_p = float(runtime_cfg.get("top_p", 0.9))
    runtime_max_tokens = int(runtime_cfg.get("max_tokens", 3072))

    is_voice_turn = is_voice_mode_instruction(system_instruction)
    if is_voice_turn:
        system_instruction = apply_voice_mode_system_prompt(system_instruction)
        runtime_max_tokens = min(max(runtime_max_tokens, 2400), 3072)

    last_meta: Dict[str, Any] = {
        "provider": "unknown",
        "model_id": "auto",
        "latency_ms": 0,
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
    }

    def _record_meta(provider: str, model_id: str, elapsed_ms: int, usage: Optional[dict], msgs: list, output_text: str):
        p_tok = int((usage or {}).get("prompt_tokens") or (usage or {}).get("input_tokens") or 0)
        c_tok = int((usage or {}).get("completion_tokens") or (usage or {}).get("output_tokens") or 0)
        if p_tok <= 0:
            p_tok = estimate_tokens(" ".join(_extract_text_from_content(m.get("content", "")) for m in msgs))
        if c_tok <= 0:
            c_tok = estimate_tokens(output_text)
        last_meta.update({
            "provider": provider,
            "model_id": model_id,
            "latency_ms": max(1, int(elapsed_ms)),
            "prompt_tokens": p_tok,
            "completion_tokens": c_tok,
            "total_tokens": p_tok + c_tok,
        })

    def _iter_openai_compatible(
        provider: str,
        target_model: Optional[str] = None,
        user_key: Optional[str] = None,
        strict: bool = False,
        extra_models: Optional[List[str]] = None,
        only_target_models: bool = False,
    ):
        norm_provider = (provider or "openrouter").strip().lower()
        if norm_provider == "groq":
            keys = _collect_api_keys("GROQ_API_KEY", "GROQ_API_KEY", user_key)
            if not keys:
                if strict:
                    raise Exception("No Groq API key configured. Please provide a Groq API Key in Custom Model settings.")
                return
            configured_model = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip()
            default_models = ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"]
            url = "https://api.groq.com/openai/v1/chat/completions"
            timeout_val = (10, 45) if stream else 30
            include_configured_on_target = True
        elif norm_provider in ("gemini", "google", "gemma"):
            norm_provider = "gemini"
            keys = _collect_api_keys("GEMINI_API_KEY", "GEMINI_API_KEY", user_key)
            for gk in _collect_api_keys("GOOGLE_API_KEY", "GOOGLE_API_KEY", None):
                if gk not in keys:
                    keys.append(gk)
            if not keys:
                if strict:
                    raise Exception("No Google AI Studio (GEMINI_API_KEY) configured. Please provide a Gemini/Gemma API Key or use OpenRouter.")
                return
            configured_model = os.getenv("GEMMA_MODEL", os.getenv("GEMINI_MODEL", "gemma-4-31b-it")).strip()
            if "/" in configured_model:
                configured_model = "gemma-4-31b-it"
            default_models = ["gemma-4-31b-it", "gemma-4-26b-a4b-it", "gemini-3.8-flash", "gemini-4-hydrogen", "gemini-3.5-flash-lite"]
            url = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
            timeout_val = (10, 55) if stream else 35
            include_configured_on_target = True
        elif norm_provider in ("huggingface", "hf"):
            norm_provider = "huggingface"
            keys = _collect_api_keys("HF_TOKEN", "HF_TOKEN", user_key)
            for hfk in _collect_api_keys("HUGGINGFACE_API_KEY", "HUGGINGFACE_API_KEY", None):
                if hfk not in keys:
                    keys.append(hfk)
            if not keys:
                if strict:
                    raise Exception("No Hugging Face token (HF_TOKEN) configured.")
                return
            configured_model = os.getenv("HF_GEMMA_MODEL", "google/gemma-4-31B-it").strip()
            default_models = ["google/gemma-4-31B-it", "google/gemma-4-26B-A4B-it", "google/gemma-4-E4B-it", "google/gemma-3-27b-it"]
            url = "https://router.huggingface.co/v1/chat/completions"
            timeout_val = (10, 55) if stream else 35
            include_configured_on_target = True
        elif norm_provider in ("nvidia", "nim"):
            norm_provider = "nvidia"
            keys = _collect_api_keys("NVIDIA_API_KEY", "NVIDIA_API_KEY", user_key)
            if not keys:
                if strict:
                    raise Exception("No NVIDIA NIM API key (NVIDIA_API_KEY) configured.")
                return
            configured_model = os.getenv("NVIDIA_GEMMA_MODEL", "google/gemma-3-12b-it").strip()
            default_models = ["google/gemma-3-12b-it", "google/gemma-4-31b-it", "google/gemma-4-26b-a4b-it", "google/gemma-3-4b-it"]
            url = "https://integrate.api.nvidia.com/v1/chat/completions"
            timeout_val = (10, 45) if stream else 30
            include_configured_on_target = True
        else:
            norm_provider = "openrouter"
            keys = _collect_api_keys("OPENROUTER_API_KEY", "OPENROUTER_API_KEY", user_key)
            if not keys:
                if strict:
                    raise Exception("No OpenRouter API key configured. Please provide an OpenRouter API key in Custom Model settings.")
                return
            configured_model = os.getenv("OPENROUTER_MODEL", "nvidia/nemotron-3-ultra-550b-a55b:free").strip()
            default_models = [
                "nvidia/nemotron-3-ultra-550b-a55b:free",
                "nvidia/nemotron-3.5-super-vl:free",
                "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
                "z-ai/glm-5.3:free",
                "nvidia/nemotron-3.5-lightning:free",
                "openrouter/free",
            ]
            url = "https://openrouter.ai/api/v1/chat/completions"
            timeout_val = (10, 55) if stream else 35
            include_configured_on_target = False

        if strict and target_model:
            models_to_try = [target_model]
        elif only_target_models and target_model:
            models_to_try = [target_model] + (extra_models or [])
        elif target_model:
            models_to_try = (
                [target_model]
                + (extra_models or [])
                + ([configured_model] if include_configured_on_target else [])
                + default_models
            )
        else:
            models_to_try = [configured_model] + (extra_models or []) + default_models
        unique_models = list(dict.fromkeys([m for m in models_to_try if m]))
        messages_payload = _build_normalized_chat_messages(system_instruction, history_messages, new_user_message, include_system=True)

        last_error = None
        for key in keys:
            if norm_provider != "openrouter":
                headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "EngiBot/1.0"}
            else:
                headers = {
                    "Authorization": f"Bearer {key}",
                    "Content-Type": "application/json",
                    "HTTP-Referer": "https://engibot.pages.dev",
                    "X-Title": "EngiBot AI Assistant",
                }
            for model_idx, model_name in enumerate(unique_models):
                emitted_any = False
                try:
                    effective_msgs = _build_openai_multimodal_messages(
                        messages_payload,
                        media_attachments,
                        provider=norm_provider,
                        model_name=model_name,
                    )
                    payload = {
                        "model": model_name,
                        "messages": effective_msgs,
                        "temperature": runtime_temp,
                        "top_p": runtime_top_p,
                        "max_tokens": runtime_max_tokens,
                        "stream": stream,
                    }
                    t_start = time.perf_counter()
                    res = requests.post(url, headers=headers, json=payload, timeout=timeout_val, stream=stream)
                    try:
                        res.encoding = "utf-8"
                    except Exception:
                        pass
                    if res.status_code != 200:
                        last_error = f"{norm_provider.upper()} {model_name} HTTP {res.status_code}: {res.text[:160]}"
                        print(f"[{norm_provider.upper()} WARNING] {last_error} (Key: ...{key[-6:] if len(key)>=6 else '***'}).")
                        if strict:
                            err_msg = res.text[:200]
                            try:
                                ej = res.json()
                                if "error" in ej and "message" in ej["error"]:
                                    err_msg = ej["error"]["message"]
                            except Exception:
                                pass
                            raise Exception(f"HTTP {res.status_code}: {err_msg}")
                        if res.status_code in (401, 403):
                            break
                        if res.status_code == 429:
                            # On OpenRouter, 429 on `:free` upstream is per-model; try remaining candidate models before rotating key.
                            if norm_provider == "groq":
                                break
                            continue
                        if res.status_code == 402:
                            has_free_remaining = any(":free" in m for m in unique_models[model_idx + 1:])
                            if not has_free_remaining:
                                break
                        continue

                    label = _format_provider_label(norm_provider, model_name)
                    if not stream:
                        elapsed_ms = int((time.perf_counter() - t_start) * 1000)
                        result = res.json()
                        choices = result.get("choices", [])
                        if choices:
                            content_out = choices[0].get("message", {}).get("content") or ""
                            if not content_out.strip():
                                last_error = f"{norm_provider.upper()} {model_name} returned empty content (reasoning token budget exhausted)"
                                print(f"[{norm_provider.upper()} WARNING] {last_error}. Trying next model...")
                                if strict:
                                    raise Exception(last_error)
                                continue
                            _record_meta(norm_provider, model_name, elapsed_ms, result.get("usage"), messages_payload, content_out)
                            yield ("delta", content_out)
                            yield ("done", content_out, label, dict(last_meta))
                            return
                        continue

                    collected = []
                    usage_obj = None
                    for raw_line in _iter_utf8_lines(res):
                        if not raw_line:
                            continue
                        line = raw_line.strip()
                        if not line.startswith("data:"):
                            continue
                        data_str = line[5:].strip()
                        if data_str == "[DONE]":
                            break
                        try:
                            chunk_json = json.loads(data_str)
                        except Exception:
                            continue
                        if isinstance(chunk_json.get("usage"), dict):
                            usage_obj = chunk_json["usage"]
                        choices = chunk_json.get("choices") or []
                        if choices:
                            delta_text = choices[0].get("delta", {}).get("content")
                            if delta_text:
                                emitted_any = True
                                collected.append(delta_text)
                                yield ("delta", delta_text)

                    full_text = "".join(collected)
                    if full_text:
                        elapsed_ms = int((time.perf_counter() - t_start) * 1000)
                        _record_meta(norm_provider, model_name, elapsed_ms, usage_obj, messages_payload, full_text)
                        yield ("done", full_text, label, dict(last_meta))
                        return
                except Exception as e:
                    if emitted_any:
                        # Stream already started yielding; preserve partial output cleanly rather than splicing two models
                        full_text = "".join(collected) if 'collected' in locals() else ""
                        elapsed_ms = int((time.perf_counter() - t_start) * 1000)
                        _record_meta(norm_provider, model_name, elapsed_ms, None, messages_payload, full_text)
                        yield ("done", full_text, _format_provider_label(norm_provider, model_name), dict(last_meta))
                        return
                    last_error = str(e)
                    if strict:
                        raise e
                    print(f"[{norm_provider.upper()} EXCEPTION] {model_name}: {e}. Trying next...")

        if last_error:
            if strict:
                raise Exception(f"{norm_provider.capitalize()} execution failed: {last_error}")
            raise Exception(f"{norm_provider.capitalize()} attempts failed: {last_error}")

    def _iter_google_native(target_models: Optional[List[str]] = None, user_key: Optional[str] = None, strict: bool = False):
        """Query Google AI Studio native REST endpoints (:generateContent / :streamGenerateContent),
        folding system instructions for Gemma models so developer-instruction errors never occur."""
        keys = _collect_api_keys("GEMINI_API_KEY", "GEMINI_API_KEY", user_key)
        for gk in _collect_api_keys("GOOGLE_API_KEY", "GOOGLE_API_KEY", None):
            if gk not in keys:
                keys.append(gk)
        if not keys:
            if strict:
                raise Exception("No Google AI Studio (GEMINI_API_KEY) configured on the server.")
            return

        configured_model = os.getenv("GEMMA_MODEL", os.getenv("GEMINI_MODEL", "")).strip()
        default_gemma_models = ["gemma-4-26b-a4b-it", "gemma-4-31b-it"]
        models_to_try = list(dict.fromkeys([
            m.replace("models/", "") for m in (
                target_models if target_models else ([configured_model] if configured_model and "/" not in configured_model else []) + default_gemma_models
            ) if m
        ]))
        base_turns = _build_normalized_chat_messages(system_instruction, history_messages, new_user_message, include_system=False)

        class _GoogleRegionBlockedError(Exception):
            pass

        last_error = None
        for key in keys:
            headers = {"x-goog-api-key": key, "Content-Type": "application/json", "User-Agent": "EngiBot/1.0"}
            for model_name in models_to_try:
                emitted_any = False
                is_gemma = "gemma" in model_name.lower()
                contents = []
                sys_text = (system_instruction or "").strip()
                sys_injected = False
                for turn in base_turns:
                    g_role = "model" if turn["role"] == "assistant" else "user"
                    txt = turn["content"]
                    if is_gemma and sys_text and not sys_injected and g_role == "user":
                        txt = f"[System Instructions]\n{sys_text}\n\n[User Query]\n{txt}"
                        sys_injected = True
                    contents.append({"role": g_role, "parts": [{"text": txt}]})
                if is_gemma and sys_text and not sys_injected:
                    contents.insert(0, {"role": "user", "parts": [{"text": f"[System Instructions]\n{sys_text}"}]})

                inline_parts = _iter_media_inline_parts(media_attachments)
                if inline_parts and contents:
                    contents[-1]["parts"].extend(inline_parts)

                payload: Dict[str, Any] = {
                    "contents": contents,
                    "generationConfig": {
                        "temperature": runtime_temp,
                        "topP": runtime_top_p,
                        "maxOutputTokens": runtime_max_tokens,
                    },
                }
                if not is_gemma and sys_text:
                    payload["systemInstruction"] = {"parts": [{"text": sys_text}]}

                google_base_url = (os.getenv("GEMINI_API_BASE_URL") or "").strip().rstrip("/") or "https://generativelanguage.googleapis.com"
                action = "streamGenerateContent?alt=sse" if stream else "generateContent"
                url = f"{google_base_url}/v1beta/models/{model_name}:{action}"
                req_timeout = (10, 45) if inline_parts else ((8, 22) if stream else (8, 25))
                try:
                    t_start = time.perf_counter()
                    res = requests.post(url, headers=headers, json=payload, timeout=req_timeout, stream=stream)
                    if (
                        res.status_code == 400
                        and "user location is not supported" in (res.text or "").lower()
                        and "generativelanguage.googleapis.com" in url
                        and getattr(requests.post, "__module__", "") == "requests.api"
                    ):
                        try:
                            res_v4 = _post_google_ipv4(url, headers, payload, req_timeout, stream)
                            res = res_v4
                        except Exception:
                            pass
                    try:
                        res.encoding = "utf-8"
                    except Exception:
                        pass
                    if res.status_code != 200:
                        last_error = f"GEMINI {model_name} HTTP {res.status_code}: {res.text[:180]}"
                        print(f"[GEMINI WARNING] {last_error} (Key: ...{key[-6:] if len(key)>=6 else '***'}).")
                        if res.status_code == 400 and "user location is not supported" in (res.text or "").lower():
                            raise _GoogleRegionBlockedError(
                                "Google AI Studio blocked this server's region (HTTP 400: User location is not supported). "
                                "Use HF_TOKEN / NVIDIA_API_KEY / OpenRouter on Render, move Render to US Oregon, or set GEMINI_API_BASE_URL."
                            )
                        if res.status_code in (401, 403):
                            break
                        continue

                    label = _format_provider_label("gemini", model_name)
                    if not stream:
                        elapsed_ms = int((time.perf_counter() - t_start) * 1000)
                        result = res.json()
                        cands = result.get("candidates") or []
                        if cands:
                            parts = cands[0].get("content", {}).get("parts") or []
                            content_out = "".join(p.get("text", "") for p in parts if not p.get("thought"))
                            um = result.get("usageMetadata") or {}
                            usage_obj = {
                                "prompt_tokens": um.get("promptTokenCount") or 0,
                                "completion_tokens": um.get("candidatesTokenCount") or 0,
                            }
                            if content_out:
                                _record_meta("gemini", model_name, elapsed_ms, usage_obj, base_turns, content_out)
                                yield ("delta", content_out)
                                yield ("done", content_out, label, dict(last_meta))
                                return
                        continue

                    collected = []
                    usage_obj = None
                    for raw_line in _iter_utf8_lines(res):
                        if not raw_line:
                            continue
                        line = raw_line.strip()
                        if not line.startswith("data:"):
                            continue
                        data_str = line[5:].strip()
                        if data_str == "[DONE]":
                            break
                        try:
                            chunk_json = json.loads(data_str)
                        except Exception:
                            continue
                        um = chunk_json.get("usageMetadata")
                        if isinstance(um, dict):
                            usage_obj = {
                                "prompt_tokens": um.get("promptTokenCount") or 0,
                                "completion_tokens": um.get("candidatesTokenCount") or 0,
                            }
                        cands = chunk_json.get("candidates") or []
                        if cands:
                            parts = cands[0].get("content", {}).get("parts") or []
                            for part in parts:
                                if part.get("thought"):
                                    continue
                                delta_text = part.get("text")
                                if delta_text:
                                    emitted_any = True
                                    collected.append(delta_text)
                                    yield ("delta", delta_text)

                    full_text = "".join(collected)
                    if full_text:
                        elapsed_ms = int((time.perf_counter() - t_start) * 1000)
                        _record_meta("gemini", model_name, elapsed_ms, usage_obj, base_turns, full_text)
                        yield ("done", full_text, label, dict(last_meta))
                        return
                except _GoogleRegionBlockedError:
                    raise
                except Exception as e:
                    if emitted_any:
                        full_text = "".join(collected) if "collected" in locals() else ""
                        elapsed_ms = int((time.perf_counter() - t_start) * 1000)
                        _record_meta("gemini", model_name, elapsed_ms, None, base_turns, full_text)
                        yield ("done", full_text, _format_provider_label("gemini", model_name), dict(last_meta))
                        return
                    last_error = str(e)
                    print(f"[GEMINI EXCEPTION] {model_name}: {e}. Trying next...")

        if last_error:
            raise Exception(f"Google Gemma/Gemini API failed: {last_error}")

    def _iter_claude():
        claude_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
        if not claude_key:
            return
        claude_model = os.getenv("ANTHROPIC_MODEL", "claude-sonnet-5-5").strip()
        claude_messages = _build_normalized_chat_messages(system_instruction, history_messages, new_user_message, include_system=False)
        headers = {
            "x-api-key": claude_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        }
        payload = {
            "model": claude_model,
            "max_tokens": max(runtime_max_tokens, 4096),
            "temperature": runtime_temp,
            "system": system_instruction,
            "messages": claude_messages,
            "stream": stream,
        }
        t_start = time.perf_counter()
        res = requests.post("https://api.anthropic.com/v1/messages", headers=headers, json=payload, timeout=60, stream=stream)
        try:
            res.encoding = "utf-8"
        except Exception:
            pass
        if res.status_code != 200:
            raise Exception(f"Claude API Error ({res.status_code}): {res.text}")

        if not stream:
            elapsed_ms = int((time.perf_counter() - t_start) * 1000)
            result = res.json()
            content_out = "".join([b.get("text", "") for b in result.get("content", [])])
            _record_meta("claude", claude_model, elapsed_ms, result.get("usage"), claude_messages, content_out)
            yield ("delta", content_out)
            yield ("done", content_out, f"Claude ({claude_model})", dict(last_meta))
            return

        collected = []
        usage_obj = {}
        for raw_line in _iter_utf8_lines(res):
            if not raw_line:
                continue
            line = raw_line.strip()
            if not line.startswith("data:"):
                continue
            try:
                ev = json.loads(line[5:].strip())
            except Exception:
                continue
            ev_type = ev.get("type")
            if ev_type == "content_block_delta":
                delta_text = ev.get("delta", {}).get("text")
                if delta_text:
                    collected.append(delta_text)
                    yield ("delta", delta_text)
            elif ev_type == "message_start" and isinstance(ev.get("message", {}).get("usage"), dict):
                usage_obj.update(ev["message"]["usage"])
            elif ev_type == "message_delta" and isinstance(ev.get("usage"), dict):
                usage_obj.update(ev["usage"])

        full_text = "".join(collected)
        if full_text:
            elapsed_ms = int((time.perf_counter() - t_start) * 1000)
            _record_meta("claude", claude_model, elapsed_ms, usage_obj, claude_messages, full_text)
            yield ("done", full_text, f"Claude ({claude_model})", dict(last_meta))

    def _iter_ollama(target_model_override: Optional[str] = None):
        chosen_ollama_model = (target_model_override or ollama_model).strip()
        if not chosen_ollama_model:
            return
        ollama_messages = _build_normalized_chat_messages(system_instruction, history_messages, new_user_message, include_system=True)
        ollama_temp = float(os.getenv("OLLAMA_TEMPERATURE", str(runtime_temp)))
        payload = {
            "model": chosen_ollama_model,
            "messages": ollama_messages,
            "stream": stream,
            "options": {"temperature": ollama_temp, "top_p": runtime_top_p, "num_predict": runtime_max_tokens},
        }
        t_start = time.perf_counter()
        res = requests.post(f"{ollama_base_url}/api/chat", json=payload, timeout=(2.5, 90), stream=stream)
        try:
            res.encoding = "utf-8"
        except Exception:
            pass
        if res.status_code != 200:
            raise Exception(f"Ollama Error ({res.status_code}): {res.text}")

        if not stream:
            elapsed_ms = int((time.perf_counter() - t_start) * 1000)
            result = res.json()
            content_out = result.get("message", {}).get("content", "")
            usage_obj = {"prompt_tokens": result.get("prompt_eval_count") or 0, "completion_tokens": result.get("eval_count") or 0}
            _record_meta("ollama", chosen_ollama_model, elapsed_ms, usage_obj, ollama_messages, content_out)
            yield ("delta", content_out)
            yield ("done", content_out, f"Local Ollama ({chosen_ollama_model})", dict(last_meta))
            return

        collected = []
        usage_obj = {}
        for raw_line in _iter_utf8_lines(res):
            if not raw_line:
                continue
            try:
                obj = json.loads(raw_line)
            except Exception:
                continue
            delta_text = obj.get("message", {}).get("content", "")
            if delta_text:
                collected.append(delta_text)
                yield ("delta", delta_text)
            if obj.get("done"):
                usage_obj = {"prompt_tokens": obj.get("prompt_eval_count") or 0, "completion_tokens": obj.get("eval_count") or 0}
                break

        full_text = "".join(collected)
        if full_text:
            elapsed_ms = int((time.perf_counter() - t_start) * 1000)
            _record_meta("ollama", chosen_ollama_model, elapsed_ms, usage_obj, ollama_messages, full_text)
            yield ("done", full_text, f"Local Ollama ({chosen_ollama_model})", dict(last_meta))

    def _iter_bedrock():
        aws_access_key = os.getenv("AWS_ACCESS_KEY_ID", "").strip()
        aws_secret_key = os.getenv("AWS_SECRET_ACCESS_KEY", "").strip()
        if not (aws_access_key and aws_secret_key):
            return
        formatted_history = [
            {"role": m["role"], "content": [{"text": m["content"]}]}
            for m in _build_normalized_chat_messages(system_instruction, history_messages, new_user_message, include_system=False)
        ]
        client = boto3.client(
            service_name="bedrock-runtime",
            region_name=os.getenv("AWS_REGION", "us-east-1"),
            aws_access_key_id=aws_access_key,
            aws_secret_access_key=aws_secret_key,
        )
        bedrock_model_id = os.getenv("BEDROCK_MODEL_ID", "amazon.nova-lite-v1:0")
        t_start = time.perf_counter()
        if stream:
            response = client.converse_stream(
                modelId=bedrock_model_id,
                messages=formatted_history,
                system=[{"text": system_instruction}],
                inferenceConfig={"temperature": runtime_temp, "topP": runtime_top_p, "maxTokens": runtime_max_tokens},
            )
            collected = []
            usage_obj = None
            for ev in response.get("stream", []):
                delta = ev.get("contentBlockDelta", {}).get("delta", {}).get("text")
                if delta:
                    collected.append(delta)
                    yield ("delta", delta)
                if "metadata" in ev and isinstance(ev["metadata"].get("usage"), dict):
                    usage_obj = ev["metadata"]["usage"]
            full_text = "".join(collected)
            if full_text:
                elapsed_ms = int((time.perf_counter() - t_start) * 1000)
                _record_meta("bedrock", bedrock_model_id, elapsed_ms, usage_obj, formatted_history, full_text)
                yield ("done", full_text, "AWS Bedrock", dict(last_meta))
            return

        response = client.converse(
            modelId=bedrock_model_id,
            messages=formatted_history,
            system=[{"text": system_instruction}],
            inferenceConfig={"temperature": runtime_temp, "topP": runtime_top_p, "maxTokens": runtime_max_tokens},
        )
        elapsed_ms = int((time.perf_counter() - t_start) * 1000)
        content_out = response["output"]["message"]["content"][0]["text"]
        _record_meta("bedrock", bedrock_model_id, elapsed_ms, response.get("usage"), formatted_history, content_out)
        yield ("delta", content_out)
        yield ("done", content_out, "AWS Bedrock", dict(last_meta))

    raw_pref = (preferred_provider or "").strip().lower()
    admin_default = (runtime_cfg.get("default_model") or "auto").strip().lower()
    if raw_pref in ("", "auto"):
        pref = admin_default if admin_default not in ("", "auto") else (ai_provider if ai_provider not in ("", "auto") else "auto")
    else:
        pref = raw_pref

    known_builtin = {
        "auto", "groq", "groq-120b", "qwen", "qwen-27b", "qwen-3.8", "reasoning",
        "gemma", "gemma-edge", "edge-gemma", "gemma-3", "gemma-4", "gemini",
        "nemotron-omni", "nemotron-30b", "omni", "nemotron-ultra", "nemotron-550b", "ultra",
        "nemotron-vl", "cohere-code", "code", "muse", "muse-ember", "openrouter", "nemotron", "cloud",
        "deepseek", "deepseek-r1", "deepseek-v4", "deepseek-reasoner", "llama", "llama-3.3", "llama-4", "llama-70b",
        "ollama", "local", "engibot-model", "claude", "anthropic",
    }

    # Case 0: Custom Model Selection
    if pref == "custom" or (custom_model_id and pref not in known_builtin):
        target_model = (custom_model_id or "deepseek/deepseek-v4.1-flash").strip()
        target_provider = (custom_provider or "").strip().lower()
        if not target_provider:
            if target_model.startswith(("openai/gpt-oss", "qwen/")) or (custom_api_key and custom_api_key.startswith("gsk_")):
                target_provider = "groq"
            elif _is_google_api_key(custom_api_key) or target_model.startswith(("gemma-", "gemini-", "models/gemma", "models/gemini")):
                target_provider = "gemini"
            else:
                target_provider = "openrouter"
        try:
            attempt_iter = (
                _iter_google_native([target_model], user_key=custom_api_key, strict=True)
                if target_provider == "gemini"
                else _iter_openai_compatible(target_provider, target_model=target_model, user_key=custom_api_key, strict=True)
            )
            for ev in attempt_iter:
                if ev[0] == "done":
                    yield ("done", ev[1], f"Custom ({target_model})", ev[3])
                else:
                    yield ev
            return
        except Exception as e:
            err_msg = str(e)
            user_notice = (
                f"⚠️ **Custom Model Notice ({target_model})**\n\n"
                f"Could not connect to `{target_model}` via `{target_provider.capitalize()}`.\n\n"
                f"**Details**: {err_msg}\n\n"
                f"**How to resolve:**\n"
                f"1. **Paid Model Credits**: Models like `deepseek/deepseek-v4.1-flash`, `meta-llama/llama-4-maverick`, `anthropic/claude-sonnet-5.5`, and `google/gemini-3.8-flash` require an OpenRouter account with API credits. Open **Custom AI Model** settings to paste your API Key.\n"
                f"2. **Or use verified free models**: Select **Groq 120B Flagship**, **Qwen 3.8 27B**, **Meta Muse Ember 1.1**, or **Nemotron 30B Omni** from the model dropdown for instant answers at zero cost."
            )
            yield ("delta", user_notice)
            yield ("done", user_notice, f"Notice ({target_model})", dict(last_meta))
            return

    media_list = [m for m in (media_attachments or []) if isinstance(m, dict) and m.get("data_url")]
    has_media = bool(media_list)
    has_image_frames = any(m.get("kind") == "image" for m in media_list)
    has_native_video_or_pdf = any(m.get("kind") in ("video", "pdf") for m in media_list)

    attempts = []
    if pref in ("gemma", "gemma-edge", "edge-gemma", "gemma-3", "gemma-4", "gemini"):
        gemma_env_model = os.getenv("GEMMA_MODEL", "").strip()
        google_gemma_models = ([gemma_env_model] if (gemma_env_model and "/" not in gemma_env_model) else []) + [
            "gemma-4-31b-it",
            "gemma-4-26b-a4b-it",
        ]
        google_edge_backups = [
            "gemini-flash-lite-latest",
            "gemini-3.8-flash",
            "gemini-4-hydrogen",
            "gemini-3.5-flash-lite",
        ]
        hf_gemma_models = ["google/gemma-4-26B-A4B-it", "google/gemma-4-E4B-it", "google/gemma-3-27b-it"]
        nvidia_gemma_models = ["google/gemma-4-31b-it", "google/gemma-4-26b-a4b-it", "google/gemma-3-4b-it"]
        or_primary = gemma_env_model if (gemma_env_model and "/" in gemma_env_model) else "google/gemma-4-31b-it:free"
        or_backups = ["google/gemma-4-26b-a4b-it:free"]

        raw_user_key = (custom_api_key or "").strip()
        has_google_user_key = _is_google_api_key(raw_user_key)
        has_hf_user_key = raw_user_key.startswith("hf_")
        has_nvidia_user_key = raw_user_key.startswith("nvapi-")
        google_user_key = raw_user_key if has_google_user_key else None
        hf_user_key = raw_user_key if has_hf_user_key else None
        nvidia_user_key = raw_user_key if has_nvidia_user_key else None
        openrouter_user_key = None if (has_google_user_key or has_hf_user_key or has_nvidia_user_key) else (raw_user_key or None)

        has_google_env_key = bool(os.getenv("GEMINI_API_KEY", "").strip() or os.getenv("GOOGLE_API_KEY", "").strip())
        has_hf_env_key = bool(os.getenv("HF_TOKEN", "").strip() or os.getenv("HUGGINGFACE_API_KEY", "").strip())
        has_nvidia_env_key = bool(os.getenv("NVIDIA_API_KEY", "").strip())

        gemma_attempts: List[tuple[str, Any]] = []
        if has_hf_user_key:
            gemma_attempts.append(("hf", lambda: _iter_openai_compatible("huggingface", "google/gemma-4-31B-it", hf_user_key, extra_models=hf_gemma_models, only_target_models=True)))
        if has_nvidia_user_key:
            gemma_attempts.append(("nvidia", lambda: _iter_openai_compatible("nvidia", "google/gemma-3-12b-it", nvidia_user_key, extra_models=nvidia_gemma_models, only_target_models=True)))
        if has_google_user_key or has_google_env_key:
            gemma_attempts.append(("google", lambda: _iter_google_native(google_gemma_models, user_key=google_user_key)))
        if (has_hf_env_key and not has_hf_user_key):
            gemma_attempts.append(("hf", lambda: _iter_openai_compatible("huggingface", "google/gemma-4-31B-it", None, extra_models=hf_gemma_models, only_target_models=True)))
        if (has_nvidia_env_key and not has_nvidia_user_key):
            gemma_attempts.append(("nvidia", lambda: _iter_openai_compatible("nvidia", "google/gemma-3-12b-it", None, extra_models=nvidia_gemma_models, only_target_models=True)))
        gemma_attempts.append(
            ("openrouter", lambda: _iter_openai_compatible(
                "openrouter",
                or_primary,
                openrouter_user_key,
                extra_models=or_backups,
                only_target_models=True,
            ))
        )

        # Also probe local Ollama for any pulled Gemma model if Ollama is running
        try:
            probe_url = ollama_base_url.replace("://localhost", "://127.0.0.1")
            tags_res = requests.get(f"{probe_url}/api/tags", timeout=0.4)
            if tags_res.status_code == 200:
                installed = [m.get("name", "") for m in tags_res.json().get("models", [])]
                local_gemma = next((m for m in installed if "gemma" in m.lower()), None)
                if local_gemma:
                    gemma_attempts.append(("ollama", lambda lg=local_gemma: _iter_ollama(target_model_override=lg)))
        except Exception:
            pass

        if has_google_user_key or has_google_env_key:
            gemma_attempts.append(("google_backup", lambda: _iter_google_native(google_edge_backups, user_key=google_user_key)))

        gemma_errors: List[str] = []
        google_location_blocked = False
        for backend_tag, attempt_fn in gemma_attempts:
            if backend_tag == "google_backup" and google_location_blocked:
                continue
            emitted_in_attempt = False
            try:
                for ev in attempt_fn():
                    if ev[0] == "delta":
                        emitted_in_attempt = True
                        yield ev
                    elif ev[0] == "done":
                        yield ev
                        return
            except Exception as exc:
                if emitted_in_attempt:
                    raise
                msg = str(exc)
                if "user location is not supported" in msg.lower():
                    google_location_blocked = True
                gemma_errors.append(msg)
                print(f"[GEMMA ROUTER] Attempt ({backend_tag}) failed ({msg}). Trying next Gemma backend...")
                continue

        # Strictly avoid silently switching to Groq 120B when user explicitly selected Gemma 4
        err_summary = _format_gemma_error_summary(gemma_errors)
        gemma_notice = (
            "⚠️ **Google Gemma 4 (Edge Core) Upstream Temporarily Unavailable**\n\n"
            f"EngiBot did **not** fall back to another model because you explicitly selected **Google Gemma 4 (Edge Core)**.\n\n"
            f"**Reason:** {err_summary}\n\n"
            "**What you can do right now:**\n"
            "- Click **Retry Gemma 4** below to try the Gemma Edge backends again.\n"
            "- Or switch to **Auto (Smart Route)** or **Groq 120B Flagship** below for an immediate response."
        )
        yield ("delta", gemma_notice)
        yield ("done", gemma_notice, "Notice (Google Gemma 4 Edge Core)", dict(last_meta))
        return
    elif has_media:
        # Multimodal route: ensure visual images, videos, and scanned PDFs reach VL-capable models
        or_vl_models = [
            "nvidia/nemotron-3.5-super-vl:free",
            "google/gemma-4-31b-it:free",
            "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
            "google/gemma-4-26b-a4b-it:free",
            "openrouter/free",
        ]
        prefer_openrouter_first = pref in ("openrouter", "nemotron", "nemotron-vl", "nemotron-ultra", "nemotron-omni", "omni", "ultra", "cohere-code", "code", "muse", "muse-ember")
        if has_image_frames and not prefer_openrouter_first and os.getenv("GROQ_API_KEY", "").strip():
            attempts.append(lambda: _iter_openai_compatible("groq", "qwen/qwen3.8-27b", custom_api_key, only_target_models=True))
        if has_native_video_or_pdf and (os.getenv("GEMINI_API_KEY", "").strip() or os.getenv("GOOGLE_API_KEY", "").strip()):
            attempts.append(lambda: _iter_google_native(["gemini-3.8-flash", "gemma-4-31b-it", "gemini-4-hydrogen"]))
        attempts.append(lambda: _iter_openai_compatible("openrouter", or_vl_models[0], custom_api_key, extra_models=or_vl_models[1:], only_target_models=True))
        if has_image_frames and prefer_openrouter_first and os.getenv("GROQ_API_KEY", "").strip():
            attempts.append(lambda: _iter_openai_compatible("groq", "qwen/qwen3.8-27b", custom_api_key, only_target_models=True))
        if not has_native_video_or_pdf and (os.getenv("GEMINI_API_KEY", "").strip() or os.getenv("GOOGLE_API_KEY", "").strip()):
            attempts.append(lambda: _iter_google_native(["gemma-4-31b-it", "gemini-3.8-flash"]))
    elif pref in ("groq", "groq-120b"):
        attempts = [
            lambda: _iter_openai_compatible("groq", "openai/gpt-oss-120b", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-ultra-550b-a55b:free", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3.5-super-vl:free", custom_api_key),
        ]
    elif pref in ("qwen", "qwen-27b", "qwen-3.8", "reasoning"):
        attempts = [
            lambda: _iter_openai_compatible("groq", "qwen/qwen3.8-27b", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-ultra-550b-a55b:free", custom_api_key),
        ]
    elif pref in ("nemotron-omni", "nemotron-30b", "omni"):
        attempts = [
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", custom_api_key),
            lambda: _iter_openai_compatible("groq", "qwen/qwen3.8-27b", custom_api_key),
        ]
    elif pref in ("nemotron-ultra", "nemotron-550b", "ultra"):
        attempts = [
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-ultra-550b-a55b:free", custom_api_key),
            lambda: _iter_openai_compatible("groq", "openai/gpt-oss-120b", custom_api_key),
        ]
    elif pref in ("cohere-code", "code", "muse", "muse-ember", "glm-code"):
        attempts = [
            lambda: _iter_openai_compatible("openrouter", "z-ai/glm-5.3:free", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-ultra-550b-a55b:free", custom_api_key),
            lambda: _iter_openai_compatible("groq", "qwen/qwen3.8-27b", custom_api_key),
            lambda: _iter_openai_compatible("groq", "openai/gpt-oss-120b", custom_api_key),
        ]
    elif pref in ("openrouter", "nemotron", "cloud", "nemotron-vl"):
        attempts = [
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3.5-super-vl:free", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-ultra-550b-a55b:free", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3.5-lightning:free", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "openrouter/free", custom_api_key),
            lambda: _iter_openai_compatible("groq", "openai/gpt-oss-120b", custom_api_key),
        ]
    elif pref in ("deepseek", "deepseek-r1", "deepseek-v4", "deepseek-reasoner"):
        if custom_api_key:
            attempts.append(lambda: _iter_openai_compatible("openrouter", "deepseek/deepseek-v4.1-flash", custom_api_key, strict=True))
        attempts.extend([
            lambda: _iter_openai_compatible("groq", "qwen/qwen3.8-27b"),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"),
        ])
    elif pref in ("llama", "llama-3.3", "llama-4", "llama-70b"):
        if custom_api_key:
            attempts.append(lambda: _iter_openai_compatible("openrouter", "meta-llama/llama-4-maverick", custom_api_key, strict=True))
        attempts.extend([
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-ultra-550b-a55b:free"),
            lambda: _iter_openai_compatible("openrouter", "z-ai/glm-5.3:free"),
            lambda: _iter_openai_compatible("groq", "openai/gpt-oss-120b"),
        ])
    elif pref in ("ollama", "local", "engibot-model"):
        attempts = [
            _iter_ollama,
            lambda: _iter_openai_compatible("groq", "openai/gpt-oss-120b"),
        ]
    else:
        # Auto smart cascade
        if ai_provider in ("ollama", "local"):
            attempts.append(_iter_ollama)
        if os.getenv("GROQ_API_KEY", "").strip():
            attempts.append(lambda: _iter_openai_compatible("groq", "openai/gpt-oss-120b", custom_api_key))
        attempts.extend([
            lambda: _iter_openai_compatible("groq", "qwen/qwen3.8-27b", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-ultra-550b-a55b:free", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3.5-super-vl:free", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "z-ai/glm-5.3:free", custom_api_key),
        ])
        if ai_provider in ("claude", "anthropic") or os.getenv("ANTHROPIC_API_KEY", "").strip():
            attempts.append(_iter_claude)
        if ai_provider not in ("ollama", "local"):
            attempts.append(_iter_ollama)
        attempts.extend([
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3.5-lightning:free", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "openrouter/free", custom_api_key),
            _iter_bedrock,
        ])

    for attempt_fn in attempts:
        emitted_in_attempt = False
        try:
            for ev in attempt_fn():
                if ev[0] == "delta":
                    emitted_in_attempt = True
                    yield ev
                elif ev[0] == "done":
                    final_out = clean_voice_response(ev[1]) if is_voice_turn else ev[1]
                    yield ("done", final_out, ev[2], ev[3])
                    return
        except Exception as exc:
            if emitted_in_attempt:
                raise
            print(f"[AI ROUTER] Attempt failed ({exc}). Trying next fallback...")
            continue

    raise Exception("No AI provider responded successfully. Please check your Groq or OpenRouter configuration in backend/.env")


def generate_ai_response(
    system_instruction: str,
    history_messages: list,
    new_user_message: str,
    preferred_provider: Optional[str] = "auto",
    custom_model_id: Optional[str] = None,
    custom_api_key: Optional[str] = None,
    custom_provider: Optional[str] = None,
    return_model: bool = False,
    return_metrics: bool = False,
    runtime_config: Optional[Dict[str, Any]] = None,
    media_attachments: Optional[List[Dict[str, Any]]] = None,
):
    out_text = ""
    out_label = "auto"
    out_meta: Dict[str, Any] = {}
    for ev in iter_ai_response(
        system_instruction=system_instruction,
        history_messages=history_messages,
        new_user_message=new_user_message,
        preferred_provider=preferred_provider,
        custom_model_id=custom_model_id,
        custom_api_key=custom_api_key,
        custom_provider=custom_provider,
        stream=False,
        runtime_config=runtime_config,
        media_attachments=media_attachments,
    ):
        if ev[0] == "done":
            out_text, out_label, out_meta = ev[1], ev[2], ev[3]

    if return_metrics:
        return out_text, out_label, out_meta
    if return_model:
        return out_text, out_label
    return out_text
