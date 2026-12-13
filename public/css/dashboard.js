document.addEventListener('DOMContentLoaded', async () => {
  let state = { robots: [], keys: [], intrusions: [] };
  let editingBot = null;

  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  document.getElementById('today').textContent = new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

  const sidebar = document.querySelector('.dashboard-sidebar');
  document.getElementById('menuBtn').addEventListener('click', () => sidebar.classList.toggle('open'));
  document.querySelector('.dashboard-menu-close').addEventListener('click', () => sidebar.classList.remove('open'));

  document.querySelectorAll('.dashboard-menu-link').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const view = link.dataset.view;
      document.querySelectorAll('.dashboard-menu-link').forEach((l) => l.classList.toggle('is-active', l === link));
      document.querySelectorAll('.nx-view').forEach((v) => v.classList.toggle('on', v.id === 'view-' + view));
      document.querySelector('.navbar-title-desktop').textContent = link.textContent.trim();
      sidebar.classList.remove('open');
    });
  });

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await NexusAPI.post('/api/logout');
    location.href = '/signin';
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => btn.closest('.nx-modal').classList.remove('open'));
  });

  async function refresh() {
    state = await NexusAPI.state();
    if (!state.authed) { location.href = '/signin'; return; }

    document.getElementById('ownerEmail').textContent = state.owner;
    document.getElementById('welcomeEmail').textContent = state.owner;

    document.querySelector('[data-stat="keys"]').textContent = state.keys.length;
    document.querySelector('[data-stat="bound"]').textContent = state.keys.filter((k) => k.bound).length;
    document.querySelector('[data-stat="eas"]').textContent = state.robots.length;
    document.querySelector('[data-stat="blocked"]').textContent = state.intrusions.length;

    const sel = document.getElementById('k-robot');
    sel.innerHTML = state.robots.length
      ? state.robots.map((r) => `<option value="${esc(r.id)}">${esc(r.displayName)} (${esc(r.fileName)})</option>`).join('')
      : '<option value="">Add an EA first under Manage EAs</option>';

    document.getElementById('eaGrid').innerHTML = state.robots.map((r) => `
      <div class="nx-card">
        <div class="ea-banner ${esc(r.gifMode || 'none')}">
          ${r.gifUrl ? `<img class="bg" src="${esc(r.gifUrl)}" alt="">` : ''}
          <img class="avatar" src="${esc(r.pictureUrl || 'img/nexus-bot.png')}" alt="">
        </div>
        <h3 style="margin:0 0 4px;font:700 17px Sora,sans-serif">${esc(r.displayName)}</h3>
        <p style="margin:0 0 14px;font-size:12px;color:var(--ink-2)">File: ${esc(r.fileName)} • Pairs: ${esc(r.pairs || 'Any')}</p>
        <div class="nx-row">
          <button class="nx-btn p" data-cust="${esc(r.id)}">Customize</button>
          <button class="nx-btn d" data-del-ea="${esc(r.id)}">Delete</button>
        </div>
      </div>
    `).join('') || '<div class="nx-card"><p style="margin:0;color:var(--ink-2)">No EAs yet. Click <b>+ New EA</b> to add your first robot.</p></div>';

    document.getElementById('keyRows').innerHTML = state.keys.map((k) => `
      <tr>
        <td style="font-family:monospace;font-weight:700;color:#38bdf8">${esc(k.key)}</td>
        <td>${esc(k.robotName)}</td>
        <td>${esc(k.clientEmail)}</td>
        <td>${esc(k.mt5Account)} <small style="color:var(--ink-2)">${esc(k.mt5Server)}</small></td>
        <td>${k.revoked ? '<span class="nx-badge bad">Revoked</span>' : k.bound ? '<span class="nx-badge ok">Device Locked</span>' : '<span class="nx-badge wait">Awaiting Activation</span>'}</td>
        <td class="nx-row">
          ${k.bound && !k.revoked ? `<button class="nx-btn" data-reset-key="${esc(k.key)}">Unlock Device</button>` : ''}
          ${!k.revoked ? `<button class="nx-btn d" data-rev-key="${esc(k.key)}">Revoke</button>` : ''}
        </td>
      </tr>
    `).join('') || '<tr><td colspan="6" style="color:var(--ink-2)">No license keys issued yet.</td></tr>';

    document.getElementById('secRows').innerHTML = state.intrusions.map((i) => `
      <tr>
        <td>${esc(new Date(i.timestamp).toLocaleString())}</td>
        <td>${esc(i.email)}</td>
        <td style="font-family:monospace">${esc(i.ip)}</td>
        <td><span class="nx-badge bad">${esc(i.reason)}</span></td>
      </tr>
    `).join('') || '<tr><td colspan="4" style="color:var(--ink-2)">No blocked sign-in attempts recorded.</td></tr>';
  }

  document.getElementById('addEa').addEventListener('click', () => document.getElementById('m-ea').classList.add('open'));
  document.getElementById('eaForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await NexusAPI.post('/api/robots', {
      fileName: document.getElementById('n-file').value,
      pairs: document.getElementById('n-pairs').value
    });
    e.target.reset();
    document.getElementById('m-ea').classList.remove('open');
    await refresh();
  });

  function renderCustPreview() {
    if (!editingBot) return;
    document.getElementById('c-prev').innerHTML = `
      <div class="ea-banner ${esc(editingBot.gifMode || 'none')}">
        ${editingBot.gifUrl ? `<img class="bg" src="${esc(editingBot.gifUrl)}" alt="">` : ''}
        <img class="avatar" src="${esc(editingBot.pictureUrl || 'img/nexus-bot.png')}" alt="">
      </div>`;
  }

  document.addEventListener('click', async (e) => {
    const custId = e.target.dataset.cust;
    if (custId) {
      editingBot = structuredClone(state.robots.find((r) => r.id === custId));
      document.getElementById('c-name').value = editingBot.displayName;
      renderCustPreview();
      document.getElementById('m-cust').classList.add('open');
    }
    if (e.target.dataset.delEa) {
      await NexusAPI.del('/api/robots/' + e.target.dataset.delEa);
      await refresh();
    }
    if (e.target.dataset.revKey) {
      await NexusAPI.post('/api/keys/' + e.target.dataset.revKey + '/revoke');
      await refresh();
    }
    if (e.target.dataset.resetKey) {
      await NexusAPI.post('/api/keys/' + e.target.dataset.resetKey + '/reset-device');
      await refresh();
    }
    if (e.target.dataset.gm && editingBot) {
      editingBot.gifMode = e.target.dataset.gm;
      renderCustPreview();
    }
  });

  const readDataUrl = (file) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); });
  document.getElementById('c-pic').addEventListener('change', async (e) => {
    if (e.target.files[0] && editingBot) { editingBot.pictureUrl = await readDataUrl(e.target.files[0]); renderCustPreview(); }
  });
  document.getElementById('c-nopic').addEventListener('click', () => { if (editingBot) { editingBot.pictureUrl = ''; renderCustPreview(); } });
  document.getElementById('c-gif').addEventListener('change', async (e) => {
    if (e.target.files[0] && editingBot) { editingBot.gifUrl = await readDataUrl(e.target.files[0]); renderCustPreview(); }
  });
  document.getElementById('c-done').addEventListener('click', async () => {
    if (!editingBot) return;
    editingBot.displayName = document.getElementById('c-name').value.trim() || editingBot.fileName;
    editingBot.customized = true;
    await NexusAPI.put('/api/robots/' + editingBot.id, editingBot);
    document.getElementById('m-cust').classList.remove('open');
    await refresh();
  });

  document.getElementById('keyForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = document.getElementById('k-out');
    try {
      const res = await NexusAPI.post('/api/keys', {
        robotId: document.getElementById('k-robot').value,
        mt5Account: document.getElementById('k-acc').value,
        mt5Server: document.getElementById('k-srv').value,
        clientEmail: document.getElementById('k-mail').value
      });
      out.innerHTML = `<div class="nx-pill" style="padding:10px 14px;color:#6ee7b7">Key created: <b style="font-family:monospace">${esc(res.key)}</b> ${res.emailed ? '(Emailed to client)' : '(SMTP not set — copy key manually)'}</div>`;
      e.target.reset();
      await refresh();
    } catch (ex) {
      out.innerHTML = `<p style="color:#fda4af;font-size:13px">${esc(ex.message)}</p>`;
    }
  });

  document.getElementById('clearBlocked').addEventListener('click', async () => {
    await NexusAPI.post('/api/blocked/clear');
    await refresh();
  });

  await refresh();
});
