// Signing in with an OpenID Connect identity provider (Entra ID, Okta,
// Keycloak, Google, ADFS, Auth0, Authentik...): the authorization code flow
// with PKCE (RFC 7636), a state bound to the browser and a nonce bound to the
// ID token, which is checked here: its signature with the provider's keys
// (asymmetric algorithms only), its issuer, audience, time and nonce.

import { constants, createHash, createPublicKey, randomBytes, verify, type JsonWebKey, type KeyObject } from 'node:crypto';

import type { ExternalProfile, OidcConfig } from './providers.ts';

interface Metadata {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
  end_session_endpoint?: string;
  token_endpoint_auth_methods_supported?: string[];
}

// What a sign-in started with, kept by the server until the provider sends
// the browser back
export interface PendingSignIn {
  provider: string;
  state: string;
  nonce: string;
  verifier: string;
  created: number;
}

// The provider refused, or its answer is not to be trusted
export class OidcError extends Error {}

type Fetch = typeof fetch;

// JWS algorithm: the hash, and how the signature is made
const ALGORITHMS: Record<string, { hash: string | null; pss?: boolean; ec?: boolean }> = {
  RS256: { hash: 'sha256' },
  RS384: { hash: 'sha384' },
  RS512: { hash: 'sha512' },
  PS256: { hash: 'sha256', pss: true },
  PS384: { hash: 'sha384', pss: true },
  PS512: { hash: 'sha512', pss: true },
  ES256: { hash: 'sha256', ec: true },
  ES384: { hash: 'sha384', ec: true },
  ES512: { hash: 'sha512', ec: true },
  EdDSA: { hash: null },
};

// Clocks a little apart
const SKEW_S = 120;
const METADATA_MS = 24 * 3600_000;
// The keys fetched again for an unknown key id at most this often
const KEYS_RETRY_MS = 60_000;
// The keys fetched again this often anyway: a key the provider dropped is
// trusted no longer than this
const KEYS_MS = 3600_000;
// A discovery that failed is not asked again for this long
const DISCOVERY_RETRY_MS = 30_000;
// What a provider may answer
const MAX_RESPONSE_BYTES = 1024 * 1024;
// The curve of each EC and EdDSA algorithm (RFC 7518 3.4, RFC 8037)
const CURVES: Record<string, string[]> = {
  ES256: ['P-256'],
  ES384: ['P-384'],
  ES512: ['P-521'],
  EdDSA: ['Ed25519', 'Ed448'],
};

// https, or http on the machine itself
function secureUrl(value: unknown): value is string {
  return typeof value === 'string' && /^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(value);
}

function base64url(bytes: Buffer): string {
  return bytes.toString('base64url');
}

function decodeJson(part: string, what: string): Record<string, unknown> {
  try {
    const value = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    // Below
  }
  throw new OidcError(`The ID token's ${what} is not JSON`);
}

export class OidcProvider {
  readonly config: OidcConfig;
  private readonly fetch: Fetch;
  private metadata: { value: Metadata; at: number } | null = null;
  private keys: { value: JsonWebKey[]; at: number } | null = null;
  private discoveryFailed: { error: unknown; at: number } | null = null;

  constructor(config: OidcConfig, fetchImpl: Fetch = fetch) {
    this.config = config;
    this.fetch = fetchImpl;
  }

  // Where to send the browser, and what to keep until it comes back
  async start(): Promise<{ url: string; pending: PendingSignIn }> {
    const metadata = await this.discover();
    const pending: PendingSignIn = {
      provider: this.config.id,
      state: base64url(randomBytes(32)),
      nonce: base64url(randomBytes(32)),
      verifier: base64url(randomBytes(32)),
      created: Date.now(),
    };
    const url = new URL(metadata.authorization_endpoint);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('redirect_uri', this.config.redirectUri);
    url.searchParams.set('scope', this.config.scopes.join(' '));
    url.searchParams.set('state', pending.state);
    url.searchParams.set('nonce', pending.nonce);
    url.searchParams.set('code_challenge', base64url(createHash('sha256').update(pending.verifier).digest()));
    url.searchParams.set('code_challenge_method', 'S256');
    return { url: url.toString(), pending };
  }

  // Back from the provider with ?code=...: who signed in
  async finish(query: URLSearchParams, pending: PendingSignIn): Promise<ExternalProfile> {
    const error = query.get('error');
    if (error) {
      const description = query.get('error_description');
      throw new OidcError(`${this.config.label} refused: ${description ? description.slice(0, 200) : error.slice(0, 100)}`);
    }
    const code = query.get('code');
    if (!code) {
      throw new OidcError('No authorization code');
    }
    // RFC 9207: the provider names itself, against mix-ups between providers
    const iss = query.get('iss');
    const metadata = await this.discover();
    if (iss !== null && iss !== metadata.issuer) {
      throw new OidcError('The answer comes from another issuer');
    }
    const tokens = await this.exchange(metadata, code, pending.verifier);
    const claims = await this.verifyIdToken(tokens.id_token, pending.nonce);
    let all: Record<string, unknown> = claims;
    const { usernameClaim, displayNameClaim, groupsClaim } = this.config;
    if ((all[usernameClaim] === undefined || all[groupsClaim] === undefined) && metadata.userinfo_endpoint && tokens.access_token) {
      const info = await this.userinfo(metadata.userinfo_endpoint, tokens.access_token);
      // OIDC Core 5.3.2: about the same user, or not at all
      if (info.sub === claims.sub) {
        all = { ...info, ...claims };
      }
    }
    const username = all[usernameClaim];
    if (typeof username !== 'string' || !username) {
      throw new OidcError(`The provider gave no "${usernameClaim}" claim (usernameClaim)`);
    }
    // An address anyone could have typed in at the provider is not who they are
    if (usernameClaim === 'email' && all.email_verified !== true && all.email_verified !== 'true') {
      throw new OidcError(`${this.config.label} has not verified this email address`);
    }
    const displayName = all[displayNameClaim];
    const groups = all[groupsClaim];
    return {
      username,
      displayName: typeof displayName === 'string' && displayName ? displayName : username,
      groups: Array.isArray(groups) ? groups.filter((g): g is string => typeof g === 'string') : typeof groups === 'string' ? [groups] : [],
      subject: String(claims.sub),
      idToken: tokens.id_token,
    };
  }

  // Where to send the browser to sign out at the provider too (OIDC
  // RP-Initiated Logout 1.0), coming back to postLogoutRedirectUri; null if
  // it cannot, or is not to
  async logoutUrl(idToken: string | undefined): Promise<string | null> {
    if (!this.config.signOutAtProvider) {
      return null;
    }
    const endpoint = (await this.discover().catch(() => null))?.end_session_endpoint;
    if (!endpoint) {
      return null;
    }
    const url = new URL(endpoint);
    if (idToken) {
      url.searchParams.set('id_token_hint', idToken);
    }
    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('post_logout_redirect_uri', this.config.postLogoutRedirectUri);
    return url.toString();
  }

  private async getJson(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
    const response = await this.fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(this.config.timeoutMs),
      headers: { Accept: 'application/json', ...init?.headers },
    });
    const text = await readLimited(response, url);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new OidcError(`${new URL(url).host} answered ${response.status}, not JSON`);
    }
    if (!response.ok) {
      const error = (body as { error?: unknown; error_description?: unknown }) ?? {};
      throw new OidcError(
        `${new URL(url).host} answered ${response.status}: ${String(error.error_description ?? error.error ?? '').slice(0, 200)}`,
      );
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new OidcError(`${new URL(url).host} answered something else than a JSON object`);
    }
    return body as Record<string, unknown>;
  }

  private async discover(): Promise<Metadata> {
    if (this.metadata && Date.now() - this.metadata.at < METADATA_MS) {
      return this.metadata.value;
    }
    // Down a moment ago: not asked again for every sign-in started
    if (this.discoveryFailed && Date.now() - this.discoveryFailed.at < DISCOVERY_RETRY_MS) {
      throw this.discoveryFailed.error;
    }
    try {
      const value = await this.fetchMetadata();
      this.discoveryFailed = null;
      this.metadata = { value, at: Date.now() };
      return value;
    } catch (e) {
      this.discoveryFailed = { error: e, at: Date.now() };
      throw e;
    }
  }

  private async fetchMetadata(): Promise<Metadata> {
    const value = (await this.getJson(`${this.config.issuer}/.well-known/openid-configuration`)) as unknown as Metadata;
    // OIDC Discovery 4.3: the same issuer, exactly
    if (value.issuer?.replace(/\/+$/, '') !== this.config.issuer) {
      throw new OidcError(`The discovery document is of the issuer ${JSON.stringify(value.issuer)}, not ${this.config.issuer}`);
    }
    for (const key of ['authorization_endpoint', 'token_endpoint', 'jwks_uri'] as const) {
      if (!secureUrl(value[key])) {
        throw new OidcError(`The discovery document has no https ${key}`);
      }
    }
    // The access token goes there: https only, else not asked
    if (value.userinfo_endpoint !== undefined && !secureUrl(value.userinfo_endpoint)) {
      delete value.userinfo_endpoint;
    }
    if (value.end_session_endpoint !== undefined && !secureUrl(value.end_session_endpoint)) {
      delete value.end_session_endpoint;
    }
    if (!Array.isArray(value.token_endpoint_auth_methods_supported)) {
      delete value.token_endpoint_auth_methods_supported;
    }
    return value;
  }

  private async exchange(metadata: Metadata, code: string, verifier: string): Promise<{ id_token: string; access_token?: string }> {
    const { clientId, clientSecret, redirectUri } = this.config;
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    });
    const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
    const methods = metadata.token_endpoint_auth_methods_supported ?? ['client_secret_basic'];
    if (clientSecret && methods.includes('client_secret_basic')) {
      // RFC 6749 2.3.1: each form-encoded, then Basic
      const pair = `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`;
      headers.Authorization = `Basic ${Buffer.from(pair).toString('base64')}`;
    } else {
      body.set('client_id', clientId);
      if (clientSecret) {
        body.set('client_secret', clientSecret);
      }
    }
    const tokens = await this.getJson(metadata.token_endpoint, { method: 'POST', headers, body });
    if (typeof tokens.id_token !== 'string') {
      throw new OidcError('The provider gave no ID token: is "openid" in the scopes?');
    }
    return {
      id_token: tokens.id_token,
      access_token: typeof tokens.access_token === 'string' ? tokens.access_token : undefined,
    };
  }

  private async userinfo(url: string, accessToken: string): Promise<Record<string, unknown>> {
    try {
      return await this.getJson(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    } catch {
      // The ID token's claims are enough, or say what is missing
      return {};
    }
  }

  // The ID token's claims, if it is to be trusted (OIDC Core 3.1.3.7)
  async verifyIdToken(token: string, nonce: string): Promise<Record<string, unknown>> {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new OidcError('The ID token is not a signed JWT');
    }
    const [headerPart, payloadPart, signaturePart] = parts;
    const header = decodeJson(headerPart, 'header');
    const alg = String(header.alg);
    // Never "none", nor HS256 with a public key as its secret
    const algorithm = Object.hasOwn(ALGORITHMS, alg) ? ALGORITHMS[alg] : undefined;
    if (!algorithm) {
      throw new OidcError(`The ID token is signed with ${alg}, not an algorithm accepted here`);
    }
    const key = await this.key(typeof header.kid === 'string' ? header.kid : undefined, alg);
    const data = Buffer.from(`${headerPart}.${payloadPart}`);
    const signature = Buffer.from(signaturePart, 'base64url');
    const valid = verify(
      algorithm.hash,
      data,
      {
        key,
        ...(algorithm.pss ? { padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_DIGEST } : {}),
        ...(algorithm.ec ? { dsaEncoding: 'ieee-p1363' as const } : {}),
      },
      signature,
    );
    if (!valid) {
      throw new OidcError('The ID token’s signature is wrong');
    }
    const claims = decodeJson(payloadPart, 'payload');
    const now = Date.now() / 1000;
    if (claims.iss !== (await this.discover()).issuer) {
      throw new OidcError('The ID token is of another issuer');
    }
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audience.includes(this.config.clientId)) {
      throw new OidcError('The ID token is for another client');
    }
    if (audience.length > 1 && claims.azp !== undefined && claims.azp !== this.config.clientId) {
      throw new OidcError('The ID token was given to another client');
    }
    if (typeof claims.exp !== 'number' || claims.exp + SKEW_S < now) {
      throw new OidcError('The ID token has expired');
    }
    if (typeof claims.iat === 'number' && claims.iat - SKEW_S > now) {
      throw new OidcError('The ID token is from the future: is the robot’s clock right?');
    }
    if (typeof claims.nbf === 'number' && claims.nbf - SKEW_S > now) {
      throw new OidcError('The ID token is not valid yet: is the robot’s clock right?');
    }
    if (claims.nonce !== nonce) {
      throw new OidcError('The ID token is of another sign-in');
    }
    if (typeof claims.sub !== 'string' || !claims.sub) {
      throw new OidcError('The ID token has no subject');
    }
    return claims;
  }

  // The provider's key for kid, fetched again once if unknown (keys rotate)
  private async key(kid: string | undefined, alg: string): Promise<KeyObject> {
    const metadata = await this.discover();
    for (let attempt = 0; attempt < 2; attempt++) {
      const age = this.keys ? Date.now() - this.keys.at : Infinity;
      const stale = age > KEYS_MS || (attempt === 1 && age > KEYS_RETRY_MS);
      if (stale) {
        const set = await this.getJson(metadata.jwks_uri);
        this.keys = { value: Array.isArray(set.keys) ? (set.keys as JsonWebKey[]) : [], at: Date.now() };
      } else if (attempt === 1) {
        break;
      }
      const candidates = this.keys!.value.filter(
        (jwk) =>
          (kid === undefined || jwk.kid === kid) &&
          (jwk.use === undefined || jwk.use === 'sig') &&
          (jwk.alg === undefined || jwk.alg === alg) &&
          jwk.kty === (alg.startsWith('ES') ? 'EC' : alg === 'EdDSA' ? 'OKP' : 'RSA') &&
          (!Object.hasOwn(CURVES, alg) || CURVES[alg].includes(String(jwk.crv))),
      );
      if (candidates.length === 1 || (kid !== undefined && candidates.length > 0)) {
        return createPublicKey({ key: candidates[0], format: 'jwk' });
      }
      if (candidates.length > 1) {
        throw new OidcError('The ID token names no key, and the provider has several');
      }
    }
    throw new OidcError('The ID token is signed with a key the provider does not publish');
  }
}

// The body, refused past MAX_RESPONSE_BYTES
async function readLimited(response: Response, url: string): Promise<string> {
  const declared = Number(response.headers.get('content-length'));
  if (declared > MAX_RESPONSE_BYTES) {
    throw new OidcError(`${new URL(url).host} answered too much`);
  }
  if (!response.body) {
    return '';
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      throw new OidcError(`${new URL(url).host} answered too much`);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
