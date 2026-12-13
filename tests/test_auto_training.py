import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
TRAINING_DIR = BACKEND_DIR / "training"
for p in (str(BACKEND_DIR), str(TRAINING_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

import auto_trainer
import auto_train


class TestAutomatedTrainingPipeline(unittest.TestCase):
    def test_config_normalization_clamps_bounds(self):
        cfg = auto_trainer.normalize_auto_training_config({
            "auto_train_enabled": False,
            "max_few_shot_examples": 99,
            "min_answer_chars": 10,
        })
        self.assertFalse(cfg["auto_train_enabled"])
        self.assertEqual(cfg["max_few_shot_examples"], 4)
        self.assertEqual(cfg["min_answer_chars"], 80)
        self.assertTrue(cfg["inject_few_shot_examples"])

    def test_candidate_validation_accepts_good_qa_and_rejects_system_notices(self):
        good_ans = (
            "### Euler Buckling Formula\n\n"
            "The critical buckling load of a pin-ended column is:\n\n"
            "$$P_{cr} = \\frac{\\pi^2 E I}{L^2}$$\n\n"
            "- $E$: Young's modulus ($\\text{MPa}$)\n"
            "- $I$: Minimum second moment of area ($\\text{mm}^4$)\n"
            "- $L$: Effective length ($\\text{mm}$)\n"
        )
        cand, reason = auto_trainer.prepare_training_candidate(
            question="Derive and explain Euler's critical buckling load formula for columns.",
            answer=good_ans,
            discipline="civil",
            mode="learn",
            source="positive_feedback",
        )
        self.assertEqual(reason, "ok")
        self.assertIsNotNone(cand)
        self.assertEqual(cand["discipline"], "civil")
        self.assertGreater(cand["quality_score"], 0.7)

        rejected, rej_reason = auto_trainer.prepare_training_candidate(
            question="Derive Euler buckling formula",
            answer=(
                "### Branch Boundary Notice\n\n"
                "You are currently in the Computer Science workspace, while this question belongs to Civil Engineering. "
                "Please switch your active branch to Civil Engineering in the sidebar selector."
            ),
            discipline="cse",
            mode="learn",
        )
        self.assertIsNone(rejected)
        self.assertIn("boundary", rej_reason.lower())

        doubt_cand, doubt_reason = auto_trainer.prepare_training_candidate(
            question="What is the minimum grade of reinforced concrete per IS 456:2000?",
            answer="Per IS 456:2000 Table 5, the minimum grade of reinforced concrete for coastal / moderate-to-mild exposure starts at M20 with minimum cement content checks.",
            discipline="civil",
            mode="work",
            source="resolved_doubt",
        )
        self.assertEqual(doubt_reason, "ok")
        self.assertIn("Verified Engineering Resolution", doubt_cand["answer"])

    def test_few_shot_ranking_and_prompt_formatting(self):
        examples = [
            {
                "id": 1,
                "discipline": "cse",
                "mode": "learn",
                "question": "Implement Dijkstra shortest path algorithm in Python using heapq",
                "answer": "### Dijkstra's Algorithm\nUses a min-heap priority queue in $O((V + E)\\log V)$.",
                "quality_score": 0.9,
                "enabled": 1,
            },
            {
                "id": 2,
                "discipline": "civil",
                "mode": "learn",
                "question": "Calculate singly reinforced RCC beam bending moment per IS 456",
                "answer": "### IS 456 Limit State Bending\nCheck limiting depth $x_{u,max}/d$.",
                "quality_score": 0.95,
                "enabled": 1,
            },
            {
                "id": 3,
                "discipline": "cse",
                "mode": "learn",
                "question": "Disabled Python Dijkstra entry",
                "answer": "Should never appear",
                "quality_score": 0.99,
                "enabled": 0,
            },
        ]
        ranked = auto_trainer.rank_few_shot_examples(
            "Write Python code for Dijkstra shortest path graph",
            discipline="cse",
            mode="learn",
            candidates=examples,
            max_examples=2,
        )
        self.assertEqual(len(ranked), 1)
        self.assertEqual(ranked[0]["id"], 1)

        block = auto_trainer.format_few_shot_prompt_block(ranked)
        self.assertIn("[AUTO-TRAINED VERIFIED EXAMPLES]", block)
        self.assertIn("Dijkstra", block)

    def test_rebuild_jsonl_datasets_and_lora_cli_builder(self):
        sample_ans = (
            "### 3-Phase Power Calculation\n\n"
            "$$P = \\sqrt{3} V_L I_L \\cos\\phi$$\n\n"
            "- Keep units in Volts, Amperes, and Watts before converting to kW."
        )
        ex = {
            "id": 10,
            "discipline": "eee",
            "mode": "work",
            "source": "positive_feedback",
            "question": "How do you compute 3-phase balanced active power in kW?",
            "answer": sample_ans,
            "quality_score": 0.85,
            "enabled": 1,
        }
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            auto_jsonl = tmp_dir / "engibot_auto_learned.jsonl"
            with patch.object(auto_trainer, "DATA_DIR", tmp_dir):
                with patch.object(auto_trainer, "AUTO_LEARNED_JSONL_PATH", auto_jsonl):
                    stats = auto_trainer.rebuild_training_jsonl_files([ex])

            self.assertEqual(stats["auto_learned_count"], 1)
            self.assertGreaterEqual(stats["total_valid_samples"], 10)
            self.assertTrue((tmp_dir / "engibot_train.jsonl").exists())
            self.assertTrue((tmp_dir / "engibot_eval.jsonl").exists())
            self.assertTrue(auto_jsonl.exists())

            rendered = auto_trainer.render_jsonl_text(auto_trainer.collect_merged_chatml_samples([ex]))
            self.assertIn("3-Phase Power Calculation", rendered)

        cmd = auto_train.build_lora_subprocess_cmd(
            python_exe="python",
            epochs=3,
            edge_preset=True,
            export_gguf=True,
            export_litert=True,
        )
        self.assertIn("--edge-preset", cmd)
        self.assertIn("--export-gguf", cmd)
        self.assertIn("--export-litert", cmd)
        self.assertEqual(cmd[cmd.index("--epochs") + 1], "3")


if __name__ == "__main__":
    unittest.main()
