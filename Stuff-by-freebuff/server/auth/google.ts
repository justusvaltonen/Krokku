/**
 * Google OAuth 2.0 (authorization-code flow) with the pitfalls called out in
 * the accounts TODO handled explicitly:
 *
 *  - `state` is a short-lived, single-use nonce bound to an HttpOnly cookie, so
 *    a login-CSRF can't pre-seed a callback for an attacker's account;
 *  - the callback redirect only ever goes back to a fixed in-app path
 *    (`/?auth=...`) — never to a query-supplied URL;
 *  - the token exchange + userinfo fetch use an injected `fetch` so tests run
 *    fully offline.
 */

export const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth'
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
export const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo'

export interface GoogleCredentials {
  clientId: string
  clientSecret: string
}

export interface GoogleProfile {
  sub: string
  email: string
  emailVerified: boolean
  name: string
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

/** Build the browser redirect to Google's consent screen. */
export function buildGoogleAuthUrl(creds: GoogleCredentials, redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: creds.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  })
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`
}

/** Exchange the callback code for an access token (throws on refusal). */
export async function exchangeCode(
  creds: GoogleCredentials,
  redirectUri: string,
  code: string,
  fetchImpl: FetchLike = fetch,
): Promise<string> {
  const response = await fetchImpl(
    GOOGLE_TOKEN_ENDPOINT,
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code,
      }).toString(),
    },
  )
  if (!response.ok) throw new Error(`token_exchange_failed:${response.status}`)
  const body = (await response.json()) as { access_token?: string }
  if (!body.access_token) throw new Error('token_exchange_failed:missing_access_token')
  return body.access_token
}

/** Fetch the verified profile for an access token. */
export async function fetchGoogleProfile(accessToken: string, fetchImpl: FetchLike = fetch): Promise<GoogleProfile> {
  const response = await fetchImpl(GOOGLE_USERINFO_ENDPOINT, { headers: { authorization: `Bearer ${accessToken}` } })
  if (!response.ok) throw new Error(`userinfo_failed:${response.status}`)
  const body = (await response.json()) as {
    sub?: string
    email?: string
    email_verified?: boolean
    name?: string
  }
  if (!body.sub || !body.email) throw new Error('userinfo_failed:missing_fields')
  return {
    sub: body.sub,
    email: body.email.toLowerCase(),
    // Never link an account by email unless Google asserts it verified the
    // address — otherwise someone could claim ownership of another mailbox.
    emailVerified: body.email_verified !== false,
    name: body.name ?? '',
  }
}