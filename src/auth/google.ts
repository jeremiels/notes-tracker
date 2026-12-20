/**
 * Google sign-in with Google Identity Services (token model), fully client-side.
 * Access tokens last about an hour: the last one is kept across reloads until then, and a new one
 * is requested with the account as login_hint, so Google doesn't show its account chooser again.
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
  error_callback?: (e: { type: string; message?: string }) => void;
  requestAccessToken(o?: { prompt?: string; login_hint?: string }): void;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(c: {
            client_id: string;
            scope: string;
            callback: (r: TokenResponse) => void;
            error_callback?: (e: { type: string; message?: string }) => void;
          }): TokenClient;
          revoke(token: string, done?: () => void): void;
        };
      };
    };
  }
}

const SIGNED_IN = 'nt.signedIn';
const RECONNECT = 'Connexion Google expirée : clique sur « Se reconnecter à Google ».';
/** The last token, kept across reloads until it expires, so opening the app doesn't go back to Google. */
const TOKEN = 'nt.googleToken';
/** The account's email, passed as login_hint so Google doesn't ask to choose an account again. */
const HINT = 'nt.googleHint';

interface Saved {
  token: string;
  expires: number;
  scopes: string;
}

function loadSaved(scopes: string): Saved | undefined {
  try {
    const s = JSON.parse(localStorage.getItem(TOKEN) ?? 'null') as Saved | null;
    return s && s.scopes === scopes && Date.now() < s.expires ? s : undefined;
  } catch {
    return undefined;
  }
}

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
    const saved = loadSaved(next);
    this.token = saved?.token;
    this.expires = saved?.expires ?? 0;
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
      error_callback: () => {},
    });
    return new Promise((resolve, reject) => {
      this.client!.callback = (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error ?? 'Connexion refusée'));
        this.token = r.access_token;
        this.expires = Date.now() + (r.expires_in - 60) * 1000;
        localStorage.setItem(SIGNED_IN, '1');
        localStorage.setItem(TOKEN, JSON.stringify({ token: this.token, expires: this.expires, scopes: this.scopes } satisfies Saved));
        if (!localStorage.getItem(HINT)) void this.rememberAccount(r.access_token);
        resolve(r.access_token);
      };
      // Popup blocked (no click to open it) or closed: fail now instead of waiting forever.
      this.client!.error_callback = (e) => reject(new Error(e.type === 'popup_closed' ? 'Connexion Google annulée' : RECONNECT));
      const hint = localStorage.getItem(HINT);
      this.client!.requestAccessToken({ prompt, ...(hint ? { login_hint: hint } : {}) });
    });
  }

  /** From a click, so the browser lets Google's window open. */
  signIn() {
    this.blocked = false;
    return this.request('');
  }

  /**
   * Returns a valid token. Without one, asks Google once without a click: if the browser blocks
   * that window, later calls fail at once (no more windows) until « Se reconnecter » is clicked.
   */
  getToken = async (): Promise<string> => {
    if (this.token && Date.now() < this.expires) return this.token;
    if (this.blocked) throw new Error(RECONNECT);
    try {
      return await this.request('');
    } catch (e) {
      this.blocked = true;
      this.onBlocked?.();
      throw e;
    }
  };

  /** True once a token couldn't be renewed without a click. */
  blocked = false;
  /** Called when that happens, so the app can offer « Se reconnecter à Google ». */
  onBlocked?: () => void;

  /** Reads the account's email (Drive scope only: Calendar alone can't tell it). */
  private async rememberAccount(token: string) {
    if (!this.scopes.includes(DRIVE_SCOPE)) return;
    try {
      const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const email = res.ok ? ((await res.json()) as { user?: { emailAddress?: string } }).user?.emailAddress : undefined;
      if (email) localStorage.setItem(HINT, email);
    } catch {
      /* no hint: Google shows the account chooser, as before */
    }
  }

  signOut() {
    if (this.token) window.google?.accounts.oauth2.revoke(this.token);
    this.token = undefined;
    this.expires = 0;
    this.blocked = false;
    for (const k of [SIGNED_IN, TOKEN, HINT]) localStorage.removeItem(k);
  }
}
