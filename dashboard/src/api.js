const base = import.meta.env.VITE_API_BASE ?? '';

function token() {
  return localStorage.getItem('krh-admin-token') || '';
}

export async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (token()) headers.Authorization = `Bearer ${token()}`;
  const response = await fetch(`${base}/api${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

export function saveAdminToken(value) {
  if (value) localStorage.setItem('krh-admin-token', value);
  else localStorage.removeItem('krh-admin-token');
}
