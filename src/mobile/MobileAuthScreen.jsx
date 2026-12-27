import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Eye,
  EyeOff,
  Key,
  Mail,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { DISCIPLINES } from '../shared/engibotConstants';

export default function MobileAuthScreen({
  apiBase,
  onAuthenticated,
  onServerOffline,
  theme,
  onToggleTheme,
  onSwitchDesktop,
}) {
  const [authMode, setAuthMode] = useState('otp'); // 'otp' | 'login' | 'register' | 'forgot'
  const [alert, setAlert] = useState(null);

  // Email OTP state
  const [otpStep, setOtpStep] = useState('enter-email');
  const [emailInput, setEmailInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [otpCountdown, setOtpCountdown] = useState(0);

  // Password login state
  const [loginUser, setLoginUser] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Registration state
  const [regStep, setRegStep] = useState('form');
  const [regData, setRegData] = useState({
    fullName: '',
    email: '',
    dob: '',
    username: '',
    password: '',
    discipline: 'cse',
    preferred_mode: 'learn',
  });
  const [regOtp, setRegOtp] = useState('');
  const [regCountdown, setRegCountdown] = useState(0);
  const [isSendingRegOtp, setIsSendingRegOtp] = useState(false);
  const [isVerifyingRegOtp, setIsVerifyingRegOtp] = useState(false);

  // Forgot password state
  const [forgotStep, setForgotStep] = useState('request-otp');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotNewPw, setForgotNewPw] = useState('');
  const [forgotConfirmPw, setForgotConfirmPw] = useState('');
  const [forgotCountdown, setForgotCountdown] = useState(0);
  const [isSendingForgotOtp, setIsSendingForgotOtp] = useState(false);
  const [isResettingPw, setIsResettingPw] = useState(false);

  useEffect(() => {
    if (otpCountdown <= 0) return undefined;
    const t = setTimeout(() => setOtpCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [otpCountdown]);

  useEffect(() => {
    if (regCountdown <= 0) return undefined;
    const t = setTimeout(() => setRegCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [regCountdown]);

  useEffect(() => {
    if (forgotCountdown <= 0) return undefined;
    const t = setTimeout(() => setForgotCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [forgotCountdown]);

  const handleConnectionError = (err, fallback) => {
    const isConn =
      err?.message === 'Failed to fetch' ||
      err?.message?.includes('NetworkError') ||
      err?.name === 'TypeError';
    if (isConn && onServerOffline) onServerOffline(true);
    return isConn
      ? 'Backend server is waking up or unreachable. Please wait a moment and try again.'
      : err?.message || fallback;
  };

  const handleSendLoginOtp = async (e) => {
    e?.preventDefault();
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !/\S+@\S+\.\S+/.test(cleanEmail)) {
      setAlert({ type: 'error', text: 'Please enter a valid email address.' });
      return;
    }
    setIsSendingOtp(true);
    setAlert(null);
    try {
      const res = await fetch(`${apiBase}/api/otp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 404 || data?.detail?.toLowerCase?.().includes('not found') || data?.detail?.toLowerCase?.().includes('register')) {
          setAlert({
            type: 'error',
            isUnregistered: true,
            text: data?.detail || 'No account found with this email yet. Create an account to continue.',
          });
          return;
        }
        throw new Error(data?.detail || 'Could not send OTP.');
      }
      setOtpStep('enter-code');
      setOtpCountdown(60);
      setOtpInput(data?.demo_otp || '');
      if (onServerOffline) onServerOffline(false);
      setAlert({
        type: data?.demo_otp ? 'warning' : 'success',
        text: data?.message || `6-digit verification code sent to ${cleanEmail}.`,
      });
    } catch (err) {
      setAlert({ type: 'error', text: handleConnectionError(err, 'Failed to send verification code.') });
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyLoginOtp = async (e) => {
    e?.preventDefault();
    const cleanCode = otpInput.trim();
    if (cleanCode.length !== 6) {
      setAlert({ type: 'error', text: 'Enter the 6-digit OTP code.' });
      return;
    }
    setIsVerifyingOtp(true);
    setAlert(null);
    try {
      const res = await fetch(`${apiBase}/api/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailInput.trim().toLowerCase(), otp_code: cleanCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || 'Invalid OTP code.');
      onAuthenticated(data);
    } catch (err) {
      setAlert({ type: 'error', text: handleConnectionError(err, 'Verification failed.') });
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  const handlePasswordSignIn = async (e) => {
    e?.preventDefault();
    if (!loginUser.trim() || !loginPassword.trim()) {
      setAlert({ type: 'error', text: 'Enter your username/email and password.' });
      return;
    }
    setIsLoggingIn(true);
    setAlert(null);
    try {
      const res = await fetch(`${apiBase}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUser.trim(), password: loginPassword.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || 'Invalid credentials.');
      onAuthenticated(data);
    } catch (err) {
      setAlert({ type: 'error', text: handleConnectionError(err, 'Sign in failed.') });
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleRegSendOtp = async (e) => {
    e?.preventDefault();
    setAlert(null);
    const fullName = regData.fullName.trim();
    const email = regData.email.trim().toLowerCase();
    const dob = regData.dob.trim();
    const username = regData.username.trim();
    const password = regData.password.trim();

    if (!fullName) return setAlert({ type: 'error', text: 'Please enter your Full Name.' });
    if (!email || !/\S+@\S+\.\S+/.test(email)) return setAlert({ type: 'error', text: 'Please enter a valid email address.' });
    if (!dob) return setAlert({ type: 'error', text: 'Please select your Date of Birth.' });

    const birthDate = new Date(dob);
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) age -= 1;
    if (Number.isNaN(age) || age < 18) {
      return setAlert({ type: 'error', text: 'Users must be at least 18 years old to register.' });
    }

    if (username.length < 3) return setAlert({ type: 'error', text: 'Username must be at least 3 characters.' });
    if (password.length < 6) return setAlert({ type: 'error', text: 'Password must be at least 6 characters.' });

    setIsSendingRegOtp(true);
    try {
      const res = await fetch(`${apiBase}/api/register/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fullName,
          dob,
          email,
          username,
          password,
          discipline: regData.discipline,
          preferred_mode: regData.preferred_mode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || data?.message || 'Registration OTP failed.');
      setRegStep('verify-otp');
      setRegCountdown(60);
      setRegOtp(data?.demo_otp || '');
      setAlert({
        type: data?.demo_otp ? 'warning' : 'success',
        text: data?.message || `Verification code sent to ${email}.`,
      });
    } catch (err) {
      setAlert({ type: 'error', text: handleConnectionError(err, 'Could not send verification code.') });
    } finally {
      setIsSendingRegOtp(false);
    }
  };

  const handleRegVerifyOtp = async (e) => {
    e?.preventDefault();
    const cleanCode = regOtp.trim();
    if (cleanCode.length !== 6) {
      setAlert({ type: 'error', text: 'Please enter the 6-digit verification code.' });
      return;
    }
    setIsVerifyingRegOtp(true);
    setAlert(null);
    try {
      const res = await fetch(`${apiBase}/api/register/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regData.fullName.trim(),
          dob: regData.dob.trim(),
          email: regData.email.trim().toLowerCase(),
          username: regData.username.trim(),
          password: regData.password.trim(),
          discipline: regData.discipline,
          preferred_mode: regData.preferred_mode,
          otp_code: cleanCode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || 'Invalid or expired code.');
      onAuthenticated(data);
    } catch (err) {
      setAlert({ type: 'error', text: handleConnectionError(err, 'Could not verify account.') });
    } finally {
      setIsVerifyingRegOtp(false);
    }
  };

  const handleForgotSend = async (e) => {
    e?.preventDefault();
    const clean = forgotEmail.trim().toLowerCase();
    if (!clean) return setAlert({ type: 'error', text: 'Enter your registered email.' });
    setIsSendingForgotOtp(true);
    setAlert(null);
    try {
      const res = await fetch(`${apiBase}/api/auth/forgot-password/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: clean }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.status !== 'success') {
        throw new Error(data?.detail || 'Could not send reset code.');
      }
      setForgotStep('reset-password');
      setForgotCountdown(60);
      setAlert({ type: 'success', text: data?.message || `Reset code sent to ${clean}.` });
    } catch (err) {
      setAlert({ type: 'error', text: handleConnectionError(err, 'Could not send reset code.') });
    } finally {
      setIsSendingForgotOtp(false);
    }
  };

  const handleForgotReset = async (e) => {
    e?.preventDefault();
    if (forgotOtp.trim().length !== 6) return setAlert({ type: 'error', text: 'Enter the 6-digit reset code.' });
    if (forgotNewPw.length < 6) return setAlert({ type: 'error', text: 'Password must be at least 6 characters.' });
    if (forgotNewPw !== forgotConfirmPw) return setAlert({ type: 'error', text: 'Passwords do not match.' });

    setIsResettingPw(true);
    setAlert(null);
    try {
      const res = await fetch(`${apiBase}/api/auth/forgot-password/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: forgotEmail.trim().toLowerCase(),
          otp_code: forgotOtp.trim(),
          new_password: forgotNewPw,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.status !== 'success') {
        throw new Error(data?.detail || 'Reset failed.');
      }
      onAuthenticated(data.user);
    } catch (err) {
      setAlert({ type: 'error', text: handleConnectionError(err, 'Could not reset password.') });
    } finally {
      setIsResettingPw(false);
    }
  };

  return (
    <div className="m-auth-scroll">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button type="button" className="m-mini-btn" onClick={onSwitchDesktop}>
          <Monitor size={14} />
          <span>Desktop Site</span>
        </button>
        <button type="button" className="m-mini-btn" onClick={onToggleTheme}>
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
      </div>

      <div className="m-auth-brand">
        <img src="/logo.png" alt="EngiBot" />
        <h2>EngiBot Mobile</h2>
        <p>Engineering intelligence built for mobile browsers</p>
      </div>

      {authMode !== 'forgot' && (
        <div className="m-seg-tabs" role="tablist">
          <button
            type="button"
            className={`m-seg-tab ${authMode === 'otp' ? 'active' : ''}`}
            onClick={() => { setAuthMode('otp'); setAlert(null); }}
          >
            Email OTP
          </button>
          <button
            type="button"
            className={`m-seg-tab ${authMode === 'login' ? 'active' : ''}`}
            onClick={() => { setAuthMode('login'); setAlert(null); }}
          >
            Password
          </button>
          <button
            type="button"
            className={`m-seg-tab ${authMode === 'register' ? 'active' : ''}`}
            onClick={() => { setAuthMode('register'); setRegStep('form'); setAlert(null); }}
          >
            Sign Up
          </button>
        </div>
      )}

      {alert && (
        <div className={`m-alert ${alert.type}`}>
          {alert.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
          <div style={{ flex: 1 }}>
            <div>{alert.text}</div>
            {alert.isUnregistered && (
              <button
                type="button"
                className="m-mini-btn active"
                style={{ marginTop: 8 }}
                onClick={() => {
                  const clean = emailInput.trim().toLowerCase();
                  setRegData((prev) => ({
                    ...prev,
                    email: clean,
                    username: prev.username || clean.split('@')[0].replace(/[^a-zA-Z0-9_]/g, ''),
                  }));
                  setAuthMode('register');
                  setRegStep('form');
                  setAlert(null);
                }}
              >
                Create Account with {emailInput.trim()}
              </button>
            )}
          </div>
        </div>
      )}

      {authMode === 'otp' && otpStep === 'enter-email' && (
        <form onSubmit={handleSendLoginOtp} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="m-field">
            <label>Registered Email</label>
            <input
              type="email"
              inputMode="email"
              className="m-input"
              placeholder="name@university.edu"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="m-primary-btn" disabled={isSendingOtp}>
            {isSendingOtp ? <RefreshCw size={16} className="m-spinner" /> : <Mail size={16} />}
            <span>{isSendingOtp ? 'Sending OTP...' : 'Send 6-Digit Login Code'}</span>
          </button>
        </form>
      )}

      {authMode === 'otp' && otpStep === 'enter-code' && (
        <form onSubmit={handleVerifyLoginOtp} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="m-field">
            <label>6-Digit Verification Code</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              className="m-input"
              placeholder="123456"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
            />
          </div>
          <button type="submit" className="m-primary-btn" disabled={isVerifyingOtp}>
            {isVerifyingOtp ? <RefreshCw size={16} className="m-spinner" /> : <ArrowRight size={16} />}
            <span>{isVerifyingOtp ? 'Verifying...' : 'Verify & Sign In'}</span>
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="m-secondary-btn"
              onClick={() => { setOtpStep('enter-email'); setAlert(null); }}
            >
              <ArrowLeft size={14} /> Change Email
            </button>
            <button
              type="button"
              className="m-secondary-btn"
              disabled={otpCountdown > 0 || isSendingOtp}
              onClick={handleSendLoginOtp}
            >
              {otpCountdown > 0 ? `Resend (${otpCountdown}s)` : 'Resend OTP'}
            </button>
          </div>
        </form>
      )}

      {authMode === 'login' && (
        <form onSubmit={handlePasswordSignIn} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="m-field">
            <label>Username or Email</label>
            <input
              type="text"
              className="m-input"
              placeholder="Enter username or email"
              value={loginUser}
              onChange={(e) => setLoginUser(e.target.value)}
              required
            />
          </div>
          <div className="m-field">
            <label>Password</label>
            <div style={{ position: 'relative' }}>
              <input
                type={showPassword ? 'text' : 'password'}
                className="m-input"
                style={{ paddingRight: 44 }}
                placeholder="Enter password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                required
              />
              <button
                type="button"
                aria-label="Toggle password visibility"
                onClick={() => setShowPassword((v) => !v)}
                style={{
                  position: 'absolute',
                  right: 6,
                  top: 4,
                  width: 36,
                  height: 36,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--m-muted)',
                  cursor: 'pointer',
                }}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>
          <button type="submit" className="m-primary-btn" disabled={isLoggingIn}>
            {isLoggingIn ? <RefreshCw size={16} className="m-spinner" /> : <Key size={16} />}
            <span>{isLoggingIn ? 'Signing in...' : 'Sign In'}</span>
          </button>
          <button
            type="button"
            className="m-secondary-btn"
            onClick={() => {
              setAuthMode('forgot');
              setForgotStep('request-otp');
              setAlert(null);
            }}
          >
            Forgot Password?
          </button>
        </form>
      )}

      {authMode === 'register' && regStep === 'form' && (
        <form onSubmit={handleRegSendOtp} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
          <div className="m-field">
            <label>Full Name</label>
            <input
              type="text"
              className="m-input"
              placeholder="e.g. Aarav Sharma"
              value={regData.fullName}
              onChange={(e) => setRegData((p) => ({ ...p, fullName: e.target.value }))}
              required
            />
          </div>
          <div className="m-field">
            <label>Email</label>
            <input
              type="email"
              inputMode="email"
              className="m-input"
              placeholder="you@domain.com"
              value={regData.email}
              onChange={(e) => setRegData((p) => ({ ...p, email: e.target.value }))}
              required
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div className="m-field">
              <label>Date of Birth</label>
              <input
                type="date"
                className="m-input"
                value={regData.dob}
                onChange={(e) => setRegData((p) => ({ ...p, dob: e.target.value }))}
                required
              />
            </div>
            <div className="m-field">
              <label>Username</label>
              <input
                type="text"
                className="m-input"
                placeholder="username"
                value={regData.username}
                onChange={(e) => setRegData((p) => ({ ...p, username: e.target.value }))}
                required
              />
            </div>
          </div>
          <div className="m-field">
            <label>Password (6+ chars)</label>
            <input
              type="password"
              className="m-input"
              placeholder="Create a password"
              value={regData.password}
              onChange={(e) => setRegData((p) => ({ ...p, password: e.target.value }))}
              required
            />
          </div>

          <div className="m-field">
            <label>Engineering Branch (Locked to account)</label>
            <div className="m-branch-grid">
              {DISCIPLINES.map((disc) => {
                const Icon = disc.icon;
                const active = regData.discipline === disc.id;
                return (
                  <button
                    key={disc.id}
                    type="button"
                    className={`m-branch-option ${active ? 'active' : ''}`}
                    onClick={() => setRegData((p) => ({ ...p, discipline: disc.id }))}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.8rem' }}>
                      <Icon size={15} color={active ? 'var(--m-accent)' : 'var(--m-muted)'} />
                      <span>{disc.shortName}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="m-field">
            <label>Mode (Permanent)</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                type="button"
                className={`m-branch-option ${regData.preferred_mode === 'learn' ? 'active' : ''}`}
                onClick={() => setRegData((p) => ({ ...p, preferred_mode: 'learn' }))}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.8rem' }}>
                  <BookOpen size={15} />
                  <span>Learn (Student)</span>
                </div>
              </button>
              <button
                type="button"
                className={`m-branch-option ${regData.preferred_mode === 'work' ? 'active' : ''}`}
                onClick={() => setRegData((p) => ({ ...p, preferred_mode: 'work' }))}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.8rem' }}>
                  <Briefcase size={15} />
                  <span>Work (Pro)</span>
                </div>
              </button>
            </div>
          </div>

          <button type="submit" className="m-primary-btn" disabled={isSendingRegOtp}>
            {isSendingRegOtp ? <RefreshCw size={16} className="m-spinner" /> : <ArrowRight size={16} />}
            <span>{isSendingRegOtp ? 'Sending Code...' : 'Verify Email & Continue'}</span>
          </button>
        </form>
      )}

      {authMode === 'register' && regStep === 'verify-otp' && (
        <form onSubmit={handleRegVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="m-field">
            <label>Enter 6-Digit Email Code for {regData.email}</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              className="m-input"
              placeholder="123456"
              value={regOtp}
              onChange={(e) => setRegOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
            />
          </div>
          <button type="submit" className="m-primary-btn" disabled={isVerifyingRegOtp}>
            {isVerifyingRegOtp ? <RefreshCw size={16} className="m-spinner" /> : <CheckCircle2 size={16} />}
            <span>{isVerifyingRegOtp ? 'Creating Account...' : 'Activate Account'}</span>
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="m-secondary-btn" onClick={() => setRegStep('form')}>
              <ArrowLeft size={14} /> Edit Details
            </button>
            <button
              type="button"
              className="m-secondary-btn"
              disabled={regCountdown > 0 || isSendingRegOtp}
              onClick={handleRegSendOtp}
            >
              {regCountdown > 0 ? `Resend (${regCountdown}s)` : 'Resend OTP'}
            </button>
          </div>
        </form>
      )}

      {authMode === 'forgot' && (
        <form
          onSubmit={forgotStep === 'request-otp' ? handleForgotSend : handleForgotReset}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          {forgotStep === 'request-otp' ? (
            <>
              <div className="m-field">
                <label>Registered Email</label>
                <input
                  type="email"
                  inputMode="email"
                  className="m-input"
                  placeholder="Enter account email"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="m-primary-btn" disabled={isSendingForgotOtp}>
                {isSendingForgotOtp ? 'Sending...' : 'Send Password Reset Code'}
              </button>
            </>
          ) : (
            <>
              <div className="m-field">
                <label>6-Digit Reset Code</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  className="m-input"
                  value={forgotOtp}
                  onChange={(e) => setForgotOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />
              </div>
              <div className="m-field">
                <label>New Password</label>
                <input
                  type="password"
                  className="m-input"
                  value={forgotNewPw}
                  onChange={(e) => setForgotNewPw(e.target.value)}
                  required
                />
              </div>
              <div className="m-field">
                <label>Confirm Password</label>
                <input
                  type="password"
                  className="m-input"
                  value={forgotConfirmPw}
                  onChange={(e) => setForgotConfirmPw(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="m-primary-btn" disabled={isResettingPw}>
                {isResettingPw ? 'Resetting...' : 'Reset Password & Sign In'}
              </button>
              {forgotCountdown > 0 && (
                <div style={{ fontSize: '0.78rem', color: 'var(--m-muted)', textAlign: 'center' }}>
                  Resend available in {forgotCountdown}s
                </div>
              )}
            </>
          )}
          <button
            type="button"
            className="m-secondary-btn"
            onClick={() => { setAuthMode('login'); setAlert(null); }}
          >
            <ArrowLeft size={14} /> Back to Sign In
          </button>
        </form>
      )}
    </div>
  );
}
