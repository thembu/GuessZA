// Guest mode (#40). A guest is a normal user whose username and password the server generates.
// Flow: POST /api/auth/guest -> log in with those credentials (login stays the only way to get a
// token) -> show the credentials once so the guest can log back in later -> continue to ?next=.
//
// Usage: load after api.js, then call playAsGuest(button, showError) from a click handler.
//   <script src="/js/api.js"></script>
//   <script src="/js/guest.js"></script>
//
// The password is only ever shown on screen. It's never stored in localStorage, because any XSS
// on our origin could read it from there (see api.js).

async function playAsGuest(button, showError) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Setting up your guest account...';

  try {
    const creds = await api('/api/auth/guest', { method: 'POST', auth: false });
    const { token } = await api('/api/auth/login', {
      method: 'POST',
      auth: false,
      body: { username: creds.username, password: creds.password },
    });
    setToken(token);
    showGuestCredentials(creds);
  } catch (e) {
    showError('Could not start a guest game. Please try again.');
    button.disabled = false;
    button.textContent = label;
  }
}

function showGuestCredentials({ username, password, nickname }) {
  injectGuestStyles();

  const overlay = document.createElement('div');
  overlay.className = 'guest-overlay';
  overlay.innerHTML = `
    <div class="guest-modal" role="dialog" aria-modal="true" aria-labelledby="guestTitle">
      <h2 id="guestTitle">You're in!</h2>
      <p class="guest-sub">You're playing as <strong data-field="nickname"></strong>.
        Save this login if you want to come back to your scores later. It's only shown once.</p>
      <div class="guest-row"><span>Username</span><code data-field="username"></code></div>
      <div class="guest-row"><span>Password</span><code data-field="password"></code></div>
      <button type="button" class="guest-copy">Copy login</button>
      <button type="button" class="guest-continue">Let's play</button>
    </div>`;

  // API data goes in with textContent, never innerHTML (see api.js)
  overlay.querySelector('[data-field="nickname"]').textContent = nickname;
  overlay.querySelector('[data-field="username"]').textContent = username;
  overlay.querySelector('[data-field="password"]').textContent = password;

  const copyBtn = overlay.querySelector('.guest-copy');
  copyBtn.addEventListener('click', async () => {
    const text = `GuessZA login\nUsername: ${username}\nPassword: ${password}`;
    try {
      // The Clipboard API needs HTTPS or localhost; the live site has HTTPS
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = 'Copied ✓';
    } catch (e) {
      copyBtn.textContent = 'Copy failed: select the text above instead';
    }
  });

  overlay.querySelector('.guest-continue').addEventListener('click', () => {
    window.location.href = safeNext();
  });

  document.body.appendChild(overlay);
  overlay.querySelector('.guest-continue').focus();
}

// Styles live here so every page that offers guest mode gets the same modal from one file.
function injectGuestStyles() {
  if (document.getElementById('guest-styles')) return;
  const style = document.createElement('style');
  style.id = 'guest-styles';
  style.textContent = `
    .guest-overlay{position:fixed;inset:0;z-index:1000;background:rgba(5,10,8,0.8);
      display:flex;align-items:center;justify-content:center;padding:24px;font-family:'Inter',sans-serif;}
    .guest-modal{width:100%;max-width:420px;background:#141d19;border:1px solid rgba(255,255,255,0.1);
      border-radius:14px;padding:32px;color:#fff;}
    .guest-modal h2{font-size:28px;font-weight:700;letter-spacing:-0.8px;margin-bottom:8px;}
    .guest-sub{color:rgba(255,255,255,0.6);font-size:14px;line-height:1.5;margin-bottom:24px;}
    .guest-sub strong{color:#4ade80;font-weight:600;}
    .guest-row{display:flex;justify-content:space-between;align-items:center;gap:12px;
      background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);
      border-radius:8px;padding:12px 16px;margin-bottom:10px;}
    .guest-row span{font-size:13px;color:rgba(255,255,255,0.55);}
    .guest-row code{font-family:ui-monospace,Consolas,monospace;font-size:15px;
      letter-spacing:0.5px;user-select:all;}
    .guest-modal button{width:100%;font-family:inherit;font-size:15px;font-weight:600;
      padding:14px;border-radius:8px;cursor:pointer;margin-top:10px;transition:background 0.15s;}
    .guest-copy{background:transparent;color:#fff;border:1px solid rgba(255,255,255,0.2);}
    .guest-copy:hover{background:rgba(255,255,255,0.06);}
    .guest-continue{background:#4ade80;color:#0a2818;border:none;}
    .guest-continue:hover{background:#3ec972;}`;
  document.head.appendChild(style);
}
