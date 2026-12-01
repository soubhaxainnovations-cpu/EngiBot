import sys
import os
import unittest
import time
import base64

# Add backend directory to sys.path
backend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend"))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

# Ensure PostgreSQL DATABASE_URL is defined before importing backend/main.py
os.environ.setdefault("DATABASE_URL", "postgresql://testuser:testpass@127.0.0.1:5432/engibot_test")

import main as engibot_main
from fastapi import HTTPException

class TestEngiBotSecurity(unittest.TestCase):
    
    # -------------------------------------------------------------
    # Priority 1: Secure Password Hashing
    # -------------------------------------------------------------
    def test_password_hashing(self):
        password = "SecurePassword2026!"
        h1 = engibot_main.hash_password(password)
        h2 = engibot_main.hash_password(password)
        
        # Hashing format check
        self.assertTrue(h1.startswith("pbkdf2:sha256:260000$"))
        # Random salt check (two hashes of same password must differ)
        self.assertNotEqual(h1, h2)
        
        # Verification checks
        self.assertTrue(engibot_main.verify_password(password, h1))
        self.assertTrue(engibot_main.verify_password(password, h2))
        self.assertFalse(engibot_main.verify_password("WrongPassword!", h1))
        
        # Legacy plaintext compatibility and migration support
        self.assertTrue(engibot_main.verify_password("legacyPlain123", "legacyPlain123"))
        self.assertFalse(engibot_main.verify_password("WrongPlain", "legacyPlain123"))

    # -------------------------------------------------------------
    # Priority 2: Admin MFA & Removal of Hardcoded PIN
    # -------------------------------------------------------------
    def test_admin_mfa_no_hardcoded_pin(self):
        admin_email = "soubhaxainnovations@gmail.com"
        secret = engibot_main.get_admin_totp_secret(admin_email)
        
        # Valid TOTP rolling code should pass
        valid_totp = engibot_main.generate_totp(secret)
        self.assertTrue(engibot_main.verify_totp(valid_totp, secret))
        
        # Old hardcoded PIN 982461 must fail
        self.assertFalse(engibot_main.verify_totp("982461", secret))
        
        # Old hardcoded master keys must fail
        self.assertFalse(engibot_main.verify_totp("ENGIBOT-MFA-2026", secret))
        self.assertFalse(engibot_main.verify_totp("ENGIBOT-MFA-2026-ROOT", secret))

    # -------------------------------------------------------------
    # Priority 3: Authentication, Session Tokens & IDOR Protection
    # -------------------------------------------------------------
    def test_session_tokens_and_idor(self):
        user_id = 42
        username = "eng_student"
        token = engibot_main.generate_session_token(user_id, username)
        
        # Valid token extracts user id
        auth_uid = engibot_main.verify_session_token(token)
        self.assertEqual(auth_uid, user_id)
        
        # Tampered token fails
        tampered = token[:-4] + "AAAA"
        self.assertIsNone(engibot_main.verify_session_token(tampered))
        
        # IDOR check: Matching user passes
        self.assertTrue(engibot_main.verify_ownership(user_id, f"Bearer {token}"))
        
        # IDOR check: Mismatched user raises 403 Forbidden
        with self.assertRaises(HTTPException) as ctx:
            engibot_main.verify_ownership(999, f"Bearer {token}")
        self.assertEqual(ctx.exception.status_code, 403)
        
        # Forged token raises 401 Unauthorized
        with self.assertRaises(HTTPException) as ctx:
            engibot_main.verify_ownership(user_id, "Bearer forged_invalid_token")
        self.assertEqual(ctx.exception.status_code, 401)

    # -------------------------------------------------------------
    # Priority 4: CORS Configuration Whitelist
    # -------------------------------------------------------------
    def test_cors_whitelist(self):
        allowed = engibot_main.ALLOWED_ORIGINS
        self.assertIn("https://engibot.pages.dev", allowed)
        self.assertIn("https://engibot.vercel.app", allowed)
        self.assertNotIn("*", allowed)

    # -------------------------------------------------------------
    # Priority 6: OTP Hashing and Rate Limiting
    # -------------------------------------------------------------
    def test_otp_hashing_and_rate_limiting(self):
        code = "482910"
        hashed = engibot_main.hash_otp_code(code)
        
        # Hashed OTP verification
        self.assertTrue(engibot_main.verify_stored_otp(code, hashed))
        self.assertFalse(engibot_main.verify_stored_otp("000000", hashed))
        
        # Rate limiting on OTP send (max 3 requests)
        test_email = f"ratelimit_{int(time.time())}@example.com"
        for _ in range(3):
            engibot_main.check_otp_send_rate_limit(test_email)
            
        with self.assertRaises(HTTPException) as ctx:
            engibot_main.check_otp_send_rate_limit(test_email)
        self.assertEqual(ctx.exception.status_code, 429)

    # -------------------------------------------------------------
    # Priority 7: Secure File Uploads Validation
    # -------------------------------------------------------------
    def test_file_upload_security_filters(self):
        # 1. Reject prohibited executable extension (.exe)
        exe_req = engibot_main.UploadRequest(
            file_name="malware.exe",
            file_type="file",
            data_base64=base64.b64encode(b"MZtestexecutable").decode()
        )
        with self.assertRaises(HTTPException) as ctx:
            engibot_main.upload_file(exe_req)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("prohibited", ctx.exception.detail.lower())

        # 2. Reject mismatched magic bytes for image
        fake_png = engibot_main.UploadRequest(
            file_name="fake_graphic.png",
            file_type="image",
            data_base64=base64.b64encode(b"NotRealPngData").decode()
        )
        with self.assertRaises(HTTPException) as ctx:
            engibot_main.upload_file(fake_png)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("png", ctx.exception.detail.lower())

        # 3. Path traversal sanitization
        valid_png_header = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
        traversal_req = engibot_main.UploadRequest(
            file_name="../../etc/passwd.png",
            file_type="image",
            data_base64=base64.b64encode(valid_png_header).decode()
        )
        res = engibot_main.upload_file(traversal_req)
        self.assertEqual(res["status"], "success")
        # Ensure path traversal was stripped from file name
        self.assertNotIn("..", res["file_name"])
        self.assertNotIn("/", res["file_name"])
        self.assertNotIn("\\", res["file_name"])

    # -------------------------------------------------------------
    # Priority 5: PostgreSQL-Only Database Enforcement
    # -------------------------------------------------------------
    def test_postgresql_strictly_rejects_missing_url(self):
        with self.assertRaises(RuntimeError) as ctx:
            engibot_main.validate_db_configuration("")
        self.assertIn("only supported database", str(ctx.exception))

    def test_postgresql_strictly_rejects_sqlite_url(self):
        with self.assertRaises(RuntimeError) as ctx:
            engibot_main.validate_db_configuration("sqlite:///chatbot.db")
        self.assertIn("SQLite support has been removed", str(ctx.exception))

    def test_postgresql_rejects_invalid_scheme(self):
        with self.assertRaises(RuntimeError) as ctx:
            engibot_main.validate_db_configuration("mysql://user:pass@localhost:3306/db")
        self.assertIn("Invalid DATABASE_URL scheme", str(ctx.exception))

    def test_postgresql_rejects_placeholder_password(self):
        with self.assertRaises(RuntimeError) as ctx:
            engibot_main.validate_db_configuration(
                "postgresql://postgres:[YOUR-PASSWORD]@aws-0.pooler.supabase.com:5432/postgres"
            )
        self.assertIn("placeholder credentials", str(ctx.exception))

    def test_postgresql_normalizes_url_and_ssl(self):
        # Normalizes postgres:// to postgresql+psycopg2:// and enforces sslmode without losing '?'
        url = "postgres://usr:pwd@aws-0.pooler.supabase.com:5432/postgres?pgbouncer=true"
        normalized = engibot_main.validate_db_configuration(url)
        self.assertTrue(normalized.startswith("postgresql+psycopg2://"))
        self.assertIn("?sslmode=require", normalized)
        self.assertNotIn("pgbouncer=true", normalized)

        # Preserves '?' when pgbouncer=true precedes sslmode=require
        url2 = "postgresql://usr:pwd@aws-0.pooler.supabase.com:5432/postgres?pgbouncer=true&sslmode=require"
        normalized2 = engibot_main.validate_db_configuration(url2)
        self.assertEqual(
            normalized2,
            "postgresql+psycopg2://usr:pwd@aws-0.pooler.supabase.com:5432/postgres?sslmode=require",
        )

    def test_neon_postgresql_normalization_and_channel_binding_strip(self):
        # Strips channel_binding=require (prevents psycopg2 errors) and preserves sslmode=require
        neon_url = (
            "postgresql://neondb_owner:npg_Secret123@ep-cool-rain-123456-pooler.ap-southeast-1.aws.neon.tech"
            "/neondb?sslmode=require&channel_binding=require"
        )
        normalized = engibot_main.validate_db_configuration(neon_url)
        self.assertEqual(
            normalized,
            "postgresql+psycopg2://neondb_owner:npg_Secret123@ep-cool-rain-123456-pooler.ap-southeast-1.aws.neon.tech"
            "/neondb?sslmode=require",
        )

        # Adds sslmode=require automatically for Neon URIs that omit query parameters
        bare_neon = "postgres://neondb_owner:npg_Secret123@ep-cool-rain-123456-pooler.us-east-2.aws.neon.tech/neondb"
        self.assertEqual(
            engibot_main.validate_db_configuration(bare_neon),
            "postgresql+psycopg2://neondb_owner:npg_Secret123@ep-cool-rain-123456-pooler.us-east-2.aws.neon.tech"
            "/neondb?sslmode=require",
        )

    def test_postgresql_auto_encodes_special_chars_in_password(self):
        # Automatically percent-encodes unescaped '@' and '#' in database password without double-encoding %40
        url = "postgresql://postgres.ref:MyPass@2007@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
        normalized = engibot_main.validate_db_configuration(url)
        self.assertEqual(
            normalized,
            "postgresql+psycopg2://postgres.ref:MyPass%402007@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require",
        )

        # Idempotent if password is already URL-encoded
        already_encoded = "postgresql://postgres.ref:MyPass%402007@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require"
        self.assertEqual(
            engibot_main.validate_db_configuration(already_encoded),
            "postgresql+psycopg2://postgres.ref:MyPass%402007@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require",
        )

        # Handles '#', ':', '/' in password safely
        complex_url = "postgresql://postgres.ref:P@ss#1:2/3@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
        self.assertEqual(
            engibot_main.validate_db_configuration(complex_url),
            "postgresql+psycopg2://postgres.ref:P%40ss%231%3A2%2F3@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require",
        )

    # -------------------------------------------------------------
    # Database Engine Configuration & Schema Persistence
    # -------------------------------------------------------------
    def test_engine_targets_postgresql_only(self):
        self.assertTrue(engibot_main.SQLALCHEMY_DATABASE_URL.startswith("postgresql+psycopg2://"))
        self.assertEqual(engibot_main.DB_STATUS["target"], "postgresql")
        self.assertIn("users", engibot_main.Base.metadata.tables)
        self.assertIn("conversations", engibot_main.Base.metadata.tables)
        self.assertIn("messages", engibot_main.Base.metadata.tables)

    def test_exam_mode_blocked_in_work_mode(self):
        from types import SimpleNamespace
        from unittest.mock import MagicMock

        class FakeQuery:
            def __init__(self, user_obj):
                self.user_obj = user_obj
            def filter(self, *_args, **_kwargs):
                return self
            def first(self):
                return self.user_obj

        class FakeDB:
            def __init__(self, user_obj):
                self.user_obj = user_obj
            def query(self, _model):
                return FakeQuery(self.user_obj)

        work_token = engibot_main.generate_session_token(7, "field_eng")
        work_db = FakeDB(SimpleNamespace(id=7, preferred_mode="work"))
        with self.assertRaises(HTTPException) as ctx:
            engibot_main.verify_exam_mode_access(f"Bearer {work_token}", work_db)
        self.assertEqual(ctx.exception.status_code, 403)

        student_token = engibot_main.generate_session_token(8, "student_eng")
        student_db = FakeDB(SimpleNamespace(id=8, preferred_mode="learn"))
        self.assertIsNone(engibot_main.verify_exam_mode_access(f"Bearer {student_token}", student_db))

    def test_streaming_think_stripper_handles_split_tags(self):
        stripper = engibot_main._StreamingThinkStripper()
        chunks = [
            "Here ",
            "<th",
            "ink>internal reasoning",
            " trace</thi",
            "nk>is **Ohm's",
            " Law**: $V = IR$.",
        ]
        visible = "".join(stripper.feed(c) for c in chunks) + stripper.flush()
        self.assertEqual(visible, "Here is **Ohm's Law**: $V = IR$.")
        self.assertNotIn("<think>", visible)
        self.assertNotIn("internal reasoning", visible)

    def test_cross_device_handoff_links_and_hashing(self):
        from types import SimpleNamespace

        h1 = engibot_main.hash_handoff_code("sample_code_123")
        h2 = engibot_main.hash_handoff_code("sample_code_123")
        self.assertEqual(h1, h2)
        self.assertEqual(len(h1), 64)
        self.assertNotEqual(h1, engibot_main.hash_otp_code("sample_code_123"))

        links = engibot_main._get_platform_links()
        self.assertEqual(links["mobile_scheme"], "engibot")
        self.assertEqual(links["android_package"], "com.engibot.app")
        self.assertTrue(links["web_url"].startswith("https://"))

        payload = engibot_main._build_auth_session_payload(
            SimpleNamespace(
                id=12,
                username="mech_user",
                name="Mech User",
                email="mech@example.com",
                discipline="mech",
                role="student",
                preferred_mode="learn",
                preferred_language="en",
                preferred_model="groq",
                preferred_theme="light",
            )
        )
        self.assertEqual(payload["id"], 12)
        self.assertEqual(payload["preferred_model"], "groq")
        self.assertEqual(payload["preferred_theme"], "light")
        self.assertEqual(engibot_main.verify_session_token(payload["token"]), 12)

        v1 = engibot_main._compute_sync_version(3, 10, "2026-12-01T10:00:00", 12, 44, True, 4, 44, "groq", "light")
        v2 = engibot_main._compute_sync_version(3, 10, "2026-12-01T10:00:05", 14, 46, True, 6, 46, "groq", "light")
        self.assertNotEqual(v1, v2)

    def test_encryption_waf_ddos_and_token_revocation(self):
        # 1. Authenticated encryption round-trip & tamper detection
        secret_msg = '{"user":"engibot","backup_ok":true}'
        enc = engibot_main.encrypt_sensitive_data(secret_msg)
        self.assertTrue(enc.startswith("enc1."))
        self.assertEqual(engibot_main.decrypt_sensitive_data(enc), secret_msg)
        tampered = enc[:-4] + ("0000" if not enc.endswith("0000") else "1111")
        with self.assertRaises(ValueError):
            engibot_main.decrypt_sensitive_data(tampered)

        # 2. WAF blocks attack probes & traversal without breaking normal /api/chat
        self.assertTrue(engibot_main.check_waf_request("GET", "/.env")[0])
        self.assertTrue(engibot_main.check_waf_request("GET", "/api/../../etc/passwd")[0])
        self.assertTrue(engibot_main.check_waf_request("POST", "/api/chat", "", "sqlmap/1.7")[0])
        self.assertFalse(engibot_main.check_waf_request("POST", "/api/chat", "", "Mozilla/5.0")[0])

        # 3. Log sanitizer strips DB credentials and keys
        scrubbed = engibot_main.sanitize_sensitive_log_text(
            "Error postgresql://neondb_owner:npg_Secret99@host/db gsk_1234567890abcdef"
        )
        self.assertNotIn("npg_Secret99", scrubbed)
        self.assertNotIn("gsk_1234567890abcdef", scrubbed)

        # 4. Token revocation invalidates active bearer tokens
        tok = engibot_main.generate_session_token(55, "sec_user")
        self.assertEqual(engibot_main.verify_session_token(tok), 55)
        self.assertTrue(engibot_main.revoke_session_token(tok, user_id=55, db=None))
        self.assertIsNone(engibot_main.verify_session_token(tok))

        # 5. DDoS rate limiter triggers 429 above auth burst threshold
        test_ip = f"198.51.100.{int(time.time()) % 200 + 1}"
        for _ in range(25):
            ok, _, _, _ = engibot_main.check_ddos_rate_limit(test_ip, "/api/login")
            self.assertTrue(ok)
        ok, _, _, retry_after = engibot_main.check_ddos_rate_limit(test_ip, "/api/login")
        self.assertFalse(ok)
        self.assertGreaterEqual(retry_after, 1)

if __name__ == "__main__":
    unittest.main()
