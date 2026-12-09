const ENV_API_BASE = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE_URL || '').replace(/\/$/, '');
const STORAGE_KEY = 'santa_api_base_url';

export function getApiBaseUrl(): string {
  if (ENV_API_BASE) return ENV_API_BASE;
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(STORAGE_KEY) || '';
    if (saved) return saved.replace(/\/$/, '');
  }
  return '';
}

export function setApiBaseUrl(url: string) {
  if (typeof window === 'undefined') return;
  const clean = url.trim().replace(/\/$/, '');
  if (clean) {
    window.localStorage.setItem(STORAGE_KEY, clean);
  } else {
    window.localStorage.removeItem(STORAGE_KEY);
  }
}

let csrfTokenStore = '';

export function setCsrfToken(token: string) {
  csrfTokenStore = token;
}

function getCsrfToken(): string {
  if (csrfTokenStore) return csrfTokenStore;
  const match = document.cookie.match(/(?:^|;\s*)santa_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = getCsrfToken();
    if (csrf) {
      headers['X-CSRF-Token'] = csrf;
    }
  }

  const base = getApiBaseUrl();
  const url = path.startsWith('http') ? path : `${base}${path}`;

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      response.status,
      data.error || 'REQUEST_FAILED',
      data.message || `Error ${response.status}`
    );
  }

  if (data.csrfToken) {
    setCsrfToken(data.csrfToken);
  }

  return data as T;
}
