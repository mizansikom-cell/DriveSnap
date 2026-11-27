import React, { useState } from 'react';
import { AlertCircle, Check, Copy, ExternalLink, ShieldCheck, X } from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';

interface AuthAccessHelpBoxProps {
  message: string;
  isBlockedError?: boolean;
  isScopeError?: boolean;
  isGuideOnly?: boolean;
  disabled?: boolean;
  onRetryWithConsent?: () => void;
  onDismiss?: () => void;
}

export const AuthAccessHelpBox: React.FC<AuthAccessHelpBoxProps> = ({
  message,
  isBlockedError = false,
  isScopeError = false,
  isGuideOnly = false,
  disabled = false,
  onRetryWithConsent,
  onDismiss,
}) => {
  const [copiedUrl, setCopiedUrl] = useState(false);

  const brandingConsoleUrl = `https://console.cloud.google.com/auth/branding?project=${encodeURIComponent(
    firebaseConfig.projectId
  )}`;
  const audienceConsoleUrl = `https://console.cloud.google.com/auth/audience?project=${encodeURIComponent(
    firebaseConfig.projectId
  )}`;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(brandingConsoleUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-4 text-left text-xs text-slate-800 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-slate-900">
              {isScopeError
                ? 'Izin baca Google Drive belum dicentang'
                : isGuideOnly
                  ? 'Cara mengaktifkan tombol Publish App agar akun lain bisa masuk'
                  : isBlockedError
                    ? 'Akun Google lain belum diizinkan (Error 403)'
                    : 'Gagal masuk dengan akun Google'}
            </p>
            <p className="text-slate-700 mt-0.5 leading-relaxed">{message}</p>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="p-1 text-slate-400 hover:text-slate-700 rounded transition-colors shrink-0"
            aria-label="Tutup panduan"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {isScopeError && (
        <div className="bg-white border border-amber-200/80 rounded-lg p-3 space-y-2.5">
          <p className="font-semibold text-slate-900">
            Cara menampilkan &amp; mencari foto Google Drive dari akun ini:
          </p>
          <ol className="list-decimal list-inside space-y-1.5 text-slate-700 leading-relaxed">
            <li>
              Klik tombol <span className="font-medium text-slate-900">Berikan Izin Google Drive</span>{' '}
              di bawah dan pilih akun Google Anda.
            </li>
            <li>
              Pada layar persetujuan Google,{' '}
              <span className="font-medium text-slate-900">
                centang semua kotak izin akses Google Drive
              </span>{' '}
              (biasanya bertuliskan &ldquo;Lihat dan download semua file Google Drive Anda&rdquo;),
              lalu klik <span className="font-medium text-slate-900">Lanjutkan / Continue</span>.
            </li>
          </ol>

          {onRetryWithConsent && (
            <div className="pt-1">
              <button
                type="button"
                disabled={disabled}
                onClick={onRetryWithConsent}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-60 transition-colors"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{disabled ? 'Menghubungkan...' : 'Berikan Izin Google Drive'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {!isScopeError && (isBlockedError || isGuideOnly) && (
        <div className="bg-white border border-amber-200/80 rounded-lg p-3 space-y-2.5">
          <p className="font-semibold text-slate-900">
            Mengapa tombol &ldquo;Publish app&rdquo; tidak bisa diklik &amp; cara membukanya (1x saja):
          </p>
          <ol className="list-decimal list-inside space-y-1.5 text-slate-700 leading-relaxed">
            <li>
              Klik <span className="font-medium text-slate-900">Buka Halaman Branding</span> di
              bawah (gunakan akun pemilik aplikasi).
            </li>
            <li>
              Isi data wajib di halaman Branding:{' '}
              <span className="font-medium text-slate-900">App name</span> (DriveSnap),{' '}
              <span className="font-medium text-slate-900">User support email</span> (email Anda),
              dan <span className="font-medium text-slate-900">Developer contact information</span>{' '}
              (email Anda), lalu klik <span className="font-medium text-slate-900">Save</span> di
              bagian bawah.
            </li>
            <li>
              Setelah tersimpan, buka menu{' '}
              <span className="font-medium text-slate-900">Audience</span>: sekarang tombol{' '}
              <span className="font-medium text-slate-900">Publish app</span> sudah aktif dan dapat
              diklik agar semua akun Google bisa login tanpa didaftarkan satu per satu.
            </li>
            <li>
              Saat akun lain login pertama kali dan muncul layar{' '}
              <span className="italic">&ldquo;Google hasn&apos;t verified this app&rdquo;</span>,
              cukup klik <span className="font-medium text-slate-900">Advanced / Lanjutan</span>{' '}
              &rarr; <span className="font-medium text-slate-900">Go to DriveSnap (unsafe)</span>,
              lalu centang kotak izin Google Drive.
            </li>
          </ol>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <a
              href={brandingConsoleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
            >
              <span>1. Buka Halaman Branding</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <a
              href={audienceConsoleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors"
            >
              <span>2. Buka Audience (Publish App)</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 text-slate-700 rounded-md hover:bg-slate-200 transition-colors"
            >
              {copiedUrl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Tautan Disalin</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin Tautan Branding</span>
                </>
              )}
            </button>
          </div>

          <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-100 leading-relaxed">
            <span className="font-medium text-slate-700">Alternatif tanpa ubah pengaturan Cloud:</span>{' '}
            Masuk dengan akun utama, bagikan folder dari Google Drive akun lain ke akun tersebut,
            lalu pilih lewat menu <span className="font-medium text-slate-700">Dibagikan ke Saya</span> /{' '}
            <span className="font-medium text-slate-700">Tautan Folder</span>.
          </p>
        </div>
      )}
    </div>
  );
};
