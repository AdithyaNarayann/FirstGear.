const RAW_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || "";
export const API_BASE = RAW_BASE.replace(/\/+$/, "");

const TOKEN_STORAGE_KEY = "firstgear_jwt_token";

export class ApiError extends Error {
  status: number;
  detail: string;
  requestId?: string;
  raw?: unknown;

  constructor(
    status: number,
    detail: string,
    requestId?: string,
    raw?: unknown
  ) {
    super(detail);
    this.status = status;
    this.detail = detail;
    this.requestId = requestId;
    this.raw = raw;
  }
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function isDemoJwt(token: string | null): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const payload = JSON.parse(atob(padded)) as { is_demo?: unknown };
    return payload.is_demo === true;
  } catch {
    return false;
  }
}

type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;

export function registerUnauthorizedHandler(handler: UnauthorizedHandler): void {
  onUnauthorized = handler;
}

function buildUrl(
  path: string,
  params?: Record<string, string | number | boolean | null | undefined>
): string {
  const full = `${API_BASE}${path}`;
  if (!params) return full;
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") {
      search.set(k, String(v));
    }
  }
  const qs = search.toString();
  return qs ? `${full}?${qs}` : full;
}

function extractDetail(payload: unknown, status: number): string {
  if (payload && typeof payload === "object" && "detail" in payload) {
    const detail = (payload as { detail: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
      return detail
        .map((item) => {
          if (item && typeof item === "object" && "msg" in item) {
            const loc = Array.isArray((item as { loc?: unknown[] }).loc)
              ? (item as { loc: unknown[] }).loc.slice(1).join(".")
              : "";
            return loc
              ? `${loc}: ${(item as { msg: string }).msg}`
              : (item as { msg: string }).msg;
          }
          return JSON.stringify(item);
        })
        .join("; ");
    }
  }
  if (status === 401) return "Authentication required or session expired";
  if (status === 403) return "You do not have permission for this action";
  if (status === 404) return "Requested record not found";
  if (status >= 500) return "Unexpected server error occurred";
  return `Request failed (${status})`;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    params?: Record<string, string | number | boolean | null | undefined>;
    formData?: FormData;
    skipAuthRedirect?: boolean;
  } = {}
): Promise<T> {
  const { method = "GET", body, params, formData, skipAuthRedirect } = options;
  const headers: Record<string, string> = {};
  const token = getStoredToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  if (body !== undefined && !formData) {
    headers["Content-Type"] = "application/json";
  }

  const resp = await fetch(buildUrl(path, params), {
    method,
    headers,
    body: formData ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });

  if (resp.status === 204) {
    return undefined as T;
  }

  const contentType = resp.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  const payload = isJson ? await resp.json().catch(() => null) : null;

  if (!resp.ok) {
    if (resp.status === 401 && !skipAuthRedirect && onUnauthorized) {
      onUnauthorized();
    }
    const reqId =
      payload && typeof payload === "object" && "request_id" in payload
        ? String((payload as { request_id: unknown }).request_id)
        : undefined;
    throw new ApiError(
      resp.status,
      extractDetail(payload, resp.status),
      reqId,
      payload
    );
  }

  return payload as T;
}

export async function apiDownloadBlob(
  path: string,
  fallbackFilename: string,
  params?: Record<string, string | number | boolean | null | undefined>
): Promise<void> {
  const headers: Record<string, string> = {};
  const token = getStoredToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const resp = await fetch(buildUrl(path, params), { headers });
  if (!resp.ok) {
    const payload = await resp.json().catch(() => null);
    if (resp.status === 401 && onUnauthorized) onUnauthorized();
    throw new ApiError(resp.status, extractDetail(payload, resp.status));
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
