const f = document.getElementById('f'), err = document.getElementById('err');
f.addEventListener('submit', async e => {
  e.preventDefault();
  err.textContent = '';
  try {
    const res = await fetch('login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({ name: document.getElementById('name').value, password: document.getElementById('pw').value })
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { err.textContent = body.error || 'Could not log in.'; return; }
    location.href = body.go;
  } catch (x) { err.textContent = 'No connection. Try again.'; }
});
