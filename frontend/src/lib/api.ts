const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") ||
  "http://localhost:8000/api/v1";

export class ApiClientError extends Error {
  status: number;
  code?: string;
  email?: string;

  constructor(message: string, status: number, code?: string, email?: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.email = email;
  }
}

let refreshInFlight: Promise<boolean> | null = null;

async function attemptTokenRefresh(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: "POST",
          credentials: "include",
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

function parseApiError(status: number, body: unknown): ApiClientError {
  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === "string") {
      return new ApiClientError(detail, status);
    }
    if (detail && typeof detail === "object") {
      const obj = detail as { message?: string; code?: string; email?: string };
      return new ApiClientError(
        obj.message || "Request failed.",
        status,
        obj.code,
        obj.email
      );
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as { msg?: string };
      return new ApiClientError(first.msg || "Validation error.", status);
    }
  }
  return new ApiClientError("Something went wrong. Please try again.", status);
}

const AUTH_NO_RETRY_PATHS = new Set([
  "/auth/signin",
  "/auth/signup",
  "/auth/verify-otp",
  "/auth/resend-otp",
  "/auth/refresh",
]);

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  allowRetry = true
): Promise<T> {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
    ...options,
    headers,
    credentials: "include",
  });

  if (
    response.status === 401 &&
    allowRetry &&
    !AUTH_NO_RETRY_PATHS.has(normalizedPath)
  ) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return apiRequest<T>(normalizedPath, options, false);
    }
  }

  if (!response.ok) {
    let errorBody: unknown = null;
    try {
      errorBody = await response.json();
    } catch {
      /* ignore non-JSON body */
    }
    throw parseApiError(response.status, errorBody);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function apiDownloadBlob(
  path: string,
  allowRetry = true
): Promise<Blob> {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
    method: "GET",
    credentials: "include",
  });

  if (response.status === 401 && allowRetry) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return apiDownloadBlob(normalizedPath, false);
    }
  }

  if (!response.ok) {
    let errorBody: unknown = null;
    try {
      errorBody = await response.json();
    } catch {
      /* ignore non-JSON body */
    }
    throw parseApiError(response.status, errorBody);
  }

  return await response.blob();
}
