import { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';

// Shown after someone opens the "reset password" link from their email.
export default function SetNewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) { setError('Use at least 8 characters.'); return; }
    if (password !== again) { setError('The two passwords do not match.'); return; }
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) { setError(err.message); return; }
    setSaved(true);
  };

  return (
    <div className="modal-backdrop">
      <div className="admin-login-card" role="dialog" aria-modal="true" aria-label="Set a new password">
        <button className="close-button" onClick={onDone} aria-label="Close"><X size={20} /></button>
        <div className="admin-login-hero">
          <span className="admin-logo">RABBENT<span>.</span></span>
          <p className="admin-sublabel">New password</p>
        </div>
        <div className="admin-login-body">
          {saved ? (
            <>
              <h2>Password changed</h2>
              <p className="admin-login-hint">You are signed in with your new password.</p>
              <button className="button button-dark full-button" onClick={onDone}>Continue</button>
            </>
          ) : (
            <>
              <h2>Set a new password</h2>
              <form onSubmit={submit}>
                <label className="admin-field"><Lock size={16} /><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="New password (8+ characters)" autoComplete="new-password" required minLength={8} /></label>
                <label className="admin-field"><Lock size={16} /><input type="password" value={again} onChange={(e) => setAgain(e.target.value)} placeholder="Type it again" autoComplete="new-password" required minLength={8} /></label>
                {error && <p className="form-error">{error}</p>}
                <button className="button button-dark full-button" disabled={busy}>{busy ? 'Saving...' : 'Save password'}</button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
