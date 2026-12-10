import { NextResponse, type NextRequest } from "next/server";

import { getEnv } from "@/lib/env";
import { canonicalRolePath } from "@/lib/auth/canonical-route";
import { PREVIEW_COOKIE, isPreviewWriteAllowed } from "@/lib/auth/preview-edge";
import { getRolesForPath, hasAnyRole } from "@/lib/auth/rbac";
import { directCrmWorkspaceEnabled, workingUiAddress } from "@/features/legacy-crm/working-ui-address";

type EdgeSessionPayload = {
  roles: string[];
  exp: number;
};

function base64UrlToBase64(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4;

  if (padding === 0) {
    return normalized;
  }

  return normalized.padEnd(normalized.length + (4 - padding), "=");
}

function arrayBufferToBase64Url(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function encodeText(value: string) {
  return new TextEncoder().encode(value);
}

function decodePayloadSegment(segment: string) {
  return JSON.parse(atob(base64UrlToBase64(segment))) as EdgeSessionPayload;
}

async function verifyEdgeSession(token: string) {
  const [header, payload, signature] = token.split(".");

  if (!header || !payload || !signature) {
    return null;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    encodeText(getEnv().authSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const expected = await crypto.subtle.sign("HMAC", key, encodeText(`${header}.${payload}`));
  const expectedSignature = arrayBufferToBase64Url(expected);

  if (expectedSignature !== signature) {
    return null;
  }

  const decoded = decodePayloadSegment(payload);

  if (decoded.exp <= Math.floor(Date.now() / 1000)) {
    return null;
  }

  return decoded;
}

export function isPublicPath(pathname: string) {
  return (
    pathname === "/" ||
    pathname === "/api/health" ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname.startsWith("/api/v1/auth/demo-login") ||
    pathname.startsWith("/api/v1/auth/login") ||
    pathname.startsWith("/api/v1/auth/logout") ||
    pathname.startsWith("/api/v1/auth/forgot-password") ||
    pathname.startsWith("/api/v1/auth/reset-password") ||
    pathname === "/api/v1/integrations/website/leads" ||
    pathname === "/api/v1/agent" ||
    // MCP connector: the per-key URL is checked against the database in the route.
    pathname.startsWith("/api/mcp/") ||
    pathname === "/api/v1/e2e/sentinel"
  );
}

function deny(request: NextRequest, status: number, code: string, message: string) {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json(
      {
        data: null,
        meta: {},
        errors: [{ code, message }],
      },
      { status },
    );
  }

  // Keep the public host when Next.js runs behind the release proxy.
  return NextResponse.redirect(new URL("/login", getEnv().appUrl));
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const canonicalPathname = canonicalRolePath(pathname);
  if (canonicalPathname !== pathname) {
    const canonicalUrl = request.nextUrl.clone();
    canonicalUrl.pathname = canonicalPathname;
    return NextResponse.redirect(canonicalUrl, 308);
  }

  // "View as employee" is read-only everywhere, including public routes such
  // as password recovery, so this runs before the public-path shortcut.
  const previewCookie = request.cookies.get(PREVIEW_COOKIE)?.value;
  if (previewCookie && pathname.startsWith("/api/v1") && !isPreviewWriteAllowed(request.method, pathname)) {
    const token = request.cookies.get(getEnv().sessionCookieName)?.value;
    const previewSession = token ? await verifyEdgeSession(token) : null;
    if (previewSession?.roles.includes("OWNER")) {
      return deny(request, 403, "preview_read_only", "Просмотр глазами сотрудника — только чтение.");
    }
  }

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const isApiV1 = pathname.startsWith("/api/v1");
  const requiredRoles = getRolesForPath(pathname);
  const sessionToken = request.cookies.get(getEnv().sessionCookieName)?.value;

  // The assistant bot's key (Bearer rpk_…) is checked against the database by the
  // server auth helpers; the edge layer cannot reach the database.
  const bearer = request.headers.get("authorization")?.trim() ?? "";
  if (!sessionToken && isApiV1 && /^bearer rpk_/i.test(bearer)) {
    return NextResponse.next();
  }

  if (!sessionToken && (isApiV1 || requiredRoles)) {
    return deny(request, 401, "unauthorized", "Authentication is required.");
  }

  // Keep the edge layer lightweight and rely on the server-side auth helpers
  // for signature validation and RBAC. This avoids role-entry redirects caused
  // by middleware/runtime mismatches while preserving route protection.
  if (!sessionToken) {
    return NextResponse.next();
  }

  // Known office screen URLs go straight to the working renderer, never to a
  // second document inside the CRM. API and field-role gates remain unchanged.
  if (directCrmWorkspaceEnabled() && ["GET", "HEAD"].includes(request.method) &&
      !previewCookie && pathname.startsWith("/crm/projects/")) {
    const session = await verifyEdgeSession(sessionToken);
    const owner = session?.roles.includes("OWNER") === true;
    if (owner || session?.roles.includes("MANAGER")) {
      const address = workingUiAddress(pathname);
      if (address) {
        // Middleware requires an absolute Location; use the configured CRM origin.
        const response = NextResponse.redirect(new URL(address, getEnv().appUrl), 307);
        response.headers.set("Cache-Control", "private, no-store");
        return response;
      }
    }
  }

  if (isApiV1) {
    const session = await verifyEdgeSession(sessionToken);

    if (!session) {
      return deny(request, 401, "invalid_session", "Session is invalid or expired.");
    }

    if (requiredRoles && !hasAnyRole(session.roles, requiredRoles)) {
      return deny(request, 403, "forbidden", "Insufficient role permissions.");
    }

    // "View as employee" is read-only. The server helpers enforce this too;
    // stopping it here keeps a preview from reaching any write handler.
    if (
      request.cookies.get(PREVIEW_COOKIE)?.value &&
      session.roles.includes("OWNER") &&
      !isPreviewWriteAllowed(request.method, pathname)
    ) {
      return deny(request, 403, "preview_read_only", "Просмотр глазами сотрудника — только чтение.");
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
