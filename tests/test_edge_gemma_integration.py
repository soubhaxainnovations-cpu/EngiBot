import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

os.environ.setdefault("DISABLE_SQLALCHEMY_CEXT", "1")
os.environ.setdefault("DATABASE_URL", "postgresql://testuser:testpass@127.0.0.1:5432/engibot_test")

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
TRAINING_DIR = BACKEND_DIR / "training"
for p in (str(BACKEND_DIR), str(TRAINING_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

import ai_router
import train_engibot


def _mock_json_response(content_text: str):
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "choices": [{"message": {"content": content_text}}],
        "usage": {"prompt_tokens": 12, "completion_tokens": 8},
    }
    return resp


def _mock_google_native_response(content_text: str):
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "candidates": [{"content": {"parts": [{"text": content_text}]}}],
        "usageMetadata": {"promptTokenCount": 14, "candidatesTokenCount": 9},
    }
    return resp


def _mock_error_response(status_code: int, body_text: str):
    resp = MagicMock()
    resp.status_code = status_code
    resp.text = body_text
    return resp


class TestGemmaEdgeGalleryIntegration(unittest.TestCase):
    def test_provider_labels(self):
        self.assertEqual(ai_router._format_provider_label("gemini", "gemma-3-27b-it"), "Google Gemma Edge (gemma-3-27b-it)")
        self.assertEqual(ai_router._format_provider_label("gemini", "gemma-4-E2B-it"), "Google Gemma 4 Edge (gemma-4-E2B-it)")
        self.assertEqual(ai_router._format_provider_label("gemini", "gemini-flash-lite-latest"), "Google Gemini Edge (gemini-flash-lite-latest)")
        self.assertTrue(ai_router._is_google_api_key("AIzaTest123"))
        self.assertTrue(ai_router._is_google_api_key("AQ.Ab8RN6Example"))
        self.assertFalse(ai_router._is_google_api_key("sk-or-v1-abc"))
        self.assertEqual(ai_router._format_provider_label("openrouter", "google/gemma-4-31b-it:free"), "Gemma 4 31B (Edge Core)")
        self.assertEqual(ai_router._format_provider_label("openrouter", "google/gemma-4-26b-a4b-it:free"), "Gemma 4 26B (Edge Core)")
        self.assertEqual(ai_router._format_provider_label("openrouter", "google/gemma-3-27b-it:free"), "Gemma 3 27B (Edge Core)")

    def test_gemma_routes_via_google_ai_studio_when_gemini_key_present(self):
        calls = []

        def fake_post(url, headers=None, json=None, timeout=None, stream=False):
            calls.append((url, headers, json))
            return _mock_google_native_response("Direct Gemma 4 answer")

        env_patch = {
            "GEMINI_API_KEY": "AIzaServerGeminiKey",
            "GOOGLE_API_KEY": "",
            "OPENROUTER_API_KEY": "sk-or-fallback",
            "GEMMA_MODEL": "",
        }
        with patch.dict(os.environ, env_patch, clear=False):
            with patch.object(ai_router.requests, "post", side_effect=fake_post):
                events = list(
                    ai_router.iter_ai_response(
                        "System prompt",
                        [],
                        "Explain Bernoulli equation",
                        preferred_provider="gemma",
                        stream=False,
                    )
                )

        self.assertEqual(len(calls), 1)
        url, headers, payload = calls[0]
        self.assertEqual(url, "https://generativelanguage.googleapis.com/v1beta/models/gemma-4-31b-it:generateContent")
        self.assertEqual(headers["x-goog-api-key"], "AIzaServerGeminiKey")
        self.assertNotIn("systemInstruction", payload)
        self.assertIn("[System Instructions]\nSystem prompt", payload["contents"][0]["parts"][0]["text"])
        self.assertEqual(events[-1][0], "done")
        self.assertEqual(events[-1][1], "Direct Gemma 4 answer")
        self.assertEqual(events[-1][2], "Google Gemma 4 Edge (gemma-4-31b-it)")

    def test_gemma_routes_via_openrouter_when_only_openrouter_key_present(self):
        calls = []

        def fake_post(url, headers=None, json=None, timeout=None, stream=False):
            calls.append((url, headers, json))
            return _mock_json_response("OpenRouter Gemma 4 answer")

        env_patch = {
            "GEMINI_API_KEY": "",
            "GOOGLE_API_KEY": "",
            "OPENROUTER_API_KEY": "sk-or-test-key",
            "GEMMA_MODEL": "",
        }
        with patch.dict(os.environ, env_patch, clear=False):
            with patch.object(ai_router.requests, "post", side_effect=fake_post):
                events = list(
                    ai_router.iter_ai_response(
                        "System prompt",
                        [],
                        "Derive Euler buckling load",
                        preferred_provider="gemma",
                        stream=False,
                    )
                )

        self.assertEqual(len(calls), 1)
        url, headers, payload = calls[0]
        self.assertEqual(url, "https://openrouter.ai/api/v1/chat/completions")
        self.assertEqual(headers["Authorization"], "Bearer sk-or-test-key")
        self.assertEqual(payload["model"], "google/gemma-4-31b-it:free")
        self.assertEqual(events[-1][2], "Gemma 4 31B (Edge Core)")

    def test_gemma_openrouter_429_tries_backup_gemma_instead_of_breaking(self):
        calls = []

        def fake_post(url, headers=None, json=None, timeout=None, stream=False):
            calls.append(json["model"])
            if json["model"] == "google/gemma-4-31b-it:free":
                return _mock_error_response(429, '{"error":{"message":"Provider returned error","code":429}}')
            return _mock_json_response("Gemma 4 26B backup worked")

        env_patch = {
            "GEMINI_API_KEY": "",
            "GOOGLE_API_KEY": "",
            "OPENROUTER_API_KEY": "sk-or-test-key",
            "GEMMA_MODEL": "",
        }
        with patch.dict(os.environ, env_patch, clear=False):
            with patch.object(ai_router.requests, "post", side_effect=fake_post):
                events = list(
                    ai_router.iter_ai_response(
                        "System prompt",
                        [],
                        "Kirchhoff voltage law",
                        preferred_provider="gemma",
                        stream=False,
                    )
                )

        self.assertEqual(calls, ["google/gemma-4-31b-it:free", "google/gemma-4-26b-a4b-it:free"])
        self.assertEqual(events[-1][1], "Gemma 4 26B backup worked")
        self.assertEqual(events[-1][2], "Gemma 4 26B (Edge Core)")

    def test_gemma_does_not_silently_switch_to_groq_when_upstream_429(self):
        calls = []

        def fake_post(url, headers=None, json=None, timeout=None, stream=False):
            calls.append((url, json["model"]))
            return _mock_error_response(429, '{"error":{"message":"rate-limited upstream","code":429}}')

        env_patch = {
            "GEMINI_API_KEY": "",
            "GOOGLE_API_KEY": "",
            "HF_TOKEN": "",
            "HUGGINGFACE_API_KEY": "",
            "NVIDIA_API_KEY": "",
            "OPENROUTER_API_KEY": "sk-or-test-key",
            "GROQ_API_KEY": "gsk_should_not_silently_run",
            "GEMMA_MODEL": "",
        }
        with patch.dict(os.environ, env_patch, clear=False):
            with patch.object(ai_router.requests, "get", side_effect=Exception("Ollama offline")):
                with patch.object(ai_router.requests, "post", side_effect=fake_post):
                    events = list(
                        ai_router.iter_ai_response(
                            "System prompt",
                            [],
                            "Stress strain curve",
                            preferred_provider="gemma",
                            stream=False,
                        )
                    )

        self.assertTrue(all("openrouter.ai" in u for u, _ in calls))
        self.assertEqual(events[-1][2], "Notice (Google Gemma 4 Edge Core)")
        self.assertIn("did **not** fall back to another model", events[-1][1])

    def test_gemma_routes_via_custom_google_key(self):
        calls = []

        def fake_post(url, headers=None, json=None, timeout=None, stream=False):
            calls.append((url, headers, json))
            return _mock_google_native_response("User Google key Gemma answer")

        for user_key in ("AIzaCustomKey999", "AQ.Ab8RN6CustomExample"):
            calls.clear()
            with patch.dict(os.environ, {"GEMINI_API_KEY": "", "GOOGLE_API_KEY": ""}, clear=False):
                with patch.object(ai_router.requests, "post", side_effect=fake_post):
                    events = list(
                        ai_router.iter_ai_response(
                            "System prompt",
                            [],
                            "Ohm's law check",
                            preferred_provider="gemma",
                            custom_api_key=user_key,
                            stream=False,
                        )
                    )

            self.assertEqual(len(calls), 1)
            self.assertEqual(calls[0][0], "https://generativelanguage.googleapis.com/v1beta/models/gemma-4-31b-it:generateContent")
            self.assertEqual(calls[0][1]["x-goog-api-key"], user_key)
            self.assertEqual(events[-1][0], "done")

    def test_gemma_google_key_falls_back_to_gemini_flash_lite_on_503(self):
        calls = []

        def fake_post(url, headers=None, json=None, timeout=None, stream=False):
            calls.append(url)
            if "gemini-flash-lite-latest" in url:
                return _mock_google_native_response("Gemini Flash-Lite Edge answer")
            return _mock_error_response(503, '{"error":{"code":503,"message":"high demand"}}')

        env_patch = {
            "GEMINI_API_KEY": "AQ.Ab8RN6EnvKey",
            "GOOGLE_API_KEY": "",
            "GEMINI_API_BASE_URL": "",
            "HF_TOKEN": "",
            "HUGGINGFACE_API_KEY": "",
            "NVIDIA_API_KEY": "",
            "OPENROUTER_API_KEY": "sk-or-test-key",
            "GEMMA_MODEL": "",
        }
        with patch.dict(os.environ, env_patch, clear=False):
            with patch.object(ai_router.requests, "get", side_effect=Exception("Ollama offline")):
                with patch.object(ai_router.requests, "post", side_effect=fake_post):
                    events = list(
                        ai_router.iter_ai_response(
                            "System prompt",
                            [],
                            "State Kirchhoff current law",
                            preferred_provider="gemma",
                            stream=False,
                        )
                    )

        self.assertEqual(events[-1][1], "Gemini Flash-Lite Edge answer")
        self.assertEqual(events[-1][2], "Google Gemini Edge (gemini-flash-lite-latest)")
        self.assertFalse(any("groq.com" in u for u in calls))

    def test_google_location_block_fast_fails_over_to_huggingface_gemma(self):
        calls = []

        def fake_post(url, headers=None, json=None, timeout=None, stream=False):
            calls.append((url, headers, json))
            if "generativelanguage.googleapis.com" in url:
                return _mock_error_response(400, '{"error":{"code":400,"message":"User location is not supported for the API use.","status":"FAILED_PRECONDITION"}}')
            if "router.huggingface.co" in url:
                return _mock_json_response("Hugging Face Gemma 4 answer")
            return _mock_error_response(429, '{"error":{"message":"rate-limited upstream"}}')

        env_patch = {
            "GEMINI_API_KEY": "AQ.Ab8RN6EnvKey",
            "GOOGLE_API_KEY": "",
            "GEMINI_API_BASE_URL": "",
            "HF_TOKEN": "hf_TestToken123",
            "NVIDIA_API_KEY": "",
            "OPENROUTER_API_KEY": "sk-or-test-key",
            "GEMMA_MODEL": "",
        }
        with patch.dict(os.environ, env_patch, clear=False):
            with patch.object(ai_router.requests, "get", side_effect=Exception("Ollama offline")):
                with patch.object(ai_router.requests, "post", side_effect=fake_post):
                    events = list(
                        ai_router.iter_ai_response(
                            "System prompt",
                            [],
                            "Explain Fourier transform",
                            preferred_provider="gemma",
                            stream=False,
                        )
                    )

        google_calls = [u for u, _, _ in calls if "generativelanguage.googleapis.com" in u]
        hf_calls = [(u, h, j) for u, h, j in calls if "router.huggingface.co" in u]
        self.assertEqual(len(google_calls), 1)
        self.assertEqual(len(hf_calls), 1)
        self.assertEqual(hf_calls[0][1]["Authorization"], "Bearer hf_TestToken123")
        self.assertEqual(hf_calls[0][2]["model"], "google/gemma-4-31B-it")
        self.assertEqual(events[-1][1], "Hugging Face Gemma 4 answer")
        self.assertEqual(events[-1][2], "Gemma 4 31B (Hugging Face)")

    def test_custom_hf_and_nvidia_keys_and_region_notice(self):
        calls = []

        def fake_post(url, headers=None, json=None, timeout=None, stream=False):
            calls.append((url, headers, json))
            if "router.huggingface.co" in url:
                return _mock_json_response("HF user key Gemma answer")
            if "integrate.api.nvidia.com" in url:
                return _mock_json_response("NVIDIA user key Gemma answer")
            if "proxy.example.dev" in url:
                return _mock_google_native_response("Proxy Google Gemma answer")
            return _mock_error_response(400, '{"error":{"code":400,"message":"User location is not supported for the API use."}}')

        with patch.dict(os.environ, {"GEMINI_API_KEY": "", "HF_TOKEN": "", "NVIDIA_API_KEY": "", "OPENROUTER_API_KEY": ""}, clear=False):
            with patch.object(ai_router.requests, "get", side_effect=Exception("Ollama offline")):
                with patch.object(ai_router.requests, "post", side_effect=fake_post):
                    ev_hf = list(ai_router.iter_ai_response("Sys", [], "Hi", preferred_provider="gemma", custom_api_key="hf_UserKey", stream=False))
                    ev_nv = list(ai_router.iter_ai_response("Sys", [], "Hi", preferred_provider="gemma", custom_api_key="nvapi-UserKey", stream=False))

        self.assertEqual(ev_hf[-1][1], "HF user key Gemma answer")
        self.assertEqual(ev_nv[-1][2], "Google Gemma (NVIDIA NIM: google/gemma-3-12b-it)")

        with patch.dict(os.environ, {"GEMINI_API_KEY": "AQ.Key", "GEMINI_API_BASE_URL": "https://proxy.example.dev"}, clear=False):
            with patch.object(ai_router.requests, "post", side_effect=fake_post):
                ev_proxy = list(ai_router.iter_ai_response("Sys", [], "Hi", preferred_provider="gemma", stream=False))
        self.assertEqual(ev_proxy[-1][1], "Proxy Google Gemma answer")
        self.assertTrue(any("https://proxy.example.dev/v1beta/models/" in u for u, _, _ in calls))

        def all_fail_post(url, headers=None, json=None, timeout=None, stream=False):
            if "generativelanguage.googleapis.com" in url:
                return _mock_error_response(400, '{"error":{"code":400,"message":"User location is not supported for the API use.","status":"FAILED_PRECONDITION"}}')
            return _mock_error_response(429, '{"error":{"message":"rate-limited upstream"}}')

        with patch.dict(os.environ, {"GEMINI_API_KEY": "AQ.Key", "GEMINI_API_BASE_URL": "", "HF_TOKEN": "", "NVIDIA_API_KEY": "", "OPENROUTER_API_KEY": "sk-or-test"}, clear=False):
            with patch.object(ai_router.requests, "get", side_effect=Exception("Ollama offline")):
                with patch.object(ai_router.requests, "post", side_effect=all_fail_post):
                    ev_notice = list(ai_router.iter_ai_response("Sys", [], "Hi", preferred_provider="gemma", stream=False))
        self.assertEqual(ev_notice[-1][2], "Notice (Google Gemma 4 Edge Core)")
        self.assertIn("User location is not supported", ev_notice[-1][1])
        self.assertNotIn("Personal API Key", ev_notice[-1][1])
        self.assertNotIn("HF_TOKEN", ev_notice[-1][1])
        self.assertNotIn('"metadata":{"raw"', ev_notice[-1][1])

        summary = ai_router._format_gemma_error_summary([
            "Google AI Studio blocked this server's region (HTTP 400: User location is not supported).",
            'Openrouter attempts failed: OPENROUTER google/gemma-4-26b-a4b-it:free HTTP 429: {"error":{"metadata":{"raw":"rate-limited"}}}',
        ])
        self.assertIn("HTTP 400: User location is not supported", summary)
        self.assertIn("HTTP 429", summary)
        self.assertNotIn('"metadata"', summary)

    def test_model_status_and_admin_config_include_gemma(self):
        with patch.dict(os.environ, {"OPENROUTER_API_KEY": "sk-or-dummy", "GEMINI_API_KEY": "", "GOOGLE_API_KEY": ""}, clear=False):
            status = ai_router.build_gemma_status()
        self.assertTrue(status["configured"])
        self.assertFalse(status["direct_google_key"])
        self.assertEqual(status["edge_formats"], [".litertlm", ".gguf"])

        model_ids = [m["id"] for m in ai_router.ADMIN_CONFIG_MODELS]
        self.assertIn("gemma", model_ids)

    def test_web_and_mobile_configs_include_gemma(self):
        web_app = (ROOT_DIR / "src" / "App.jsx").read_text(encoding="utf-8")
        mobile_cfg = (ROOT_DIR / "mobile" / "src" / "constants" / "config.js").read_text(encoding="utf-8")
        mobile_app = (ROOT_DIR / "mobile" / "App.js").read_text(encoding="utf-8")
        mobile_pickers = (ROOT_DIR / "mobile" / "src" / "components" / "PickerModals.js").read_text(encoding="utf-8")
        self.assertIn("id: 'gemma'", web_app)
        self.assertIn("badgeClass: 'badge-gemma'", web_app)
        self.assertNotIn("Personal API Key", web_app)
        self.assertNotIn("engibot_gemma_api_key", web_app)
        self.assertIn("id: 'gemma'", mobile_cfg)
        self.assertNotIn("engibot_gemma_api_key", mobile_app)
        self.assertNotIn("onChangeGemmaApiKey", mobile_pickers)

    def test_training_edge_preset_and_litert_export_helpers(self):
        self.assertEqual(
            train_engibot.resolve_base_model(train_engibot.DEFAULT_BASE_MODEL, edge_preset=True),
            "google/gemma-4-E4B-it",
        )
        self.assertEqual(
            train_engibot.resolve_base_model("google/gemma-4-E2B-it", edge_preset=True),
            "google/gemma-4-E2B-it",
        )

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            merged_dir = tmp_path / "merged"
            litert_dir = tmp_path / "litert"
            cmd = train_engibot.build_litert_export_command(merged_dir, litert_dir)
            self.assertEqual(cmd[:2], ["litert-torch", "export_hf"])
            self.assertIn(f"--model={merged_dir}", cmd)
            self.assertIn(f"--output_dir={litert_dir}", cmd)
            self.assertIn("--quantization_recipe=dynamic_wi4_afp32", cmd)
            self.assertIn("--externalize_embedder", cmd)

            with patch.object(train_engibot.shutil, "which", return_value=None):
                self.assertIsNone(train_engibot.export_litert_edge_bundle(merged_dir, litert_dir))

            bundle_file = litert_dir / "engibot-edge.litertlm"
            def fake_run(run_cmd, check=False):
                bundle_file.write_bytes(b"litert-dummy")
                return MagicMock(returncode=0)

            with patch.object(train_engibot.shutil, "which", return_value="/usr/local/bin/litert-torch"):
                with patch.object(train_engibot.subprocess, "run", side_effect=fake_run) as mock_run:
                    out = train_engibot.export_litert_edge_bundle(merged_dir, litert_dir)
            self.assertEqual(out, bundle_file)
            mock_run.assert_called_once()

    def test_updated_2026_models_and_openrouter_fallbacks(self):
        calls = []

        def fake_post(url, headers=None, json=None, timeout=None, stream=False):
            calls.append((url, json["model"]))
            if json["model"] in ("cohere/north-mini-code:free", "meta/muse-ember-1.1:free"):
                return _mock_error_response(404, "Deprecated model")
            return _mock_json_response("GLM Code answer")

        with patch.dict(os.environ, {"OPENROUTER_API_KEY": "sk-or-test-key", "GROQ_API_KEY": ""}, clear=False):
            with patch.object(ai_router.requests, "post", side_effect=fake_post):
                ev = list(
                    ai_router.iter_ai_response(
                        "System",
                        [],
                        "Write binary search in Python",
                        preferred_provider="cohere-code",
                        stream=False,
                    )
                )
        self.assertEqual(calls[0][1], "z-ai/glm-5.3:free")
        self.assertEqual(ev[-1][2], "GLM 5.3 Code & Reasoning")
        self.assertNotIn("meta/muse-ember-1.1:free", [m for _, m in calls])
        self.assertNotIn("cohere/north-mini-code:free", [m for _, m in calls])

        # Verify reasoning-token exhaustion (empty content) fails over cleanly instead of returning blank text
        def fake_empty_first(url, headers=None, json=None, timeout=None, stream=False):
            if json["model"] == "nvidia/nemotron-3.5-super-vl:free":
                return _mock_json_response("")
            return _mock_json_response("Recovered 45 kNm answer")

        with patch.dict(os.environ, {"OPENROUTER_API_KEY": "sk-or-test-key", "GROQ_API_KEY": ""}, clear=False):
            with patch.object(ai_router.requests, "post", side_effect=fake_empty_first):
                ev2 = list(
                    ai_router.iter_ai_response(
                        "System",
                        [],
                        "Calculate bending moment",
                        preferred_provider="openrouter",
                        stream=False,
                    )
                )
        self.assertEqual(ev2[-1][1], "Recovered 45 kNm answer")


if __name__ == "__main__":
    unittest.main()
