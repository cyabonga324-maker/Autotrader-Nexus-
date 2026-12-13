document.addEventListener('DOMContentLoaded', async () => {
  const show = (id) => {
    ['v-login', 'v-setup', 'v-blocked'].forEach((v) => {
      document.getElementById(v).style.display = v === id ? 'block' : 'none';
    });
  };

  try {
    const st = await NexusAPI.state();
    if (st.authed) { location.href = '/dashboard'; return; }
    if (st.blocked) { show('v-blocked'); return; }
    show(st.ownerBound ? 'v-login' : 'v-setup');
  } catch (e) {
    show('v-login');
  }

  document.getElementById('f-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('l-err');
    err.style.display = 'none';
    try {
      await NexusAPI.post('/api/login', {
        email: document.getElementById('l-email').value,
        password: document.getElementById('l-pass').value
      });
      location.href = '/dashboard';
    } catch (ex) {
      if (ex.data && ex.data.error === 'blocked') { show('v-blocked'); return; }
      err.textContent = ex.message;
      err.style.display = 'block';
    }
  });

  document.getElementById('f-setup').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('s-err');
    err.style.display = 'none';
    try {
      await NexusAPI.post('/api/owner/bind', {
        email: document.getElementById('s-email').value,
        password: document.getElementById('s-pass').value,
        setupToken: document.getElementById('s-token').value
      });
      await NexusAPI.post('/api/login', {
        email: document.getElementById('s-email').value,
        password: document.getElementById('s-pass').value
      });
      location.href = '/dashboard';
    } catch (ex) {
      err.textContent = ex.message;
      err.style.display = 'block';
    }
  });
});
