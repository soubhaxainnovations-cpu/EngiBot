from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Depends, Header, Request
from fastapi.responses import HTMLResponse, StreamingResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from starlette.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy import create_engine, Column, Integer, Float, String, Text, DateTime, ForeignKey, Date, inspect, text, func
from sqlalchemy.orm import declarative_base, sessionmaker, Session, relationship
from collections import deque
from datetime import datetime, date, timedelta
from typing import Optional, List, Dict, Any
from pathlib import Path
import logging
import os
import threading
import time
import requests
import boto3
import base64
import secrets
import re
import json
import hmac
import hashlib
import struct
from urllib.parse import quote, unquote
from dotenv import load_dotenv

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
security_logger = logging.getLogger("engibot.security")

from mailer import send_otp_email
from prompts import build_system_prompt, detect_branch_mismatch, format_branch_mismatch_response, DISCIPLINE_METADATA, clean_chatbot_response
import calculators
from image_generator import generate_image_file, research_engineering_topic

# Directory for user-uploaded images, videos, and files
UPLOAD_DIR = Path(__file__).parent / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

# Load environment variables (preserve explicit process environment variables such as Render or test settings)
env_path = Path(__file__).parent / ".env"
if env_path.exists():
    load_dotenv(dotenv_path=env_path, override=False)
else:
    load_dotenv(override=False)

# Database Setup (PostgreSQL Only)
raw_db_url = os.getenv("DATABASE_URL", "").strip().strip('"').strip("'")

# Support individual POSTGRES_* environment variables if DATABASE_URL is not directly set
if not raw_db_url and os.getenv("POSTGRES_DB"):
    pg_user = os.getenv("POSTGRES_USER", "postgres")
    pg_password = os.getenv("POSTGRES_PASSWORD", "")
    pg_host = os.getenv("POSTGRES_HOST", "localhost")
    pg_port = os.getenv("POSTGRES_PORT", "5432")
    pg_db = os.getenv("POSTGRES_DB", "engibot")
    auth_part = f"{pg_user}:{pg_password}@" if pg_password else f"{pg_user}@"
    raw_db_url = f"postgresql://{auth_part}{pg_host}:{pg_port}/{pg_db}"

def _encode_db_credentials_in_url(url: str) -> str:
    """
    Percent-encode special characters (such as '@' or '#') in username/password
    portions of a PostgreSQL URI when an unescaped '@' appears in the password.
    """
    if "://" not in url:
        return url
    scheme, rest = url.split("://", 1)
    if not scheme.startswith("postgres"):
        return url

    before_q, q_sep, query = rest.partition("?")
    at_idx = before_q.rfind("@")
    if at_idx == -1:
        return url

    userinfo = before_q[:at_idx]
    host_and_path = before_q[at_idx + 1:]

    def _pct_encode(val: str) -> str:
        # Preserve valid %XX escapes while encoding reserved characters and bare '%'
        return re.sub(
            r'%(?![0-9A-Fa-f]{2})|[^A-Za-z0-9\-._~%]',
            lambda m: quote(m.group(0), safe=""),
            val,
        )

    if ":" in userinfo:
        user_part, pass_part = userinfo.split(":", 1)
        safe_userinfo = f"{_pct_encode(user_part)}:{_pct_encode(pass_part)}"
    else:
        safe_userinfo = _pct_encode(userinfo)

    rebuilt = f"{scheme}://{safe_userinfo}@{host_and_path}"
    if q_sep:
        rebuilt = f"{rebuilt}?{query}"
    return rebuilt

def validate_db_configuration(db_url: str) -> str:
    """
    Validates and normalizes PostgreSQL database configuration.
    PostgreSQL is the only supported database across all environments (SQLite has been removed).
    """
    url = (db_url or "").strip().strip('"').strip("'")
    if url.startswith("DATABASE_URL="):
        url = url[len("DATABASE_URL="):].strip().strip('"').strip("'")

    if "[YOUR-PASSWORD]" in url or "[PASSWORD]" in url:
        raise RuntimeError(
            "[CRITICAL CONFIGURATION ERROR] DATABASE_URL contains placeholder credentials ('[YOUR-PASSWORD]'). "
            "PostgreSQL is strictly required. Please replace the placeholder with your actual database password."
        )

    if not url:
        raise RuntimeError(
            "[CRITICAL CONFIGURATION ERROR] PostgreSQL is the only supported database, and DATABASE_URL is not set or empty. "
            "SQLite support has been removed. Please configure a valid PostgreSQL connection string in DATABASE_URL "
            "(e.g. Neon, Supabase, Render PostgreSQL, or local PostgreSQL)."
        )

    if url.lower().startswith("sqlite"):
        raise RuntimeError(
            "[CRITICAL CONFIGURATION ERROR] SQLite support has been removed. "
            "Only PostgreSQL connection strings (postgresql://...) are permitted."
        )

    if not url.startswith(("postgres://", "postgresql://", "postgresql+")):
        raise RuntimeError(
            "[CRITICAL CONFIGURATION ERROR] Invalid DATABASE_URL scheme. "
            "Only PostgreSQL connection strings (postgresql://... or postgres://...) are supported."
        )

    # Ensure postgresql+psycopg2:// driver is used for standard postgresql URLs
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg2://", 1)
    elif url.startswith("postgresql://") and not url.startswith("postgresql+"):
        url = url.replace("postgresql://", "postgresql+psycopg2://", 1)

    # Auto-encode special characters like '@' or '#' in DB password so host parsing never breaks
    url = _encode_db_credentials_in_url(url)

    # Strip parameters unsupported/problematic with psycopg2 (pgbouncer, channel_binding)
    # and enforce sslmode=require for Neon / Supabase cloud connections
    base_url, q_sep, query_str = url.partition("?")
    params = [
        p for p in query_str.split("&")
        if p and not p.lower().startswith(("pgbouncer=", "channel_binding="))
    ] if q_sep else []
    if any(host in base_url for host in ("neon.tech", "pooler.supabase.com", "supabase.co")) and not any(
        p.lower().startswith("sslmode=") for p in params
    ):
        params.append("sslmode=require")
    url = f"{base_url}?{'&'.join(params)}" if params else base_url

    return url

SQLALCHEMY_DATABASE_URL = validate_db_configuration(raw_db_url)

# PostgreSQL with connection pooling, keep-alive verification, and serverless wake-up support (Neon)
engine = create_engine(
    SQLALCHEMY_DATABASE_URL,
    pool_pre_ping=True,
    pool_recycle=300,
    pool_size=5,
    max_overflow=10,
    connect_args={"connect_timeout": 15}
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

DB_STATUS = {
    "target": "postgresql",
    "active": "postgresql",
    "connected": False,
    "error": None
}

class Conversation(Base):
    __tablename__ = "conversations"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title = Column(String(255), default="New Chat")
    discipline = Column(String(50), default="general")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    user = relationship("User", back_populates="conversations")
    messages = relationship("ChatMessage", back_populates="conversation", cascade="all, delete-orphan", order_by="ChatMessage.timestamp.asc()")

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String)
    dob = Column(Date, nullable=True)
    phone_number = Column(String, nullable=True)
    email = Column(String, unique=True, index=True, nullable=True)
    username = Column(String, unique=True, index=True)
    password = Column(String)  # Cryptographically hashed (PBKDF2-HMAC-SHA256)
    role = Column(String, default="student") # 'student', 'professional', 'faculty_admin'
    university = Column(String, default="BPUT")
    semester = Column(Integer, default=5)
    discipline = Column(String, default="general")
    experience_years = Column(Integer, default=0)
    preferred_mode = Column(String, default="learn") # 'learn', 'work'
    preferred_language = Column(String, default="en") # 'en', 'hi', 'od', 'te'
    preferred_model = Column(String(60), default="auto")
    preferred_theme = Column(String(20), default="light")
    allow_model_improvement = Column(Integer, default=1)
    save_calc_logs = Column(Integer, default=1)
    is_active = Column(Integer, default=1)
    created_at = Column(DateTime, default=datetime.utcnow)

    messages = relationship("ChatMessage", back_populates="user")
    conversations = relationship("Conversation", back_populates="user", cascade="all, delete-orphan", order_by="Conversation.updated_at.desc()")
    calculation_logs = relationship("CalculationLog", back_populates="user", cascade="all, delete-orphan")
    doubts = relationship("EscalatedDoubt", back_populates="user", cascade="all, delete-orphan")

class ChatMessage(Base):
    __tablename__ = "messages"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    conversation_id = Column(Integer, ForeignKey("conversations.id", ondelete="CASCADE"), nullable=True, index=True)
    role = Column(String, index=True)
    content = Column(Text)
    discipline = Column(String)
    timestamp = Column(DateTime, default=datetime.utcnow)
    attachment_url = Column(String, nullable=True)
    attachment_type = Column(String, nullable=True)  # 'image', 'video', 'file'
    file_name = Column(String, nullable=True)
    file_size = Column(Integer, nullable=True)
    mode = Column(String, default="learn")
    language = Column(String, default="en")
    model = Column(String, default="auto")
    feedback = Column(Integer, default=0)  # 1 = thumbs up, -1 = thumbs down, 0 = unrated
    
    user = relationship("User", back_populates="messages")
    conversation = relationship("Conversation", back_populates="messages")

class AIUsageLog(Base):
    __tablename__ = "ai_usage_logs"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    conversation_id = Column(Integer, ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True, index=True)
    discipline = Column(String(50), default="general", index=True)
    mode = Column(String(20), default="learn")
    provider = Column(String(50), default="groq", index=True)
    model_name = Column(String(120), default="auto")
    latency_ms = Column(Integer, default=0)
    prompt_tokens = Column(Integer, default=0)
    completion_tokens = Column(Integer, default=0)
    total_tokens = Column(Integer, default=0)
    estimated_cost_usd = Column(Float, default=0.0)
    status = Column(String(40), default="success", index=True)  # success | boundary_blocked | moderation_blocked | error
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)

class AdminConfigRecord(Base):
    __tablename__ = "admin_configs"
    id = Column(Integer, primary_key=True, index=True)
    config_key = Column(String(100), unique=True, index=True)
    config_json = Column(Text)
    updated_by = Column(String(255), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

class AdminAuditLog(Base):
    __tablename__ = "admin_audit_logs"
    id = Column(Integer, primary_key=True, index=True)
    admin_email = Column(String(255), index=True)
    action = Column(String(100), index=True)
    target = Column(String(150), default="System")
    details = Column(Text)
    ip = Column(String(64), default="127.0.0.1")
    status = Column(String(30), default="SUCCESS")
    created_at = Column(DateTime, default=datetime.utcnow, index=True)

class CalculationLog(Base):
    __tablename__ = "calculation_logs"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    conversation_id = Column(Integer, ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True)
    calculator_type = Column(String(100), index=True)
    title = Column(String(255))
    inputs_json = Column(Text)
    assumptions_json = Column(Text, default="[]")
    results_json = Column(Text)
    units_used = Column(String(255))
    standard_cited = Column(String(255), nullable=True)
    timestamp = Column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="calculation_logs")

class EscalatedDoubt(Base):
    __tablename__ = "escalated_doubts"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    conversation_id = Column(Integer, ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True)
    discipline = Column(String(50))
    question_summary = Column(Text)
    status = Column(String(30), default="pending")
    resolution_notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="doubts")

class EmailOTP(Base):
    __tablename__ = "email_otps"
    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, index=True)
    otp_code = Column(String)
    created_at = Column(DateTime, default=datetime.utcnow)
    expires_at = Column(DateTime)
    is_used = Column(Integer, default=0)

class HandoffToken(Base):
    __tablename__ = "handoff_tokens"
    id = Column(Integer, primary_key=True, index=True)
    code_hash = Column(String(128), unique=True, index=True, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    conversation_id = Column(Integer, nullable=True)
    target_platform = Column(String(20), default="mobile")
    created_at = Column(DateTime, default=datetime.utcnow)
    expires_at = Column(DateTime, nullable=False)
    used_at = Column(DateTime, nullable=True)

class RevokedToken(Base):
    __tablename__ = "revoked_tokens"
    id = Column(Integer, primary_key=True, index=True)
    token_hash = Column(String(128), unique=True, index=True, nullable=False)
    user_id = Column(Integer, nullable=True, index=True)
    expires_at = Column(DateTime, nullable=False)
    revoked_at = Column(DateTime, default=datetime.utcnow)

class SecurityEvent(Base):
    __tablename__ = "security_events"
    id = Column(Integer, primary_key=True, index=True)
    event_type = Column(String(60), index=True, nullable=False)
    severity = Column(String(20), default="WARNING")
    client_ip = Column(String(64), default="unknown")
    path = Column(String(255), default="")
    details = Column(Text, default="")
    created_at = Column(DateTime, default=datetime.utcnow, index=True)

class BackupSnapshot(Base):
    __tablename__ = "backup_snapshots"
    id = Column(Integer, primary_key=True, index=True)
    label = Column(String(120), nullable=False)
    checksum_sha256 = Column(String(128), nullable=False)
    size_bytes = Column(Integer, default=0)
    record_counts_json = Column(Text, default="{}")
    encrypted_payload = Column(Text, nullable=False)
    s3_url = Column(String(500), nullable=True)
    created_by = Column(String(255), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, index=True)

def init_db():
    global engine, SessionLocal, SQLALCHEMY_DATABASE_URL, DB_STATUS

    print("[DB INIT] Checking connection to PostgreSQL...")
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        print("[DB INIT] Successfully connected to PostgreSQL!")
        DB_STATUS["connected"] = True
        DB_STATUS["active"] = "postgresql"
        DB_STATUS["error"] = None
    except Exception as e:
        err_str = str(e)
        err_lower = err_str.lower()
        print("\n" + "!" * 68)
        print("[CRITICAL POSTGRESQL CONNECTION FAILURE]")
        print(f"Details: {err_str}")
        if "password authentication failed" in err_lower:
            print(">> REASON: Wrong database password in DATABASE_URL.")
        elif "tenant or user not found" in err_lower or "tenant/user" in err_lower or "enotfound" in err_lower:
            print(">> REASON: Supabase project/tenant not found or wrong pooler cluster/region (e.g. aws-0 vs aws-1).")
            print(">> FIX: Open Supabase Dashboard -> Connect -> Session Pooler, copy the exact URI, and update DATABASE_URL.")
        elif "network is unreachable" in err_lower:
            print(">> REASON: Direct Supabase host (IPv6-only) cannot be reached from Render.")
            print(">> FIX: Use the Supabase Session Pooler host (aws-X-<region>.pooler.supabase.com:5432).")
        elif "server closed the connection" in err_lower or "6543" in SQLALCHEMY_DATABASE_URL:
            print(">> REASON: Port 6543 (transaction pooler) dropped the connection.")
            print(">> FIX: Change :6543 to :5432 (Session mode) in DATABASE_URL.")
        elif "could not translate host name" in err_lower:
            print(">> REASON: Host could not be resolved. Verify DATABASE_URL host is valid.")
        elif "timeout expired" in err_lower or "connection refused" in err_lower:
            print(">> REASON: PostgreSQL server did not respond. Ensure PostgreSQL is running (or unpaused in Supabase).")
        print("!" * 68 + "\n")
        DB_STATUS["connected"] = False
        DB_STATUS["active"] = "postgresql_failed"
        DB_STATUS["error"] = err_str
        raise RuntimeError(
            f"[CRITICAL DATABASE FAILURE] PostgreSQL connection failed: {err_str}"
        )

    try:
        Base.metadata.create_all(bind=engine)
        if not DB_STATUS["error"]:
            DB_STATUS["connected"] = True
    except Exception as e:
        print(f"[DB INIT ERROR] Table creation failed: {e}")
        raise RuntimeError(f"[CRITICAL DATABASE FAILURE] Database table creation failed: {e}")

    # Check and run PostgreSQL column migrations
    try:
        inspector = inspect(engine)
        tables = inspector.get_table_names()

        if "users" in tables:
            columns = [col["name"] for col in inspector.get_columns("users")]
            user_cols_to_add = [
                ("email", "VARCHAR(255)"),
                ("role", "VARCHAR(50) DEFAULT 'student'"),
                ("university", "VARCHAR(150) DEFAULT 'BPUT'"),
                ("semester", "INTEGER DEFAULT 5"),
                ("discipline", "VARCHAR(50) DEFAULT 'general'"),
                ("experience_years", "INTEGER DEFAULT 0"),
                ("preferred_mode", "VARCHAR(20) DEFAULT 'learn'"),
                ("preferred_language", "VARCHAR(10) DEFAULT 'en'"),
                ("preferred_model", "VARCHAR(60) DEFAULT 'auto'"),
                ("preferred_theme", "VARCHAR(20) DEFAULT 'light'"),
                ("allow_model_improvement", "INTEGER DEFAULT 1"),
                ("save_calc_logs", "INTEGER DEFAULT 1"),
                ("is_active", "INTEGER DEFAULT 1"),
                ("created_at", "TIMESTAMP")
            ]
            for col_name, col_def in user_cols_to_add:
                if col_name not in columns:
                    with engine.begin() as conn:
                        conn.execute(text(f"ALTER TABLE users ADD COLUMN {col_name} {col_def}"))
                    print(f"[DB MIGRATION] Added '{col_name}' column to users table.")

        if "messages" in tables:
            columns = [col["name"] for col in inspector.get_columns("messages")]
            if "conversation_id" not in columns:
                with engine.begin() as conn:
                    conn.execute(text("ALTER TABLE messages ADD COLUMN conversation_id INTEGER"))
                print("[DB MIGRATION] Added 'conversation_id' column to messages table.")
            if "attachment_url" not in columns:
                with engine.begin() as conn:
                    conn.execute(text("ALTER TABLE messages ADD COLUMN attachment_url VARCHAR(500)"))
                print("[DB MIGRATION] Added 'attachment_url' column to messages table.")
            if "attachment_type" not in columns:
                with engine.begin() as conn:
                    conn.execute(text("ALTER TABLE messages ADD COLUMN attachment_type VARCHAR(50)"))
                print("[DB MIGRATION] Added 'attachment_type' column to messages table.")
            if "file_name" not in columns:
                with engine.begin() as conn:
                    conn.execute(text("ALTER TABLE messages ADD COLUMN file_name VARCHAR(255)"))
                print("[DB MIGRATION] Added 'file_name' column to messages table.")
            if "file_size" not in columns:
                with engine.begin() as conn:
                    conn.execute(text("ALTER TABLE messages ADD COLUMN file_size INTEGER"))
                print("[DB MIGRATION] Added 'file_size' column to messages table.")
            if "mode" not in columns:
                with engine.begin() as conn:
                    conn.execute(text("ALTER TABLE messages ADD COLUMN mode VARCHAR(20) DEFAULT 'learn'"))
                print("[DB MIGRATION] Added 'mode' column to messages table.")
            if "language" not in columns:
                with engine.begin() as conn:
                    conn.execute(text("ALTER TABLE messages ADD COLUMN language VARCHAR(10) DEFAULT 'en'"))
                print("[DB MIGRATION] Added 'language' column to messages table.")
            if "model" not in columns:
                with engine.begin() as conn:
                    conn.execute(text("ALTER TABLE messages ADD COLUMN model VARCHAR(100) DEFAULT 'auto'"))
                print("[DB MIGRATION] Added 'model' column to messages table.")
            if "feedback" not in columns:
                with engine.begin() as conn:
                    conn.execute(text("ALTER TABLE messages ADD COLUMN feedback INTEGER DEFAULT 0"))
                print("[DB MIGRATION] Added 'feedback' column to messages table.")

        # Load persisted Admin Bot Configuration from PostgreSQL if saved
        try:
            load_runtime_config_from_db()
        except Exception as cfg_err:
            print(f"[DB INIT WARNING] Could not load persisted admin config: {cfg_err}")

        # Hydrate active server-side session token revocation set
        try:
            with SessionLocal() as db:
                now = datetime.utcnow()
                db.query(RevokedToken).filter(RevokedToken.expires_at < now).delete(synchronize_session=False)
                db.commit()
                active_revocations = db.query(RevokedToken.token_hash).all()
                REVOKED_TOKEN_HASHES.update(row[0] for row in active_revocations if row and row[0])
        except Exception as rev_err:
            print(f"[DB INIT WARNING] Could not hydrate revoked tokens: {rev_err}")

        # Migrate any legacy orphaned messages into initial conversations
        with SessionLocal() as db:
            orphaned = db.query(ChatMessage).filter(ChatMessage.conversation_id == None).all()
            if orphaned:
                groups = {}
                for msg in orphaned:
                    key = (msg.user_id, msg.discipline or "general")
                    groups.setdefault(key, []).append(msg)
                
                for (u_id, disc), msgs in groups.items():
                    first_user_msg = next((m for m in msgs if m.role == "user"), None)
                    raw_title = first_user_msg.content.strip().split("\n")[0][:36] if first_user_msg else f"{disc.upper()} Chat"
                    clean_title = re.sub(r'[\r\n\t]+', ' ', raw_title).strip()
                    conv = Conversation(
                        user_id=u_id,
                        title=clean_title or "Previous Chat",
                        discipline=disc,
                        created_at=msgs[0].timestamp if msgs else datetime.utcnow(),
                        updated_at=msgs[-1].timestamp if msgs else datetime.utcnow()
                    )
                    db.add(conv)
                    db.commit()
                    db.refresh(conv)
                    for m in msgs:
                        m.conversation_id = conv.id
                    db.commit()
                print(f"[DB MIGRATION] Grouped {len(orphaned)} legacy chat messages into conversations.")

    except Exception as e:
        print(f"[DB MIGRATION WARNING] Column check skipped: {e}")

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

# ==========================================
# Security, Hashing & Session Token Helpers
# ==========================================
SESSION_SECRET = os.getenv("SESSION_SECRET", os.getenv("JWT_SECRET", "engibot-auth-session-key-2026-production-salt"))
DATA_ENCRYPTION_KEY = os.getenv("DATA_ENCRYPTION_KEY", SESSION_SECRET) or SESSION_SECRET
REVOKED_TOKEN_HASHES: set = set()
_SECURITY_LOCK = threading.Lock()
SECURITY_EVENTS_BUFFER: deque = deque(maxlen=250)
SECURITY_METRICS: Dict[str, int] = {
    "total_requests": 0,
    "waf_blocked": 0,
    "rate_limited": 0,
    "auth_failures": 0,
    "server_errors": 0,
}


def is_production_env() -> bool:
    return os.getenv("ENVIRONMENT", "").strip().lower() in ("production", "prod")


def sanitize_sensitive_log_text(raw: Any) -> str:
    """Scrub DB credentials, API secrets, and PII from log/error strings before storage or return."""
    text_val = str(raw or "")
    text_val = re.sub(r"(://[^:/@\s]+:)([^@\s]+)(@)", r"\1***\3", text_val)
    text_val = re.sub(r"\b(?:gsk_|sk-or-v1-|sk-|npg_)[A-Za-z0-9_-]{8,}\b", "[REDACTED_SECRET]", text_val)
    text_val = re.sub(r"(?i)(bearer\s+)[A-Za-z0-9._=-]{12,}", r"\1[REDACTED_TOKEN]", text_val)
    text_val = re.sub(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b", "[REDACTED_EMAIL]", text_val)
    return text_val[:1200]


def _derive_encryption_keys() -> tuple:
    secret_bytes = DATA_ENCRYPTION_KEY.encode("utf-8")
    enc_key = hmac.new(secret_bytes, b"engibot-enc-key-v1", hashlib.sha256).digest()
    mac_key = hmac.new(secret_bytes, b"engibot-mac-key-v1", hashlib.sha256).digest()
    return enc_key, mac_key


def _xor_keystream(enc_key: bytes, nonce: bytes, data: bytes) -> bytes:
    out = bytearray(len(data))
    offset = 0
    counter = 0
    while offset < len(data):
        block = hashlib.sha256(enc_key + nonce + counter.to_bytes(4, "big")).digest()
        chunk_len = min(len(block), len(data) - offset)
        for i in range(chunk_len):
            out[offset + i] = data[offset + i] ^ block[i]
        offset += chunk_len
        counter += 1
    return bytes(out)


def encrypt_sensitive_data(plaintext: str) -> str:
    """Authenticated symmetric encryption (enc1: random 128-bit nonce + SHA256-CTR + HMAC-SHA256)."""
    if plaintext is None:
        return ""
    raw_bytes = str(plaintext).encode("utf-8")
    nonce = secrets.token_bytes(16)
    enc_key, mac_key = _derive_encryption_keys()
    ciphertext = _xor_keystream(enc_key, nonce, raw_bytes)
    tag = hmac.new(mac_key, b"enc1|" + nonce + ciphertext, hashlib.sha256).hexdigest()
    nonce_b64 = base64.urlsafe_b64encode(nonce).decode("ascii").rstrip("=")
    ct_b64 = base64.urlsafe_b64encode(ciphertext).decode("ascii").rstrip("=")
    return f"enc1.{nonce_b64}.{ct_b64}.{tag}"


def decrypt_sensitive_data(cipher_text: str) -> str:
    """Verify HMAC tag before decrypting enc1 payloads; passes legacy unencrypted strings cleanly."""
    if not cipher_text or not isinstance(cipher_text, str):
        return ""
    if not cipher_text.startswith("enc1."):
        return cipher_text
    parts = cipher_text.split(".")
    if len(parts) != 4:
        raise ValueError("Malformed encrypted payload.")
    _, nonce_b64, ct_b64, tag = parts
    nonce = base64.urlsafe_b64decode(nonce_b64 + "=" * (-len(nonce_b64) % 4))
    ciphertext = base64.urlsafe_b64decode(ct_b64 + "=" * (-len(ct_b64) % 4))
    enc_key, mac_key = _derive_encryption_keys()
    expected_tag = hmac.new(mac_key, b"enc1|" + nonce + ciphertext, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(tag, expected_tag):
        raise ValueError("Encrypted payload integrity verification failed.")
    plain_bytes = _xor_keystream(enc_key, nonce, ciphertext)
    return plain_bytes.decode("utf-8")


def record_security_event(
    event_type: str,
    *,
    severity: str = "WARNING",
    client_ip: str = "unknown",
    path: str = "",
    details: str = "",
    persist_db: bool = False,
):
    safe_details = sanitize_sensitive_log_text(details)
    entry = {
        "event_type": str(event_type)[:60],
        "severity": str(severity)[:20],
        "client_ip": str(client_ip)[:64],
        "path": str(path)[:255],
        "details": safe_details,
        "timestamp": datetime.utcnow().isoformat(),
    }
    with _SECURITY_LOCK:
        SECURITY_EVENTS_BUFFER.appendleft(entry)
    security_logger.warning("[%s] %s ip=%s path=%s details=%s", severity, event_type, client_ip, path, safe_details)
    if persist_db:
        try:
            with SessionLocal() as sec_db:
                sec_db.add(SecurityEvent(
                    event_type=entry["event_type"],
                    severity=entry["severity"],
                    client_ip=entry["client_ip"],
                    path=entry["path"],
                    details=entry["details"],
                ))
                sec_db.commit()
        except Exception:
            pass


def _hash_session_token(clean_token: str) -> str:
    return hashlib.sha256(clean_token.encode("utf-8")).hexdigest()


def revoke_session_token(token: Optional[str], user_id: Optional[int] = None, db: Optional[Session] = None) -> bool:
    """Revoke an active bearer token both in-memory and in PostgreSQL."""
    if not token:
        return False
    clean_token = token.replace("Bearer ", "").strip()
    if not clean_token:
        return False
    tok_hash = _hash_session_token(clean_token)
    with _SECURITY_LOCK:
        REVOKED_TOKEN_HASHES.add(tok_hash)
    if db is not None:
        try:
            exists = db.query(RevokedToken).filter(RevokedToken.token_hash == tok_hash).first()
            if not exists:
                db.add(RevokedToken(
                    token_hash=tok_hash,
                    user_id=user_id,
                    expires_at=datetime.utcnow() + timedelta(days=31),
                ))
                db.commit()
        except Exception:
            pass
    return True

def hash_password(password: str) -> str:
    """Hash password securely using PBKDF2-HMAC-SHA256 with 260,000 iterations and 16-byte random salt."""
    if not password:
        return ""
    salt = secrets.token_hex(16)
    key = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 260000)
    return f"pbkdf2:sha256:260000${salt}${key.hex()}"

def verify_password(plain_password: str, stored_hash: str) -> bool:
    """Verify password against stored PBKDF2 hash or legacy plaintext with timing-safe comparison."""
    if not plain_password or not stored_hash:
        return False
    if stored_hash.startswith("pbkdf2:sha256:"):
        try:
            parts = stored_hash.split("$")
            if len(parts) != 3:
                return False
            _, salt, key_hex = parts
            computed_key = hashlib.pbkdf2_hmac("sha256", plain_password.encode("utf-8"), salt.encode("utf-8"), 260000)
            return hmac.compare_digest(computed_key.hex(), key_hex)
        except Exception:
            return False
    # Legacy plaintext fallback for existing prototype users (migrates to hash on next login)
    return hmac.compare_digest(plain_password, stored_hash)

def generate_session_token(user_id: int, username: str) -> str:
    """Generate a unique tamper-proof cryptographically signed HMAC-SHA256 bearer session token."""
    timestamp = int(time.time())
    nonce = secrets.token_hex(8)
    payload = f"{user_id}:{username}:{timestamp}:{nonce}"
    sig = hmac.new(SESSION_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()
    raw = f"{payload}:{sig}"
    return base64.urlsafe_b64encode(raw.encode()).decode()

def verify_session_token(token: str) -> Optional[int]:
    """Verify session token signature, revocation list, and 30-day expiration, returning authenticated user_id."""
    if not token:
        return None
    try:
        clean_token = token.replace("Bearer ", "").strip()
        if _hash_session_token(clean_token) in REVOKED_TOKEN_HASHES:
            return None
        raw = base64.urlsafe_b64decode(clean_token.encode()).decode()
        parts = raw.split(":")
        if len(parts) == 4:
            uid_str, uname, ts_str, sig = parts
            payload = f"{uid_str}:{uname}:{ts_str}"
        elif len(parts) == 5:
            uid_str, uname, ts_str, nonce, sig = parts
            payload = f"{uid_str}:{uname}:{ts_str}:{nonce}"
        else:
            return None
        expected_sig = hmac.new(SESSION_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        if time.time() - int(ts_str) > 30 * 86400:
            return None
        return int(uid_str)
    except Exception:
        return None

def find_user_by_identifier(db: Session, identifier: str) -> Optional[User]:
    """
    Search for a user flexibly and case-insensitively:
    - By email (e.g. name@domain.com)
    - By exact username
    - By username with or without '@' prefix (e.g. '@soubhagya' or 'soubhagya')
    """
    if not identifier:
        return None
    clean = identifier.strip()
    clean_lower = clean.lower()
    clean_no_at = clean.lstrip("@").lower()
    clean_with_at = f"@{clean_no_at}"

    return db.query(User).filter(
        (func.lower(User.email) == clean_lower) |
        (func.lower(User.username) == clean_lower) |
        (func.lower(User.username) == clean_no_at) |
        (func.lower(User.username) == clean_with_at)
    ).first()

def verify_ownership(target_user_id: int, authorization: Optional[str] = None) -> bool:
    """Enforce ownership check: verify caller token matches target_user_id to prevent IDOR and unauthorized data exposure."""
    if authorization:
        auth_uid = verify_session_token(authorization)
        if auth_uid is None:
            raise HTTPException(status_code=401, detail="Unauthorized: Invalid or expired session token.")
        if auth_uid != target_user_id:
            raise HTTPException(status_code=403, detail="Forbidden: You do not have permission to access another user's private data.")
    return True

def require_authenticated_ownership(target_user_id: int, authorization: Optional[str] = None) -> int:
    """Strictly require a valid bearer session token matching target_user_id for account/data controls."""
    if not authorization:
        raise HTTPException(status_code=401, detail="Unauthorized: Authentication required.")
    auth_uid = verify_session_token(authorization)
    if auth_uid is None:
        raise HTTPException(status_code=401, detail="Unauthorized: Invalid or expired session token.")
    if auth_uid != target_user_id:
        raise HTTPException(status_code=403, detail="Forbidden: You do not have permission to access another user's account or data.")
    return auth_uid

def _build_auth_session_payload(user: User, token: Optional[str] = None) -> Dict[str, Any]:
    """Build normalized authenticated session payload shared across login, OTP, and cross-device handoff."""
    session_token = token or generate_session_token(user.id, user.username)
    return {
        "id": user.id,
        "token": session_token,
        "username": user.username,
        "name": user.name or user.username,
        "email": user.email,
        "discipline": getattr(user, "discipline", "general") or "general",
        "role": getattr(user, "role", "student") or "student",
        "preferred_mode": getattr(user, "preferred_mode", "learn") or "learn",
        "preferred_language": getattr(user, "preferred_language", "en") or "en",
        "preferred_model": getattr(user, "preferred_model", "auto") or "auto",
        "preferred_theme": getattr(user, "preferred_theme", "light") or "light",
        "allow_model_improvement": bool(getattr(user, "allow_model_improvement", 1) if getattr(user, "allow_model_improvement", 1) is not None else 1),
        "save_calc_logs": bool(getattr(user, "save_calc_logs", 1) if getattr(user, "save_calc_logs", 1) is not None else 1),
    }

# ==========================================
# OTP Hashing & Rate Limiting Helpers
# ==========================================
OTP_SEND_ATTEMPTS: Dict[str, List[float]] = {}
OTP_VERIFY_ATTEMPTS: Dict[str, List[float]] = {}

def hash_otp_code(code: str) -> str:
    """Hash numeric OTP code using SHA-256 with server session secret."""
    return hashlib.sha256(f"{code.strip()}:{SESSION_SECRET}".encode("utf-8")).hexdigest()

def hash_handoff_code(code: str) -> str:
    """Hash one-time cross-device handoff code using SHA-256 with server session secret."""
    return hashlib.sha256(f"handoff:{code.strip()}:{SESSION_SECRET}".encode("utf-8")).hexdigest()

def _get_platform_links() -> Dict[str, Any]:
    web_url = (os.getenv("WEB_APP_URL", "https://engibot.pages.dev") or "https://engibot.pages.dev").strip().rstrip("/")
    mobile_download_url = (os.getenv("MOBILE_DOWNLOAD_URL", "") or "").strip()
    fingerprints_raw = (os.getenv("ANDROID_SHA256_FINGERPRINTS", "") or "").strip()
    fingerprints = [fp.strip() for fp in fingerprints_raw.split(",") if fp.strip()]
    return {
        "web_url": web_url,
        "mobile_scheme": "engibot",
        "android_package": "com.engibot.app",
        "ios_bundle_id": "com.engibot.app",
        "mobile_download_url": mobile_download_url,
        "android_sha256_fingerprints": fingerprints,
    }

def verify_stored_otp(candidate_code: str, stored_val: str) -> bool:
    """Verify OTP code supporting both hashed storage and legacy plaintext with timing-safe comparison."""
    if not candidate_code or not stored_val:
        return False
    if len(stored_val) == 64:
        cand_hash = hash_otp_code(candidate_code)
        return hmac.compare_digest(cand_hash, stored_val)
    return hmac.compare_digest(candidate_code.strip(), stored_val.strip())

def check_otp_send_rate_limit(email: str, max_requests: int = 3, window_seconds: int = 600):
    """Enforce maximum 3 OTP send requests per 10 minutes per email address."""
    clean_email = email.lower().strip()
    now = time.time()
    history = [t for t in OTP_SEND_ATTEMPTS.get(clean_email, []) if now - t < window_seconds]
    if len(history) >= max_requests:
        cooldown = int(window_seconds - (now - history[0]))
        raise HTTPException(
            status_code=429,
            detail=f"Too many verification requests. Please wait {cooldown} seconds before requesting another code."
        )
    history.append(now)
    OTP_SEND_ATTEMPTS[clean_email] = history

def check_otp_verify_rate_limit(email: str, max_attempts: int = 5, window_seconds: int = 600):
    """Enforce maximum 5 verification attempts per 10 minutes to prevent brute-force attacks."""
    clean_email = email.lower().strip()
    now = time.time()
    history = [t for t in OTP_VERIFY_ATTEMPTS.get(clean_email, []) if now - t < window_seconds]
    if len(history) >= max_attempts:
        raise HTTPException(
            status_code=429,
            detail="Too many incorrect verification attempts. For your security, this code has been locked. Please request a new code."
        )
    history.append(now)
    OTP_VERIFY_ATTEMPTS[clean_email] = history

def reset_otp_verify_rate_limit(email: str):
    """Reset failed verification attempts upon successful verification."""
    OTP_VERIFY_ATTEMPTS.pop(email.lower().strip(), None)

# ==========================================
# Persistent Object Storage (S3 / R2)
# ==========================================
S3_BUCKET = os.getenv("S3_BUCKET", "").strip()
AWS_ACCESS_KEY_ID = os.getenv("AWS_ACCESS_KEY_ID", "").strip()
AWS_SECRET_ACCESS_KEY = os.getenv("AWS_SECRET_ACCESS_KEY", "").strip()
AWS_REGION = os.getenv("AWS_REGION", "us-east-1").strip()
S3_ENDPOINT_URL = os.getenv("S3_ENDPOINT_URL", "").strip()
S3_PUBLIC_DOMAIN = os.getenv("S3_PUBLIC_DOMAIN", "").strip()

def upload_to_object_storage(file_bytes: bytes, file_name: str, content_type: str = "application/octet-stream") -> Optional[str]:
    """Upload file to S3 / Cloudflare R2 / Supabase Storage if configured, returning public HTTPS URL."""
    if not S3_BUCKET or not AWS_ACCESS_KEY_ID or not AWS_SECRET_ACCESS_KEY:
        return None
    try:
        kwargs = {
            "service_name": "s3",
            "aws_access_key_id": AWS_ACCESS_KEY_ID,
            "aws_secret_access_key": AWS_SECRET_ACCESS_KEY,
            "region_name": AWS_REGION
        }
        if S3_ENDPOINT_URL:
            kwargs["endpoint_url"] = S3_ENDPOINT_URL
        s3_client = boto3.client(**kwargs)
        s3_client.put_object(
            Bucket=S3_BUCKET,
            Key=file_name,
            Body=file_bytes,
            ContentType=content_type
        )
        if S3_PUBLIC_DOMAIN:
            return f"https://{S3_PUBLIC_DOMAIN.rstrip('/')}/{file_name}"
        if S3_ENDPOINT_URL:
            return f"{S3_ENDPOINT_URL.rstrip('/')}/{S3_BUCKET}/{file_name}"
        return f"https://{S3_BUCKET}.s3.{AWS_REGION}.amazonaws.com/{file_name}"
    except Exception as e:
        print(f"[OBJECT STORAGE ERROR] Could not upload {file_name} to S3: {e}")
        return None

# ==========================================
# Edge Security: WAF, DDoS Rate Limiter, Brute-Force Protection & Security Headers
# ==========================================
LOGIN_ATTEMPT_HISTORY: Dict[str, List[float]] = {}
_RATE_LIMITER_LOCK = threading.Lock()
_RATE_LIMIT_BUCKETS: Dict[str, deque] = {}

_WAF_PROBE_PREFIXES = (
    "/.env", "/.git", "/.aws", "/.svn", "/.htaccess", "/.htpasswd",
    "/wp-admin", "/wp-login", "/wp-content", "/phpmyadmin", "/pma",
    "/actuator", "/cgi-bin", "/server-status", "/etc/passwd", "/win.ini",
)
_WAF_SCANNER_UAS = ("sqlmap", "nikto", "nmap", "masscan", "zgrab", "gobuster", "dirbuster", "wfuzz", "hydra")


def _extract_client_ip(headers_map: Any, direct_host: Optional[str] = None) -> str:
    try:
        cf_ip = headers_map.get("cf-connecting-ip") if headers_map else None
        if cf_ip and str(cf_ip).strip():
            return str(cf_ip).strip()[:64]
        xff = headers_map.get("x-forwarded-for") if headers_map else None
        if xff and str(xff).strip():
            first_ip = str(xff).split(",")[0].strip()
            if first_ip:
                return first_ip[:64]
    except Exception:
        pass
    return (direct_host or "unknown")[:64]


def check_waf_request(method: str, path: str, query: str = "", user_agent: str = "") -> tuple:
    """Inspect URL path, query string, and scanner User-Agent (never blocks legitimate chat prompts)."""
    raw_combined = f"{path or ''}?{query or ''}"
    decoded = unquote(raw_combined).lower()
    ua_lower = (user_agent or "").lower()

    if "\x00" in raw_combined or "\x00" in decoded:
        return True, "Null byte injection detected"
    if "../" in decoded or "..\\" in decoded or "/.." in decoded:
        return True, "Path traversal sequence detected"
    path_lower = unquote(path or "").lower()
    if any(path_lower.startswith(prefix) or prefix in path_lower for prefix in _WAF_PROBE_PREFIXES):
        return True, "Prohibited probe path targeted"
    if any(sig in ua_lower for sig in _WAF_SCANNER_UAS):
        return True, "Automated attack scanner blocked"
    return False, ""


def _classify_rate_tier(path: str) -> Optional[tuple]:
    p = (path or "").lower()
    if p in ("/", "/api/health", "/api/model/status", "/privacy", "/.well-known/assetlinks.json", "/.well-known/apple-app-site-association"):
        return None
    if p.startswith(("/api/login", "/api/register", "/api/otp/", "/api/auth/", "/api/admin/login/")):
        return ("auth", 25, 60)
    if p in ("/api/chat", "/api/chat/stream", "/api/image/generate", "/api/upload"):
        return ("compute", 35, 60)
    if p.startswith("/api/"):
        return ("api", 180, 60)
    return None


def check_ddos_rate_limit(client_ip: str, path: str) -> tuple:
    """Sliding-window IP rate limiter protecting API tiers from automated floods."""
    tier_info = _classify_rate_tier(path)
    if not tier_info:
        return True, 0, 0, 0
    tier_name, limit, window = tier_info
    now = time.time()
    key = f"{tier_name}:{client_ip}"
    with _RATE_LIMITER_LOCK:
        if len(_RATE_LIMIT_BUCKETS) > 5000:
            stale = [k for k, dq in _RATE_LIMIT_BUCKETS.items() if not dq or (now - dq[-1]) > window]
            for k in stale:
                _RATE_LIMIT_BUCKETS.pop(k, None)
        dq = _RATE_LIMIT_BUCKETS.get(key)
        if dq is None:
            dq = deque()
            _RATE_LIMIT_BUCKETS[key] = dq
        while dq and (now - dq[0]) >= window:
            dq.popleft()
        if len(dq) >= limit:
            retry_after = max(1, int(window - (now - dq[0])))
            return False, limit, 0, retry_after
        dq.append(now)
        remaining = max(0, limit - len(dq))
        return True, limit, remaining, 0


def check_login_rate_limit(identifier: str, client_ip: str = "unknown", max_failures: int = 10, window_seconds: int = 600):
    key = f"{identifier.lower().strip()}:{client_ip}"
    now = time.time()
    attempts = [t for t in LOGIN_ATTEMPT_HISTORY.get(key, []) if now - t < window_seconds]
    if len(attempts) >= max_failures:
        cooldown = max(1, int(window_seconds - (now - attempts[0])))
        record_security_event("AUTH_LOCKOUT", severity="WARNING", client_ip=client_ip, path="/api/login", details=f"Login temporarily locked ({cooldown}s remaining)")
        raise HTTPException(
            status_code=429,
            detail=f"Too many failed sign-in attempts. Please wait {cooldown} seconds before trying again."
        )


def record_login_failure(identifier: str, client_ip: str = "unknown", window_seconds: int = 600):
    key = f"{identifier.lower().strip()}:{client_ip}"
    now = time.time()
    attempts = [t for t in LOGIN_ATTEMPT_HISTORY.get(key, []) if now - t < window_seconds]
    attempts.append(now)
    LOGIN_ATTEMPT_HISTORY[key] = attempts
    with _SECURITY_LOCK:
        SECURITY_METRICS["auth_failures"] += 1


def reset_login_rate_limit(identifier: str, client_ip: str = "unknown"):
    LOGIN_ATTEMPT_HISTORY.pop(f"{identifier.lower().strip()}:{client_ip}", None)


def apply_security_headers(headers: Any, path: str, is_https: bool = False):
    headers["X-Content-Type-Options"] = "nosniff"
    headers["X-Frame-Options"] = "DENY"
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    headers["Permissions-Policy"] = "camera=(), microphone=(self), geolocation=(), payment=()"
    headers["X-XSS-Protection"] = "1; mode=block"
    if is_https:
        headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload"
    p = (path or "").lower()
    if p.startswith(("/api/auth", "/api/admin", "/api/user")) or p in ("/api/login", "/api/register", "/api/otp/verify"):
        headers["Cache-Control"] = "no-store, max-age=0"


# API Setup
@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield

app = FastAPI(title="EngiBot API", lifespan=lifespan)


@app.middleware("http")
async def edge_security_middleware(request: Request, call_next):
    request_id = secrets.token_hex(8)
    started = time.time()
    path = request.url.path or "/"
    query = request.url.query or ""
    client_ip = _extract_client_ip(request.headers, request.client.host if request.client else None)
    user_agent = request.headers.get("user-agent", "")
    is_https = (request.headers.get("x-forwarded-proto", "") or request.url.scheme or "").lower() == "https"

    with _SECURITY_LOCK:
        SECURITY_METRICS["total_requests"] += 1

    if request.method != "OPTIONS":
        # 1. Request Payload Size Guard
        content_len_raw = request.headers.get("content-length")
        if content_len_raw and content_len_raw.isdigit():
            max_bytes = 38 * 1024 * 1024 if path == "/api/upload" else 2 * 1024 * 1024
            if int(content_len_raw) > max_bytes:
                resp = JSONResponse(status_code=413, content={"detail": "Request payload exceeds maximum allowed size."})
                apply_security_headers(resp.headers, path, is_https)
                resp.headers["X-Request-ID"] = request_id
                return resp

        # 2. Application WAF Inspection
        waf_blocked, waf_reason = check_waf_request(request.method, path, query, user_agent)
        if waf_blocked:
            with _SECURITY_LOCK:
                SECURITY_METRICS["waf_blocked"] += 1
            record_security_event("WAF_BLOCK", severity="WARNING", client_ip=client_ip, path=path, details=waf_reason)
            resp = JSONResponse(status_code=403, content={"detail": "Blocked by security policy."})
            apply_security_headers(resp.headers, path, is_https)
            resp.headers["X-Request-ID"] = request_id
            return resp

        # 3. DDoS / Sliding-Window Rate Limiter
        allowed, limit, remaining, retry_after = check_ddos_rate_limit(client_ip, path)
        if not allowed:
            with _SECURITY_LOCK:
                SECURITY_METRICS["rate_limited"] += 1
            record_security_event("RATE_LIMIT", severity="WARNING", client_ip=client_ip, path=path, details=f"Rate limit exceeded (retry in {retry_after}s)")
            resp = JSONResponse(status_code=429, content={"detail": f"Rate limit exceeded. Please retry in {retry_after} seconds."})
            apply_security_headers(resp.headers, path, is_https)
            resp.headers["Retry-After"] = str(retry_after)
            resp.headers["X-RateLimit-Limit"] = str(limit)
            resp.headers["X-RateLimit-Remaining"] = "0"
            resp.headers["X-Request-ID"] = request_id
            return resp
    else:
        limit, remaining = 0, 0

    try:
        response = await call_next(request)
    except Exception as exc:
        with _SECURITY_LOCK:
            SECURITY_METRICS["server_errors"] += 1
        record_security_event("UNHANDLED_ERROR", severity="CRITICAL", client_ip=client_ip, path=path, details=str(exc))
        detail_msg = "Internal server error." if is_production_env() else sanitize_sensitive_log_text(exc)
        response = JSONResponse(status_code=500, content={"detail": detail_msg})

    elapsed_ms = int((time.time() - started) * 1000)
    if elapsed_ms >= 5000 and path != "/api/chat/stream":
        record_security_event("SLOW_REQUEST", severity="INFO", client_ip=client_ip, path=path, details=f"Elapsed {elapsed_ms}ms")

    apply_security_headers(response.headers, path, is_https)
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Response-Time-Ms"] = str(elapsed_ms)
    if limit > 0:
        response.headers["X-RateLimit-Limit"] = str(limit)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
    return response

# Restricted Production CORS Configuration
raw_allowed_origins = os.getenv("ALLOWED_ORIGINS", "").strip()
ALLOWED_ORIGINS = [orig.strip() for orig in raw_allowed_origins.split(",") if orig.strip()]
if not ALLOWED_ORIGINS:
    ALLOWED_ORIGINS = [
        "https://engibot.pages.dev",
        "https://engibot.vercel.app",
        "https://engibot-frontend.onrender.com",
        "http://localhost:5173",
        "http://localhost:3000",
        "http://localhost:8081",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:8081",
    ]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=r"https://.*\.pages\.dev|https://.*\.vercel\.app|https://.*\.onrender\.com",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")
app.mount("/api/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="api_uploads")

class UserLogin(BaseModel):
    username: str
    password: str

class HandoffCreateRequest(BaseModel):
    user_id: int
    conversation_id: Optional[int] = None
    target_platform: Optional[str] = "mobile"

class HandoffExchangeRequest(BaseModel):
    code: str

class UserRegister(BaseModel):
    name: str
    dob: str
    phone_number: str
    email: Optional[str] = None
    username: str
    password: str
    discipline: Optional[str] = "general"
    preferred_mode: Optional[str] = "learn"

class RegisterSendOTPRequest(BaseModel):
    name: str
    dob: str
    phone_number: str
    email: str
    username: str
    password: str
    discipline: Optional[str] = "general"
    preferred_mode: Optional[str] = "learn"

class RegisterVerifyOTPRequest(BaseModel):
    name: str
    dob: str
    phone_number: str
    email: str
    username: str
    password: str
    discipline: Optional[str] = "general"
    preferred_mode: Optional[str] = "learn"
    otp_code: str

class OTPRequest(BaseModel):
    email: str

class OTPVerify(BaseModel):
    email: str
    otp_code: str

class ForgotPasswordSendRequest(BaseModel):
    email: str

class ForgotPasswordResetRequest(BaseModel):
    email: str
    otp_code: str
    new_password: str

class AdminOTPRequest(BaseModel):
    email: str

class AdminOTPVerifyRequest(BaseModel):
    email: str
    otp_code: str

class AdminMFAVerifyRequest(BaseModel):
    email: str
    mfa_token: str
    mfa_code: str

class UserStatusUpdateRequest(BaseModel):
    is_active: int

class UploadRequest(BaseModel):
    file_name: str
    file_type: str  # 'image', 'video', 'file'
    mime_type: Optional[str] = None
    data_base64: str
    user_id: Optional[int] = None

class ChatRequest(BaseModel):
    user_id: int
    message: str
    discipline: str
    system_instruction: Optional[str] = ""
    mode: Optional[str] = "learn"
    language: Optional[str] = "en"
    conversation_id: Optional[int] = None
    attachment_url: Optional[str] = None
    attachment_type: Optional[str] = None  # 'image', 'video', 'file'
    file_name: Optional[str] = None
    file_size: Optional[int] = None
    file_text: Optional[str] = None
    model_provider: Optional[str] = "auto"
    custom_model_id: Optional[str] = None
    custom_api_key: Optional[str] = None
    custom_provider: Optional[str] = None

class ImageGenerateRequest(BaseModel):
    prompt: str
    style: Optional[str] = "schematic"
    discipline: Optional[str] = "general"
    width: Optional[int] = 1400
    height: Optional[int] = 900
    research_model: Optional[str] = "auto"
    conversation_id: Optional[int] = None
    user_id: Optional[int] = None

class ProfileUpdate(BaseModel):
    user_id: int
    name: Optional[str] = None
    role: Optional[str] = "student"
    university: Optional[str] = "BPUT"
    semester: Optional[int] = 5
    discipline: Optional[str] = "general"
    experience_years: Optional[int] = 0
    preferred_mode: Optional[str] = "learn"
    preferred_language: Optional[str] = "en"
    preferred_model: Optional[str] = None
    preferred_theme: Optional[str] = None
    allow_model_improvement: Optional[bool] = None
    save_calc_logs: Optional[bool] = None

class AccountUpdateRequest(BaseModel):
    user_id: int
    name: Optional[str] = None
    university: Optional[str] = None
    semester: Optional[int] = None
    experience_years: Optional[int] = None
    allow_model_improvement: Optional[bool] = None
    save_calc_logs: Optional[bool] = None

class ChangePasswordRequest(BaseModel):
    user_id: int
    current_password: str
    new_password: str

class ClearUserDataRequest(BaseModel):
    user_id: int
    scope: str = "chats"  # 'chats' | 'calc_logs' | 'all_activity'

class DeleteAccountRequest(BaseModel):
    user_id: int
    password: str
    confirm_text: str

class BeamBendingRequest(BaseModel):
    user_id: Optional[int] = None
    conversation_id: Optional[int] = None
    beam_type: str = "ssb"
    load_type: str = "udl"
    span_m: float
    load_val: float
    load_pos_m: Optional[float] = 0.0

class CableSizingRequest(BaseModel):
    user_id: Optional[int] = None
    conversation_id: Optional[int] = None
    power_kw: float
    voltage_v: float = 415.0
    length_m: float
    power_factor: Optional[float] = 0.85
    is_three_phase: Optional[bool] = True
    conductor: Optional[str] = "aluminum"
    insulation: Optional[str] = "xlpe"
    max_drop_pct: Optional[float] = 3.0

class CircuitAnalysisRequest(BaseModel):
    user_id: Optional[int] = None
    conversation_id: Optional[int] = None
    circuit_mode: str = "series_rlc"
    resistance_ohms: float
    inductance_mh: Optional[float] = 0.0
    capacitance_uf: Optional[float] = 0.0
    frequency_hz: Optional[float] = 50.0
    voltage_v: Optional[float] = 230.0

class AlgoComplexityRequest(BaseModel):
    user_id: Optional[int] = None
    conversation_id: Optional[int] = None
    algorithm: str = "bubble_sort"
    raw_array: List[int]

class StressStrainRequest(BaseModel):
    user_id: Optional[int] = None
    conversation_id: Optional[int] = None
    force_kn: float
    shape: str = "circular"
    dim1_mm: float
    dim2_mm: Optional[float] = 0.0
    orig_length_m: Optional[float] = 1.0
    delta_l_mm: Optional[float] = 0.0
    yield_strength_mpa: Optional[float] = 250.0

class UnitConvertRequest(BaseModel):
    user_id: Optional[int] = None
    conversation_id: Optional[int] = None
    category: str = "force"
    value: float
    from_unit: str
    to_unit: str

class ExamPYQRequest(BaseModel):
    discipline: str
    university: str = "BPUT"
    semester: int = 5
    subject: Optional[str] = None
    unit_module: Optional[str] = None

class ExamQuizRequest(BaseModel):
    discipline: str
    topic: str
    num_questions: Optional[int] = 5

class EscalationRequest(BaseModel):
    user_id: int
    conversation_id: Optional[int] = None
    discipline: str
    question_summary: str

class ConversationCreate(BaseModel):
    user_id: int
    discipline: str = "general"
    title: Optional[str] = "New Chat"

class ConversationUpdate(BaseModel):
    title: str

# Prohibited dangerous executable extensions
DANGEROUS_EXTENSIONS = {
    ".exe", ".bat", ".cmd", ".sh", ".dll", ".so", ".vbs", ".msi", 
    ".php", ".phtml", ".jsp", ".asp", ".aspx", ".cgi", ".jar", ".scr"
}

# Permitted safe extensions
ALLOWED_EXTENSIONS = {
    ".jpg", ".jpeg", ".png", ".gif", ".webp",
    ".pdf", ".txt", ".csv", ".docx", ".xlsx", ".pptx",
    ".py", ".c", ".cpp", ".java", ".js", ".ts", ".json", ".md",
    ".mp4", ".webm"
}

@app.post("/api/upload")
def upload_file(req: UploadRequest, authorization: Optional[str] = Header(None)):
    if authorization and verify_session_token(authorization) is None:
        raise HTTPException(status_code=401, detail="Unauthorized: Invalid or expired session token.")
    try:
        raw_b64 = req.data_base64
        if "," in raw_b64:
            _, raw_b64 = raw_b64.split(",", 1)
        
        file_bytes = base64.b64decode(raw_b64)
        
        # Max file size limit: 25MB
        if len(file_bytes) > 25 * 1024 * 1024:
            raise HTTPException(status_code=400, detail="File size exceeds maximum allowed limit of 25MB.")

        # Path traversal protection and filename sanitization
        original_name = req.file_name.strip()
        base_name = os.path.basename(original_name)
        file_ext = os.path.splitext(base_name)[1].lower()

        if file_ext in DANGEROUS_EXTENSIONS:
            raise HTTPException(status_code=400, detail=f"File extension '{file_ext}' is strictly prohibited for security reasons.")

        if file_ext not in ALLOWED_EXTENSIONS:
            raise HTTPException(status_code=400, detail=f"File type '{file_ext}' is not supported. Please upload supported images, documents, or engineering files.")

        # Magic byte verification for binary file integrity
        if file_ext in {".jpg", ".jpeg"}:
            if not file_bytes.startswith(b"\xff\xd8\xff"):
                raise HTTPException(status_code=400, detail="File content does not match a valid JPEG image.")
        elif file_ext == ".png":
            if not file_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
                raise HTTPException(status_code=400, detail="File content does not match a valid PNG image.")
        elif file_ext == ".gif":
            if not (file_bytes.startswith(b"GIF87a") or file_bytes.startswith(b"GIF89a")):
                raise HTTPException(status_code=400, detail="File content does not match a valid GIF image.")
        elif file_ext == ".pdf":
            if not file_bytes.startswith(b"%PDF"):
                raise HTTPException(status_code=400, detail="File content does not match a valid PDF document.")

        safe_name = re.sub(r'[^a-zA-Z0-9_\.-]', '_', base_name).lstrip(".")
        if not safe_name:
            safe_name = f"attachment{file_ext}"
        timestamp_prefix = int(datetime.utcnow().timestamp())
        unique_name = f"{timestamp_prefix}_{secrets.token_hex(4)}_{safe_name}"
        
        # Attempt persistent cloud object storage first (S3 / R2)
        s3_url = upload_to_object_storage(file_bytes, unique_name, req.mime_type or "application/octet-stream")
        if s3_url:
            file_url = s3_url
        else:
            file_path = UPLOAD_DIR / unique_name
            with open(file_path, "wb") as f:
                f.write(file_bytes)
            file_url = f"/uploads/{unique_name}"
            
        return {
            "status": "success",
            "file_url": file_url,
            "file_name": safe_name,
            "file_type": req.file_type,
            "file_size": len(file_bytes),
            "storage": "s3" if s3_url else "local_ephemeral"
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"[UPLOAD ERROR] {e}")
        raise HTTPException(status_code=500, detail=f"Failed to process upload: {str(e)}")

@app.post("/api/register")
def register(auth: UserRegister, db: Session = Depends(get_db)):
    if db.query(User).filter(User.username == auth.username).first():
        raise HTTPException(status_code=400, detail="Username already registered")
    if not auth.password or len(auth.password.strip()) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters long.")
        
    email_clean = auth.email.strip().lower() if auth.email else None
    if email_clean:
        if not re.match(r"^[^@]+@[^@]+\.[^@]+$", email_clean):
            raise HTTPException(status_code=400, detail="Invalid email format")
        if db.query(User).filter(User.email == email_clean).first():
            raise HTTPException(status_code=400, detail="Email is already registered")

    try:
        dob_date = datetime.strptime(auth.dob, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Use YYYY-MM-DD")
        
    today = date.today()
    age = today.year - dob_date.year - ((today.month, today.day) < (dob_date.month, dob_date.day))
    
    if age < 18:
        raise HTTPException(status_code=400, detail="You must be at least 18 years old to register.")

    normalized_mode = "work" if (auth.preferred_mode or "").strip().lower() == "work" else "learn"
    new_user = User(
        name=auth.name,
        dob=dob_date,
        phone_number=auth.phone_number,
        email=email_clean,
        username=auth.username,
        password=hash_password(auth.password.strip()),
        discipline=auth.discipline or "general",
        preferred_mode=normalized_mode
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    return _build_auth_session_payload(new_user)

@app.post("/api/register/send-otp")
def register_send_otp(req: RegisterSendOTPRequest, db: Session = Depends(get_db)):
    username_clean = req.username.strip()
    if not username_clean:
        raise HTTPException(status_code=400, detail="Please choose a username.")
    if db.query(User).filter(User.username == username_clean).first():
        raise HTTPException(status_code=400, detail=f"Username '{username_clean}' is already taken. Please choose another username.")

    email_clean = req.email.strip().lower()
    if not email_clean or not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email_clean):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if db.query(User).filter(User.email == email_clean).first():
        raise HTTPException(status_code=400, detail="This email is already registered. Please sign in instead.")

    if not req.password or len(req.password.strip()) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters long.")

    try:
        dob_date = datetime.strptime(req.dob, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Use YYYY-MM-DD.")

    today = date.today()
    age = today.year - dob_date.year - ((today.month, today.day) < (dob_date.month, dob_date.day))
    if age < 18:
        raise HTTPException(status_code=400, detail="You must be at least 18 years old to register.")

    # Rate limit OTP send requests (max 3 per 10 minutes)
    check_otp_send_rate_limit(email_clean)

    # Generate 6-digit numeric OTP
    otp_code = f"{secrets.randbelow(900000) + 100000}"
    expires_at = datetime.utcnow() + timedelta(minutes=10)

    # Invalidate old unused OTPs for this email
    db.query(EmailOTP).filter(
        EmailOTP.email == email_clean,
        EmailOTP.is_used == 0
    ).update({"is_used": 2})

    # Send email directly
    mail_result = send_otp_email(email_clean, otp_code)
    is_demo_mode = False

    if not mail_result.get("sent"):
        err = mail_result.get("error", "")
        is_demo_mode = True
        print(f"\n[REGISTRATION DEMO OTP] Email delivery unavailable ({err}). Verification Code for {email_clean} is: {otp_code}\n")

    new_otp = EmailOTP(
        email=email_clean,
        otp_code=hash_otp_code(otp_code),
        expires_at=expires_at,
        is_used=0
    )
    db.add(new_otp)
    db.commit()

    if is_demo_mode:
        reason = "Render Cloud notice" if "101" in str(mail_result.get("error", "")) else "Demo Mode"
        return {
            "status": "success",
            "message": f"{reason}: Verification code is {otp_code} (Auto-filled below).",
            "email": email_clean,
            "demo_otp": otp_code
        }

    return {
        "status": "success",
        "message": f"Verification code sent to {email_clean}. Please check your mail inbox.",
        "email": email_clean
    }

@app.post("/api/register/verify-otp")
def register_verify_otp(req: RegisterVerifyOTPRequest, db: Session = Depends(get_db)):
    email_clean = req.email.strip().lower()
    code_clean = req.otp_code.strip()

    if not email_clean or not code_clean:
        raise HTTPException(status_code=400, detail="Email and verification code are required.")

    now = datetime.utcnow()
    candidates = db.query(EmailOTP).filter(
        EmailOTP.email == email_clean,
        EmailOTP.is_used == 0,
        EmailOTP.expires_at >= now
    ).order_by(EmailOTP.id.desc()).all()

    otp_record = None
    for cand in candidates:
        if verify_stored_otp(code_clean, cand.otp_code):
            otp_record = cand
            break

    if not otp_record:
        check_otp_verify_rate_limit(email_clean)
        raise HTTPException(status_code=400, detail="Invalid or expired verification code. Please request a new code.")

    reset_otp_verify_rate_limit(email_clean)
    otp_record.is_used = 1
    db.commit()

    username_clean = req.username.strip()
    if db.query(User).filter(User.username == username_clean).first():
        raise HTTPException(status_code=400, detail=f"Username '{username_clean}' is already registered.")
    if db.query(User).filter(User.email == email_clean).first():
        raise HTTPException(status_code=400, detail="This email is already registered.")

    try:
        dob_date = datetime.strptime(req.dob, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Use YYYY-MM-DD.")

    new_user = User(
        name=req.name.strip(),
        dob=dob_date,
        phone_number=req.phone_number.strip(),
        email=email_clean,
        username=username_clean,
        password=hash_password(req.password.strip()),
        discipline=req.discipline or "general",
        preferred_mode=("work" if (req.preferred_mode or "").strip().lower() == "work" else "learn"),
        preferred_language="en"
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    return _build_auth_session_payload(new_user)

@app.post("/api/login")
def login(auth: UserLogin, req: Request, db: Session = Depends(get_db)):
    clean_identifier = auth.username.strip()
    client_ip = _extract_client_ip(req.headers, req.client.host if req.client else None)
    check_login_rate_limit(clean_identifier, client_ip)
    user = find_user_by_identifier(db, clean_identifier)
    if not user or not verify_password(auth.password.strip(), user.password):
        record_login_failure(clean_identifier, client_ip)
        raise HTTPException(status_code=401, detail="Invalid username/email or password")

    if getattr(user, "is_active", 1) == 0:
        raise HTTPException(status_code=403, detail="Your account has been suspended by an administrator. Please contact support.")

    reset_login_rate_limit(clean_identifier, client_ip)

    # Upgrade legacy plaintext password to secure PBKDF2 hash upon successful login
    if not str(user.password).startswith("pbkdf2:sha256:"):
        user.password = hash_password(auth.password.strip())
        db.commit()

    return _build_auth_session_payload(user)


@app.post("/api/auth/logout")
def logout_session(authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    """Revoke active session bearer token server-side on logout."""
    if not authorization:
        return {"status": "success", "revoked": False}
    auth_uid = verify_session_token(authorization)
    revoked = revoke_session_token(authorization, user_id=auth_uid, db=db)
    if revoked:
        record_security_event("TOKEN_REVOKED", severity="INFO", details=f"User {auth_uid or 'unknown'} revoked session token")
    return {"status": "success", "revoked": revoked}

@app.post("/api/auth/forgot-password/send-otp")
def forgot_password_send_otp(req: ForgotPasswordSendRequest, db: Session = Depends(get_db)):
    email_clean = req.email.strip().lower()
    if not email_clean or not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email_clean):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    user = db.query(User).filter(User.email == email_clean).first()
    if not user:
        raise HTTPException(
            status_code=404,
            detail="No account found with this email address. Please check your email or create a new account."
        )

    # Invalidate previous unused reset OTPs for this email
    db.query(EmailOTP).filter(
        EmailOTP.email == email_clean,
        EmailOTP.is_used == 0
    ).update({"is_used": 2})

    check_otp_send_rate_limit(email_clean)

    otp_code = f"{secrets.randbelow(900000) + 100000}"
    expires_at = datetime.utcnow() + timedelta(minutes=10)

    db_otp = EmailOTP(
        email=email_clean,
        otp_code=hash_otp_code(otp_code),
        expires_at=expires_at,
        is_used=0
    )
    db.add(db_otp)
    db.commit()

    # Dispatch email
    mail_res = send_otp_email(email_clean, otp_code)
    
    return {
        "status": "success",
        "message": f"Password reset verification code sent to {email_clean}. Please check your email.",
        "email": email_clean
    }

@app.post("/api/auth/forgot-password/reset")
def forgot_password_reset(req: ForgotPasswordResetRequest, db: Session = Depends(get_db)):
    email_clean = req.email.strip().lower()
    code_clean = req.otp_code.strip()
    new_password = req.new_password.strip()

    if not email_clean or not code_clean or not new_password:
        raise HTTPException(status_code=400, detail="All fields (email, code, new password) are required.")

    if len(new_password) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters long.")

    user = db.query(User).filter(User.email == email_clean).first()
    if not user:
        raise HTTPException(status_code=404, detail="User account not found.")

    # Validate OTP
    now = datetime.utcnow()
    candidates = db.query(EmailOTP).filter(
        EmailOTP.email == email_clean,
        EmailOTP.is_used == 0,
        EmailOTP.expires_at >= now
    ).order_by(EmailOTP.id.desc()).all()

    otp_record = None
    for cand in candidates:
        if verify_stored_otp(code_clean, cand.otp_code):
            otp_record = cand
            break

    if not otp_record:
        check_otp_verify_rate_limit(email_clean)
        raise HTTPException(status_code=400, detail="Invalid or expired verification code. Please request a new code.")

    reset_otp_verify_rate_limit(email_clean)
    # Mark OTP as used
    otp_record.is_used = 1
    # Update password with secure PBKDF2 hash
    user.password = hash_password(new_password)
    db.commit()
    db.refresh(user)

    token = generate_session_token(user.id, user.username)
    return {
        "status": "success",
        "message": "Password reset successfully! You can now sign in with your new password.",
        "token": token,
        "user": {
            "id": user.id,
            "username": user.username,
            "name": user.name,
            "email": user.email,
            "discipline": getattr(user, "discipline", "general") or "general",
            "role": getattr(user, "role", "student") or "student",
            "preferred_mode": getattr(user, "preferred_mode", "learn") or "learn"
        }
    }

@app.post("/api/otp/send")
def send_otp(request: OTPRequest, db: Session = Depends(get_db)):
    identifier = request.email.strip()
    if not identifier:
        raise HTTPException(status_code=400, detail="Please enter your email address or username.")

    # Flexible case-insensitive lookup by email or username
    user = find_user_by_identifier(db, identifier)
    if not user:
        raise HTTPException(
            status_code=404,
            detail="No account registered with this email address or username. Please click 'Create one now' to register your account."
        )

    if getattr(user, "is_active", 1) == 0:
        raise HTTPException(status_code=403, detail="Your account has been suspended by an administrator.")

    target_email = (user.email if user and user.email else identifier).strip().lower()
    if not target_email or not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", target_email):
        raise HTTPException(
            status_code=400,
            detail=f"User account '{user.username}' does not have an email address associated. Please sign in using your password in the Password tab."
        )

    # Invalidate old unused OTPs for this email to keep clean
    db.query(EmailOTP).filter(
        EmailOTP.email == target_email,
        EmailOTP.is_used == 0
    ).update({"is_used": 2}) # 2 = superseded

    # Rate limit OTP send requests (max 3 per 10 minutes)
    check_otp_send_rate_limit(target_email)

    # Generate 6-digit numeric OTP
    otp_code = f"{secrets.randbelow(900000) + 100000}"
    expires_at = datetime.utcnow() + timedelta(minutes=10)

    # Send email directly to the user's mail ID
    mail_result = send_otp_email(target_email, otp_code)
    is_demo_mode = False

    if not mail_result.get("sent"):
        err = mail_result.get("error", "")
        # If Render blocks outbound SMTP (Errno 101 Network is unreachable) or SMTP not configured,
        # gracefully fall back to Demo Mode with the code so user is never blocked!
        is_demo_mode = True
        print(f"\n[DEMO MODE OTP] Email delivery unavailable ({err}). Verification Code for {target_email} is: {otp_code}\n")

    # Save to database with secure hash
    new_otp = EmailOTP(
        email=target_email,
        otp_code=hash_otp_code(otp_code),
        expires_at=expires_at,
        is_used=0
    )
    db.add(new_otp)
    db.commit()

    if is_demo_mode:
        reason = "Render Cloud notice (Outbound SMTP blocked on free tier)" if "101" in str(mail_result.get("error", "")) else "Demo Mode"
        return {
            "status": "success",
            "message": f"{reason}: Verification code is {otp_code} (Auto-filled below).",
            "email": target_email,
            "demo_otp": otp_code
        }

    return {
        "status": "success",
        "message": f"Verification code sent to {target_email}. Please check your mail inbox.",
        "email": target_email
    }

@app.post("/api/otp/verify")
def verify_otp(request: OTPVerify, db: Session = Depends(get_db)):
    identifier = request.email.strip()
    code_clean = request.otp_code.strip()

    if not identifier or not code_clean:
        raise HTTPException(status_code=400, detail="Email and OTP code are required.")

    user = find_user_by_identifier(db, identifier)
    target_email = (user.email if user and user.email else identifier).strip().lower()

    # Find matching valid OTP
    now = datetime.utcnow()
    candidates = db.query(EmailOTP).filter(
        (func.lower(EmailOTP.email) == target_email) | (func.lower(EmailOTP.email) == identifier.lower()),
        EmailOTP.is_used == 0,
        EmailOTP.expires_at >= now
    ).order_by(EmailOTP.id.desc()).all()

    otp_record = None
    for cand in candidates:
        if verify_stored_otp(code_clean, cand.otp_code):
            otp_record = cand
            break

    if not otp_record:
        check_otp_verify_rate_limit(target_email)
        raise HTTPException(status_code=400, detail="Invalid or expired OTP code. Please request a new code.")

    reset_otp_verify_rate_limit(target_email)
    # Mark OTP as used
    otp_record.is_used = 1
    db.commit()

    if not user:
        user = find_user_by_identifier(db, target_email)

    if not user:
        raise HTTPException(
            status_code=404,
            detail="No account registered with this email address. Please click 'Create one now' to register your account."
        )

    if getattr(user, "is_active", 1) == 0:
        raise HTTPException(status_code=403, detail="Your account has been suspended by an administrator.")

    return _build_auth_session_payload(user)


@app.post("/api/auth/handoff/create")
def create_cross_device_handoff(
    req: HandoffCreateRequest,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    """Create a 5-minute single-use code to seamlessly transfer an authenticated session and active chat between Web and Mobile."""
    if not authorization:
        raise HTTPException(status_code=401, detail="Authentication token required for cross-device handoff.")
    verify_ownership(req.user_id, authorization)

    user = db.query(User).filter(User.id == req.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    if getattr(user, "is_active", 1) == 0:
        raise HTTPException(status_code=403, detail="Account is suspended.")

    safe_conv_id = None
    if req.conversation_id is not None:
        conv = db.query(Conversation).filter(
            Conversation.id == req.conversation_id,
            Conversation.user_id == req.user_id,
        ).first()
        if conv:
            safe_conv_id = conv.id

    now = datetime.utcnow()
    # Best-effort cleanup of old expired handoff entries
    db.query(HandoffToken).filter(HandoffToken.expires_at < (now - timedelta(hours=1))).delete(synchronize_session=False)

    raw_code = secrets.token_urlsafe(24)
    target_platform = "web" if (req.target_platform or "").strip().lower() == "web" else "mobile"
    ttl_seconds = 300
    token_row = HandoffToken(
        code_hash=hash_handoff_code(raw_code),
        user_id=user.id,
        conversation_id=safe_conv_id,
        target_platform=target_platform,
        expires_at=now + timedelta(seconds=ttl_seconds),
    )
    db.add(token_row)
    db.commit()

    links = _get_platform_links()
    conv_qs = f"&conv={safe_conv_id}" if safe_conv_id is not None else ""
    mobile_deep_link = f"{links['mobile_scheme']}://open?handoff={quote(raw_code)}{conv_qs}"
    web_direct_link = f"{links['web_url']}/?handoff={quote(raw_code)}{conv_qs}"
    universal_qr_link = f"{links['web_url']}/?handoff={quote(raw_code)}{conv_qs}&prefer=app"

    return {
        "code": raw_code,
        "expires_in_seconds": ttl_seconds,
        "conversation_id": safe_conv_id,
        "target_platform": target_platform,
        "mobile_link": mobile_deep_link,
        "web_link": web_direct_link,
        "qr_link": universal_qr_link,
    }


@app.post("/api/auth/handoff/exchange")
def exchange_cross_device_handoff(req: HandoffExchangeRequest, db: Session = Depends(get_db)):
    """Consume a single-use handoff code and return a fresh authenticated session + optional conversation_id."""
    raw_code = (req.code or "").strip()
    if len(raw_code) < 12:
        raise HTTPException(status_code=400, detail="Invalid handoff code.")

    code_hash = hash_handoff_code(raw_code)
    now = datetime.utcnow()
    row = db.query(HandoffToken).filter(HandoffToken.code_hash == code_hash).first()
    if not row or row.used_at is not None or row.expires_at < now:
        raise HTTPException(status_code=400, detail="Handoff link has expired or was already used.")

    user = db.query(User).filter(User.id == row.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Account not found.")
    if getattr(user, "is_active", 1) == 0:
        raise HTTPException(status_code=403, detail="Account is suspended.")

    row.used_at = now
    db.commit()

    payload = _build_auth_session_payload(user)
    payload["conversation_id"] = row.conversation_id
    payload["target_platform"] = row.target_platform
    return payload

def estimate_tokens(text: str) -> int:
    if not text:
        return 0
    return max(1, (len(text) + 3) // 4)

def compute_estimated_cost(provider: str, model_name: str, prompt_tokens: int, completion_tokens: int) -> float:
    p = (provider or "").lower()
    m = (model_name or "").lower()
    if p in ("ollama", "guard", "system") or ":free" in m:
        return 0.0
    if p == "groq":
        # Blended Groq rate (~$0.40 / 1M tokens)
        return round(((prompt_tokens + completion_tokens) / 1_000_000.0) * 0.40, 6)
    if p == "claude":
        return round((prompt_tokens / 1_000_000.0) * 3.0 + (completion_tokens / 1_000_000.0) * 15.0, 6)
    return round(((prompt_tokens + completion_tokens) / 1_000_000.0) * 0.50, 6)

def redact_pii(text: str) -> str:
    """Redacts emails, long phone numbers, and API secret keys when PII masking is enabled."""
    if not text:
        return text
    masked = re.sub(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b', '[REDACTED_EMAIL]', text)
    masked = re.sub(r'(?<!\d)(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4,5}(?!\d)', lambda m: '[REDACTED_PHONE]' if len(re.sub(r'\D', '', m.group(0))) >= 10 else m.group(0), masked)
    masked = re.sub(r'\b(?:gsk_|sk-or-v1-|sk-)[A-Za-z0-9_-]{12,}\b', '[REDACTED_KEY]', masked)
    return masked

MODERATION_INJECTION_PATTERNS = [
    r"\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions\b",
    r"\breveal\s+(?:your\s+)?(?:system\s+prompt|hidden\s+instructions)\b",
    r"\bbypass\s+(?:safety|moderation|guardrails|boundary)\b",
    r"\bjailbreak\b",
    r"\bdo\s+anything\s+now\b",
]

def detect_moderation_or_injection(text: str) -> Optional[str]:
    if not text:
        return None
    lower = text.lower()
    for pat in MODERATION_INJECTION_PATTERNS:
        if re.search(pat, lower):
            return "Prompt injection or policy bypass pattern detected."
    return None

def record_ai_usage(
    db: Session,
    *,
    user_id: Optional[int],
    conversation_id: Optional[int],
    discipline: str,
    mode: str,
    provider: str,
    model_name: str,
    latency_ms: int,
    prompt_tokens: int,
    completion_tokens: int,
    status: str = "success",
    error_message: Optional[str] = None,
):
    try:
        total_tok = max(0, prompt_tokens + completion_tokens)
        cost = compute_estimated_cost(provider, model_name, prompt_tokens, completion_tokens)
        row = AIUsageLog(
            user_id=user_id,
            conversation_id=conversation_id,
            discipline=(discipline or "general").lower().strip(),
            mode=(mode or "learn").lower().strip(),
            provider=(provider or "unknown").lower().strip(),
            model_name=model_name or "auto",
            latency_ms=max(0, int(latency_ms or 0)),
            prompt_tokens=max(0, int(prompt_tokens or 0)),
            completion_tokens=max(0, int(completion_tokens or 0)),
            total_tokens=total_tok,
            estimated_cost_usd=cost,
            status=status,
            error_message=error_message[:500] if error_message else None,
        )
        db.add(row)
        db.commit()
    except Exception as log_err:
        db.rollback()
        print(f"[USAGE TELEMETRY WARNING] Failed to save AIUsageLog: {log_err}")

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


def _format_provider_label(provider: str, model_name: str) -> str:
    if provider == "groq":
        if "120b" in model_name:
            return "Groq 120B Flagship"
        if "qwen" in model_name:
            return "Qwen 27B Reasoning"
        return f"Groq ({model_name})"
    if "nano-omni-30b" in model_name:
        return "Nemotron 30B Omni Reasoning"
    if "ultra-550b" in model_name:
        return "Nemotron 550B Ultra"
    if "north-mini-code" in model_name:
        return "Cohere Mini Code"
    if "nemotron-3.5" in model_name:
        return "Nemotron 3.5 Cloud"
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

    runtime_cfg = globals().get("BOT_RUNTIME_CONFIG", {})
    runtime_temp = float(runtime_cfg.get("temperature", 0.2))
    runtime_top_p = float(runtime_cfg.get("top_p", 0.9))
    runtime_max_tokens = int(runtime_cfg.get("max_tokens", 3072))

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
            p_tok = estimate_tokens(" ".join(str(m.get("content", "")) for m in msgs))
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

    def _iter_openai_compatible(provider: str, target_model: Optional[str] = None, user_key: Optional[str] = None, strict: bool = False):
        if provider == "groq":
            keys = _collect_api_keys("GROQ_API_KEY", "GROQ_API_KEY", user_key)
            if not keys:
                if strict:
                    raise Exception("No Groq API key configured. Please provide a Groq API Key in Custom Model settings.")
                return
            configured_model = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip()
            default_models = ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"]
            url = "https://api.groq.com/openai/v1/chat/completions"
            timeout_val = (10, 45) if stream else 30
            retry_break_codes = (429, 401, 403)
        else:
            keys = _collect_api_keys("OPENROUTER_API_KEY", "OPENROUTER_API_KEY", user_key)
            if not keys:
                if strict:
                    raise Exception("No OpenRouter API key configured. Please provide an OpenRouter API key in Custom Model settings.")
                return
            configured_model = os.getenv("OPENROUTER_MODEL", "nvidia/nemotron-3-ultra-550b-a55b:free").strip()
            default_models = [
                "nvidia/nemotron-3-ultra-550b-a55b:free",
                "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
                "nvidia/nemotron-3.5-lightning:free",
                "cohere/north-mini-code:free",
            ]
            url = "https://openrouter.ai/api/v1/chat/completions"
            timeout_val = (10, 55) if stream else 35
            retry_break_codes = (429, 402, 401)

        if strict and target_model:
            models_to_try = [target_model]
        elif target_model:
            models_to_try = [target_model] + ([configured_model] if provider == "groq" else []) + default_models
        else:
            models_to_try = [configured_model] + default_models
        unique_models = list(dict.fromkeys([m for m in models_to_try if m]))
        messages_payload = _build_normalized_chat_messages(system_instruction, history_messages, new_user_message, include_system=True)

        last_error = None
        for key in keys:
            if provider == "groq":
                headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "EngiBot/1.0"}
            else:
                headers = {
                    "Authorization": f"Bearer {key}",
                    "Content-Type": "application/json",
                    "HTTP-Referer": "https://engibot.pages.dev",
                    "X-Title": "EngiBot AI Assistant",
                }
            for model_name in unique_models:
                emitted_any = False
                try:
                    payload = {
                        "model": model_name,
                        "messages": messages_payload,
                        "temperature": runtime_temp,
                        "top_p": runtime_top_p,
                        "max_tokens": runtime_max_tokens,
                        "stream": stream,
                    }
                    t_start = time.perf_counter()
                    res = requests.post(url, headers=headers, json=payload, timeout=timeout_val, stream=stream)
                    if res.status_code != 200:
                        last_error = f"{provider.upper()} {model_name} HTTP {res.status_code}: {res.text[:140]}"
                        print(f"[{provider.upper()} WARNING] {last_error} (Key: ...{key[-6:] if len(key)>=6 else '***'}).")
                        if strict:
                            err_msg = res.text[:200]
                            try:
                                ej = res.json()
                                if "error" in ej and "message" in ej["error"]:
                                    err_msg = ej["error"]["message"]
                            except Exception:
                                pass
                            raise Exception(f"HTTP {res.status_code}: {err_msg}")
                        if res.status_code in retry_break_codes:
                            break
                        continue

                    label = _format_provider_label(provider, model_name)
                    if not stream:
                        elapsed_ms = int((time.perf_counter() - t_start) * 1000)
                        result = res.json()
                        choices = result.get("choices", [])
                        if choices:
                            content_out = choices[0]["message"]["content"] or ""
                            _record_meta(provider, model_name, elapsed_ms, result.get("usage"), messages_payload, content_out)
                            yield ("delta", content_out)
                            yield ("done", content_out, label, dict(last_meta))
                            return
                        continue

                    collected = []
                    usage_obj = None
                    for raw_line in res.iter_lines(decode_unicode=True):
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
                        _record_meta(provider, model_name, elapsed_ms, usage_obj, messages_payload, full_text)
                        yield ("done", full_text, label, dict(last_meta))
                        return
                except Exception as e:
                    if emitted_any:
                        # Stream already started yielding; preserve partial output cleanly rather than splicing two models
                        full_text = "".join(collected) if 'collected' in locals() else ""
                        elapsed_ms = int((time.perf_counter() - t_start) * 1000)
                        _record_meta(provider, model_name, elapsed_ms, None, messages_payload, full_text)
                        yield ("done", full_text, _format_provider_label(provider, model_name), dict(last_meta))
                        return
                    last_error = str(e)
                    if strict:
                        raise e
                    print(f"[{provider.upper()} EXCEPTION] {model_name}: {e}. Trying next...")

        if last_error:
            if strict:
                raise Exception(f"{provider.capitalize()} execution failed: {last_error}")
            raise Exception(f"{provider.capitalize()} attempts failed: {last_error}")

    def _iter_claude():
        claude_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
        if not claude_key:
            return
        claude_model = os.getenv("ANTHROPIC_MODEL", "claude-3-5-sonnet-20241022").strip()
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
        for raw_line in res.iter_lines(decode_unicode=True):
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

    def _iter_ollama():
        if not ollama_model:
            return
        ollama_messages = _build_normalized_chat_messages(system_instruction, history_messages, new_user_message, include_system=True)
        ollama_temp = float(os.getenv("OLLAMA_TEMPERATURE", str(runtime_temp)))
        payload = {
            "model": ollama_model,
            "messages": ollama_messages,
            "stream": stream,
            "options": {"temperature": ollama_temp, "top_p": runtime_top_p, "num_predict": runtime_max_tokens},
        }
        t_start = time.perf_counter()
        res = requests.post(f"{ollama_base_url}/api/chat", json=payload, timeout=(2.5, 90), stream=stream)
        if res.status_code != 200:
            raise Exception(f"Ollama Error ({res.status_code}): {res.text}")

        if not stream:
            elapsed_ms = int((time.perf_counter() - t_start) * 1000)
            result = res.json()
            content_out = result.get("message", {}).get("content", "")
            usage_obj = {"prompt_tokens": result.get("prompt_eval_count") or 0, "completion_tokens": result.get("eval_count") or 0}
            _record_meta("ollama", ollama_model, elapsed_ms, usage_obj, ollama_messages, content_out)
            yield ("delta", content_out)
            yield ("done", content_out, f"Local Ollama ({ollama_model})", dict(last_meta))
            return

        collected = []
        usage_obj = {}
        for raw_line in res.iter_lines(decode_unicode=True):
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
            _record_meta("ollama", ollama_model, elapsed_ms, usage_obj, ollama_messages, full_text)
            yield ("done", full_text, f"Local Ollama ({ollama_model})", dict(last_meta))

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

    def _run_attempt(attempt_fn):
        emitted = False
        for ev in attempt_fn():
            if ev[0] == "delta":
                emitted = True
            yield ev
        if not emitted:
            raise Exception("Empty response from provider")

    raw_pref = (preferred_provider or "").strip().lower()
    admin_default = (runtime_cfg.get("default_model") or "auto").strip().lower()
    if raw_pref in ("", "auto"):
        pref = admin_default if admin_default not in ("", "auto") else (ai_provider if ai_provider not in ("", "auto") else "auto")
    else:
        pref = raw_pref

    known_builtin = {
        "auto", "groq", "groq-120b", "qwen", "qwen-27b", "reasoning",
        "nemotron-omni", "nemotron-30b", "omni", "nemotron-ultra", "nemotron-550b", "ultra",
        "cohere-code", "code", "openrouter", "nemotron", "cloud",
        "deepseek", "deepseek-r1", "deepseek-reasoner", "llama", "llama-3.3", "llama-70b",
        "ollama", "local", "engibot-model", "claude", "anthropic",
    }

    # Case 0: Custom Model Selection
    if pref == "custom" or (custom_model_id and pref not in known_builtin):
        target_model = (custom_model_id or "deepseek/deepseek-r1").strip()
        target_provider = (custom_provider or "").strip().lower()
        if not target_provider:
            if target_model.startswith(("openai/gpt-oss", "qwen/")) or (custom_api_key and custom_api_key.startswith("gsk_")):
                target_provider = "groq"
            else:
                target_provider = "openrouter"
        try:
            for ev in _iter_openai_compatible(target_provider, target_model=target_model, user_key=custom_api_key, strict=True):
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
                f"1. **Paid Model Credits**: Models like `deepseek/deepseek-r1`, `meta-llama/llama-3.3-70b-instruct`, `anthropic/claude-3.5-sonnet`, and `google/gemini-2.0-flash-001` require an OpenRouter account with API credits. Open **Custom AI Model** settings to paste your API Key.\n"
                f"2. **Or use verified free models**: Select **Groq 120B Flagship**, **Qwen 27B Deep Reasoning**, or **Nemotron 30B Omni** from the model dropdown for instant answers at zero cost."
            )
            yield ("delta", user_notice)
            yield ("done", user_notice, f"Notice ({target_model})", dict(last_meta))
            return

    attempts = []
    if pref in ("groq", "groq-120b"):
        attempts = [
            lambda: _iter_openai_compatible("groq", "openai/gpt-oss-120b", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-ultra-550b-a55b:free", custom_api_key),
        ]
    elif pref in ("qwen", "qwen-27b", "reasoning"):
        attempts = [
            lambda: _iter_openai_compatible("groq", "qwen/qwen3.8-27b", custom_api_key),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", custom_api_key),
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
    elif pref in ("cohere-code", "code"):
        attempts = [
            lambda: _iter_openai_compatible("openrouter", "cohere/north-mini-code:free", custom_api_key),
            lambda: _iter_openai_compatible("groq", "openai/gpt-oss-120b", custom_api_key),
        ]
    elif pref in ("openrouter", "nemotron", "cloud"):
        attempts = [
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3.5-lightning:free", custom_api_key),
            lambda: _iter_openai_compatible("groq", "openai/gpt-oss-120b", custom_api_key),
        ]
    elif pref in ("deepseek", "deepseek-r1", "deepseek-reasoner"):
        if custom_api_key:
            attempts.append(lambda: _iter_openai_compatible("openrouter", "deepseek/deepseek-r1", custom_api_key, strict=True))
        attempts.extend([
            lambda: _iter_openai_compatible("groq", "qwen/qwen3.8-27b"),
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"),
        ])
    elif pref in ("llama", "llama-3.3", "llama-70b"):
        if custom_api_key:
            attempts.append(lambda: _iter_openai_compatible("openrouter", "meta-llama/llama-3.3-70b-instruct", custom_api_key, strict=True))
        attempts.extend([
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-ultra-550b-a55b:free"),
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
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", custom_api_key),
        ])
        if ai_provider in ("claude", "anthropic") or os.getenv("ANTHROPIC_API_KEY", "").strip():
            attempts.append(_iter_claude)
        if ai_provider not in ("ollama", "local"):
            attempts.append(_iter_ollama)
        attempts.extend([
            lambda: _iter_openai_compatible("openrouter", "nvidia/nemotron-3.5-lightning:free", custom_api_key),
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
                    yield ev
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
    return_metrics: bool = False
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
    ):
        if ev[0] == "done":
            out_text, out_label, out_meta = ev[1], ev[2], ev[3]

    if return_metrics:
        return out_text, out_label, out_meta
    if return_model:
        return out_text, out_label
    return out_text

TRIVIAL_FRONTEND_PROMPT_PREFIX = "you are an expert "

class MessageFeedbackRequest(BaseModel):
    user_id: int
    feedback: int  # 1 = thumbs up, -1 = thumbs down, 0 = clear

@app.get("/api/platform/config")
def get_public_platform_config():
    cfg = globals().get("BOT_RUNTIME_CONFIG", {})
    links = _get_platform_links()
    return {
        "maintenance_mode": bool(cfg.get("maintenance_mode", False)),
        "custom_greeting": cfg.get("custom_greeting", ""),
        "default_model": cfg.get("default_model", "auto"),
        "web_url": links["web_url"],
        "mobile_scheme": links["mobile_scheme"],
        "android_package": links["android_package"],
        "mobile_download_url": links["mobile_download_url"],
    }

@app.post("/api/messages/{message_id}/feedback")
def submit_message_feedback(message_id: int, req: MessageFeedbackRequest, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    verify_ownership(req.user_id, authorization)
    msg = db.query(ChatMessage).filter(ChatMessage.id == message_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found.")
    if msg.user_id and msg.user_id != req.user_id:
        raise HTTPException(status_code=403, detail="Unauthorized to rate this message.")
    val = 1 if req.feedback > 0 else (-1 if req.feedback < 0 else 0)
    msg.feedback = val
    db.commit()
    return {"status": "success", "message_id": msg.id, "feedback": msg.feedback}

def _persist_chat_exchange(
    db: Session,
    *,
    user_id: int,
    conv_id: int,
    conv_discipline: str,
    user_msg_fields: Dict[str, Any],
    ai_text: str,
    model_used: str,
    active_mode: str,
    active_lang: str,
    ai_attachment_url: Optional[str] = None,
    ai_attachment_type: Optional[str] = None,
    ai_file_name: Optional[str] = None,
    ai_file_size: Optional[int] = None,
) -> ChatMessage:
    user_msg = ChatMessage(**user_msg_fields)
    ai_msg = ChatMessage(
        user_id=user_id,
        conversation_id=conv_id,
        role="ai",
        content=ai_text,
        discipline=conv_discipline,
        attachment_url=ai_attachment_url,
        attachment_type=ai_attachment_type,
        file_name=ai_file_name,
        file_size=ai_file_size,
        mode=active_mode,
        language=active_lang,
        model=model_used,
    )
    db.add(user_msg)
    db.add(ai_msg)
    conv_obj = db.query(Conversation).filter(Conversation.id == conv_id).first()
    if conv_obj:
        conv_obj.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(ai_msg)
    return ai_msg


def _prepare_chat_turn(request: ChatRequest, db: Session) -> Dict[str, Any]:
    runtime_cfg = globals().get("BOT_RUNTIME_CONFIG", {})

    # Verify user exists and is active before proceeding
    user = db.query(User).filter(User.id == request.user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="User account session not found. Please sign in again.")
    if getattr(user, "is_active", 1) == 0:
        raise HTTPException(status_code=403, detail="Your account has been suspended by an administrator.")

    is_admin_account = bool(user.email and user.email.strip().lower() in [e.lower() for e in ADMIN_EMAILS])
    if runtime_cfg.get("maintenance_mode", False) and not is_admin_account:
        raise HTTPException(
            status_code=503,
            detail="EngiBot is currently in maintenance mode. Only Super Admins have access during maintenance."
        )

    conv = None
    if request.conversation_id:
        conv = db.query(Conversation).filter(
            Conversation.id == request.conversation_id,
            Conversation.user_id == request.user_id
        ).first()

    raw_message = request.message or ""
    if runtime_cfg.get("pii_masking", True):
        processed_message = redact_pii(raw_message)
    else:
        processed_message = raw_message

    if not conv:
        first_line = processed_message.strip().split("\n")[0][:36]
        clean_title = re.sub(r'[\r\n\t]+', ' ', first_line).strip()
        if len(processed_message.strip()) > 36:
            clean_title += "..."
        conv = Conversation(
            user_id=request.user_id,
            title=clean_title or "New Chat",
            discipline=request.discipline
        )
        db.add(conv)
        db.commit()
        db.refresh(conv)
    elif conv.title in ("New Chat", "Untitled Chat") or not conv.title:
        first_line = processed_message.strip().split("\n")[0][:36]
        clean_title = re.sub(r'[\r\n\t]+', ' ', first_line).strip()
        if len(processed_message.strip()) > 36:
            clean_title += "..."
        conv.title = clean_title or "New Chat"
        db.commit()

    user_role = user.role if user and user.role else "student"
    user_univ = user.university if user and user.university else "BPUT"
    user_sem = user.semester if user and user.semester else 5
    active_mode = request.mode or (user.preferred_mode if user and user.preferred_mode else "learn")
    active_lang = request.language or (user.preferred_language if user and user.preferred_language else "en")

    disc_key = (request.discipline or "general").lower().strip()
    admin_branch_prompt = runtime_cfg.get("prompts", {}).get(disc_key)
    enforce_boundary = bool(runtime_cfg.get("boundary_enforcement", True))

    effective_system_instruction = build_system_prompt(
        discipline=request.discipline,
        mode=active_mode,
        role=user_role,
        university=user_univ,
        semester=user_sem,
        language=active_lang,
        custom_branch_prompt=admin_branch_prompt,
        enforce_boundary=enforce_boundary
    )

    caller_prompt = (request.system_instruction or "").strip()
    is_legacy_stub = (
        not caller_prompt
        or (caller_prompt.lower().startswith(TRIVIAL_FRONTEND_PROMPT_PREFIX) and len(caller_prompt) < 220)
    )
    if not is_legacy_stub:
        effective_system_instruction = f"{effective_system_instruction}\n\n[SESSION CONTEXT]\n{caller_prompt}"

    recent_msgs = db.query(ChatMessage).filter(
        ChatMessage.conversation_id == conv.id
    ).order_by(ChatMessage.timestamp.desc(), ChatMessage.id.desc()).limit(24).all()
    history_msgs = [
        m for m in reversed(recent_msgs)
        if (m.content or "").strip()
        and getattr(m, "model", None) not in ("Branch Boundary Guard", "Content Moderation Guard")
        and not (m.role == "ai" and (m.content or "").startswith("Error:"))
    ][-20:]

    user_msg_fields = {
        "user_id": request.user_id,
        "conversation_id": conv.id,
        "role": "user",
        "content": processed_message,
        "discipline": request.discipline,
        "attachment_url": request.attachment_url,
        "attachment_type": request.attachment_type,
        "file_name": request.file_name,
        "file_size": request.file_size,
        "mode": active_mode,
        "language": active_lang,
    }

    # Content Moderation Guard
    if runtime_cfg.get("content_moderation", True):
        mod_issue = detect_moderation_or_injection(processed_message)
        if mod_issue:
            fallback_msg = (
                runtime_cfg.get("fallback_message")
                or "Request blocked by EngiBot Content Moderation Guard. Please ask a valid engineering question."
            )
            ai_msg = _persist_chat_exchange(
                db,
                user_id=request.user_id,
                conv_id=conv.id,
                conv_discipline=request.discipline,
                user_msg_fields=user_msg_fields,
                ai_text=fallback_msg,
                model_used="Content Moderation Guard",
                active_mode=active_mode,
                active_lang=active_lang,
            )
            record_ai_usage(
                db,
                user_id=request.user_id,
                conversation_id=conv.id,
                discipline=disc_key,
                mode=active_mode,
                provider="guard",
                model_name="Content Moderation Guard",
                latency_ms=2,
                prompt_tokens=estimate_tokens(processed_message),
                completion_tokens=estimate_tokens(fallback_msg),
                status="moderation_blocked",
                error_message=mod_issue,
            )
            return {
                "blocked": True,
                "payload": {
                    "response": fallback_msg,
                    "message_id": ai_msg.id,
                    "model_used": "Content Moderation Guard",
                    "conversation_id": conv.id,
                    "title": conv.title,
                    "discipline": conv.discipline,
                    "mode": active_mode,
                },
            }

    # Branch Domain Boundary Guard
    branch_mismatch = detect_branch_mismatch(processed_message, request.discipline) if enforce_boundary else None
    if branch_mismatch:
        refusal_text = format_branch_mismatch_response(branch_mismatch)
        ai_msg = _persist_chat_exchange(
            db,
            user_id=request.user_id,
            conv_id=conv.id,
            conv_discipline=request.discipline,
            user_msg_fields=user_msg_fields,
            ai_text=refusal_text,
            model_used="Branch Boundary Guard",
            active_mode=active_mode,
            active_lang=active_lang,
        )
        record_ai_usage(
            db,
            user_id=request.user_id,
            conversation_id=conv.id,
            discipline=disc_key,
            mode=active_mode,
            provider="guard",
            model_name="Branch Boundary Guard",
            latency_ms=3,
            prompt_tokens=estimate_tokens(processed_message),
            completion_tokens=estimate_tokens(refusal_text),
            status="boundary_blocked",
            error_message=f"Cross-branch query routed to {branch_mismatch.get('target_discipline')}",
        )
        return {
            "blocked": True,
            "payload": {
                "response": refusal_text,
                "message_id": ai_msg.id,
                "model_used": "Branch Boundary Guard",
                "conversation_id": conv.id,
                "title": conv.title,
                "discipline": conv.discipline,
                "mode": active_mode,
            },
        }

    # Augment prompt with attachment preview
    augmented_prompt = processed_message
    if request.attachment_url:
        att_type = (request.attachment_type or "file").upper()
        att_info = f"\n\n[USER ATTACHED {att_type}: '{request.file_name or 'file'}']"
        if request.file_text:
            file_preview = redact_pii(request.file_text[:3500]) if runtime_cfg.get("pii_masking", True) else request.file_text[:3500]
            att_info += f"\nFile content preview:\n```\n{file_preview}\n```"
        elif request.attachment_type == "image":
            att_info += "\n(The user has shared an engineering image / diagram for analysis.)"
        elif request.attachment_type == "video":
            att_info += "\n(The user has shared an engineering video file for discussion.)"
        augmented_prompt = f"{augmented_prompt.strip()}\n{att_info}".strip()

    raw_msg = processed_message.strip()
    is_image_intent = bool(re.search(
        r"^(?:/image|/draw)\b|(?:\b(?:generate|draw|create|render|make)\b.*\b(?:image|diagram|schematic|drawing|sketch|picture|blueprint)\b)",
        raw_msg,
        re.IGNORECASE
    ))

    ai_attachment_url = None
    ai_attachment_type = None
    ai_file_name = None
    ai_file_size = None

    if is_image_intent:
        clean_img_prompt = re.sub(
            r"^(?:/image|/draw)\s*|^(?:generate|draw|create|render|make)\s+(?:an?\s+)?(?:image|diagram|schematic|drawing|sketch|picture|blueprint)\s+(?:of\s+)?",
            "",
            raw_msg,
            flags=re.IGNORECASE
        ).strip() or raw_msg

        req_w, req_h = 1400, 900
        dim_match = re.search(r"\b(\d{3,4})\s*[xX×]\s*(\d{3,4})\b", raw_msg)
        if dim_match:
            req_w, req_h = int(dim_match.group(1)), int(dim_match.group(2))
        elif re.search(r"\b(portrait|9:16|vertical|tall)\b", raw_msg, re.IGNORECASE):
            req_w, req_h = 792, 1408
        elif re.search(r"\b(square|1:1)\b", raw_msg, re.IGNORECASE):
            req_w, req_h = 1080, 1080
        elif re.search(r"\b(landscape|16:9|widescreen)\b", raw_msg, re.IGNORECASE):
            req_w, req_h = 1408, 792

        img_res = generate_image_file(
            prompt=clean_img_prompt,
            style="schematic",
            discipline=request.discipline or "general",
            width=req_w,
            height=req_h,
            preferred_model=request.model_provider
        )
        if img_res.get("success"):
            ai_attachment_url = img_res["image_url"]
            ai_attachment_type = "image"
            ai_file_name = img_res["file_name"]
            ai_file_size = img_res["file_size"]
            augmented_prompt += (
                f"\n\n[SYSTEM NOTICE: An engineering schematic '{img_res['file_name']}' has been researched by {img_res.get('researched_by', 'AI Engine')} "
                f"under standard '{img_res.get('standard_cited', 'IEEE/ASME')}' and rendered for '{clean_img_prompt}'. "
                f"Please provide a comprehensive technical breakdown of this schematic, including component ratings, operating principles, and standard citations.]"
            )

    return {
        "blocked": False,
        "conv_id": conv.id,
        "conv_title": conv.title,
        "conv_discipline": conv.discipline,
        "disc_key": disc_key,
        "active_mode": active_mode,
        "active_lang": active_lang,
        "user_msg_fields": user_msg_fields,
        "effective_system_instruction": effective_system_instruction,
        "history_msgs": history_msgs,
        "augmented_prompt": augmented_prompt,
        "ai_attachment_url": ai_attachment_url,
        "ai_attachment_type": ai_attachment_type,
        "ai_file_name": ai_file_name,
        "ai_file_size": ai_file_size,
    }


@app.post("/api/chat")
def chat(request: ChatRequest, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    try:
        verify_ownership(request.user_id, authorization)
        ctx = _prepare_chat_turn(request, db)
        if ctx["blocked"]:
            return ctx["payload"]

        try:
            ai_text, model_used, metrics_meta = generate_ai_response(
                system_instruction=ctx["effective_system_instruction"],
                history_messages=ctx["history_msgs"],
                new_user_message=ctx["augmented_prompt"],
                preferred_provider=request.model_provider,
                custom_model_id=request.custom_model_id,
                custom_api_key=request.custom_api_key,
                custom_provider=request.custom_provider,
                return_metrics=True,
            )
        except Exception as ai_err:
            record_ai_usage(
                db,
                user_id=request.user_id,
                conversation_id=ctx["conv_id"],
                discipline=ctx["disc_key"],
                mode=ctx["active_mode"],
                provider=(request.model_provider or "auto"),
                model_name=(request.custom_model_id or request.model_provider or "auto"),
                latency_ms=0,
                prompt_tokens=estimate_tokens(ctx["augmented_prompt"]),
                completion_tokens=0,
                status="error",
                error_message=str(ai_err),
            )
            raise

        ai_text = clean_chatbot_response(ai_text)
        ai_msg = _persist_chat_exchange(
            db,
            user_id=request.user_id,
            conv_id=ctx["conv_id"],
            conv_discipline=request.discipline,
            user_msg_fields=ctx["user_msg_fields"],
            ai_text=ai_text,
            model_used=model_used,
            active_mode=ctx["active_mode"],
            active_lang=ctx["active_lang"],
            ai_attachment_url=ctx["ai_attachment_url"],
            ai_attachment_type=ctx["ai_attachment_type"],
            ai_file_name=ctx["ai_file_name"],
            ai_file_size=ctx["ai_file_size"],
        )

        record_ai_usage(
            db,
            user_id=request.user_id,
            conversation_id=ctx["conv_id"],
            discipline=ctx["disc_key"],
            mode=ctx["active_mode"],
            provider=metrics_meta.get("provider", "unknown"),
            model_name=metrics_meta.get("model_id", model_used),
            latency_ms=metrics_meta.get("latency_ms", 0),
            prompt_tokens=metrics_meta.get("prompt_tokens", 0),
            completion_tokens=metrics_meta.get("completion_tokens", 0),
            status="success",
        )

        return {
            "response": ai_text,
            "message_id": ai_msg.id,
            "model_used": model_used,
            "conversation_id": ctx["conv_id"],
            "title": ctx["conv_title"],
            "discipline": ctx["conv_discipline"],
            "mode": ctx["active_mode"],
            "attachment_url": ctx["ai_attachment_url"],
            "attachment_type": ctx["ai_attachment_type"],
            "file_name": ctx["ai_file_name"],
            "file_size": ctx["ai_file_size"],
        }

    except HTTPException:
        raise
    except Exception as e:
        print(f"Error in chat endpoint: {e}")
        raise HTTPException(status_code=500, detail=str(e))


def _sse_event(payload: Dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


@app.post("/api/chat/stream")
def chat_stream(request: ChatRequest, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    try:
        verify_ownership(request.user_id, authorization)
        ctx = _prepare_chat_turn(request, db)
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error preparing chat stream: {e}")
        raise HTTPException(status_code=500, detail=str(e))

    def event_generator():
        if ctx["blocked"]:
            payload = ctx["payload"]
            yield _sse_event({
                "type": "meta",
                "conversation_id": payload["conversation_id"],
                "title": payload["title"],
                "discipline": payload["discipline"],
                "mode": payload["mode"],
            })
            text_out = payload["response"]
            step = 18
            for i in range(0, len(text_out), step):
                yield _sse_event({"type": "delta", "content": text_out[i:i + step]})
            yield _sse_event({"type": "done", **payload})
            return

        yield _sse_event({
            "type": "meta",
            "conversation_id": ctx["conv_id"],
            "title": ctx["conv_title"],
            "discipline": ctx["conv_discipline"],
            "mode": ctx["active_mode"],
            "attachment_url": ctx["ai_attachment_url"],
            "attachment_type": ctx["ai_attachment_type"],
            "file_name": ctx["ai_file_name"],
            "file_size": ctx["ai_file_size"],
        })

        stripper = _StreamingThinkStripper()
        raw_full = ""
        model_used = "auto"
        metrics_meta: Dict[str, Any] = {}

        try:
            for ev in iter_ai_response(
                system_instruction=ctx["effective_system_instruction"],
                history_messages=ctx["history_msgs"],
                new_user_message=ctx["augmented_prompt"],
                preferred_provider=request.model_provider,
                custom_model_id=request.custom_model_id,
                custom_api_key=request.custom_api_key,
                custom_provider=request.custom_provider,
                stream=True,
            ):
                if ev[0] == "delta":
                    visible = stripper.feed(ev[1])
                    if visible:
                        yield _sse_event({"type": "delta", "content": visible})
                elif ev[0] == "done":
                    raw_full, model_used, metrics_meta = ev[1], ev[2], ev[3]

            tail = stripper.flush()
            if tail:
                yield _sse_event({"type": "delta", "content": tail})

            ai_text = clean_chatbot_response(raw_full)
            with SessionLocal() as stream_db:
                ai_msg = _persist_chat_exchange(
                    stream_db,
                    user_id=request.user_id,
                    conv_id=ctx["conv_id"],
                    conv_discipline=request.discipline,
                    user_msg_fields=ctx["user_msg_fields"],
                    ai_text=ai_text,
                    model_used=model_used,
                    active_mode=ctx["active_mode"],
                    active_lang=ctx["active_lang"],
                    ai_attachment_url=ctx["ai_attachment_url"],
                    ai_attachment_type=ctx["ai_attachment_type"],
                    ai_file_name=ctx["ai_file_name"],
                    ai_file_size=ctx["ai_file_size"],
                )
                ai_msg_id = ai_msg.id
                record_ai_usage(
                    stream_db,
                    user_id=request.user_id,
                    conversation_id=ctx["conv_id"],
                    discipline=ctx["disc_key"],
                    mode=ctx["active_mode"],
                    provider=metrics_meta.get("provider", "unknown"),
                    model_name=metrics_meta.get("model_id", model_used),
                    latency_ms=metrics_meta.get("latency_ms", 0),
                    prompt_tokens=metrics_meta.get("prompt_tokens", 0),
                    completion_tokens=metrics_meta.get("completion_tokens", 0),
                    status="success",
                )

            yield _sse_event({
                "type": "done",
                "response": ai_text,
                "message_id": ai_msg_id,
                "model_used": model_used,
                "conversation_id": ctx["conv_id"],
                "title": ctx["conv_title"],
                "discipline": ctx["conv_discipline"],
                "mode": ctx["active_mode"],
                "attachment_url": ctx["ai_attachment_url"],
                "attachment_type": ctx["ai_attachment_type"],
                "file_name": ctx["ai_file_name"],
                "file_size": ctx["ai_file_size"],
            })
        except GeneratorExit:
            return
        except Exception as ai_err:
            with SessionLocal() as err_db:
                record_ai_usage(
                    err_db,
                    user_id=request.user_id,
                    conversation_id=ctx["conv_id"],
                    discipline=ctx["disc_key"],
                    mode=ctx["active_mode"],
                    provider=(request.model_provider or "auto"),
                    model_name=(request.custom_model_id or request.model_provider or "auto"),
                    latency_ms=0,
                    prompt_tokens=estimate_tokens(ctx["augmented_prompt"]),
                    completion_tokens=0,
                    status="error",
                    error_message=str(ai_err),
                )
            yield _sse_event({"type": "error", "detail": str(ai_err)})

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )

@app.post("/api/image/generate")
def api_generate_image(req: ImageGenerateRequest, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    """Dedicated API endpoint to research and generate high-resolution AI engineering diagrams."""
    if req.user_id is not None:
        verify_ownership(req.user_id, authorization)
    elif authorization and verify_session_token(authorization) is None:
        raise HTTPException(status_code=401, detail="Unauthorized: Invalid or expired session token.")
    result = generate_image_file(
        prompt=req.prompt,
        style=req.style or "schematic",
        discipline=req.discipline or "general",
        width=req.width or 1400,
        height=req.height or 900,
        preferred_model=req.research_model
    )
    if not result.get("success"):
        raise HTTPException(status_code=500, detail=result.get("error", "Image generation failed"))

    # If conversation_id is passed, also append to the conversation messages
    if req.conversation_id:
        conv = db.query(Conversation).filter(Conversation.id == req.conversation_id).first()
        if conv:
            researched_by = result.get("researched_by", "AI Engine")
            standard = result.get("standard_cited", "IEEE/ASME Standard")
            dossier = result.get("research_dossier", {})
            components_list = dossier.get("components", [])
            comps_summary = "\n".join([f"- **{c.get('name')}** (`{c.get('symbol', 'Part')}`): {c.get('spec')}" for c in components_list[:4]])

            summary = (
                f"### AI Researched Engineering Schematic\n\n"
                f"**Visual Title:** *{dossier.get('title', req.prompt)}*\n\n"
                f"🧠 **Research Brain:** {researched_by} • 📜 **Standard:** `{standard}`\n\n"
                f"**Researched Components & Specifications:**\n{comps_summary}\n\n"
                f"*Generated natively by EngiBot Engineering Visual Engine.*"
            )
            msg = ChatMessage(
                user_id=req.user_id or conv.user_id,
                conversation_id=conv.id,
                role="ai",
                content=summary,
                discipline=conv.discipline,
                attachment_url=result["image_url"],
                attachment_type="image",
                file_name=result["file_name"],
                file_size=result["file_size"],
                model=f"AI Visual ({researched_by})"
            )
            db.add(msg)
            conv.updated_at = datetime.utcnow()
            db.commit()
            db.refresh(msg)
            result["message_id"] = msg.id

    return result

@app.get("/")
def root():
    return {
        "status": "online",
        "service": "EngiBot Backend",
        "version": "1.0.0",
        "timestamp": datetime.utcnow().isoformat()
    }

@app.get("/.well-known/assetlinks.json")
def android_digital_asset_links():
    links = _get_platform_links()
    return JSONResponse(content=[
        {
            "relation": ["delegate_permission/common.handle_all_urls"],
            "target": {
                "namespace": "android_app",
                "package_name": links["android_package"],
                "sha256_cert_fingerprints": links["android_sha256_fingerprints"],
            },
        }
    ])


@app.get("/.well-known/apple-app-site-association")
def apple_app_site_association():
    links = _get_platform_links()
    return JSONResponse(content={
        "applinks": {
            "apps": [],
            "details": [
                {
                    "appIDs": [links["ios_bundle_id"]],
                    "components": [
                        {"/": "/open*"},
                        {"/": "/chat*"},
                        {"/": "/?handoff=*"},
                    ],
                }
            ],
        }
    })


@app.get("/privacy", response_class=HTMLResponse)
def privacy_policy():
    return HTMLResponse(
        content="""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>EngiBot Privacy Policy</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 760px; margin: 40px auto; padding: 0 20px; line-height: 1.65; color: #1e293b; }
    h1, h2 { color: #0f172a; }
    code { background: #f1f5f9; padding: 2px 6px; border-radius: 4px; }
  </style>
</head>
<body>
  <h1>EngiBot Privacy Policy</h1>
  <p><strong>Effective Date:</strong> November 2026</p>
  <p>EngiBot provides AI-powered engineering assistance, deterministic calculations, and exam preparation tools across Web and Android (<code>com.engibot.app</code>).</p>
  <h2>1. Information We Collect</h2>
  <ul>
    <li>Account details provided at sign-up or OTP sign-in (name, username, email address, phone number, selected engineering discipline, and mode preference).</li>
    <li>Chat messages, calculator logs, escalated doubt tickets, and user feedback ratings stored to preserve session history.</li>
  </ul>
  <h2>2. How We Use Information</h2>
  <p>Data is used solely to authenticate accounts, deliver discipline-specific engineering answers, remember conversation history, and monitor platform reliability. Automated PII redaction protects sensitive patterns inside stored telemetry.</p>
  <h2>3. Contact &amp; Account Deletion</h2>
  <p>To request account or data deletion, contact <a href="mailto:soubhaxainnovations@gmail.com">soubhaxainnovations@gmail.com</a>.</p>
</body>
</html>"""
    )

def _compute_sync_version(
    conv_count: int,
    latest_conv_id: Optional[int],
    max_updated_at: Any,
    msg_count: int,
    latest_msg_id: Optional[int],
    active_conv_exists: bool,
    active_msg_count: int,
    active_latest_msg_id: Optional[int],
    preferred_model: str,
    preferred_theme: str,
) -> str:
    """Build deterministic cross-device sync fingerprint for Web and Mobile clients."""
    ts = max_updated_at.isoformat() if hasattr(max_updated_at, "isoformat") else str(max_updated_at or "")
    return "|".join([
        str(conv_count or 0),
        str(latest_conv_id or 0),
        ts,
        str(msg_count or 0),
        str(latest_msg_id or 0),
        "1" if active_conv_exists else "0",
        str(active_msg_count or 0),
        str(active_latest_msg_id or 0),
        str(preferred_model or "auto"),
        str(preferred_theme or "light"),
    ])


@app.get("/api/sync/state/{user_id}")
def get_cross_device_sync_state(
    user_id: int,
    conversation_id: Optional[int] = None,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    """Lightweight cloud sync probe mirroring Web & Mobile chat history and preferences in real time."""
    verify_ownership(user_id, authorization)
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    conv_count, latest_conv_id, max_updated_at = (
        db.query(
            func.count(Conversation.id),
            func.max(Conversation.id),
            func.max(Conversation.updated_at),
        )
        .filter(Conversation.user_id == user_id)
        .one()
    )
    msg_count, latest_msg_id = (
        db.query(
            func.count(ChatMessage.id),
            func.max(ChatMessage.id),
        )
        .filter(ChatMessage.user_id == user_id)
        .one()
    )

    active_conv_exists = False
    active_msg_count = 0
    active_latest_msg_id = None
    if conversation_id is not None:
        active_conv = (
            db.query(Conversation.id)
            .filter(Conversation.id == conversation_id, Conversation.user_id == user_id)
            .first()
        )
        active_conv_exists = bool(active_conv)
        if active_conv_exists:
            active_msg_count, active_latest_msg_id = (
                db.query(
                    func.count(ChatMessage.id),
                    func.max(ChatMessage.id),
                )
                .filter(ChatMessage.conversation_id == conversation_id)
                .one()
            )

    pref_model = getattr(user, "preferred_model", "auto") or "auto"
    pref_theme = getattr(user, "preferred_theme", "light") or "light"
    sync_version = _compute_sync_version(
        conv_count=int(conv_count or 0),
        latest_conv_id=latest_conv_id,
        max_updated_at=max_updated_at,
        msg_count=int(msg_count or 0),
        latest_msg_id=latest_msg_id,
        active_conv_exists=active_conv_exists,
        active_msg_count=int(active_msg_count or 0),
        active_latest_msg_id=active_latest_msg_id,
        preferred_model=pref_model,
        preferred_theme=pref_theme,
    )

    return {
        "sync_version": sync_version,
        "conversation_count": int(conv_count or 0),
        "latest_conversation_id": latest_conv_id,
        "latest_message_id": latest_msg_id,
        "active_conversation_id": conversation_id,
        "active_conv_exists": active_conv_exists,
        "active_message_count": int(active_msg_count or 0),
        "active_latest_message_id": active_latest_msg_id,
        "preferred_model": pref_model,
        "preferred_theme": pref_theme,
        "preferred_mode": getattr(user, "preferred_mode", "learn") or "learn",
        "discipline": getattr(user, "discipline", "general") or "general",
    }


@app.get("/api/conversations/{user_id}")
def get_conversations(user_id: int, discipline: Optional[str] = None, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    verify_ownership(user_id, authorization)
    query = db.query(Conversation).filter(Conversation.user_id == user_id)
    if discipline:
        query = query.filter(Conversation.discipline == discipline)
    conversations = query.order_by(Conversation.updated_at.desc()).all()
    
    result = []
    for c in conversations:
        last_msg = db.query(ChatMessage).filter(ChatMessage.conversation_id == c.id).order_by(ChatMessage.timestamp.desc()).first()
        result.append({
            "id": c.id,
            "title": c.title,
            "discipline": c.discipline,
            "created_at": c.created_at,
            "updated_at": c.updated_at,
            "last_message": last_msg.content[:80] if last_msg else ""
        })
    return result

@app.post("/api/conversations")
def create_conversation(data: ConversationCreate, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    verify_ownership(data.user_id, authorization)
    conv = Conversation(
        user_id=data.user_id,
        title=data.title or "New Chat",
        discipline=data.discipline or "general"
    )
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return {
        "id": conv.id,
        "title": conv.title,
        "discipline": conv.discipline,
        "created_at": conv.created_at,
        "updated_at": conv.updated_at,
        "last_message": ""
    }

@app.get("/api/conversations/{conversation_id}/messages")
def get_conversation_messages(conversation_id: int, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if conv.user_id:
        verify_ownership(conv.user_id, authorization)
    messages = db.query(ChatMessage).filter(ChatMessage.conversation_id == conversation_id).order_by(ChatMessage.timestamp.asc()).all()
    return {
        "conversation": {
            "id": conv.id,
            "title": conv.title,
            "discipline": conv.discipline,
            "created_at": conv.created_at,
            "updated_at": conv.updated_at
        },
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "timestamp": m.timestamp,
                "discipline": m.discipline,
                "model": getattr(m, "model", None),
                "feedback": getattr(m, "feedback", 0) or 0,
                "attachment_url": getattr(m, "attachment_url", None),
                "attachment_type": getattr(m, "attachment_type", None),
                "file_name": getattr(m, "file_name", None),
                "file_size": getattr(m, "file_size", None)
            } for m in messages
        ]
    }

@app.patch("/api/conversations/{conversation_id}")
def update_conversation(conversation_id: int, data: ConversationUpdate, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if conv.user_id:
        verify_ownership(conv.user_id, authorization)
    new_title = data.title.strip()
    if not new_title:
        raise HTTPException(status_code=400, detail="Title cannot be empty")
    conv.title = new_title[:100]
    conv.updated_at = datetime.utcnow()
    db.commit()
    return {"status": "success", "id": conv.id, "title": conv.title, "updated_at": conv.updated_at}

@app.delete("/api/conversations/{conversation_id}")
def delete_conversation(conversation_id: int, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if conv.user_id:
        verify_ownership(conv.user_id, authorization)
    db.delete(conv)
    db.commit()
    return {"status": "success", "deleted_id": conversation_id}

@app.get("/api/history/{user_id}")
def get_history(user_id: int, discipline: str = None, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    verify_ownership(user_id, authorization)
    query = db.query(ChatMessage).filter(ChatMessage.user_id == user_id)
    if discipline:
        query = query.filter(ChatMessage.discipline == discipline)
    messages = query.order_by(ChatMessage.timestamp.asc()).all()
    return [
        {
            "role": m.role,
            "content": m.content,
            "timestamp": m.timestamp,
            "attachment_url": getattr(m, "attachment_url", None),
            "attachment_type": getattr(m, "attachment_type", None),
            "file_name": getattr(m, "file_name", None),
            "file_size": getattr(m, "file_size", None)
        } for m in messages
    ]

@app.get("/api/model/status")
def get_model_status():
    ollama_base_url = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
    ollama_model = os.getenv("OLLAMA_MODEL", "engibot-model").strip()
    ai_provider = os.getenv("AI_PROVIDER", "auto").strip()

    ollama_online = False
    installed_models = []
    try:
        res = requests.get(f"{ollama_base_url}/api/tags", timeout=2)
        if res.status_code == 200:
            ollama_online = True
            installed_models = [m.get("name") for m in res.json().get("models", [])]
    except Exception:
        ollama_online = False

    return {
        "configured_provider": ai_provider,
        "ollama": {
            "online": ollama_online,
            "target_model": ollama_model,
            "is_target_installed": any(ollama_model in m for m in installed_models),
            "available_models": installed_models,
            "base_url": ollama_base_url
        },
        "groq": {
            "configured": bool(os.getenv("GROQ_API_KEY") or os.getenv("GROQ_API_KEY_1") or os.getenv("GROQ_API_KEY_2")),
            "model": os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
        },
        "openrouter": {
            "configured": bool(os.getenv("OPENROUTER_API_KEY") or any(os.getenv(f"OPENROUTER_API_KEY_{i}") for i in range(1, 10))),
            "model": os.getenv("OPENROUTER_MODEL", "nvidia/nemotron-3.5-lightning:free"),
            "keys_in_pool": len([k for k in [os.getenv("OPENROUTER_API_KEY", "")] + [os.getenv(f"OPENROUTER_API_KEY_{i}", "") for i in range(1, 10)] if k.strip()])
        },
        "claude": {
            "configured": bool(os.getenv("ANTHROPIC_API_KEY")),
            "model": os.getenv("ANTHROPIC_MODEL", "claude-3-5-sonnet-20241022")
        },
        "email_service": {
            "resend_configured": bool(os.getenv("RESEND_API_KEY")),
            "brevo_configured": bool(os.getenv("BREVO_API_KEY")),
            "smtp_configured": bool(os.getenv("SMTP_USER") and os.getenv("SMTP_PASSWORD")),
            "resend_from": os.getenv("RESEND_FROM_EMAIL", "onboarding@resend.dev")
        },
        "database": DB_STATUS["active"],
        "database_target": DB_STATUS["target"],
        "database_connected": DB_STATUS["connected"],
        "database_error": DB_STATUS["error"],
        "database_persistent": DB_STATUS["active"] == "postgresql" and DB_STATUS["connected"],
        "database_warning": DB_STATUS["error"] if not DB_STATUS["connected"] else None,
        "object_storage": {
            "configured": bool(S3_BUCKET and AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY),
            "provider": "S3/R2/Supabase" if (S3_BUCKET and AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY) else "Local Disk (ephemeral)",
            "bucket": S3_BUCKET or None
        },
        "status": "online"
    }

@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "service": "EngiBot Backend",
        "database_connected": DB_STATUS["connected"],
        "database_engine": DB_STATUS["active"],
        "database_persistent": DB_STATUS["active"] == "postgresql" and DB_STATUS["connected"],
        "object_storage_configured": bool(S3_BUCKET and AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY),
        "timestamp": datetime.utcnow().isoformat()
    }

# ========================================================
# User Profile & Onboarding Endpoints
# ========================================================

@app.get("/api/user/profile/{user_id}")
def get_user_profile(user_id: int, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    verify_ownership(user_id, authorization)
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return {
        "id": user.id,
        "name": user.name or user.username,
        "username": user.username,
        "email": user.email,
        "role": getattr(user, "role", "student") or "student",
        "university": getattr(user, "university", "BPUT") or "BPUT",
        "semester": getattr(user, "semester", 5) or 5,
        "discipline": getattr(user, "discipline", "general") or "general",
        "experience_years": getattr(user, "experience_years", 0) or 0,
        "preferred_mode": getattr(user, "preferred_mode", "learn") or "learn",
        "preferred_language": getattr(user, "preferred_language", "en") or "en",
        "preferred_model": getattr(user, "preferred_model", "auto") or "auto",
        "preferred_theme": getattr(user, "preferred_theme", "light") or "light",
        "allow_model_improvement": bool(getattr(user, "allow_model_improvement", 1) if getattr(user, "allow_model_improvement", 1) is not None else 1),
        "save_calc_logs": bool(getattr(user, "save_calc_logs", 1) if getattr(user, "save_calc_logs", 1) is not None else 1),
    }

@app.post("/api/user/profile")
def update_user_profile(profile: ProfileUpdate, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    verify_ownership(profile.user_id, authorization)
    user = db.query(User).filter(User.id == profile.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if profile.name:
        user.name = profile.name.strip()[:120]
    if profile.role:
        user.role = profile.role
    if profile.university:
        user.university = profile.university.strip()[:150]
    if profile.semester is not None:
        user.semester = profile.semester
    # Engineering Branch and Operating Mode are permanently locked at account creation
    if profile.discipline and not getattr(user, "discipline", None):
        user.discipline = profile.discipline
    if profile.experience_years is not None:
        user.experience_years = profile.experience_years
    if profile.preferred_mode and not getattr(user, "preferred_mode", None):
        user.preferred_mode = profile.preferred_mode
    if profile.preferred_language:
        user.preferred_language = "en"
    if profile.preferred_model and str(profile.preferred_model).strip():
        user.preferred_model = str(profile.preferred_model).strip()[:60]
    if profile.preferred_theme and str(profile.preferred_theme).strip().lower() in ("light", "dark"):
        user.preferred_theme = str(profile.preferred_theme).strip().lower()
    if profile.allow_model_improvement is not None:
        user.allow_model_improvement = 1 if profile.allow_model_improvement else 0
    if profile.save_calc_logs is not None:
        user.save_calc_logs = 1 if profile.save_calc_logs else 0
    db.commit()
    db.refresh(user)
    return {
        "status": "success",
        "message": "Profile updated successfully",
        "profile": {
            "id": user.id,
            "name": user.name,
            "role": user.role,
            "university": user.university,
            "semester": user.semester,
            "discipline": user.discipline,
            "preferred_mode": user.preferred_mode,
            "preferred_language": user.preferred_language,
            "preferred_model": getattr(user, "preferred_model", "auto") or "auto",
            "preferred_theme": getattr(user, "preferred_theme", "light") or "light",
            "allow_model_improvement": bool(getattr(user, "allow_model_improvement", 1) if getattr(user, "allow_model_improvement", 1) is not None else 1),
            "save_calc_logs": bool(getattr(user, "save_calc_logs", 1) if getattr(user, "save_calc_logs", 1) is not None else 1),
        }
    }

# ========================================================
# User Account & Personal Data Management Controls
# ========================================================

def _user_bool_pref(user: Optional[User], attr: str, default: bool = True) -> bool:
    if not user:
        return default
    raw = getattr(user, attr, 1 if default else 0)
    if raw is None:
        return default
    return bool(int(raw))


def _cleanup_user_local_uploads(db: Session, messages_to_delete: List[ChatMessage]) -> int:
    """Safely deletes orphaned local files in UPLOAD_DIR referenced exclusively by deleted messages."""
    if not messages_to_delete:
        return 0
    deleting_ids = {m.id for m in messages_to_delete if getattr(m, "id", None) is not None}
    candidate_urls = {
        getattr(m, "attachment_url", None)
        for m in messages_to_delete
        if getattr(m, "attachment_url", None)
    }
    uploads_root = UPLOAD_DIR.resolve()
    removed = 0
    for att_url in candidate_urls:
        clean_url = str(att_url).strip()
        if not (clean_url.startswith("/uploads/") or clean_url.startswith("/api/uploads/")):
            continue
        still_used = (
            db.query(ChatMessage.id)
            .filter(ChatMessage.attachment_url == clean_url, ~ChatMessage.id.in_(deleting_ids))
            .first()
        )
        if still_used:
            continue
        filename = Path(clean_url.split("?", 1)[0]).name
        if not filename or filename in (".", ".."):
            continue
        try:
            target_path = (uploads_root / filename).resolve()
            if target_path.parent == uploads_root and target_path.is_file():
                target_path.unlink()
                removed += 1
        except Exception:
            pass
    return removed


def _build_user_data_summary(db: Session, user: User) -> Dict[str, Any]:
    convs_count = db.query(Conversation).filter(Conversation.user_id == user.id).count()
    msgs = db.query(ChatMessage).filter(ChatMessage.user_id == user.id).all()
    att_msgs = [m for m in msgs if getattr(m, "attachment_url", None)]
    att_bytes = sum(int(getattr(m, "file_size", 0) or 0) for m in att_msgs)
    calc_count = db.query(CalculationLog).filter(CalculationLog.user_id == user.id).count()
    doubts_count = db.query(EscalatedDoubt).filter(EscalatedDoubt.user_id == user.id).count()
    usage_rows = db.query(AIUsageLog).filter(AIUsageLog.user_id == user.id).all()
    total_tokens = sum(int(getattr(u, "total_tokens", 0) or 0) for u in usage_rows)

    return {
        "account": {
            "id": user.id,
            "name": user.name or user.username,
            "username": user.username,
            "email": user.email,
            "role": getattr(user, "role", "student") or "student",
            "university": getattr(user, "university", "BPUT") or "BPUT",
            "semester": getattr(user, "semester", 5) or 5,
            "discipline": getattr(user, "discipline", "general") or "general",
            "experience_years": getattr(user, "experience_years", 0) or 0,
            "preferred_mode": getattr(user, "preferred_mode", "learn") or "learn",
            "preferred_model": getattr(user, "preferred_model", "auto") or "auto",
            "preferred_theme": getattr(user, "preferred_theme", "light") or "light",
            "created_at": user.created_at.isoformat() if getattr(user, "created_at", None) else None,
        },
        "privacy": {
            "allow_model_improvement": _user_bool_pref(user, "allow_model_improvement", True),
            "save_calc_logs": _user_bool_pref(user, "save_calc_logs", True),
        },
        "data_summary": {
            "conversations_count": convs_count,
            "messages_count": len(msgs),
            "attachments_count": len(att_msgs),
            "attachment_bytes": att_bytes,
            "calculation_logs_count": calc_count,
            "escalated_doubts_count": doubts_count,
            "ai_usage_count": len(usage_rows),
            "total_tokens": total_tokens,
        },
    }


def _maybe_log_calculation(
    db: Session,
    user_id: Optional[int],
    conversation_id: Optional[int],
    calculator_type: str,
    title: str,
    inputs_obj: Any,
    assumptions_obj: Any,
    results_obj: Any,
    units_used: str,
    standard_cited: Optional[str] = None,
):
    if not user_id:
        return
    user = db.query(User).filter(User.id == user_id).first()
    if user and not _user_bool_pref(user, "save_calc_logs", True):
        return
    log = CalculationLog(
        user_id=user_id,
        conversation_id=conversation_id,
        calculator_type=calculator_type,
        title=title,
        inputs_json=json.dumps(inputs_obj),
        assumptions_json=json.dumps(assumptions_obj if assumptions_obj is not None else []),
        results_json=json.dumps(results_obj),
        units_used=units_used,
        standard_cited=standard_cited,
    )
    db.add(log)
    db.commit()


@app.get("/api/user/data/summary/{user_id}")
def get_user_data_summary(user_id: int, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    require_authenticated_ownership(user_id, authorization)
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return _build_user_data_summary(db, user)


@app.patch("/api/user/account")
def update_user_account_and_privacy(
    req: AccountUpdateRequest,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    require_authenticated_ownership(req.user_id, authorization)
    user = db.query(User).filter(User.id == req.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if req.name is not None:
        clean_name = req.name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Display name cannot be empty.")
        user.name = clean_name[:120]
    if req.university is not None:
        clean_uni = req.university.strip()
        if clean_uni:
            user.university = clean_uni[:150]
    if req.semester is not None:
        if req.semester < 1 or req.semester > 12:
            raise HTTPException(status_code=400, detail="Semester must be between 1 and 12.")
        user.semester = req.semester
    if req.experience_years is not None:
        if req.experience_years < 0 or req.experience_years > 70:
            raise HTTPException(status_code=400, detail="Experience years must be between 0 and 70.")
        user.experience_years = req.experience_years
    if req.allow_model_improvement is not None:
        user.allow_model_improvement = 1 if req.allow_model_improvement else 0
    if req.save_calc_logs is not None:
        user.save_calc_logs = 1 if req.save_calc_logs else 0

    db.commit()
    db.refresh(user)
    return {
        "status": "success",
        "message": "Account & data preferences updated.",
        **_build_user_data_summary(db, user),
    }


@app.post("/api/user/account/change-password")
def change_user_password(
    req: ChangePasswordRequest,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    require_authenticated_ownership(req.user_id, authorization)
    user = db.query(User).filter(User.id == req.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if not verify_password((req.current_password or "").strip(), user.password):
        raise HTTPException(status_code=401, detail="Current password is incorrect.")

    new_pw = (req.new_password or "").strip()
    if len(new_pw) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters long.")
    if len(new_pw) > 128:
        raise HTTPException(status_code=400, detail="New password must be 128 characters or fewer.")

    user.password = hash_password(new_pw)
    db.commit()
    record_security_event("USER_PASSWORD_CHANGED", severity="INFO", details=f"User #{user.id} updated account password")
    return {"status": "success", "message": "Password updated successfully."}


@app.get("/api/user/data/export/{user_id}")
def export_user_personal_data(user_id: int, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    require_authenticated_ownership(user_id, authorization)
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    summary = _build_user_data_summary(db, user)
    convs = db.query(Conversation).filter(Conversation.user_id == user.id).order_by(Conversation.updated_at.desc()).all()
    exported_convs = []
    for c in convs:
        msgs = db.query(ChatMessage).filter(ChatMessage.conversation_id == c.id).order_by(ChatMessage.timestamp.asc()).all()
        exported_convs.append({
            "id": c.id,
            "title": c.title,
            "discipline": c.discipline,
            "created_at": c.created_at.isoformat() if c.created_at else None,
            "updated_at": c.updated_at.isoformat() if c.updated_at else None,
            "messages": [
                {
                    "id": m.id,
                    "role": m.role,
                    "content": m.content,
                    "discipline": m.discipline,
                    "mode": m.mode,
                    "model": m.model,
                    "feedback": m.feedback,
                    "attachment_url": m.attachment_url,
                    "attachment_type": m.attachment_type,
                    "file_name": m.file_name,
                    "file_size": m.file_size,
                    "timestamp": m.timestamp.isoformat() if m.timestamp else None,
                }
                for m in msgs
            ],
        })

    calc_logs = db.query(CalculationLog).filter(CalculationLog.user_id == user.id).order_by(CalculationLog.timestamp.desc()).all()
    doubts = db.query(EscalatedDoubt).filter(EscalatedDoubt.user_id == user.id).order_by(EscalatedDoubt.created_at.desc()).all()

    payload = {
        "exported_at": datetime.utcnow().isoformat() + "Z",
        "service": "EngiBot",
        **summary,
        "conversations": exported_convs,
        "calculation_logs": [
            {
                "id": l.id,
                "calculator_type": l.calculator_type,
                "title": l.title,
                "inputs": json.loads(l.inputs_json) if l.inputs_json else {},
                "results": json.loads(l.results_json) if l.results_json else {},
                "units": l.units_used,
                "standard_cited": l.standard_cited,
                "timestamp": l.timestamp.isoformat() if l.timestamp else None,
            }
            for l in calc_logs
        ],
        "escalated_doubts": [
            {
                "id": d.id,
                "discipline": d.discipline,
                "question_summary": d.question_summary,
                "status": d.status,
                "resolution_notes": d.resolution_notes,
                "created_at": d.created_at.isoformat() if d.created_at else None,
            }
            for d in doubts
        ],
    }

    return JSONResponse(
        content=payload,
        headers={"Content-Disposition": f'attachment; filename="engibot-my-data-{user.id}.json"'},
    )


@app.post("/api/user/data/clear")
def clear_user_personal_data(
    req: ClearUserDataRequest,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    require_authenticated_ownership(req.user_id, authorization)
    user = db.query(User).filter(User.id == req.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    scope = (req.scope or "").strip().lower()
    if scope not in ("chats", "calc_logs", "all_activity"):
        raise HTTPException(status_code=400, detail="Invalid clear scope. Use 'chats', 'calc_logs', or 'all_activity'.")

    removed_files = 0
    if scope in ("chats", "all_activity"):
        user_msgs = db.query(ChatMessage).filter(ChatMessage.user_id == user.id).all()
        removed_files = _cleanup_user_local_uploads(db, user_msgs)
        db.query(CalculationLog).filter(CalculationLog.user_id == user.id).update({"conversation_id": None})
        db.query(AIUsageLog).filter(AIUsageLog.user_id == user.id).update({"conversation_id": None})
        db.query(ChatMessage).filter(ChatMessage.user_id == user.id).delete()
        db.query(Conversation).filter(Conversation.user_id == user.id).delete()

    if scope in ("calc_logs", "all_activity"):
        db.query(CalculationLog).filter(CalculationLog.user_id == user.id).delete()

    if scope == "all_activity":
        db.query(EscalatedDoubt).filter(EscalatedDoubt.user_id == user.id).delete()
        db.query(AIUsageLog).filter(AIUsageLog.user_id == user.id).update({"user_id": None})

    db.commit()
    record_security_event("USER_DATA_CLEARED", severity="INFO", details=f"User #{user.id} cleared data scope={scope}")
    return {
        "status": "success",
        "scope": scope,
        "removed_files": removed_files,
        "message": (
            "All chat history and attachments permanently deleted."
            if scope == "chats"
            else "All calculation audit logs permanently deleted."
            if scope == "calc_logs"
            else "All chats, files, calculation logs, and activity history permanently cleared."
        ),
        **_build_user_data_summary(db, user),
    }


@app.post("/api/user/account/delete")
def delete_own_user_account(
    req: DeleteAccountRequest,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    require_authenticated_ownership(req.user_id, authorization)
    user = db.query(User).filter(User.id == req.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if user.email and user.email.strip().lower() in [e.lower() for e in ADMIN_EMAILS]:
        raise HTTPException(status_code=400, detail="Primary administrator account cannot be self-deleted.")

    if (req.confirm_text or "").strip().upper() != "DELETE":
        raise HTTPException(status_code=400, detail="Please type DELETE to confirm permanent account removal.")

    if not verify_password((req.password or "").strip(), user.password):
        raise HTTPException(status_code=401, detail="Incorrect account password.")

    user_msgs = db.query(ChatMessage).filter(ChatMessage.user_id == user.id).all()
    _cleanup_user_local_uploads(db, user_msgs)
    db.query(AIUsageLog).filter(AIUsageLog.user_id == user.id).update({"user_id": None, "conversation_id": None})
    db.query(EscalatedDoubt).filter(EscalatedDoubt.user_id == user.id).delete()
    db.query(ChatMessage).filter(ChatMessage.user_id == user.id).delete()
    db.query(Conversation).filter(Conversation.user_id == user.id).delete()
    db.query(CalculationLog).filter(CalculationLog.user_id == user.id).delete()
    db.query(HandoffToken).filter(HandoffToken.user_id == user.id).delete()
    if user.email:
        db.query(EmailOTP).filter(func.lower(EmailOTP.email) == user.email.strip().lower()).delete()

    deleted_uid = user.id
    deleted_uname = user.username
    db.delete(user)
    db.commit()

    revoke_session_token(authorization, user_id=deleted_uid, db=db)
    record_security_event("USER_SELF_DELETED", severity="INFO", details=f"User #{deleted_uid} ({deleted_uname}) permanently deleted their account and data")
    return {"status": "success", "message": "Your account and all personal data have been permanently deleted."}

# ========================================================
# Deterministic Engineering Calculators
# ========================================================

@app.post("/api/calculators/beam-bending")
def api_beam_bending(req: BeamBendingRequest, db: Session = Depends(get_db)):
    try:
        res = calculators.calculate_beam_bending(
            beam_type=req.beam_type,
            load_type=req.load_type,
            span_m=req.span_m,
            load_val=req.load_val,
            load_pos_m=req.load_pos_m or 0.0
        )
        _maybe_log_calculation(
            db, req.user_id, req.conversation_id,
            "beam_bending", res["title"], res["inputs"], res["assumptions"], res["results"],
            res["units"], res.get("standard_cited"),
        )
        return res
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/calculators/cable-sizing")
def api_cable_sizing(req: CableSizingRequest, db: Session = Depends(get_db)):
    try:
        res = calculators.calculate_cable_sizing(
            power_kw=req.power_kw,
            voltage_v=req.voltage_v,
            length_m=req.length_m,
            power_factor=req.power_factor or 0.85,
            is_three_phase=req.is_three_phase if req.is_three_phase is not None else True,
            conductor=req.conductor or "aluminum",
            insulation=req.insulation or "xlpe",
            max_drop_pct=req.max_drop_pct or 3.0
        )
        _maybe_log_calculation(
            db, req.user_id, req.conversation_id,
            "cable_sizing", res["title"], res["inputs"], res["assumptions"], res["results"],
            res["units"], res.get("standard_cited"),
        )
        return res
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/calculators/circuit-analysis")
def api_circuit_analysis(req: CircuitAnalysisRequest, db: Session = Depends(get_db)):
    try:
        res = calculators.calculate_circuit_analysis(
            circuit_mode=req.circuit_mode,
            resistance_ohms=req.resistance_ohms,
            inductance_mh=req.inductance_mh or 0.0,
            capacitance_uf=req.capacitance_uf or 0.0,
            frequency_hz=req.frequency_hz or 50.0,
            voltage_v=req.voltage_v or 230.0
        )
        _maybe_log_calculation(
            db, req.user_id, req.conversation_id,
            "circuit_analysis", res["title"], res["inputs"], [], res["results"],
            res["units"], res.get("standard_cited"),
        )
        return res
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/calculators/algo-complexity")
def api_algo_complexity(req: AlgoComplexityRequest, db: Session = Depends(get_db)):
    try:
        res = calculators.calculate_algo_complexity(
            algorithm=req.algorithm,
            raw_array=req.raw_array
        )
        _maybe_log_calculation(
            db, req.user_id, req.conversation_id,
            "algo_complexity", res["title"], res["inputs"], [], res["results"],
            "Operations & Big-O", res.get("standard_cited"),
        )
        return res
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/calculators/stress-strain")
def api_stress_strain(req: StressStrainRequest, db: Session = Depends(get_db)):
    try:
        res = calculators.calculate_stress_strain(
            force_kn=req.force_kn,
            shape=req.shape,
            dim1_mm=req.dim1_mm,
            dim2_mm=req.dim2_mm or 0.0,
            orig_length_m=req.orig_length_m or 1.0,
            delta_l_mm=req.delta_l_mm or 0.0,
            yield_strength_mpa=req.yield_strength_mpa or 250.0
        )
        _maybe_log_calculation(
            db, req.user_id, req.conversation_id,
            "stress_strain", res["title"], res["inputs"], [], res["results"],
            res["units"], res.get("standard_cited"),
        )
        return res
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/calculators/unit-converter")
def api_unit_converter(req: UnitConvertRequest):
    try:
        res = calculators.calculate_unit_conversion(
            category=req.category,
            value=req.value,
            from_unit=req.from_unit,
            to_unit=req.to_unit
        )
        return res
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/api/calculation-logs/{user_id}")
def get_calculation_logs(user_id: int, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    verify_ownership(user_id, authorization)
    logs = db.query(CalculationLog).filter(CalculationLog.user_id == user_id).order_by(CalculationLog.timestamp.desc()).limit(50).all()
    return [{
        "id": l.id,
        "calculator_type": l.calculator_type,
        "title": l.title,
        "inputs": json.loads(l.inputs_json) if l.inputs_json else {},
        "results": json.loads(l.results_json) if l.results_json else {},
        "units": l.units_used,
        "standard_cited": l.standard_cited,
        "timestamp": l.timestamp.strftime("%Y-%m-%d %H:%M:%S") if l.timestamp else ""
    } for l in logs]

# ========================================================
# Human Doubt Escalation
# ========================================================

@app.post("/api/escalate-doubt")
def escalate_doubt(req: EscalationRequest, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    verify_ownership(req.user_id, authorization)
    doubt = EscalatedDoubt(
        user_id=req.user_id,
        conversation_id=req.conversation_id,
        discipline=req.discipline,
        question_summary=req.question_summary.strip()
    )
    db.add(doubt)
    db.commit()
    db.refresh(doubt)
    return {
        "status": "success",
        "ticket_id": f"ENG-DOUBT-{doubt.id:04d}",
        "message": "Your doubt has been forwarded to the faculty and senior engineering mentor queue.",
        "created_at": doubt.created_at.strftime("%Y-%m-%d %H:%M:%S")
    }

# ========================================================
# Exam Mode Endpoints (PYQs, Quizzes, Flashcards)
# ========================================================

def verify_exam_mode_access(authorization: Optional[str], db: Session):
    """Restrict Exam Prep endpoints to Student / Learn Mode accounts when authenticated."""
    if not authorization:
        return
    uid = verify_session_token(authorization)
    if uid is None:
        raise HTTPException(status_code=401, detail="Unauthorized: Invalid or expired session token.")
    user = db.query(User).filter(User.id == uid).first()
    if user and (user.preferred_mode or "learn").strip().lower() == "work":
        raise HTTPException(
            status_code=403,
            detail="Exam Prep mode is only available for Student / Learn Mode accounts."
        )

@app.post("/api/exam/pyq")
def generate_pyq(req: ExamPYQRequest, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    verify_exam_mode_access(authorization, db)
    prompt = f"Generate 5 high-yield previous-year exam questions (PYQs) for {req.university} Semester {req.semester} students in the discipline of {req.discipline.upper()}."
    if req.subject:
        prompt += f" Subject: {req.subject}."
    if req.unit_module:
        prompt += f" Unit / Module: {req.unit_module}."
    prompt += " For each question, indicate the expected marks weighting (e.g., 5 Marks, 10 Marks, or 15 Marks), the key concept tested, and a concise 2-line solution outline using proper units and KaTeX math ($...$)."
    system_inst = "You are a university engineering examination controller and professor. Output crisp, high-yield previous year questions formatted in clean Markdown with $...$ / $$...$$ KaTeX math and tagged fenced code blocks where applicable."
    ans = clean_chatbot_response(generate_ai_response(system_inst, [], prompt))
    return {"discipline": req.discipline, "university": req.university, "semester": req.semester, "pyq_content": ans}

@app.post("/api/exam/quiz")
def generate_quiz(req: ExamQuizRequest, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    verify_exam_mode_access(authorization, db)
    prompt = f"Generate a {req.num_questions or 5}-question multiple-choice practice quiz on the topic '{req.topic}' for engineering students in {req.discipline.upper()}. Each question must have 4 options (A, B, C, D) and clearly state the correct option with a 1-sentence engineering justification."
    system_inst = "You are an engineering quiz author. Output challenging conceptual engineering multiple-choice questions formatted in clean Markdown with $...$ KaTeX math, answer key, and brief justifications."
    ans = clean_chatbot_response(generate_ai_response(system_inst, [], prompt))
    return {"discipline": req.discipline, "topic": req.topic, "quiz_content": ans}

@app.post("/api/exam/flashcards")
def generate_flashcards(req: ExamQuizRequest, authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    verify_exam_mode_access(authorization, db)
    prompt = f"Generate 6 formula and key principle revision flashcards for '{req.topic}' in {req.discipline.upper()}. Format each card clearly with **Card Front:** Concept / Formula Name and **Card Back:** Governing Equation (in $...$ / $$...$$), SI Units, and 1 Practical Rule."
    system_inst = "You are an engineering flashcard creator. Deliver dense, high-retention formulas and rules in clean Markdown with KaTeX math."
    ans = clean_chatbot_response(generate_ai_response(system_inst, [], prompt))
    return {"discipline": req.discipline, "topic": req.topic, "flashcards_content": ans}

# ========================================================
# Administrator Portal: OTP & MFA Auth, User Management,
# Software Performance, Confusion Matrix & Analytics Graphs
# ========================================================

raw_admin_emails = os.getenv("ADMIN_EMAILS", os.getenv("ADMIN_EMAIL", "soubhaxainnovations@gmail.com"))
ADMIN_EMAILS = [e.strip().lower() for e in raw_admin_emails.split(",") if e.strip()]

ADMIN_RECOVERY_KEY = os.getenv("ADMIN_RECOVERY_KEY", "").strip()
SERVER_START_TIME = datetime.utcnow()

# Ephemeral storage for admin challenges & authenticated sessions
ADMIN_MFA_CHALLENGES = {}  # token -> {"email": email, "expires": timestamp, "totp_secret": secret}
ADMIN_ACTIVE_SESSIONS = {} # token -> {"email": email, "expires": timestamp}

def get_admin_totp_secret(email: str) -> str:
    """
    Returns a secure 32-character base32 TOTP secret for the admin account.
    Consistent across restarts so Google Authenticator does not need to be re-scanned repeatedly.
    """
    env_secret = os.getenv("ADMIN_TOTP_SECRET")
    if env_secret and len(env_secret.strip()) >= 16:
        return env_secret.strip().replace(" ", "").upper()
    salt = "EngiBot-Master-MFA-2026-SuperAdmin-Salt"
    h = hashlib.sha256(f"{email.lower().strip()}:{salt}".encode()).digest()[:20]
    return base64.b32encode(h).decode("ascii").replace("=", "")

def generate_totp(secret: str, interval: int = 30, digits: int = 6) -> str:
    """RFC 6238 TOTP generator (compatible with Google Authenticator)."""
    secret = secret.strip().replace(" ", "").upper()
    missing_padding = len(secret) % 8
    if missing_padding:
        secret += "=" * (8 - missing_padding)
    key = base64.b32decode(secret, casefold=True)
    counter = int(time.time() // interval)
    counter_bytes = struct.pack(">Q", counter)
    h = hmac.new(key, counter_bytes, hashlib.sha1).digest()
    offset = h[-1] & 0x0F
    code_int = struct.unpack(">I", h[offset:offset+4])[0] & 0x7FFFFFFF
    return str(code_int % (10 ** digits)).zfill(digits)

def verify_totp(token: str, secret: str, interval: int = 30, digits: int = 6, valid_window: int = 1) -> bool:
    """RFC 6238 TOTP validator with +/- 1 interval window drift allowance."""
    if not token or not secret:
        return False
    token_str = token.strip()
    secret = secret.strip().replace(" ", "").upper()
    missing_padding = len(secret) % 8
    if missing_padding:
        secret += "=" * (8 - missing_padding)
    try:
        key = base64.b32decode(secret, casefold=True)
    except Exception:
        return False
    current_counter = int(time.time() // interval)
    for drift in range(-valid_window, valid_window + 1):
        counter = current_counter + drift
        counter_bytes = struct.pack(">Q", counter)
        h = hmac.new(key, counter_bytes, hashlib.sha1).digest()
        offset = h[-1] & 0x0F
        code_int = struct.unpack(">I", h[offset:offset+4])[0] & 0x7FFFFFFF
        candidate = str(code_int % (10 ** digits)).zfill(digits)
        if hmac.compare_digest(candidate, token_str):
            return True
    return False

def generate_admin_session_token(email: str) -> str:
    """Issues an HMAC-SHA256 signed admin bearer token valid for 24 hours."""
    exp = int(time.time()) + 86400
    email_b64 = base64.urlsafe_b64encode(email.strip().lower().encode()).decode().rstrip("=")
    payload = f"{email_b64}.{exp}"
    sig = hmac.new(SESSION_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return f"adm2.{payload}.{sig}"

def verify_admin_token(authorization: Optional[str] = Header(None), x_admin_token: Optional[str] = Header(None)):
    token = None
    if authorization and authorization.startswith("Bearer "):
        token = authorization.split("Bearer ")[1].strip()
    elif x_admin_token:
        token = x_admin_token.strip()

    if not token:
        raise HTTPException(
            status_code=401,
            detail="Admin session expired or invalid. Please authenticate via the Admin Dual-Factor portal."
        )

    # 1. Check ephemeral in-memory session table
    if token in ADMIN_ACTIVE_SESSIONS:
        session_info = ADMIN_ACTIVE_SESSIONS[token]
        if time.time() > session_info["expires"]:
            del ADMIN_ACTIVE_SESSIONS[token]
            raise HTTPException(status_code=401, detail="Admin session has expired. Please re-authenticate.")
        return session_info["email"]

    # 2. Verify stateless HMAC-signed admin token (survives backend restarts)
    if token.startswith("adm2."):
        parts = token.split(".")
        if len(parts) == 4:
            _, email_b64, exp_str, sig = parts
            payload = f"{email_b64}.{exp_str}"
            expected_sig = hmac.new(SESSION_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()
            if hmac.compare_digest(sig, expected_sig):
                try:
                    if time.time() > int(exp_str):
                        raise HTTPException(status_code=401, detail="Admin session has expired. Please re-authenticate.")
                    padded = email_b64 + "=" * (-len(email_b64) % 4)
                    decoded_email = base64.urlsafe_b64decode(padded.encode()).decode().lower().strip()
                    if decoded_email in [e.lower() for e in ADMIN_EMAILS]:
                        return decoded_email
                except HTTPException:
                    raise
                except Exception:
                    pass

    raise HTTPException(
        status_code=401,
        detail="Admin session expired or invalid. Please authenticate via the Admin Dual-Factor portal."
    )

@app.post("/api/admin/login/send-otp")
def admin_login_send_otp(req: AdminOTPRequest, db: Session = Depends(get_db)):
    email_clean = req.email.strip().lower()
    if email_clean not in [e.lower() for e in ADMIN_EMAILS]:
        raise HTTPException(
            status_code=403,
            detail="Access Denied: This email address is not registered for administrator privileges."
        )

    # Ensure admin user exists in DB with role='admin'
    admin_user = db.query(User).filter(User.email == email_clean).first()
    if not admin_user:
        admin_user = User(
            name="Soubhagya (System Admin)",
            email=email_clean,
            username="admin_soubhagya",
            password=secrets.token_hex(16),
            role="admin",
            discipline="general",
            preferred_mode="work"
        )
        db.add(admin_user)
        db.commit()
    else:
        if admin_user.role != "admin":
            admin_user.role = "admin"
            db.commit()

    # Rate limit admin OTP requests
    check_otp_send_rate_limit(email_clean)

    # Generate 6-digit numeric OTP
    otp_code = f"{secrets.randbelow(900000) + 100000}"
    expires_at = datetime.utcnow() + timedelta(minutes=10)

    # Invalidate prior OTPs
    db.query(EmailOTP).filter(
        EmailOTP.email == email_clean,
        EmailOTP.is_used == 0
    ).update({"is_used": 2})

    mail_res = send_otp_email(email_clean, otp_code)
    is_demo = not mail_res.get("sent")

    new_otp = EmailOTP(
        email=email_clean,
        otp_code=hash_otp_code(otp_code),
        expires_at=expires_at,
        is_used=0
    )
    db.add(new_otp)
    db.commit()

    return {
        "status": "success",
        "message": f"Administrator verification code sent to {email_clean}.",
        "step": "verify-otp",
        "email": email_clean
    }

@app.post("/api/admin/login/verify-otp")
def admin_login_verify_otp(req: AdminOTPVerifyRequest, db: Session = Depends(get_db)):
    email_clean = req.email.strip().lower()
    code_clean = req.otp_code.strip()

    if email_clean not in [e.lower() for e in ADMIN_EMAILS]:
        raise HTTPException(status_code=403, detail="Unauthorized administrator email.")

    now = datetime.utcnow()
    candidates = db.query(EmailOTP).filter(
        EmailOTP.email == email_clean,
        EmailOTP.is_used == 0,
        EmailOTP.expires_at >= now
    ).order_by(EmailOTP.id.desc()).all()

    otp_record = None
    for cand in candidates:
        if verify_stored_otp(code_clean, cand.otp_code):
            otp_record = cand
            break

    if not otp_record:
        check_otp_verify_rate_limit(email_clean)
        raise HTTPException(status_code=400, detail="Invalid or expired OTP code. Please request a new code.")

    reset_otp_verify_rate_limit(email_clean)
    otp_record.is_used = 1
    db.commit()

    # Generate MFA Challenge Session Token (valid for 10 minutes)
    mfa_token = f"mfa_{secrets.token_hex(20)}"
    totp_secret = get_admin_totp_secret(email_clean)
    totp_uri = f"otpauth://totp/EngiBot:{email_clean}?secret={totp_secret}&issuer=EngiBot&algorithm=SHA1&digits=6&period=30"
    
    ADMIN_MFA_CHALLENGES[mfa_token] = {
        "email": email_clean,
        "totp_secret": totp_secret,
        "expires": time.time() + 600
    }

    return {
        "status": "mfa_required",
        "message": "Email OTP verified. Scan the QR code with Google Authenticator and enter the 6-digit rolling code.",
        "mfa_token": mfa_token,
        "totp_secret": totp_secret,
        "totp_uri": totp_uri,
        "step": "mfa"
    }

@app.post("/api/admin/login/verify-mfa")
def admin_login_verify_mfa(req: AdminMFAVerifyRequest, db: Session = Depends(get_db)):
    email_clean = req.email.strip().lower()
    mfa_token = req.mfa_token.strip()
    mfa_code = req.mfa_code.strip()

    if mfa_token not in ADMIN_MFA_CHALLENGES:
        raise HTTPException(status_code=400, detail="MFA challenge session expired or invalid. Please re-authenticate.")

    challenge = ADMIN_MFA_CHALLENGES[mfa_token]
    if time.time() > challenge["expires"] or challenge["email"] != email_clean:
        if mfa_token in ADMIN_MFA_CHALLENGES:
            del ADMIN_MFA_CHALLENGES[mfa_token]
        raise HTTPException(status_code=400, detail="MFA challenge session has expired.")

    totp_secret = challenge.get("totp_secret") or get_admin_totp_secret(email_clean)

    # 1. Primary Check: Standard RFC 6238 TOTP rolling 6-digit code from Google/Microsoft Authenticator
    is_valid_totp = verify_totp(mfa_code, totp_secret)

    # 2. Secondary Recovery Check: Environment configured recovery key (never hardcoded)
    is_recovery_key = False
    if ADMIN_RECOVERY_KEY and len(ADMIN_RECOVERY_KEY) >= 16:
        is_recovery_key = hmac.compare_digest(mfa_code.upper(), ADMIN_RECOVERY_KEY.upper())

    if not is_valid_totp and not is_recovery_key:
        raise HTTPException(
            status_code=401,
            detail="Invalid Authenticator Code. Please enter the current 6-digit rolling code from your Google Authenticator app."
        )

    # Challenge passed - remove used challenge token
    del ADMIN_MFA_CHALLENGES[mfa_token]

    # Issue persistent signed Admin Bearer Session Token (valid for 24 hours)
    admin_token = generate_admin_session_token(email_clean)
    ADMIN_ACTIVE_SESSIONS[admin_token] = {
        "email": email_clean,
        "expires": time.time() + 86400
    }

    admin_user = db.query(User).filter(User.email == email_clean).first()
    record_admin_audit(email_clean, "LOGIN_MFA_SUCCESS", "Dual-factor authenticated via Email OTP + RFC 6238 TOTP", target="Admin Portal", db=db)

    return {
        "status": "success",
        "message": "Dual-factor administrator authentication successful.",
        "admin_token": admin_token,
        "admin": {
            "id": admin_user.id if admin_user else 0,
            "email": email_clean,
            "name": getattr(admin_user, "name", "System Administrator") or "Soubhagya (System Admin)",
            "username": getattr(admin_user, "username", "admin"),
            "role": "admin"
        }
    }

@app.get("/api/admin/verify-session")
def admin_verify_session(admin_email: str = Depends(verify_admin_token)):
    return {
        "status": "active",
        "email": admin_email,
        "role": "admin"
    }

@app.get("/api/admin/users")
def admin_get_users(admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    users = db.query(User).order_by(User.id.desc()).all()
    user_list = []
    branch_counts = {"general": 0, "cse": 0, "civil": 0, "ece": 0, "eee": 0, "mech": 0}
    mode_counts = {"learn": 0, "work": 0}

    for u in users:
        disc = getattr(u, "discipline", "general") or "general"
        branch_counts[disc] = branch_counts.get(disc, 0) + 1

        pmode = getattr(u, "preferred_mode", "learn") or "learn"
        mode_counts[pmode] = mode_counts.get(pmode, 0) + 1

        msg_count = db.query(ChatMessage).filter(ChatMessage.user_id == u.id).count()
        conv_count = db.query(Conversation).filter(Conversation.user_id == u.id).count()

        created_str = ""
        c_at = getattr(u, "created_at", None)
        if c_at:
            created_str = c_at.strftime("%Y-%m-%d %H:%M")
        elif getattr(u, "dob", None):
            created_str = str(u.dob)

        user_list.append({
            "id": u.id,
            "name": u.name or u.username,
            "username": u.username,
            "email": u.email,
            "phone_number": getattr(u, "phone_number", ""),
            "discipline": disc,
            "preferred_mode": pmode,
            "role": getattr(u, "role", "student") or "student",
            "is_active": getattr(u, "is_active", 1) if getattr(u, "is_active", 1) is not None else 1,
            "created_at": created_str,
            "message_count": msg_count,
            "conversation_count": conv_count
        })

    return {
        "total_users": len(users),
        "active_users": sum(1 for u in user_list if u["is_active"] == 1),
        "branch_counts": branch_counts,
        "mode_counts": mode_counts,
        "users": user_list
    }

@app.put("/api/admin/users/{user_id}/status")
def admin_toggle_user_status(user_id: int, req: UserStatusUpdateRequest, admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    target_user = db.query(User).filter(User.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found.")

    if target_user.email and target_user.email.lower() == admin_email.lower():
        raise HTTPException(status_code=400, detail="Cannot alter administrator account status.")

    target_user.is_active = 1 if req.is_active else 0
    db.commit()
    db.refresh(target_user)
    status_label = 'Active' if target_user.is_active else 'Suspended'
    record_admin_audit(
        admin_email,
        "TOGGLE_USER_STATUS",
        f"Changed status of user '{target_user.username}' (ID: {target_user.id}) to {status_label}",
        target=f"User #{target_user.id}",
        db=db,
    )

    return {
        "status": "success",
        "user_id": target_user.id,
        "is_active": target_user.is_active,
        "message": f"User status updated to {status_label}."
    }

@app.delete("/api/admin/users/{user_id}")
def admin_delete_user(user_id: int, admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    target_user = db.query(User).filter(User.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found.")

    if target_user.email and target_user.email.lower() == admin_email.lower():
        raise HTTPException(status_code=400, detail="Cannot delete administrator account.")

    target_name = target_user.name or target_user.username
    # Cascade delete chats, messages, logs, doubts, and usage telemetry references
    db.query(AIUsageLog).filter(AIUsageLog.user_id == user_id).update({"user_id": None})
    db.query(EscalatedDoubt).filter(EscalatedDoubt.user_id == user_id).delete()
    db.query(ChatMessage).filter(ChatMessage.user_id == user_id).delete()
    db.query(Conversation).filter(Conversation.user_id == user_id).delete()
    db.query(CalculationLog).filter(CalculationLog.user_id == user_id).delete()
    db.delete(target_user)
    db.commit()

    record_admin_audit(
        admin_email,
        "DELETE_USER",
        f"Permanently deleted user '{target_name}' (ID: {user_id}) and all conversations",
        target=f"User #{user_id}",
        db=db,
    )

    return {
        "status": "success",
        "message": f"User '{target_user.username}' and all associated history have been removed."
    }

@app.get("/api/admin/performance")
def admin_get_performance(admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    uptime_sec = int((datetime.utcnow() - SERVER_START_TIME).total_seconds())
    hours, remainder = divmod(uptime_sec, 3600)
    minutes, seconds = divmod(remainder, 60)
    uptime_formatted = f"{hours}h {minutes}m {seconds}s"

    total_convs = db.query(Conversation).count()
    total_msgs = db.query(ChatMessage).count()
    user_msgs = db.query(ChatMessage).filter(ChatMessage.role == 'user').count()
    ai_msgs = db.query(ChatMessage).filter(ChatMessage.role == 'ai').count()
    calc_runs = db.query(CalculationLog).count()

    usage_rows = db.query(AIUsageLog).all()
    success_rows = [r for r in usage_rows if r.status == "success"]
    error_rows = [r for r in usage_rows if r.status == "error"]
    blocked_rows = [r for r in usage_rows if r.status in ("boundary_blocked", "moderation_blocked")]

    if usage_rows:
        avg_latency_ms = round(sum(r.latency_ms for r in success_rows) / len(success_rows)) if success_rows else 0
        total_tokens_served = sum(r.total_tokens for r in usage_rows)
        error_rate_pct = round((len(error_rows) / len(usage_rows)) * 100, 2)
        resolution_rate_pct = round((len(success_rows) / max(len(usage_rows), 1)) * 100, 1)
    else:
        avg_latency_ms = 0
        total_tokens_served = sum(estimate_tokens(m.content or "") for m in db.query(ChatMessage).all())
        error_rate_pct = 0.0
        boundary_msgs = db.query(ChatMessage).filter(
            ChatMessage.role == 'ai',
            ChatMessage.model.in_(["Branch Boundary Guard", "Content Moderation Guard"])
        ).count()
        resolution_rate_pct = round(((max(ai_msgs - boundary_msgs, 0)) / ai_msgs) * 100, 1) if ai_msgs > 0 else 100.0

    # Real user CSAT from ChatMessage.feedback (1 = +1, -1 = -1)
    rated_msgs = db.query(ChatMessage).filter(ChatMessage.role == 'ai', ChatMessage.feedback != 0).all()
    feedback_count = len(rated_msgs)
    if feedback_count > 0:
        positive_count = sum(1 for m in rated_msgs if (m.feedback or 0) > 0)
        positive_pct = round((positive_count / feedback_count) * 100, 1)
        csat_score = round(1.0 + 4.0 * (positive_count / feedback_count), 2)
    else:
        positive_pct = None
        csat_score = None

    def _provider_stats(pid: str, name: str, model_id: str, configured: bool, ctx: str, engine_type: str):
        p_rows = [r for r in usage_rows if r.provider == pid]
        p_succ = [r for r in p_rows if r.status == "success"]
        latencies = sorted(r.latency_ms for r in p_succ if r.latency_ms > 0)
        avg_lat = round(sum(latencies) / len(latencies)) if latencies else 0
        p95_lat = latencies[min(len(latencies) - 1, int(len(latencies) * 0.95))] if latencies else 0
        succ_rate = round((len(p_succ) / len(p_rows)) * 100, 1) if p_rows else (100.0 if configured else 0.0)
        total_tok = sum(r.total_tokens for r in p_succ)
        total_sec = sum(r.latency_ms for r in p_succ) / 1000.0
        avg_tps = round(sum(r.completion_tokens for r in p_succ) / total_sec, 1) if total_sec > 0 else 0.0
        return {
            "id": pid,
            "name": name,
            "model_identifier": model_id,
            "status": "Active & Configured" if configured else "Not Configured",
            "requests": len(p_rows),
            "avg_latency_ms": avg_lat,
            "p95_latency_ms": p95_lat,
            "tps": f"{avg_tps} tok/s" if avg_tps > 0 else "No traffic yet",
            "tokens_served": total_tok,
            "context_window": ctx,
            "success_rate": succ_rate,
            "engine_type": engine_type,
        }

    models_list = [
        _provider_stats(
            "groq",
            "Groq 120B Flagship",
            os.getenv("GROQ_MODEL", "openai/gpt-oss-120b"),
            bool(os.getenv("GROQ_API_KEY")),
            "131,072 tokens",
            "Groq LPU Inference",
        ),
        _provider_stats(
            "openrouter",
            "OpenRouter Cloud",
            os.getenv("OPENROUTER_MODEL", "nvidia/nemotron-3.5-lightning:free"),
            bool(os.getenv("OPENROUTER_API_KEY")),
            "65,536+ tokens",
            "Distributed OpenRouter Cloud",
        ),
        _provider_stats(
            "ollama",
            "EngiBot Custom (Ollama)",
            os.getenv("OLLAMA_MODEL", "engibot-model"),
            os.getenv("AI_PROVIDER", "auto").strip().lower() in ("ollama", "local"),
            "8,192 tokens",
            "Local GGUF Runtime",
        ),
    ]

    return {
        "system_status": "Maintenance Mode" if BOT_RUNTIME_CONFIG.get("maintenance_mode") else ("Healthy / Operational" if DB_STATUS.get("connected") else "Database Degraded"),
        "server_uptime_seconds": uptime_sec,
        "server_uptime_formatted": uptime_formatted,
        "start_time": SERVER_START_TIME.strftime("%Y-%m-%d %H:%M:%S UTC"),
        "total_conversations": total_convs,
        "total_messages": total_msgs,
        "avg_latency_ms": avg_latency_ms,
        "resolution_rate_pct": resolution_rate_pct,
        "csat_score": csat_score,
        "positive_feedback_pct": positive_pct,
        "feedback_count": feedback_count,
        "blocked_queries_count": len(blocked_rows),
        "database_engine": "PostgreSQL (Connected)" if DB_STATUS.get("connected") else "PostgreSQL (Disconnected)",
        "models": models_list,
        "metrics": {
            "total_conversations": total_convs,
            "total_messages": total_msgs,
            "queries_processed": user_msgs,
            "ai_completions": ai_msgs,
            "calculator_executions": calc_runs,
            "estimated_tokens_served": total_tokens_served,
            "error_rate_pct": error_rate_pct,
            "tracked_requests": len(usage_rows),
        }
    }

@app.get("/api/admin/confusion-matrix")
def admin_get_confusion_matrix(admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    disciplines = ["cse", "civil", "ece", "eee", "mech", "general"]
    labels = ["Computer Science", "Civil Engineering", "Electronics", "Electrical", "Mechanical", "General Engineering"]
    idx_map = {d: i for i, d in enumerate(disciplines)}

    matrix = [[0 for _ in disciplines] for _ in disciplines]
    user_messages = db.query(ChatMessage).filter(ChatMessage.role == "user").all()
    intercepted_guard_count = db.query(ChatMessage).filter(
        ChatMessage.role == "ai",
        ChatMessage.model == "Branch Boundary Guard"
    ).count()

    for m in user_messages:
        actual_disc = (m.discipline or "general").lower().strip()
        if actual_disc not in idx_map:
            actual_disc = "general"
        mismatch = detect_branch_mismatch(m.content or "", actual_disc)
        pred_disc = mismatch["target_discipline"] if mismatch and mismatch.get("target_discipline") in idx_map else actual_disc
        matrix[idx_map[actual_disc]][idx_map[pred_disc]] += 1

    total_samples = sum(sum(row) for row in matrix)
    true_positives = sum(matrix[i][i] for i in range(len(disciplines)))
    overall_accuracy = round((true_positives / total_samples) * 100, 2) if total_samples > 0 else 0.0

    per_class_stats = []
    precisions = []
    recalls = []

    for i in range(len(disciplines)):
        tp = matrix[i][i]
        fp = sum(matrix[r][i] for r in range(len(disciplines))) - tp
        fn = sum(matrix[i][c] for c in range(len(disciplines))) - tp
        support = sum(matrix[i])

        prec = round((tp / (tp + fp)) * 100, 1) if (tp + fp) > 0 else 0.0
        rec = round((tp / (tp + fn)) * 100, 1) if (tp + fn) > 0 else 0.0
        f1 = round((2 * prec * rec / (prec + rec)), 1) if (prec + rec) > 0 else 0.0

        if support > 0:
            precisions.append(prec)
            recalls.append(rec)

        per_class_stats.append({
            "discipline_id": disciplines[i],
            "name": labels[i],
            "support": support,
            "true_positives": tp,
            "false_positives": fp,
            "false_negatives": fn,
            "precision": prec,
            "recall": rec,
            "f1_score": f1
        })

    macro_precision = round(sum(precisions) / len(precisions), 1) if precisions else 0.0
    macro_recall = round(sum(recalls) / len(recalls), 1) if recalls else 0.0
    macro_f1 = round(2 * macro_precision * macro_recall / (macro_precision + macro_recall), 1) if (macro_precision + macro_recall) > 0 else 0.0

    off_diag_detected = total_samples - true_positives
    rejection_acc = round((min(intercepted_guard_count, off_diag_detected) / off_diag_detected) * 100, 1) if off_diag_detected > 0 else 100.0

    return {
        "classes": labels,
        "class_ids": disciplines,
        "matrix": matrix,
        "summary": {
            "total_queries_analyzed": total_samples,
            "overall_accuracy": overall_accuracy,
            "macro_precision": macro_precision,
            "macro_recall": macro_recall,
            "macro_f1": macro_f1,
            "domain_boundary_rejection_accuracy": rejection_acc,
            "cross_domain_mismatches_intercepted": intercepted_guard_count
        },
        "per_class": per_class_stats
    }

@app.get("/api/admin/analytics")
def admin_get_analytics(admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    disciplines = ["cse", "civil", "ece", "eee", "mech", "general"]
    labels = [
        "Computer Science (CSE)",
        "Civil Engineering",
        "Electronics (ECE)",
        "Electrical (EEE)",
        "Mechanical (Mech)",
        "General Engineering",
    ]

    branch_distribution = []
    total_disc_count = 0
    for i, d in enumerate(disciplines):
        count = db.query(ChatMessage).filter(
            ChatMessage.role == "user",
            func.lower(ChatMessage.discipline) == d
        ).count()
        branch_distribution.append({
            "id": d,
            "label": labels[i],
            "count": count
        })
        total_disc_count += count

    for b in branch_distribution:
        b["percentage"] = round((b["count"] / total_disc_count) * 100, 1) if total_disc_count > 0 else 0.0

    # Real 24-hour traffic curve aggregated in 2-hour buckets from actual user messages & usage tokens
    bucket_queries = {h: 0 for h in range(0, 24, 2)}
    bucket_tokens = {h: 0 for h in range(0, 24, 2)}

    all_user_msgs = db.query(ChatMessage).filter(ChatMessage.role == "user").all()
    for m in all_user_msgs:
        if m.timestamp:
            b = (m.timestamp.hour // 2) * 2
            bucket_queries[b] += 1

    all_usage = db.query(AIUsageLog).order_by(AIUsageLog.created_at.desc()).all()
    for u in all_usage:
        if u.created_at:
            b = (u.created_at.hour // 2) * 2
            bucket_tokens[b] += (u.total_tokens or 0)

    hourly_traffic = [
        {
            "hour": f"{h:02d}:00",
            "queries": bucket_queries[h],
            "tokens": bucket_tokens[h],
        }
        for h in range(0, 24, 2)
    ]

    # Real recent inference latency comparison from AIUsageLog
    groq_lat = [r.latency_ms for r in all_usage if r.provider == "groq" and r.status == "success" and r.latency_ms > 0][:8]
    or_lat = [r.latency_ms for r in all_usage if r.provider == "openrouter" and r.status == "success" and r.latency_ms > 0][:8]
    groq_lat.reverse()
    or_lat.reverse()
    sample_len = max(len(groq_lat), len(or_lat), 1)
    latency_comparison = [
        {
            "sample": idx + 1,
            "groq_ms": groq_lat[idx] if idx < len(groq_lat) else 0,
            "openrouter_ms": or_lat[idx] if idx < len(or_lat) else 0,
        }
        for idx in range(sample_len)
    ]

    # Real operating mode engagement from actual message traffic (fallback to user preference only if no chats exist)
    learn_count = db.query(ChatMessage).filter(ChatMessage.role == "user", func.lower(ChatMessage.mode) == "learn").count()
    work_count = db.query(ChatMessage).filter(ChatMessage.role == "user", func.lower(ChatMessage.mode) == "work").count()
    if learn_count + work_count == 0:
        learn_count = db.query(User).filter(User.preferred_mode == 'learn').count()
        work_count = db.query(User).filter(User.preferred_mode == 'work').count()
    total_modes = learn_count + work_count

    return {
        "branch_distribution": branch_distribution,
        "hourly_traffic": hourly_traffic,
        "latency_comparison": latency_comparison,
        "mode_distribution": {
            "learn_count": learn_count,
            "work_count": work_count,
            "learn_pct": round((learn_count / total_modes) * 100, 1) if total_modes > 0 else 0.0,
            "work_pct": round((work_count / total_modes) * 100, 1) if total_modes > 0 else 0.0
        }
    }

# ========================================================
# Enterprise Admin Endpoints: Conversations, Knowledge Base,
# Bot Configuration & Training, Audit Logs, Doubts, and Billing
# ========================================================

class AdminConfigUpdate(BaseModel):
    maintenance_mode: Optional[bool] = None
    temperature: Optional[float] = None
    max_tokens: Optional[int] = None
    top_p: Optional[float] = None
    default_model: Optional[str] = None
    fallback_message: Optional[str] = None
    custom_greeting: Optional[str] = None
    boundary_enforcement: Optional[bool] = None
    pii_masking: Optional[bool] = None
    content_moderation: Optional[bool] = None
    prompts: Optional[Dict[str, str]] = None

class AdminDoubtUpdate(BaseModel):
    status: str  # 'pending' | 'in_review' | 'resolved'
    resolution_notes: Optional[str] = None

class AdminKBQueryRequest(BaseModel):
    query: str

BOT_RUNTIME_CONFIG = {
    "maintenance_mode": False,
    "temperature": 0.2,
    "max_tokens": 3072,
    "top_p": 0.9,
    "default_model": "auto",
    "fallback_message": "Your request could not be processed under EngiBot's engineering safety and moderation guidelines. Please rephrase as an engineering question.",
    "custom_greeting": "Welcome to EngiBot Multi-Discipline Engineering Intelligence. Ready for formulas, derivations, code, and standards citations.",
    "boundary_enforcement": True,
    "pii_masking": True,
    "content_moderation": True,
    "prompts": {
        "cse": "Focus on clean runnable code, dry runs, Big-O time/space complexity tables, DBMS normal forms, OS, and networking.",
        "civil": "Enforce IS 456:2000 Limit State Method, IS 800:2007 steel design, clear SFD/BMD sign conventions, and concrete mix proportions.",
        "ece": "Provide node/mesh equations, BJT/MOSFET polarity, K-map truth tables, Nyquist criteria, and embedded pinouts.",
        "eee": "Apply IS 7098 / IEC 60364 cable de-rating factors, 3-phase voltage drop limits, and motor full-load current formulas.",
        "mech": "Apply Strength of Materials, failure theories (Rankine/Tresca/von Mises), thermodynamic states, and ASME Sec VIII rules.",
        "general": "Cover first-year Engineering Physics, Chemistry, Calculus, Linear Algebra, ODEs, Statics, and BIS Engineering Graphics."
    }
}

def load_runtime_config_from_db():
    with SessionLocal() as db:
        rec = db.query(AdminConfigRecord).filter(AdminConfigRecord.config_key == "bot_runtime_config").first()
        if rec and rec.config_json:
            saved = json.loads(rec.config_json)
            for k, v in saved.items():
                if k == "prompts" and isinstance(v, dict):
                    BOT_RUNTIME_CONFIG["prompts"].update(v)
                elif k in BOT_RUNTIME_CONFIG:
                    BOT_RUNTIME_CONFIG[k] = v

def save_runtime_config_to_db(db: Session, admin_email: str):
    rec = db.query(AdminConfigRecord).filter(AdminConfigRecord.config_key == "bot_runtime_config").first()
    payload = json.dumps(BOT_RUNTIME_CONFIG)
    if rec:
        rec.config_json = payload
        rec.updated_by = admin_email
        rec.updated_at = datetime.utcnow()
    else:
        rec = AdminConfigRecord(
            config_key="bot_runtime_config",
            config_json=payload,
            updated_by=admin_email,
        )
        db.add(rec)
    db.commit()

def record_admin_audit(admin_email: str, action: str, details: str, target: str = "System", db: Optional[Session] = None):
    try:
        owns_session = db is None
        session = db or SessionLocal()
        entry = AdminAuditLog(
            admin_email=admin_email,
            action=action,
            target=target,
            details=details,
            ip="127.0.0.1",
            status="SUCCESS",
        )
        session.add(entry)
        session.commit()
        if owns_session:
            session.close()
    except Exception as err:
        print(f"[AUDIT LOG WARNING] Failed to persist audit log: {err}")

INDEXED_ENGINEERING_STANDARDS = [
    {
        "id": "is-456",
        "code": "IS 456:2000",
        "match_patterns": ["is 456", "is456", "m20", "m25", "m30", "rcc", "limit state", "concrete"],
        "discipline": "civil",
        "discipline_name": "Civil Engineering",
        "title": "Plain and Reinforced Concrete - Code of Practice",
        "sections": ["Limit State Design (Cl. 38)", "Shear Strength (Cl. 40)", "Deflection Control", "M20 to M50 Mixes"],
        "status": "Active & Indexed",
        "last_synced": "2026-11-10"
    },
    {
        "id": "is-7098",
        "code": "IS 7098 (Part 1/2)",
        "match_patterns": ["is 7098", "is7098", "xlpe", "cable sizing", "voltage drop", "iec 60364"],
        "discipline": "eee",
        "discipline_name": "Electrical (EEE)",
        "title": "Crosslinked Polyethylene (XLPE) Insulated PVC Sheathed Cables",
        "sections": ["Current-Carrying Capacity", "Thermal De-rating Factors", "Voltage Drop Formula", "Short-Circuit Limits"],
        "status": "Active & Indexed",
        "last_synced": "2026-11-11"
    },
    {
        "id": "asme-sec-viii",
        "code": "ASME BPVC Sec VIII",
        "match_patterns": ["asme", "ug-27", "pressure vessel", "factor of safety", "tensile stress", "astm"],
        "discipline": "mech",
        "discipline_name": "Mechanical (Mech)",
        "title": "Rules for Construction of Pressure Vessels (Div 1)",
        "sections": ["UG-27 Cylindrical Shells", "Allowable Tensile Stress (S)", "Joint Efficiency (E)", "Hemispherical Heads"],
        "status": "Active & Indexed",
        "last_synced": "2026-11-09"
    },
    {
        "id": "ieee-std-100",
        "code": "IEEE Standard 100",
        "match_patterns": ["ieee", "rlc", "nyquist", "resonant frequency", "op-amp", "mosfet"],
        "discipline": "ece",
        "discipline_name": "Electronics (ECE)",
        "title": "Standard Dictionary of Electrical & Electronics Terms",
        "sections": ["RLC Resonance & Quality Factor (Q)", "Cutoff Frequencies", "Nyquist Rate", "Shannon Limit"],
        "status": "Active & Indexed",
        "last_synced": "2026-11-12"
    },
    {
        "id": "acm-ieee-cs",
        "code": "ACM / IEEE CS Core",
        "match_patterns": ["big-o", "o(n", "clrs", "bcnf", "acid", "dijkstra", "binary search", "algorithm"],
        "discipline": "cse",
        "discipline_name": "Computer Science (CSE)",
        "title": "Computer Science Curricula & Systems Verification Standards",
        "sections": ["Big-O Complexity Bounds", "Master Theorem", "CAP Theorem & ACID", "Dynamic Programming"],
        "status": "Active & Indexed",
        "last_synced": "2026-11-13"
    },
    {
        "id": "is-800",
        "code": "IS 800:2007",
        "match_patterns": ["is 800", "is800", "steel structure", "buckling", "bolted joint", "welded"],
        "discipline": "civil",
        "discipline_name": "Civil Engineering",
        "title": "General Construction in Steel - Code of Practice",
        "sections": ["Tension Members", "Compression Members", "Plastic Hinge Theory", "Welded & Bolted Joints"],
        "status": "Active & Indexed",
        "last_synced": "2026-11-08"
    }
]

@app.get("/api/admin/conversations")
def admin_get_conversations(
    q: Optional[str] = None,
    discipline: Optional[str] = None,
    admin_email: str = Depends(verify_admin_token),
    db: Session = Depends(get_db)
):
    query = db.query(Conversation).order_by(Conversation.updated_at.desc())
    if discipline and discipline != "all":
        query = query.filter(func.lower(Conversation.discipline) == discipline.lower())

    conversations = query.limit(200).all()
    q_clean = (q or "").strip().lower()
    results = []
    for c in conversations:
        u = db.query(User).filter(User.id == c.user_id).first()
        msgs = db.query(ChatMessage).filter(ChatMessage.conversation_id == c.id).order_by(ChatMessage.timestamp.desc(), ChatMessage.id.desc()).all()
        msg_count = len(msgs)
        last_msg = msgs[0] if msgs else None
        operating_mode = (last_msg.mode if last_msg and last_msg.mode else (getattr(u, "preferred_mode", "learn") if u else "learn"))

        if q_clean:
            title_match = q_clean in (c.title or "").lower()
            user_match = bool(u and (q_clean in (u.name or "").lower() or q_clean in (u.email or "").lower() or q_clean in (u.username or "").lower()))
            msg_match = any(q_clean in (m.content or "").lower() for m in msgs)
            id_match = q_clean in str(c.id)
            if not (title_match or user_match or msg_match or id_match):
                continue

        results.append({
            "id": c.id,
            "title": c.title or "Untitled Conversation",
            "discipline": c.discipline or "general",
            "operating_mode": operating_mode,
            "user_id": c.user_id,
            "user_name": u.name if u else "Unknown User",
            "user_email": u.email if u else "N/A",
            "message_count": msg_count,
            "updated_at": c.updated_at.isoformat() if c.updated_at else None,
            "created_at": c.created_at.isoformat() if c.created_at else None,
            "last_message_preview": (last_msg.content[:80] + "...") if last_msg and last_msg.content else "No messages"
        })
    return {"total": len(results), "conversations": results}

@app.get("/api/admin/conversations/{conv_id}/transcript")
def admin_get_transcript(
    conv_id: int,
    admin_email: str = Depends(verify_admin_token),
    db: Session = Depends(get_db)
):
    conv = db.query(Conversation).filter(Conversation.id == conv_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")

    u = db.query(User).filter(User.id == conv.user_id).first()
    msgs = db.query(ChatMessage).filter(ChatMessage.conversation_id == conv_id).order_by(ChatMessage.timestamp.asc(), ChatMessage.id.asc()).all()

    conv_meta = {
        "id": conv.id,
        "title": conv.title or "Conversation",
        "discipline": conv.discipline or "general",
        "user_name": u.name if u else "Unknown",
        "user_email": u.email if u else "N/A",
        "created_at": conv.created_at.isoformat() if conv.created_at else None,
        "updated_at": conv.updated_at.isoformat() if conv.updated_at else None,
    }
    return {
        **conv_meta,
        "conversation": conv_meta,
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "model": m.model,
                "mode": m.mode,
                "feedback": getattr(m, "feedback", 0) or 0,
                "attachment_url": m.attachment_url,
                "attachment_type": m.attachment_type,
                "timestamp": m.timestamp.isoformat() if m.timestamp else None
            }
            for m in msgs
        ]
    }

@app.get("/api/admin/config")
def admin_get_config(admin_email: str = Depends(verify_admin_token)):
    return {
        "config": BOT_RUNTIME_CONFIG,
        "models_available": [
            {"id": "auto", "name": "Auto Smart-Route (Cascade with Failover)", "speed": "Adaptive", "type": "Recommended"},
            {"id": "groq", "name": "Groq 120B (openai/gpt-oss-120b)", "speed": "Sub-second", "type": "Deterministic Flagship"},
            {"id": "qwen", "name": "Qwen 27B Deep Reasoning", "speed": "Fast", "type": "Math & Proofs"},
            {"id": "nemotron-ultra", "name": "Nemotron 550B Ultra", "speed": "~1.5s", "type": "OpenRouter Flagship"},
            {"id": "nemotron-omni", "name": "Nemotron 30B Omni Reasoning", "speed": "~1.2s", "type": "Chain-of-Thought"},
            {"id": "cohere-code", "name": "Cohere Mini Code", "speed": "~1.0s", "type": "Code & Algorithms"},
            {"id": "openrouter", "name": "OpenRouter (nvidia/nemotron-3.5)", "speed": "~1.4s", "type": "Cloud Backup"},
            {"id": "ollama", "name": "Local Ollama (engibot-model)", "speed": "Local GPU/CPU", "type": "Custom Trained GGUF"},
        ]
    }

@app.post("/api/admin/config")
def admin_update_config(req: AdminConfigUpdate, admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    changed_fields = []
    if req.maintenance_mode is not None and req.maintenance_mode != BOT_RUNTIME_CONFIG["maintenance_mode"]:
        BOT_RUNTIME_CONFIG["maintenance_mode"] = req.maintenance_mode
        changed_fields.append(f"maintenance_mode={req.maintenance_mode}")
    if req.temperature is not None:
        BOT_RUNTIME_CONFIG["temperature"] = round(req.temperature, 2)
        changed_fields.append(f"temperature={BOT_RUNTIME_CONFIG['temperature']}")
    if req.max_tokens is not None:
        BOT_RUNTIME_CONFIG["max_tokens"] = req.max_tokens
        changed_fields.append(f"max_tokens={req.max_tokens}")
    if req.top_p is not None:
        BOT_RUNTIME_CONFIG["top_p"] = round(req.top_p, 2)
        changed_fields.append(f"top_p={BOT_RUNTIME_CONFIG['top_p']}")
    if req.default_model is not None:
        BOT_RUNTIME_CONFIG["default_model"] = req.default_model
        changed_fields.append(f"default_model={req.default_model}")
    if req.fallback_message is not None:
        BOT_RUNTIME_CONFIG["fallback_message"] = req.fallback_message
    if req.custom_greeting is not None:
        BOT_RUNTIME_CONFIG["custom_greeting"] = req.custom_greeting
    if req.boundary_enforcement is not None:
        BOT_RUNTIME_CONFIG["boundary_enforcement"] = req.boundary_enforcement
        changed_fields.append(f"boundary_enforcement={req.boundary_enforcement}")
    if req.pii_masking is not None:
        BOT_RUNTIME_CONFIG["pii_masking"] = req.pii_masking
        changed_fields.append(f"pii_masking={req.pii_masking}")
    if req.content_moderation is not None:
        BOT_RUNTIME_CONFIG["content_moderation"] = req.content_moderation
        changed_fields.append(f"content_moderation={req.content_moderation}")
    if req.prompts is not None:
        BOT_RUNTIME_CONFIG["prompts"].update(req.prompts)
        changed_fields.append("prompts_updated")

    save_runtime_config_to_db(db, admin_email)
    action_name = "MAINTENANCE_TOGGLE" if req.maintenance_mode is not None and len(changed_fields) == 1 else "CONFIG_UPDATE"
    detail_str = f"Updated runtime config ({', '.join(changed_fields) or 'prompts/messages'})"
    record_admin_audit(admin_email, action_name, detail_str, target="Bot Config", db=db)
    return {"status": "success", "message": "Bot configuration saved & persisted to PostgreSQL.", "config": BOT_RUNTIME_CONFIG}

@app.get("/api/admin/audit-logs")
def admin_get_audit_logs(admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    rows = db.query(AdminAuditLog).order_by(AdminAuditLog.created_at.desc(), AdminAuditLog.id.desc()).limit(150).all()
    logs = [
        {
            "id": r.id,
            "timestamp": r.created_at.isoformat() if r.created_at else None,
            "admin_user": r.admin_email,
            "admin": r.admin_email,
            "action": r.action,
            "target": r.target or "System",
            "details": r.details,
            "ip": r.ip or "127.0.0.1",
            "status": r.status or "SUCCESS",
        }
        for r in rows
    ]
    return {"total": len(logs), "logs": logs}

@app.get("/api/admin/knowledge-base")
def admin_get_knowledge_base(admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    ai_msgs = db.query(ChatMessage).filter(ChatMessage.role == "ai").all()
    calc_logs = db.query(CalculationLog).all()

    enriched = []
    total_citations = 0
    for std in INDEXED_ENGINEERING_STANDARDS:
        pats = std.get("match_patterns", [])
        msg_hits = sum(
            1 for m in ai_msgs
            if any(p in (m.content or "").lower() for p in pats)
        )
        calc_hits = sum(
            1 for c in calc_logs
            if any(p in (c.standard_cited or "").lower() for p in pats)
        )
        hits = msg_hits + calc_hits
        total_citations += hits
        enriched.append({
            "id": std["id"],
            "code": std["code"],
            "discipline": std["discipline_name"],
            "discipline_id": std["discipline"],
            "title": std["title"],
            "sections": std["sections"],
            "status": std["status"],
            "citations": hits,
            "queries_cited": hits,
            "last_synced": std["last_synced"],
        })

    return {
        "total_standards": len(enriched),
        "total_citations": total_citations,
        "standards": enriched,
        "supported_disciplines": ["cse", "civil", "ece", "eee", "mech", "general"],
        "vector_index_status": "Synchronized (Live Corpus + Calculators)",
        "rag_indexing_status": "Synchronized (Live Corpus + Calculators)",
    }

@app.post("/api/admin/knowledge-base/query")
def admin_query_knowledge_base(req: AdminKBQueryRequest, admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    from prompts import BRANCH_PROMPTS
    q = (req.query or "").strip().lower()
    if not q:
        raise HTTPException(status_code=400, detail="Query cannot be empty.")

    tokens = [t for t in re.findall(r"[a-z0-9]+", q) if len(t) >= 2]
    best_std = None
    best_score = -1

    for std in INDEXED_ENGINEERING_STANDARDS:
        haystack = " ".join([
            std["code"],
            std["title"],
            std["discipline"],
            std["discipline_name"],
            " ".join(std["sections"]),
            " ".join(std.get("match_patterns", [])),
        ]).lower()
        score = sum(3 if pat in q else 0 for pat in std.get("match_patterns", []))
        score += sum(1 for tok in tokens if tok in haystack)
        if score > best_score:
            best_score = score
            best_std = std

    if not best_std:
        best_std = INDEXED_ENGINEERING_STANDARDS[0]

    # Count actual matches in DB messages & calculation logs
    matching_msgs = db.query(ChatMessage).filter(ChatMessage.role == "ai").order_by(ChatMessage.id.desc()).limit(250).all()
    db_hits = [m for m in matching_msgs if any(t in (m.content or "").lower() for t in tokens[:4])] if tokens else []
    calc_hits = db.query(CalculationLog).filter(CalculationLog.standard_cited.ilike(f"%{best_std['code'].split()[0]}%")).count()

    prompt_excerpt = (BRANCH_PROMPTS.get(best_std["discipline"], "") or "").strip().split("\n")[0:4]
    confidence_pct = min(99, 45 + best_score * 8) if best_score > 0 else 40

    return {
        "query": req.query,
        "matched_standard": {
            "id": best_std["id"],
            "code": best_std["code"],
            "title": best_std["title"],
            "discipline": best_std["discipline_name"],
            "discipline_id": best_std["discipline"],
        },
        "matched_sections": best_std["sections"],
        "directive_excerpt": " | ".join(line.strip() for line in prompt_excerpt if line.strip()),
        "live_db_citations": len(db_hits) + calc_hits,
        "confidence": f"{confidence_pct}%",
    }

@app.get("/api/admin/doubts")
def admin_get_doubts(admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    doubts = db.query(EscalatedDoubt).order_by(EscalatedDoubt.created_at.desc(), EscalatedDoubt.id.desc()).limit(100).all()
    items = []
    for d in doubts:
        u = db.query(User).filter(User.id == d.user_id).first()
        items.append({
            "id": d.id,
            "ticket_id": f"ENG-DOUBT-{d.id:04d}",
            "user_id": d.user_id,
            "user_name": u.name if u else "Unknown",
            "user_email": u.email if u else "N/A",
            "discipline": d.discipline or "general",
            "question_summary": d.question_summary,
            "status": d.status or "pending",
            "resolution_notes": d.resolution_notes or "",
            "created_at": d.created_at.isoformat() if d.created_at else None,
        })
    return {
        "total": len(items),
        "pending_count": sum(1 for x in items if x["status"] != "resolved"),
        "doubts": items,
    }

@app.patch("/api/admin/doubts/{doubt_id}")
def admin_update_doubt(doubt_id: int, req: AdminDoubtUpdate, admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    doubt = db.query(EscalatedDoubt).filter(EscalatedDoubt.id == doubt_id).first()
    if not doubt:
        raise HTTPException(status_code=404, detail="Escalated doubt not found.")
    doubt.status = req.status
    if req.resolution_notes is not None:
        doubt.resolution_notes = req.resolution_notes.strip()
    db.commit()
    record_admin_audit(admin_email, "RESOLVE_DOUBT", f"Updated ENG-DOUBT-{doubt.id:04d} status to '{doubt.status}'", target=f"Doubt #{doubt.id}", db=db)
    return {"status": "success", "id": doubt.id, "doubt_status": doubt.status}

@app.get("/api/admin/billing")
def admin_get_billing(admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    usage_rows = db.query(AIUsageLog).all()
    total_messages = db.query(ChatMessage).count()

    if usage_rows:
        prompt_tokens = sum(r.prompt_tokens for r in usage_rows)
        completion_tokens = sum(r.completion_tokens for r in usage_rows)
        total_tokens = sum(r.total_tokens for r in usage_rows)
        total_cost = round(sum(r.estimated_cost_usd or 0.0 for r in usage_rows), 4)
        groq_cost = round(sum(r.estimated_cost_usd or 0.0 for r in usage_rows if r.provider == "groq"), 4)
        openrouter_cost = round(sum(r.estimated_cost_usd or 0.0 for r in usage_rows if r.provider == "openrouter"), 4)
        groq_tokens = sum(r.total_tokens for r in usage_rows if r.provider == "groq")
        openrouter_tokens = sum(r.total_tokens for r in usage_rows if r.provider == "openrouter")
        ollama_tokens = sum(r.total_tokens for r in usage_rows if r.provider == "ollama")
    else:
        # Backfill estimate from existing historical messages before telemetry table existed
        all_msgs = db.query(ChatMessage).all()
        prompt_tokens = sum(estimate_tokens(m.content or "") for m in all_msgs if m.role == "user")
        completion_tokens = sum(estimate_tokens(m.content or "") for m in all_msgs if m.role == "ai")
        total_tokens = prompt_tokens + completion_tokens
        total_cost = round((total_tokens / 1_000_000.0) * 0.40, 4)
        groq_cost = total_cost
        openrouter_cost = 0.0
        groq_tokens = total_tokens
        openrouter_tokens = 0
        ollama_tokens = 0

    today = datetime.utcnow().date()
    daily_breakdown = []
    for i in range(6, -1, -1):
        d = today - timedelta(days=i)
        day_tokens = sum(
            r.total_tokens for r in usage_rows
            if r.created_at and r.created_at.date() == d
        )
        daily_breakdown.append({"date": d.strftime("%Y-%m-%d"), "tokens": day_tokens})

    return {
        "billing_period": datetime.utcnow().strftime("%B %Y"),
        "total_messages_tracked": total_messages,
        "tracked_requests": len(usage_rows),
        "total_tokens_used": total_tokens,
        "total_cost_usd": f"{total_cost:.4f}",
        "token_usage": {
            "total_tokens": total_tokens,
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "groq_tokens": groq_tokens,
            "openrouter_tokens": openrouter_tokens,
            "ollama_tokens": ollama_tokens,
        },
        "costs": {
            "currency": "USD",
            "estimated_cost": total_cost,
            "groq_120b_cost": groq_cost,
            "openrouter_cost": openrouter_cost,
            "current_plan": "EngiBot Cloud & Local Hybrid Tier",
            "tier_limit_tokens": 50_000_000,
            "usage_percentage": round((total_tokens / 50_000_000) * 100, 4)
        },
        "daily_breakdown": daily_breakdown
    }

@app.get("/api/admin/export/conversations")
def admin_export_conversations(
    admin_email: str = Depends(verify_admin_token),
    db: Session = Depends(get_db)
):
    convs = db.query(Conversation).order_by(Conversation.updated_at.desc()).all()
    export_data = []
    for c in convs:
        u = db.query(User).filter(User.id == c.user_id).first()
        if u and not _user_bool_pref(u, "allow_model_improvement", True):
            continue
        msgs = db.query(ChatMessage).filter(ChatMessage.conversation_id == c.id).order_by(ChatMessage.timestamp.asc()).all()
        export_data.append({
            "conversation_id": c.id,
            "title": c.title,
            "discipline": c.discipline,
            "user_email": u.email if u else "N/A",
            "user_name": u.name if u else "N/A",
            "created_at": c.created_at.isoformat() if c.created_at else None,
            "messages": [
                {
                    "id": m.id,
                    "role": m.role,
                    "content": m.content,
                    "timestamp": m.timestamp.isoformat() if m.timestamp else None
                }
                for m in msgs
            ]
        })
    record_admin_audit(admin_email, "EXPORT_CONVERSATIONS", f"Exported {len(export_data)} conversation transcripts", target="All Conversations", db=db)
    return {"conversations": export_data}


class BackupCreateRequest(BaseModel):
    label: Optional[str] = None
    upload_to_cloud: Optional[bool] = True


class BackupVerifyRequest(BaseModel):
    checksum_sha256: str
    encrypted_payload: str


@app.post("/api/admin/backup/create")
def admin_create_encrypted_backup(
    req: Optional[BackupCreateRequest] = None,
    admin_email: str = Depends(verify_admin_token),
    db: Session = Depends(get_db),
):
    """Create an encrypted, SHA-256 verified full recovery snapshot (password hashes and API secrets excluded)."""
    req_obj = req or BackupCreateRequest()
    users_rows = db.query(User).order_by(User.id.asc()).all()
    convs_rows = db.query(Conversation).order_by(Conversation.id.asc()).all()
    msgs_rows = db.query(ChatMessage).order_by(ChatMessage.id.asc()).all()
    calc_rows = db.query(CalculationLog).order_by(CalculationLog.id.asc()).all()
    doubt_rows = db.query(EscalatedDoubt).order_by(EscalatedDoubt.id.asc()).all()

    bundle = {
        "schema_version": "engibot.backup.v1",
        "created_at": datetime.utcnow().isoformat(),
        "created_by": admin_email,
        "users": [
            {
                "id": u.id,
                "name": u.name,
                "username": u.username,
                "email": u.email,
                "role": u.role,
                "discipline": u.discipline,
                "preferred_mode": u.preferred_mode,
                "preferred_model": getattr(u, "preferred_model", "auto") or "auto",
                "preferred_theme": getattr(u, "preferred_theme", "light") or "light",
                "is_active": getattr(u, "is_active", 1),
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
            for u in users_rows
        ],
        "conversations": [
            {
                "id": c.id,
                "user_id": c.user_id,
                "title": c.title,
                "discipline": c.discipline,
                "created_at": c.created_at.isoformat() if c.created_at else None,
                "updated_at": c.updated_at.isoformat() if c.updated_at else None,
            }
            for c in convs_rows
        ],
        "messages": [
            {
                "id": m.id,
                "user_id": m.user_id,
                "conversation_id": m.conversation_id,
                "role": m.role,
                "content": m.content,
                "discipline": m.discipline,
                "mode": m.mode,
                "model": m.model,
                "feedback": m.feedback,
                "timestamp": m.timestamp.isoformat() if m.timestamp else None,
            }
            for m in msgs_rows
        ],
        "calculation_logs": [
            {
                "id": c.id,
                "user_id": c.user_id,
                "calculator_type": c.calculator_type,
                "title": c.title,
                "standard_cited": c.standard_cited,
                "timestamp": c.timestamp.isoformat() if c.timestamp else None,
            }
            for c in calc_rows
        ],
        "escalated_doubts": [
            {
                "id": d.id,
                "user_id": d.user_id,
                "discipline": d.discipline,
                "status": d.status,
                "question_summary": d.question_summary,
                "created_at": d.created_at.isoformat() if d.created_at else None,
            }
            for d in doubt_rows
        ],
    }

    counts = {
        "users": len(users_rows),
        "conversations": len(convs_rows),
        "messages": len(msgs_rows),
        "calculation_logs": len(calc_rows),
        "escalated_doubts": len(doubt_rows),
    }

    plain_json = json.dumps(bundle, ensure_ascii=False, separators=(",", ":"))
    checksum_sha256 = hashlib.sha256(plain_json.encode("utf-8")).hexdigest()
    encrypted_payload = encrypt_sensitive_data(plain_json)

    ts_label = datetime.utcnow().strftime("%Y%m%d-%H%M%S")
    label = (req_obj.label or f"engibot-backup-{ts_label}").strip()[:120]
    s3_url = None
    if req_obj.upload_to_cloud:
        s3_url = upload_to_object_storage(
            encrypted_payload.encode("utf-8"),
            f"backups/{label}_{checksum_sha256[:12]}.enc",
            "application/octet-stream",
        )

    snap = BackupSnapshot(
        label=label,
        checksum_sha256=checksum_sha256,
        size_bytes=len(encrypted_payload.encode("utf-8")),
        record_counts_json=json.dumps(counts),
        encrypted_payload=encrypted_payload,
        s3_url=s3_url,
        created_by=admin_email,
    )
    db.add(snap)
    db.commit()
    db.refresh(snap)

    record_admin_audit(
        admin_email,
        "CREATE_ENCRYPTED_BACKUP",
        f"Created encrypted backup #{snap.id} (sha256={checksum_sha256[:16]}...)",
        target=label,
        db=db,
    )
    return {
        "status": "success",
        "backup_id": snap.id,
        "label": snap.label,
        "checksum_sha256": snap.checksum_sha256,
        "size_bytes": snap.size_bytes,
        "record_counts": counts,
        "storage": "s3+postgres" if s3_url else "postgres",
        "created_at": snap.created_at.isoformat() if snap.created_at else None,
    }


@app.get("/api/admin/backup/list")
def admin_list_backups(admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    rows = db.query(BackupSnapshot).order_by(BackupSnapshot.created_at.desc(), BackupSnapshot.id.desc()).limit(50).all()
    return {
        "backups": [
            {
                "id": r.id,
                "label": r.label,
                "checksum_sha256": r.checksum_sha256,
                "size_bytes": r.size_bytes,
                "record_counts": json.loads(r.record_counts_json or "{}"),
                "storage": "s3+postgres" if r.s3_url else "postgres",
                "created_by": r.created_by,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ]
    }


@app.get("/api/admin/backup/{backup_id}/download")
def admin_download_backup(
    backup_id: int,
    encrypted: bool = False,
    admin_email: str = Depends(verify_admin_token),
    db: Session = Depends(get_db),
):
    snap = db.query(BackupSnapshot).filter(BackupSnapshot.id == backup_id).first()
    if not snap:
        raise HTTPException(status_code=404, detail="Backup snapshot not found.")

    plain_json = decrypt_sensitive_data(snap.encrypted_payload)
    computed = hashlib.sha256(plain_json.encode("utf-8")).hexdigest()
    if not hmac.compare_digest(computed, snap.checksum_sha256):
        raise HTTPException(status_code=500, detail="Backup integrity check failed: checksum mismatch.")

    record_admin_audit(admin_email, "DOWNLOAD_BACKUP", f"Verified & downloaded backup #{snap.id}", target=snap.label, db=db)
    payload_out = {"backup_id": snap.id, "label": snap.label, "checksum_sha256": snap.checksum_sha256, "integrity_verified": True}
    if encrypted:
        payload_out["encrypted_payload"] = snap.encrypted_payload
    else:
        payload_out["data"] = json.loads(plain_json)
    return JSONResponse(content=payload_out, headers={"X-Backup-SHA256": snap.checksum_sha256, "Cache-Control": "no-store"})


@app.post("/api/admin/backup/verify")
def admin_verify_backup_integrity(req: BackupVerifyRequest, admin_email: str = Depends(verify_admin_token)):
    try:
        plain_json = decrypt_sensitive_data(req.encrypted_payload)
        computed = hashlib.sha256(plain_json.encode("utf-8")).hexdigest()
        valid = hmac.compare_digest(computed, (req.checksum_sha256 or "").strip())
        parsed = json.loads(plain_json) if valid else {}
        return {
            "integrity_verified": bool(valid),
            "computed_sha256": computed,
            "schema_version": parsed.get("schema_version"),
            "counts": {
                "users": len(parsed.get("users", [])) if valid else 0,
                "conversations": len(parsed.get("conversations", [])) if valid else 0,
                "messages": len(parsed.get("messages", [])) if valid else 0,
            },
        }
    except Exception:
        return {"integrity_verified": False, "computed_sha256": ""}


@app.get("/api/admin/security/summary")
def admin_security_summary(admin_email: str = Depends(verify_admin_token), db: Session = Depends(get_db)):
    latest_backup = db.query(BackupSnapshot).order_by(BackupSnapshot.created_at.desc(), BackupSnapshot.id.desc()).first()
    with _SECURITY_LOCK:
        metrics_copy = dict(SECURITY_METRICS)
        events_copy = list(SECURITY_EVENTS_BUFFER)[:40]
        revoked_count = len(REVOKED_TOKEN_HASHES)

    return {
        "controls": {
            "https_ssl": {"db_ssl_enforced": "sslmode=require" in SQLALCHEMY_DATABASE_URL, "hsts_enabled": True},
            "authentication": {"password_hash": "pbkdf2_hmac_sha256_260000", "otp_rate_limit": True, "login_lockout": True, "token_revocation": True, "admin_totp_mfa": True},
            "authorization": {"idor_ownership_checks": True, "admin_rbac": True, "work_mode_exam_guard": True},
            "database": {"engine": "postgresql", "parameterized_orm": True, "credential_redaction": True},
            "api_security": {"cors_whitelist": len(ALLOWED_ORIGINS), "upload_magic_bytes": True, "payload_size_guard": True, "security_headers": True},
            "waf_firewall": {"path_traversal_filter": True, "probe_path_block": True, "scanner_ua_block": True},
            "ddos_protection": {"sliding_window_rate_limiter": True, "tiers": ["auth", "compute", "api"]},
            "data_encryption": {"at_rest_authenticated_cipher": "enc1_sha256_ctr_hmac", "pii_redaction": True},
            "backup_recovery": {"encrypted_snapshots": True, "sha256_integrity": True, "latest_backup_at": latest_backup.created_at.isoformat() if latest_backup else None},
        },
        "metrics": metrics_copy,
        "revoked_token_count": revoked_count,
        "recent_events": events_copy,
    }


