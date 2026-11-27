import React from 'react';
import { ArrowLeft } from 'lucide-react';

interface LegalPageViewProps {
  type: 'privacy' | 'terms';
  onBack: () => void;
}

export const LegalPageView: React.FC<LegalPageViewProps> = ({ type, onBack }) => {
  const isPrivacy = type === 'privacy';

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-900 flex flex-col">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-3xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/lrt_sumsel_5f396d11.png"
              alt="Logo LRT Sumsel"
              className="h-7 w-auto object-contain"
            />
            <span className="h-5 w-px bg-slate-200" aria-hidden="true" />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              DriveSnap
            </span>
          </div>

          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Beranda</span>
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto w-full px-6 py-10">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div>
            <p className="text-xs font-medium text-blue-600">DriveSnap · Dokumentasi LRT Sumsel</p>
            <h1 className="font-display text-2xl font-bold text-slate-900 mt-1">
              {isPrivacy ? 'Kebijakan Privasi (Privacy Policy)' : 'Ketentuan Layanan (Terms of Service)'}
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Terakhir diperbarui: 26 November 2026
            </p>
          </div>

          {isPrivacy ? (
            <div className="space-y-4 text-sm text-slate-700 leading-relaxed">
              <p>
                DriveSnap menghormati privasi data dan koleksi foto Anda di Google Drive. Aplikasi
                ini dirancang khusus untuk membantu pencatatan dan pencarian arsip foto tanpa
                memindahkan, mengubah, atau menghapus file asli Anda.
              </p>
              <div>
                <h2 className="font-semibold text-slate-900 mb-1">1. Data yang Diakses</h2>
                <p>
                  DriveSnap hanya meminta izin baca-saja (<code>drive.readonly</code>) dan informasi
                  profil dasar Google (<code>userinfo.profile</code>) untuk menampilkan nama, foto
                  profil, serta membaca daftar folder dan foto dari Google Drive yang Anda pilih
                  sendiri.
                </p>
              </div>
              <div>
                <h2 className="font-semibold text-slate-900 mb-1">2. Penyimpanan Data</h2>
                <p>
                  Daftar indeks foto, metadata EXIF, label acara, dan hasil pembacaan visual disimpan
                  secara lokal di peramban Anda (IndexedDB). File foto asli tetap tersimpan sepenuhnya
                  di akun Google Drive Anda.
                </p>
              </div>
              <div>
                <h2 className="font-semibold text-slate-900 mb-1">3. Pengelolaan Akses</h2>
                <p>
                  Anda dapat keluar dari aplikasi atau mencabut izin akses DriveSnap kapan saja
                  melalui pengaturan keamanan Akun Google Anda.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4 text-sm text-slate-700 leading-relaxed">
              <p>
                Dengan menggunakan DriveSnap, Anda menyetujui ketentuan penggunaan layanan arsip dan
                pencarian foto Google Drive berikut ini.
              </p>
              <div>
                <h2 className="font-semibold text-slate-900 mb-1">1. Penggunaan Layanan</h2>
                <p>
                  DriveSnap digunakan untuk mengindeks folder Google Drive yang Anda pilih,
                  menyaring foto berdasarkan tanggal/kamera/label, serta melakukan pencarian visual.
                </p>
              </div>
              <div>
                <h2 className="font-semibold text-slate-900 mb-1">2. Hak &amp; Kepemilikan Konten</h2>
                <p>
                  Seluruh hak cipta dan kepemilikan atas foto dan dokumen di Google Drive tetap
                  sepenuhnya menjadi milik masing-masing pengguna atau instansi pemilik akun.
                </p>
              </div>
              <div>
                <h2 className="font-semibold text-slate-900 mb-1">3. Keamanan Akses</h2>
                <p>
                  Pengguna bertanggung jawab menjaga kerahasiaan akun Google masing-masing serta
                  memastikan hanya mengakses folder yang berhak diakses.
                </p>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
