import React, { useState } from 'react';
import { GoogleSignInButton } from './GoogleSignInButton';
import { AuthAccessHelpBox } from './AuthAccessHelpBox';

interface LandingViewProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  authError: string | null;
  isAuthBlocked: boolean;
  isScopeError: boolean;
  onRetryWithConsent: () => void;
  onClearAuthError: () => void;
}

export const LandingView: React.FC<LandingViewProps> = ({
  onSignIn,
  isSigningIn,
  authError,
  isAuthBlocked,
  isScopeError,
  onRetryWithConsent,
  onClearAuthError,
}) => {
  const [showMultiAccountGuide, setShowMultiAccountGuide] = useState(false);
  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-[1320px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="flex items-center gap-3 whitespace-nowrap shrink-0 group"
          >
            <img
              src="/assets/aistudio/lrt_sumsel_5f396d11.png"
              alt="Logo LRT Sumsel"
              className="h-7 w-auto object-contain shrink-0"
            />
            <span className="h-5 w-px bg-slate-200 shrink-0" aria-hidden="true" />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 group-hover:text-blue-700 transition-colors">
              DriveSnap
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600">
            <a
              href="#how-it-works"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Cara Kerja
            </a>
            <a
              href="#capabilities"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Keunggulan
            </a>
            <a
              href="#privacy"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Keamanan File
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {isSigningIn ? 'Menghubungkan...' : 'Hubungkan Drive'}
            </button>
          </div>
        </div>
      </header>

      {/* Split-Screen Editorial Hero */}
      <main id="top" className="flex-1">
        <section className="max-w-[1320px] mx-auto px-6 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Left Column: Typography + Primary Sign-In */}
            <div className="lg:col-span-5 flex flex-col justify-between py-2">
              <div>
                <p className="text-xs font-medium text-blue-600 tracking-wide mb-4">
                  Arsip &amp; Pencarian Foto Dokumentasi LRT Sumsel
                </p>
                <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.08] [text-wrap:balance]">
                  Temukan foto di Google Drive dalam hitungan detik, tanpa memindahkan file.
                </h1>
                <p className="mt-6 text-base text-slate-600 leading-relaxed max-w-lg">
                  DriveSnap mencatat daftar foto kegiatan operasional, stasiun, hingga liputan
                  humas LRT Sumsel dari folder Google Drive yang bertingkat—membaca tanggal
                  pemotretan, kamera, dan label acara secara otomatis agar mudah ditemukan kembali.
                </p>

                <div className="mt-8 space-y-3">
                  <GoogleSignInButton
                    onClick={onSignIn}
                    disabled={isSigningIn}
                    label={
                      isSigningIn ? 'Menghubungkan ke Google Drive...' : 'Masuk dengan Google'
                    }
                  />
                  {authError && (
                    <AuthAccessHelpBox
                      message={authError}
                      isBlockedError={isAuthBlocked}
                      isScopeError={isScopeError}
                      disabled={isSigningIn}
                      onRetryWithConsent={onRetryWithConsent}
                      onDismiss={onClearAuthError}
                    />
                  )}
                  {!authError && showMultiAccountGuide && (
                    <AuthAccessHelpBox
                      message="Agar akun Google lain (misalnya humas2bpkarss@gmail.com) bisa langsung masuk tanpa Error 403, daftarkan emailnya sebagai Test User di Google Cloud Console."
                      isBlockedError={true}
                      onDismiss={() => setShowMultiAccountGuide(false)}
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span>
                      Izin baca saja · File foto asli Anda tetap 100% tersimpan aman di Google Drive
                    </span>
                    {!authError && (
                      <button
                        type="button"
                        onClick={() => setShowMultiAccountGuide((prev) => !prev)}
                        className="text-blue-600 hover:underline font-medium"
                      >
                        {showMultiAccountGuide
                          ? 'Tutup panduan akun lain'
                          : 'Ingin masuk dengan akun lain?'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Clean unboxed workflow sequence */}
              <div className="mt-12 pt-8 border-t border-slate-200 grid grid-cols-3 gap-4 text-xs">
                <div>
                  <span className="font-mono tabular-nums text-slate-400">01</span>
                  <p className="font-semibold text-slate-900 mt-1">Pilih Folder</p>
                  <p className="text-slate-500 mt-0.5">Tentukan folder arsip acara</p>
                </div>
                <div>
                  <span className="font-mono tabular-nums text-slate-400">02</span>
                  <p className="font-semibold text-slate-900 mt-1">Catat Otomatis</p>
                  <p className="text-slate-500 mt-0.5">Tanggal, kamera &amp; label</p>
                </div>
                <div>
                  <span className="font-mono tabular-nums text-slate-400">03</span>
                  <p className="font-semibold text-slate-900 mt-1">Cari &amp; Unduh</p>
                  <p className="text-slate-500 mt-0.5">Saring foto dalam sekejap</p>
                </div>
              </div>
            </div>

            {/* Right Column: Curated LRT Sumsel Photo Showcase (5 user photos) */}
            <div className="lg:col-span-7 flex flex-col gap-3.5">
              {/* Row 1: Portrait Ampera LRT hero + 2 stacked landscape frames */}
              <div className="grid grid-cols-12 gap-3.5 items-stretch">
                <div className="col-span-12 sm:col-span-5 relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-[3/4] sm:aspect-auto">
                  <img
                    src="/assets/aistudio/Humas-BPKARSS4834X_9a134cbd.jpg"
                    alt="Kereta LRT Sumsel melintasi jalur Jembatan Ampera Palembang"
                    className="w-full h-full object-cover object-center sm:absolute sm:inset-0"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-4">
                    <p className="text-xs font-medium text-white truncate">
                      Humas-BPKARSS4834X.jpg
                    </p>
                    <p className="text-[11px] text-zinc-200 mt-0.5 font-mono tabular-nums truncate">
                      LRT Sumsel · Jembatan Ampera
                    </p>
                  </div>
                </div>

                <div className="col-span-12 sm:col-span-7 flex flex-col gap-3.5">
                  <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-[16/10]">
                    <img
                      src="/assets/aistudio/DSC09656_c766e9fd.JPG"
                      alt="Tim inspeksi lapangan dan teknisi LRT Sumsel di area depo"
                      className="w-full h-full object-cover object-top"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent p-4">
                      <p className="text-xs font-medium text-white truncate">
                        DSC09656.JPG
                      </p>
                      <p className="text-[11px] text-zinc-200 mt-0.5 font-mono tabular-nums truncate">
                        Inspeksi Jalur &amp; Depo · Tim Lapangan
                      </p>
                    </div>
                  </div>

                  <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-[16/10]">
                    <img
                      src="/assets/aistudio/Edutrip_forkesi-4682_16bd56f7.jpg"
                      alt="Kegiatan Edutrip Forkesi bersama penumpang di Peron 1 stasiun LRT Sumsel"
                      className="w-full h-full object-cover object-top"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent p-4">
                      <p className="text-xs font-medium text-white truncate">
                        Edutrip_forkesi-4682.jpg
                      </p>
                      <p className="text-[11px] text-zinc-200 mt-0.5 font-mono tabular-nums truncate">
                        Peron 1 Stasiun LRT · Layanan Inklusif
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Row 2: Feeder LRT visit + elevated TS3 train */}
              <div className="grid grid-cols-12 gap-3.5 items-stretch">
                <div className="col-span-12 sm:col-span-7 relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-[4/3]">
                  <img
                    src="/assets/aistudio/DSC03475_e9e4426b.JPG"
                    alt="Kunjungan lapangan BPKARSS dan Kemenhub bersama armada Feeder LRT Sumsel"
                    className="w-full h-full object-cover object-top"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent p-4">
                    <p className="text-xs font-medium text-white truncate">
                      DSC03475.JPG
                    </p>
                    <p className="text-[11px] text-zinc-200 mt-0.5 font-mono tabular-nums truncate">
                      Feeder LRT Sumsel · Kunjungan BPKARSS
                    </p>
                  </div>
                </div>

                <div className="col-span-12 sm:col-span-5 relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-[4/5] sm:aspect-auto">
                  <img
                    src="/assets/aistudio/hunting-3496_06ec441f.jpg"
                    alt="Rangkaian kereta LRT Sumsel TS3 melaju di jalur layang"
                    className="w-full h-full object-cover object-[50%_45%] sm:absolute sm:inset-0"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent p-4">
                    <p className="text-xs font-medium text-white truncate">
                      hunting-3496.jpg
                    </p>
                    <p className="text-[11px] text-zinc-200 mt-0.5 font-mono tabular-nums truncate">
                      Kereta TS3 · Jalur Layang LRT
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Full-Width 3-Column Capability Strip */}
        <section id="how-it-works" className="border-t border-slate-200 bg-[#F8F9FA]">
          <div
            id="capabilities"
            className="max-w-[1320px] mx-auto px-6 py-14 grid grid-cols-1 md:grid-cols-3 gap-10"
          >
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Folder Bertingkat Jadi Satu Galeri
              </h2>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                Pilih satu folder utama di Google Drive. Seluruh sub-folder kegiatan, folder RAW,
                dan folder tanggal di dalamnya langsung terkumpul dalam satu tampilan galeri yang
                rapi.
              </p>
            </div>

            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Saring Foto dari Berbagai Kriteria
              </h2>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                Gabungkan pencarian kata dengan rentang tanggal pemotretan, bentuk foto (mendatar
                atau tegak), jenis kamera, label nama folder, serta label tambahan dari tim.
              </p>
            </div>

            <div id="privacy">
              <h2 className="text-base font-semibold text-slate-900">
                Tanpa Memindahkan &amp; Menyalin File
              </h2>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                DriveSnap hanya meminta izin membaca daftar foto dan mencatat informasinya di
                peramban Anda. File foto asli Anda tetap aman berada di Google Drive.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
