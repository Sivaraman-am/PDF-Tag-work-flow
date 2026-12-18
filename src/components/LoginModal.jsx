import { useState } from 'react';

const EXPECTED_USER = import.meta.env.VITE_AUTH_USER || 'lazer_siva';
const EXPECTED_PASS = import.meta.env.VITE_AUTH_PASS || 'lazer_siva_01';

export default function LoginModal({ onSuccess }) {
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');

  const submit = (e) => {
    e.preventDefault();
    if (user.trim() === EXPECTED_USER && pass === EXPECTED_PASS) {
      setErr('');
      onSuccess(user.trim());
    } else {
      setErr('Invalid username or password.');
    }
  };

  return (
    <div className="modal login-backdrop" role="dialog" aria-modal="true" aria-labelledby="login-title">
      <form className="card login-card" onSubmit={submit}>
        <div className="login-brand">
          <img src="/logo.jpg" alt="Lazer SIVA" className="brand-banner" />
        </div>
        <h2 id="login-title">Lazer SIVA — PDF Tag Editor</h2>
        <p className="mut small">Sign in to access your PDF tag workspace</p>

        <label htmlFor="login-user">Username</label>
        <input
          id="login-user"
          type="text"
          autoComplete="username"
          value={user}
          onChange={(e) => setUser(e.target.value)}
          placeholder="Enter username"
          autoFocus
          required
        />

        <label htmlFor="login-pass">Password</label>
        <input
          id="login-pass"
          type="password"
          autoComplete="current-password"
          value={pass}
          onChange={(e) => setPass(e.target.value)}
          placeholder="Enter password"
          required
        />

        {err && <p className="err small" style={{ marginTop: 10 }}>{err}</p>}

        <div className="btns" style={{ marginTop: 16 }}>
          <button type="submit" className="primary" style={{ width: '100%' }}>Sign In</button>
        </div>
      </form>
    </div>
  );
}
