/** Cognito OAuth2 PKCE auth with Google federation. */

import { COGNITO_DOMAIN, FRONTEND_CLIENT_ID } from "./config";

const CLIENT_ID = FRONTEND_CLIENT_ID;
const REDIRECT_URI = `${window.location.origin}/callback`;
const SCOPES = "openid email profile aws-gcp-agents-gateway/read aws-gcp-agents-gateway/write";

export interface AuthUser {
  email: string;
  name: string;
  accessToken: string;
  idToken: string;
  refreshToken?: string;
  expiresAt: number;
}

// ── PKCE helpers ──

function generateCodeVerifier(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return base64UrlEncode(array);
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return base64UrlEncode(new Uint8Array(hash));
}

function base64UrlEncode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// ── Auth flow ──

/** Redirect to Cognito hosted UI with Google IdP + PKCE. */
export async function login(): Promise<void> {
  const verifier = generateCodeVerifier();
  const challenge = await generateCodeChallenge(verifier);
  sessionStorage.setItem("pkce_verifier", verifier);

  const params = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    code_challenge: challenge,
    code_challenge_method: "S256",
    identity_provider: "Google",
  });

  window.location.href = `${COGNITO_DOMAIN}/oauth2/authorize?${params}`;
}

/** Exchange authorization code for tokens (called on /callback). */
export async function handleCallback(): Promise<AuthUser | null> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  if (!code) return null;

  const verifier = sessionStorage.getItem("pkce_verifier");
  if (!verifier) throw new Error("Missing PKCE verifier");
  sessionStorage.removeItem("pkce_verifier");

  const res = await fetch(`${COGNITO_DOMAIN}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      code,
      code_verifier: verifier,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token exchange failed: ${res.status} ${text}`);
  }

  const data = await res.json();
  const user = parseTokens(data);

  // Store in sessionStorage for page refreshes
  sessionStorage.setItem("auth_user", JSON.stringify(user));

  // Clean up URL
  window.history.replaceState({}, "", "/");
  return user;
}

/** Parse JWT tokens and extract user info. */
function parseTokens(data: { access_token: string; id_token: string; refresh_token?: string; expires_in?: number }): AuthUser {
  // Decode ID token payload for user info
  const payload = data.id_token.split(".")[1];
  const padded = payload + "=".repeat((4 - payload.length % 4) % 4);
  const claims = JSON.parse(atob(padded));

  return {
    email: claims.email ?? "unknown",
    name: claims.name ?? claims.email ?? "User",
    accessToken: data.access_token,
    idToken: data.id_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
}

/** Get stored user (from sessionStorage). */
export function getStoredUser(): AuthUser | null {
  const stored = sessionStorage.getItem("auth_user");
  if (!stored) return null;
  const user: AuthUser = JSON.parse(stored);
  if (Date.now() > user.expiresAt - 60_000) {
    sessionStorage.removeItem("auth_user");
    return null;
  }
  return user;
}

/** Logout — clear session and redirect to Cognito logout. */
export function logout(): void {
  sessionStorage.removeItem("auth_user");
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    logout_uri: window.location.origin,
  });
  window.location.href = `${COGNITO_DOMAIN}/logout?${params}`;
}
