import json
import sys
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import prompts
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
        self.assertGreaterEqual(len(samples), 8)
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


if __name__ == "__main__":
    unittest.main()
