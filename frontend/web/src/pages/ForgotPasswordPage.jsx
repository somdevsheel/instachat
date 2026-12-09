import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authApi } from '@instachat/shared';

/**
 * Reset a forgotten password: email → 6-digit code (sent by email) +
 * new password → back to log in.
 */
export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const errorText = (err, fallback) => err?.response?.data?.message || fallback;

  const requestCode = async (e) => {
    e?.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      await authApi.requestForgotPasswordOtp(email.trim());
      setStep('reset');
      setInfo(`If an account uses ${email.trim()}, we've sent it a code.`);
    } catch (err) {
      setError(errorText(err, 'Could not send a code. Try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const reset = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) return setError('Password must be at least 8 characters');
    if (password !== confirm) return setError("Passwords don't match");
    setSubmitting(true);
    try {
      await authApi.verifyForgotPasswordOtp({ email: email.trim(), otp: otp.trim(), newPassword: password });
      navigate('/login', { replace: true, state: { notice: 'Password changed. Log in with your new password.' } });
    } catch (err) {
      setError(errorText(err, 'Could not reset your password.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-logo">
          <img src="/logo.png" alt="" className="auth-logo-mark" />
          <h1>Reset password</h1>
        </div>
        {error && <div className="auth-error" role="alert">{error}</div>}
        {info && <div className="auth-info" role="status">{info}</div>}

        {step === 'email' ? (
          <form onSubmit={requestCode}>
            <p className="auth-hint">Enter your account's email and we'll send you a code.</p>
            <label className="sr-only" htmlFor="fp-email">Email</label>
            <input
              id="fp-email"
              type="email"
              placeholder="Email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <button type="submit" disabled={submitting}>
              {submitting ? 'Sending…' : 'Send code'}
            </button>
          </form>
        ) : (
          <form onSubmit={reset}>
            <label className="sr-only" htmlFor="fp-otp">Code</label>
            <input
              id="fp-otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6-digit code"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
            />
            <label className="sr-only" htmlFor="fp-new">New password</label>
            <input
              id="fp-new"
              type="password"
              placeholder="New password (8+ characters)"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <label className="sr-only" htmlFor="fp-confirm">Confirm new password</label>
            <input
              id="fp-confirm"
              type="password"
              placeholder="Confirm new password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
            <button type="submit" disabled={submitting}>
              {submitting ? 'Saving…' : 'Change password'}
            </button>
            <button type="button" className="auth-link-button" onClick={requestCode} disabled={submitting}>
              Send a new code
            </button>
          </form>
        )}

        <div className="auth-switch">
          <Link to="/login">Back to log in</Link>
        </div>
      </div>
    </div>
  );
}
