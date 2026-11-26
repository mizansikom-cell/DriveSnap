import React, { useState } from 'react';
import { AlertCircle, Check, Copy, ExternalLink, ShieldCheck, X } from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';

interface AuthAccessHelpBoxProps {
  message: string;
  isBlockedError?: boolean;
  isScopeError?: boolean;
  disabled?: boolean;
  onRetryWithConsent?: () => void;
  onDismiss?: () => void;
}

export const AuthAccessHelpBox: React.FC<AuthAccessHelpBoxProps> = ({
  message,
  isBlockedError = false,
  isScopeError = false,
  disabled = false,
  onRetryWithConsent,
  onDismiss,
}) => {
  const [copiedUrl, setCopiedUrl] = useState(false);

  const audienceConsoleUrl = `https://console.cloud.google.com/auth/audience?project=${encodeURIComponent(
    firebaseConfig.projectId
  )}`;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(audienceConsoleUrl);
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

      {!isScopeError && isBlockedError && (
        <div className="bg-white border border-amber-200/80 rounded-lg p-3 space-y-2.5">
          <p className="font-semibold text-slate-900">
            Cara membuka akses agar akun lain bisa login langsung:
          </p>
          <ol className="list-decimal list-inside space-y-1.5 text-slate-700 leading-relaxed">
            <li>
              Buka pengaturan Google Cloud menggunakan akun pemilik aplikasi, lalu masuk ke menu{' '}
              <span className="font-medium text-slate-900">Audience (OAuth Consent Screen)</span>.
            </li>
            <li>
              Pada bagian <span className="font-medium text-slate-900">Test users</span>, klik{' '}
              <span className="font-medium text-slate-900">+ Add users</span>, masukkan email akun
              lain (misalnya <span className="font-mono text-[11px]">humas2bpkarss@gmail.com</span>),
              lalu klik <span className="font-medium text-slate-900">Save</span>.
            </li>
            <li>
              Atau klik <span className="font-medium text-slate-900">Publish App</span> agar semua
              akun Google dapat masuk tanpa didaftarkan satu per satu.
            </li>
          </ol>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <a
              href={audienceConsoleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
            >
              <span>Buka Pengaturan Test Users</span>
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
                  <span>Salin Tautan</span>
                </>
              )}
            </button>
          </div>

          <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-100 leading-relaxed">
            <span className="font-medium text-slate-700">Cara langsung tanpa menunggu:</span>{' '}
            Masuk dengan akun utama Anda, lalu bagikan folder dari akun Google Drive lain ke akun
            tersebut (atau salin tautan foldernya) dan pilih lewat menu{' '}
            <span className="font-medium text-slate-700">Dibagikan ke Saya</span> /{' '}
            <span className="font-medium text-slate-700">Tautan Folder</span>.
          </p>
        </div>
      )}
    </div>
  );
};
