import json
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import ai_router
import prompts
import web_grounding
from training.build_dataset import get_curated_seed_samples, validate_sample


class TestPromptsAndTrainingPipeline(unittest.TestCase):
    def test_build_system_prompt_includes_protocols_and_modes(self):
        learn_prompt = prompts.build_system_prompt(
            discipline="cse",
            mode="learn",
            role="student",
            university="BPUT",
            semester=5,
            language="en",
        )
        self.assertIn("CHATGPT-GRADE CLARITY", learn_prompt)
        self.assertIn("ACTIVE MODE: LEARN MODE", learn_prompt)
        self.assertIn("BPUT", learn_prompt)
        self.assertIn("[TEMPORAL CONTEXT]", learn_prompt)
        self.assertIn(web_grounding.get_current_date_str(), learn_prompt)
        self.assertIn("TEMPORAL & UP-TO-DATE DATA ACCURACY", learn_prompt)

        work_prompt = prompts.build_system_prompt(
            discipline="civil",
            mode="work",
            role="professional",
            custom_branch_prompt="Emphasize IS 456:2000 Cl. 38 limits.",
            enforce_boundary=False,
        )
        self.assertIn("ACTIVE MODE: WORK MODE", work_prompt)
        self.assertIn("IS 456:2000 Cl. 38 limits", work_prompt)
        self.assertNotIn("[BRANCH BOUNDARY DIRECTIVE]", work_prompt)

    def test_clean_chatbot_response_preserves_code_and_normalizes_math(self):
        raw = (
            "<think>Internal scratchpad reasoning that should never leak.</think>\n"
            "### Solution\n\n"
            "Use the formula \\[V = I \\cdot R\\] and inline \\(P = I^2 R\\).\n\n"
            "```cpp\n"
            "int main() {\n"
            "    int x = 2 * 3; // inline comment\n"
            "    x--;\n"
            "    return 0; // \\(not math inside code\\)\n"
            "}\n"
            "```\n"
        )
        cleaned = prompts.clean_chatbot_response(raw)
        self.assertNotIn("<think>", cleaned)
        self.assertNotIn("Internal scratchpad", cleaned)
        self.assertIn("$$\nV = I \\cdot R\n$$", cleaned)
        self.assertIn("$P = I^2 R$", cleaned)
        # Code syntax must remain 100% intact
        self.assertIn("int main() {", cleaned)
        self.assertIn("int x = 2 * 3; // inline comment", cleaned)
        self.assertIn("x--;", cleaned)
        self.assertIn("return 0; // \\(not math inside code\\)", cleaned)

    def test_repair_mojibake_and_utf8_stream_decoding(self):
        broken = (
            "That\u00e2\u0080\u0099s a funny way! \u00f0\u009f\u0098\u0084 "
            "If you\u00e2\u0080\u0099d like more help\u00e2\u0080\u0094let me know \u0085!"
        )
        healed = prompts.clean_chatbot_response(broken)
        self.assertEqual(healed, "That\u2019s a funny way! \U0001f604 If you\u2019d like more help\u2014let me know !")
        # Legitimate non-ASCII prose and math must remain untouched
        self.assertEqual(prompts.repair_mojibake_text("caf\u00e9 \u00eatre na\u00efve 100\u00b0 \u00b1 2 \u03b8"), "caf\u00e9 \u00eatre na\u00efve 100\u00b0 \u00b1 2 \u03b8")

        mock_resp = MagicMock()
        mock_resp.encoding = "ISO-8859-1"
        mock_resp.iter_lines.return_value = [
            'data: {"choices":[{"delta":{"content":"It\u2019s working \U0001f680"}}]}'.encode("utf-8"),
            b"data: [DONE]",
        ]
        decoded_lines = list(ai_router._iter_utf8_lines(mock_resp))
        self.assertEqual(mock_resp.encoding, "utf-8")
        self.assertIn("It\u2019s working \U0001f680", decoded_lines[0])

    def test_owner_identity_returns_soubhaxa_innovations_and_avoids_false_positives(self):
        prompt = prompts.build_system_prompt(discipline="cse", mode="learn")
        self.assertIn("Soubhaxa Innovations", prompt)

        for q in (
            "who is your owner",
            "Who owns you?",
            "who build you",
            "Who built you?",
            "who created this chatbot",
            "who developed EngiBot",
            "which company owns this website",
        ):
            self.assertTrue(prompts.detect_owner_identity_query(q), f"Expected True for: {q}")
            self.assertIsNone(prompts.detect_branch_mismatch(q, "cse"))

        for non_owner_q in (
            "How do you build a REST API in Python?",
            "Who is the product owner in agile methodology?",
            "Design an M25 RCC slab under IS 456",
            "who built you and explain Ohm's law for a 12V 6 ohm circuit step by step please",
        ):
            self.assertFalse(prompts.detect_owner_identity_query(non_owner_q), f"Expected False for: {non_owner_q}")

        reply = prompts.format_owner_identity_response()
        self.assertIn("Soubhaxa Innovations", reply)
        self.assertNotIn("@", reply)
        self.assertNotIn("gmail.com", reply.lower())
        self.assertIn("Do not display or invent contact information", prompt)

    def test_temporal_and_live_web_grounding(self):
        for fresh_q in (
            "What is the latest Python release version?",
            "Compare Gemini 4 and Qwen 3.8 models in 2026",
            "What are recent GATE 2027 civil syllabus updates?",
        ):
            self.assertTrue(web_grounding.needs_live_web_grounding(fresh_q), f"Expected True for: {fresh_q}")

        for static_q in (
            "hi",
            "Derive Bernoulli equation for steady incompressible flow",
            "Calculate bending moment for a 20 kN cantilever beam of span 4m",
        ):
            self.assertFalse(web_grounding.needs_live_web_grounding(static_q), f"Expected False for: {static_q}")

        sample_html = (
            '<div class="result"><h2 class="result__title">'
            '<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.python.org%2Fdownloads%2F">Python 3.15.3</a>'
            '</h2><a class="result__snippet"><b>Python</b> 3.15.3 released Dec 8, 2026.</a></div>'
        )
        parsed = web_grounding._parse_duckduckgo_html(sample_html, max_results=2)
        self.assertEqual(len(parsed), 1)
        self.assertEqual(parsed[0]["title"], "Python 3.15.3")
        self.assertEqual(parsed[0]["url"], "https://www.python.org/downloads/")
        self.assertIn("Python 3.15.3 released Dec 8, 2026.", parsed[0]["snippet"])

        block = web_grounding.build_live_grounding_block("latest python", results=parsed)
        self.assertIn("LIVE WEB & UPDATED DATA GROUNDING", block)
        self.assertIn("Python 3.15.3", block)
        self.assertIn("https://www.python.org/downloads/", block)

    def test_branch_mismatch_allows_interdisciplinary_and_blocks_unrelated(self):
        # Mechanical student asking about cantilever beam should be allowed
        self.assertIsNone(
            prompts.detect_branch_mismatch(
                "Calculate maximum bending moment on a 4m cantilever beam with 20 kN load.",
                "mech",
            )
        )
        # ECE student asking about Arduino / ESP32 embedded C should be allowed
        self.assertIsNone(
            prompts.detect_branch_mismatch(
                "Write an Arduino sketch for ESP32 using I2C sensor.",
                "ece",
            )
        )
        # CSE workspace asked about Civil RCC concrete mix under IS 456 should be flagged
        mismatch = prompts.detect_branch_mismatch(
            "Design an M25 concrete RCC slab under IS 456.",
            "cse",
        )
        self.assertIsNotNone(mismatch)
        self.assertEqual(mismatch["target_discipline"], "civil")
        notice = prompts.format_branch_mismatch_response(mismatch)
        self.assertIn("Branch Boundary Notice", notice)
        self.assertIn("sidebar", notice.lower())

    def test_curated_seed_dataset_validates_all_samples(self):
        samples = get_curated_seed_samples()
        self.assertGreaterEqual(len(samples), 14)
        disciplines = {s["metadata"]["discipline"] for s in samples}
        self.assertEqual(disciplines, {"cse", "civil", "eee", "ece", "mech", "general"})
        for idx, sample in enumerate(samples):
            ok, reason = validate_sample(sample)
            self.assertTrue(ok, f"Sample {idx} failed validation: {reason}")
            ans = sample["messages"][2]["content"]
            self.assertNotIn("\t", ans, f"Sample {idx} has control tab char from unescaped backslash")
            self.assertNotIn("\x0c", ans, f"Sample {idx} has formfeed char from unescaped \\f")
            self.assertNotIn("\x08", ans, f"Sample {idx} has backspace char from unescaped \\b")
            # Ensure JSON serializable
            dumped = json.dumps(sample)
            self.assertIn("messages", dumped)

        from training.build_dataset import stratified_train_eval_split
        train_split, eval_split = stratified_train_eval_split(samples, eval_ratio=0.25, seed=42)
        self.assertGreaterEqual(len(eval_split), 5)
        self.assertEqual(len(train_split) + len(eval_split), len(samples))
        eval_discs = {s["metadata"]["discipline"] for s in eval_split}
        self.assertEqual(eval_discs, {"cse", "civil", "eee", "ece", "mech", "general"})

    def test_voice_mode_prompt_and_impurity_sanitization(self):
        base_prompt = prompts.build_system_prompt(
            discipline="mech",
            mode="learn",
            role="student",
            university="BPUT",
            semester=5,
        )
        composite_with_voice = (
            f"{base_prompt}\n\n"
            "[AUTO-TRAINED VERIFIED EXAMPLES]\n### Old Markdown Example\n**Bold**\n\n"
            "[SESSION CONTEXT]\n"
            "[LIVE VOICE CONVERSATION MODE] Speak naturally without formatting symbols."
        )
        rewritten = prompts.apply_voice_mode_system_prompt(composite_with_voice)
        self.assertIn("VOICE CONVERSATION AND SPOKEN RESPONSE PROTOCOL", rewritten)
        self.assertIn("Soubhaxa Innovations", rewritten)
        self.assertIn("Mechanical Engineering", rewritten)
        self.assertNotIn("ACTIVE MODE: LEARN MODE", rewritten)
        self.assertNotIn("[AUTO-TRAINED VERIFIED EXAMPLES]", rewritten)
        for bad_tok in ("**", "####", "###", "||", "\\", "//"):
            self.assertNotIn(bad_tok, rewritten)

        voice_built = prompts.build_system_prompt(discipline="cse", voice_mode=True)
        self.assertIn("VOICE CONVERSATION AND SPOKEN RESPONSE PROTOCOL", voice_built)
        self.assertNotIn("ACTIVE MODE: LEARN MODE", voice_built)

        dirty = (
            "<think>Internal thoughts</think>\n"
            "**#### Summary** // key notes\n"
            "*****\n"
            "Step 1 // Step 2 || Step 3 \\\\ Next\n"
            "1. #### Stress: $\\sigma = \\frac{F}{A}$ + $\\theta$ + $x^2$\n"
            "- ### Use C# cleanly\n"
            "| Metric | Value |\n| :--- | :---: |\n| Safety | 2.0 |\n"
            "Docs: https://engibot.pages.dev // end"
        )
        cleaned = prompts.clean_voice_response(dirty)
        for bad in ("**", "*****", "####", "###", "// end", "Step 1 //", "\\\\", "\\", "||", "---", "$", "<think>"):
            self.assertNotIn(bad, cleaned, f"Found unexpected impurity {bad!r} in: {cleaned!r}")
        self.assertIn("Summary key notes", cleaned)
        self.assertIn("Step 1 Step 2 Step 3 Next", cleaned)
        self.assertIn("1. Stress: σ = F/A + θ + x²", cleaned)
        self.assertIn("• Use C# cleanly", cleaned)
        self.assertIn("Metric • Value", cleaned)
        self.assertIn("https://engibot.pages.dev", cleaned)

    def test_ai_router_rewrites_prompt_and_cleans_voice_done_output(self):
        captured_payload = {}

        class _FakeResp:
            status_code = 200
            encoding = "utf-8"

            def json(self):
                return {
                    "choices": [
                        {
                            "message": {
                                "content": "#### **Ohm Law** // Voltage equals I || R \\\\ Always check ohms."
                            }
                        }
                    ],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 12},
                }

        def _fake_post(url, headers=None, json=None, timeout=None, stream=False):
            captured_payload.update(json or {})
            return _FakeResp()

        full_sys = (
            prompts.build_system_prompt(discipline="eee", mode="learn")
            + "\n\n[SESSION CONTEXT]\n[LIVE VOICE CONVERSATION MODE] Speak naturally."
        )
        with patch.dict("os.environ", {"GROQ_API_KEY": "gsk_test_key"}, clear=False):
            with patch.object(ai_router.requests, "post", side_effect=_fake_post):
                events = list(
                    ai_router.iter_ai_response(
                        system_instruction=full_sys,
                        history_messages=[],
                        new_user_message="Explain Ohm law",
                        preferred_provider="groq",
                        stream=False,
                    )
                )

        sent_sys = captured_payload["messages"][0]["content"]
        self.assertIn("VOICE CONVERSATION AND SPOKEN RESPONSE PROTOCOL", sent_sys)
        self.assertNotIn("ACTIVE MODE: LEARN MODE", sent_sys)
        done_ev = [e for e in events if e[0] == "done"][0]
        self.assertNotIn("####", done_ev[1])
        self.assertNotIn("**", done_ev[1])
        self.assertNotIn("//", done_ev[1])
        self.assertNotIn("||", done_ev[1])
        self.assertNotIn("\\", done_ev[1])
        self.assertIn("Ohm Law Voltage equals I R Always check ohms.", done_ev[1])


if __name__ == "__main__":
    unittest.main()
