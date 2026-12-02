import os
import sys
import json
import unittest
from pathlib import Path

os.environ.setdefault("DISABLE_SQLALCHEMY_CEXT", "1")
os.environ.setdefault("DATABASE_URL", "postgresql://testuser:testpass@127.0.0.1:5432/engibot_test")

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import main as engibot_main


class TestUserAccountAndDataControls(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
        engibot_main.Base.metadata.create_all(bind=self.engine)
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)
        self.db = SessionLocal()

        self.user = engibot_main.User(
            name="Test Engineer",
            email="engineer@example.com",
            username="test_eng",
            password=engibot_main.hash_password("secret123"),
            role="student",
            university="BPUT",
            semester=5,
            discipline="cse",
            preferred_mode="learn",
        )
        self.other_user = engibot_main.User(
            name="Other Engineer",
            email="other@example.com",
            username="other_eng",
            password=engibot_main.hash_password("other123"),
            discipline="civil",
            preferred_mode="work",
        )
        self.db.add(self.user)
        self.db.add(self.other_user)
        self.db.commit()
        self.db.refresh(self.user)
        self.db.refresh(self.other_user)

        self.token = engibot_main.generate_session_token(self.user.id, self.user.username)
        self.auth_header = f"Bearer {self.token}"

        # Seed conversation, message, calculation log, and escalated doubt
        self.conv = engibot_main.Conversation(user_id=self.user.id, title="BST Notes", discipline="cse")
        self.db.add(self.conv)
        self.db.commit()
        self.db.refresh(self.conv)

        self.msg = engibot_main.ChatMessage(
            user_id=self.user.id,
            conversation_id=self.conv.id,
            role="user",
            content="Explain Red-Black Tree balancing.",
            discipline="cse",
            file_size=2048,
        )
        self.calc_log = engibot_main.CalculationLog(
            user_id=self.user.id,
            conversation_id=self.conv.id,
            calculator_type="beam_bending",
            title="Beam Test",
            inputs_json=json.dumps({"span_m": 6}),
            results_json=json.dumps({"max_moment_knm": 67.5}),
            units_used="kN, m",
        )
        self.db.add(self.msg)
        self.db.add(self.calc_log)
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_requires_valid_ownership_on_account_and_data_endpoints(self):
        with self.assertRaises(HTTPException) as ctx_no_auth:
            engibot_main.get_user_data_summary(self.user.id, authorization=None, db=self.db)
        self.assertEqual(ctx_no_auth.exception.status_code, 401)

        with self.assertRaises(HTTPException) as ctx_other:
            engibot_main.get_user_data_summary(self.other_user.id, authorization=self.auth_header, db=self.db)
        self.assertEqual(ctx_other.exception.status_code, 403)

    def test_summary_and_update_account_and_privacy_preferences(self):
        summary = engibot_main.get_user_data_summary(self.user.id, authorization=self.auth_header, db=self.db)
        self.assertEqual(summary["account"]["username"], "test_eng")
        self.assertEqual(summary["data_summary"]["conversations_count"], 1)
        self.assertEqual(summary["data_summary"]["messages_count"], 1)
        self.assertEqual(summary["data_summary"]["calculation_logs_count"], 1)
        self.assertTrue(summary["privacy"]["allow_model_improvement"])
        self.assertTrue(summary["privacy"]["save_calc_logs"])

        updated = engibot_main.update_user_account_and_privacy(
            engibot_main.AccountUpdateRequest(
                user_id=self.user.id,
                name="Updated Name",
                university="IIT Test",
                semester=7,
                allow_model_improvement=False,
                save_calc_logs=False,
            ),
            authorization=self.auth_header,
            db=self.db,
        )
        self.assertEqual(updated["account"]["name"], "Updated Name")
        self.assertEqual(updated["account"]["university"], "IIT Test")
        self.assertEqual(updated["account"]["semester"], 7)
        self.assertFalse(updated["privacy"]["allow_model_improvement"])
        self.assertFalse(updated["privacy"]["save_calc_logs"])

        # Disabled save_calc_logs suppresses persisting new calculation logs
        engibot_main._maybe_log_calculation(
            self.db,
            self.user.id,
            self.conv.id,
            "beam_bending",
            "Should Skip",
            {},
            [],
            {},
            "SI",
        )
        self.assertEqual(self.db.query(engibot_main.CalculationLog).filter(engibot_main.CalculationLog.user_id == self.user.id).count(), 1)

        # Disabled allow_model_improvement excludes user chats from admin dataset export
        exported_admin = engibot_main.admin_export_conversations(admin_email="admin@engibot.test", db=self.db)
        self.assertEqual(len(exported_admin["conversations"]), 0)

    def test_export_user_data_returns_portable_json_without_password(self):
        resp = engibot_main.export_user_personal_data(self.user.id, authorization=self.auth_header, db=self.db)
        payload = json.loads(resp.body.decode("utf-8"))
        self.assertEqual(payload["account"]["username"], "test_eng")
        self.assertNotIn("password", payload["account"])
        self.assertEqual(len(payload["conversations"]), 1)
        self.assertEqual(len(payload["conversations"][0]["messages"]), 1)
        self.assertEqual(len(payload["calculation_logs"]), 1)

    def test_change_password_and_clear_data_scopes(self):
        with self.assertRaises(HTTPException) as bad_pw:
            engibot_main.change_user_password(
                engibot_main.ChangePasswordRequest(
                    user_id=self.user.id,
                    current_password="wrong",
                    new_password="newpassword123",
                ),
                authorization=self.auth_header,
                db=self.db,
            )
        self.assertEqual(bad_pw.exception.status_code, 401)

        res_pw = engibot_main.change_user_password(
            engibot_main.ChangePasswordRequest(
                user_id=self.user.id,
                current_password="secret123",
                new_password="newpassword123",
            ),
            authorization=self.auth_header,
            db=self.db,
        )
        self.assertEqual(res_pw["status"], "success")
        self.db.refresh(self.user)
        self.assertTrue(engibot_main.verify_password("newpassword123", self.user.password))

        cleared_chats = engibot_main.clear_user_personal_data(
            engibot_main.ClearUserDataRequest(user_id=self.user.id, scope="chats"),
            authorization=self.auth_header,
            db=self.db,
        )
        self.assertEqual(cleared_chats["data_summary"]["conversations_count"], 0)
        self.assertEqual(cleared_chats["data_summary"]["messages_count"], 0)
        self.assertEqual(cleared_chats["data_summary"]["calculation_logs_count"], 1)

        cleared_logs = engibot_main.clear_user_personal_data(
            engibot_main.ClearUserDataRequest(user_id=self.user.id, scope="calc_logs"),
            authorization=self.auth_header,
            db=self.db,
        )
        self.assertEqual(cleared_logs["data_summary"]["calculation_logs_count"], 0)

    def test_delete_own_account_revokes_token_and_removes_user(self):
        with self.assertRaises(HTTPException) as bad_confirm:
            engibot_main.delete_own_user_account(
                engibot_main.DeleteAccountRequest(
                    user_id=self.user.id,
                    password="secret123",
                    confirm_text="nope",
                ),
                authorization=self.auth_header,
                db=self.db,
            )
        self.assertEqual(bad_confirm.exception.status_code, 400)

        deleted = engibot_main.delete_own_user_account(
            engibot_main.DeleteAccountRequest(
                user_id=self.user.id,
                password="secret123",
                confirm_text="DELETE",
            ),
            authorization=self.auth_header,
            db=self.db,
        )
        self.assertEqual(deleted["status"], "success")
        self.assertIsNone(self.db.query(engibot_main.User).filter(engibot_main.User.id == self.user.id).first())
        self.assertIsNone(engibot_main.verify_session_token(self.token))


if __name__ == "__main__":
    unittest.main()
