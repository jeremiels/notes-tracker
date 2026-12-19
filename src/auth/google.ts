/**
 * Google sign-in with Google Identity Services (token model), fully client-side.
 * Access tokens last about an hour; we re-request silently when one expires.
 * Optional: only used when Drive storage or Calendar sync is turned on, with just those scopes.
 */
const GIS_SRC = 'https://accounts.google.com/gsi/client';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
/** Create one calendar and manage only the calendars this app created. */
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';

interface TokenResponse {
  access_token: string;
  expires_in: number;
  error?: string;
}
interface TokenClient {
  callback: (r: TokenResponse) => void;
  requestAccessToken(o?: { prompt?: string }): void;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(c: { client_id: string; scope: string; callback: (r: TokenResponse) => void }): TokenClient;
          revoke(token: string, done?: () => void): void;
        };
      };
    };
  }
}

const SIGNED_IN = 'nt.signedIn';

function loadGis(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Impossible de charger Google Identity Services'));
    document.head.append(s);
  });
}

export class GoogleAuth {
  private client?: TokenClient;
  private token?: string;
  private expires = 0;
  private scopes = '';

  constructor(private clientId: string) {}

  /** Sets the scopes for the enabled features. A change needs a new consent. */
  setScopes(scopes: string[]) {
    const next = [...scopes].sort().join(' ');
    if (next === this.scopes) return;
    this.scopes = next;
    this.client = undefined;
    this.token = undefined;
  }

  get needed() {
    return this.scopes !== '';
  }

  get configured() {
    return Boolean(this.clientId);
  }

  /** True if the user signed in before on this device (we then try a silent token). */
  get remembered() {
    return localStorage.getItem(SIGNED_IN) === '1';
  }

  private async request(prompt: string): Promise<string> {
    await loadGis();
    this.client ??= window.google!.accounts.oauth2.initTokenClient({
      client_id: this.clientId,
      scope: this.scopes,
      callback: () => {},
    });
    return new Promise((resolve, reject) => {
      this.client!.callback = (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error ?? 'Connexion refusée'));
        this.token = r.access_token;
        this.expires = Date.now() + (r.expires_in - 60) * 1000;
        localStorage.setItem(SIGNED_IN, '1');
        resolve(r.access_token);
      };
      this.client!.requestAccessToken({ prompt });
    });
  }

  signIn() {
    return this.request('consent');
  }

  /** Returns a valid token, refreshing it without a prompt when possible. */
  getToken = async (): Promise<string> => {
    if (this.token && Date.now() < this.expires) return this.token;
    return this.request('');
  };

  signOut() {
    if (this.token) window.google?.accounts.oauth2.revoke(this.token);
    this.token = undefined;
    localStorage.removeItem(SIGNED_IN);
  }
}
