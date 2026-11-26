import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { DriveScopeError } from './driveApi';

export const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/userinfo.profile',
];

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// Guard against Firebase Auth v13 PopupOperation.onAuthEvent race condition when
// a popup cancellation timer clears pendingPromise right as an auth event settles.
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : '';
    if (msg.includes('Pending promise was never set')) {
      event.preventDefault();
    }
  });
}

function createGoogleProvider(forceConsent = false): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: forceConsent ? 'select_account consent' : 'select_account',
    include_granted_scopes: 'true',
  });
  return provider;
}

async function verifyHasDriveScope(accessToken: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (!res.ok) return true;
    const data = (await res.json()) as { scope?: string };
    const granted = (data.scope || '').split(/\s+/).filter(Boolean);
    return (
      granted.includes('https://www.googleapis.com/auth/drive.readonly') ||
      granted.includes('https://www.googleapis.com/auth/drive')
    );
  } catch {
    return true;
  }
}

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let inFlightSignIn: Promise<{ user: User; accessToken: string } | null> | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.(user);
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.(null);
    }
  });
};

export const googleSignIn = async (options?: {
  forceConsent?: boolean;
}): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  if (inFlightSignIn) {
    return inFlightSignIn;
  }

  inFlightSignIn = (async () => {
    try {
      isSigningIn = true;
      const provider = createGoogleProvider(Boolean(options?.forceConsent));
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('Gagal mendapatkan izin akses Google Drive.');
      }

      const hasDriveScope = await verifyHasDriveScope(credential.accessToken);
      if (!hasDriveScope) {
        cachedAccessToken = null;
        throw new DriveScopeError(
          'Anda sudah masuk, tetapi kotak izin Google Drive belum dicentang pada layar izin Google.'
        );
      }

      cachedAccessToken = credential.accessToken;
      return { user: result.user, accessToken: cachedAccessToken };
    } catch (err: unknown) {
      if (
        err instanceof Error &&
        (err.message.includes('Pending promise was never set') ||
          err.message.includes('INTERNAL ASSERTION FAILED'))
      ) {
        throw new Error(
          'Jendela login Google tertutup sebelum selesai. Silakan klik tombol masuk sekali lagi.'
        );
      }
      throw err;
    } finally {
      isSigningIn = false;
      inFlightSignIn = null;
    }
  })();

  return inFlightSignIn;
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const getCurrentUser = (): User | null => {
  return auth.currentUser;
};

export const logout = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
};
