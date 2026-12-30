const TOKEN_STORAGE_KEY = 'researchlens_session_token';

function readStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

let authToken: string | null = typeof window !== 'undefined' ? readStoredToken() : null;
let onUnauthorizedCallback: (() => void) | null = null;

export class ApiError extends Error {
  status: number;
  code?: string;
  filename?: string;

  constructor(message: string, status: number, code?: string, filename?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.filename = filename;
  }
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedCallback = handler;
}

export function setApiToken(token: string | null): void {
  authToken = token;
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function getApiToken(): string | null {
  if (authToken) return authToken;
  if (typeof window !== 'undefined') {
    authToken = readStoredToken();
  }
  return authToken;
}

async function parseErrorResponse(res: Response, fallback: string): Promise<ApiError> {
  let errMessage = `${fallback} (${res.status})`;
  let code: string | undefined;
  let filename: string | undefined;
  try {
    const data = await res.json();
    if (data?.error) errMessage = String(data.error);
    if (data?.code) code = String(data.code);
    if (data?.filename) filename = String(data.filename);
  } catch {
    // Ignore JSON parse failures on non-JSON error responses
  }
  return new ApiError(errMessage, res.status, code, filename);
}

function maybeNotifyUnauthorized(url: string, status: number, hadToken: boolean): void {
  if (
    status === 401 &&
    hadToken &&
    !url.includes('/api/auth/login') &&
    !url.includes('/api/auth/register') &&
    onUnauthorizedCallback
  ) {
    onUnauthorizedCallback();
  }
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getApiToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  if (!res.ok) {
    const apiErr = await parseErrorResponse(res, 'Request failed');
    maybeNotifyUnauthorized(url, res.status, Boolean(token));
    throw apiErr;
  }

  return res.json() as Promise<T>;
}

export async function downloadAuthenticatedBlob(url: string, fallbackFilename: string): Promise<void> {
  const token = getApiToken();
  const headers = new Headers();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const apiErr = await parseErrorResponse(res, 'Download failed');
    maybeNotifyUnauthorized(url, res.status, Boolean(token));
    throw apiErr;
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;

  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
}

export async function fetchAuthenticatedBuffer(url: string): Promise<ArrayBuffer> {
  const token = getApiToken();
  const headers = new Headers();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const apiErr = await parseErrorResponse(res, 'Failed to load document');
    maybeNotifyUnauthorized(url, res.status, Boolean(token));
    throw apiErr;
  }
  return res.arrayBuffer();
}
