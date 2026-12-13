window.NexusAPI = {
  async state() {
    const r = await fetch('/api/state', { credentials: 'same-origin' });
    return r.json();
  },
  async post(url, body = {}) {
    const r = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nexus' },
      body: JSON.stringify(body)
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: r.status, data });
    return data;
  },
  async put(url, body = {}) {
    const r = await fetch(url, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nexus' },
      body: JSON.stringify(body)
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Request failed');
    return data;
  },
  async del(url) {
    const r = await fetch(url, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'nexus' }
    });
    if (!r.ok) throw new Error('Delete failed');
    return r.json();
  }
};
