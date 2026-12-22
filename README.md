# Tali-Temali Portfolio

Aplikasi portofolio berbasis **Vue 3 + TypeScript + Vite** dengan **Guest Runtime** terisolasi dan **Admin Visual Editor** terautentikasi menggunakan **Supabase** (Postgres + Auth + Storage).

## Model Runtime & Arsitektur Singkat

- **Guest Runtime (`/` & `/#/contact-detail`)**: selalu merender **Published Snapshot** aktif dari database, atau **Default Snapshot (Schema v3)** bawaan sistem bila belum ada revisi yang dipublish.
- **Admin Editor (`/#/admin`)**: Draft, Favorite, Media Library, Publish History, Maintenance, dan Messages hanya bisa diakses oleh Admin terautentikasi dan tidak pernah bocor ke Guest.
- **Dekorasi Latar (Schema v3)**: menggunakan 23 motif sistem (20 SVG vektor lokal di `src/assets/decorations/` + 3 motif CSS GPU). Database hanya menyimpan ID motif + koordinat/warna/ukuran (maks 30/section, 300 global) dengan **0 byte biaya Storage**. Revisi v1/v2 lama tetap 100% kompatibel saat Rollback.
- **Storage Publik (`portfolio-media`)**: Guest hanya membaca objek `published/*`; Admin staging memakai `draft/*`.
- **Hash Routing**: semua rute menggunakan hash (`/#/...`), sehingga deploy static hosting tidak membutuhkan aturan SPA rewrite di server.

---

## Prasyarat

- **Node.js 22** atau lebih baru + **npm**
- **Git**
- Akun **Supabase Cloud** (paket Free sudah cukup — tidak membutuhkan fitur Paid Backup karena seluruh skema tercatat di `supabase/migrations/0001..0043`)

---

## Tutorial Lengkap: Dari 0 Sampai Siap Pakai

Ikuti langkah berurutan di bawah ini untuk setup awal maupun saat memindahkan proyek ke akun Supabase baru.

### Langkah 1 — Clone Repo & Instal Dependensi

```powershell
git clone <url-repo-anda>
cd portfolio-project
npm ci
```

### Langkah 2 — Buat Project Supabase Baru

1. Masuk ke [Supabase Dashboard](https://supabase.com/dashboard) → klik **New project**.
2. Isi nama project, password database, dan pilih region terdekat (misalnya **Southeast Asia (Singapore)**) → tunggu hingga project selesai dibuat.
3. Buka **Project Settings → API** (atau **Connect / API Keys**), lalu salin dua nilai berikut:
   - **Project URL** (`https://<project-ref>.supabase.co`)
   - **Publishable Key** (atau **anon public key**)

> **Keamanan:** Jangan pernah menaruh `service_role` / secret key di file `.env` frontend (`VITE_*`). Aplikasi ini cukup memakai Publishable/Anon key yang dilindungi RLS & grants Postgres.

### Langkah 3 — Buat Bucket Storage Publik `portfolio-media`

Bucket dibuat satu kali lewat Dashboard Storage (karena migrasi `0011` hanya memasang RLS policy tanpa menyentuh tabel internal `storage.buckets`):

1. Di Supabase Dashboard, buka menu **Storage** → klik **New bucket**.
2. Isi **Name**: `portfolio-media` *(wajib sama persis)*.
3. Nyalakan toggle **Public bucket = ON**.
4. Biarkan **File size limit** dan **Allowed MIME types** kosong (validasi ukuran & MIME sudah dijaga oleh aplikasi dan RPC).
5. Klik **Save**.

### Langkah 4 — Jalankan Seluruh Migrasi Database (`0001` s.d. `0043`)

Seluruh 22 tabel, fungsi RPC, trigger, RLS policy, dan jadwal `pg_cron` (`messages-auto-delete`) tercatat lengkap di folder `supabase/migrations/` (`0001_initial_schema.sql` sampai `0043_prune_old_published_revisions.sql`).

Pilih salah satu cara berikut:

#### Cara A — Pakai Supabase CLI *(Direkomendasikan, otomatis urut 0001 → 0043)*

```powershell
npx supabase login
npx supabase link --project-ref <project-ref-anda>
npx supabase db push
```

#### Cara B — Manual via SQL Editor di Supabase Dashboard

1. Buka **SQL Editor → New query** di Supabase Dashboard.
2. Jalankan seluruh file di `supabase/migrations/` **secara berurutan** dari `0001_initial_schema.sql` sampai `0043_prune_old_published_revisions.sql`.
   - *Tips cepat di Windows PowerShell:* Anda bisa menggabungkan file menjadi beberapa batch urut jika tidak ingin copy-paste satu per satu, tetap pastikan urutan nomor `0001` → `0043` terjaga.
3. **Catatan portabilitas pada `0023_release_candidate_security_hardening.sql` (baris 16):** baris `revoke execute on function public.rls_auto_enable()` merujuk fungsi bawaan template Supabase Cloud. Jika template Supabase masa depan tidak memiliki fungsi tersebut dan muncul error `function public.rls_auto_enable() does not exist`, cukup lewati baris 16 saja lalu lanjutkan sisanya.

> **Cek singkat setelah migrasi:** pastikan di **Database → Tables (`public`)** muncul 22 tabel (termasuk `site_revisions`, `admin_memberships`, `media_assets`, `certificates`, `messages`, `editor_favorites`, `design_system_workspaces`).

### Langkah 5 — Konfigurasi File `.env`

Salin template `.env.example` menjadi `.env`:

```powershell
Copy-Item .env.example .env
```

Buka `.env` dan isi dengan nilai dari Langkah 2:

```text
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-atau-anon-key-anda>
VITE_SITE_URL=https://domain-portfolio-anda.com
# Opsional (CI biasanya mengisi commit SHA; bila kosong otomatis pakai timestamp build)
VITE_BUILD_ID=
```

### Langkah 6 — Jalankan Secara Lokal & Cek Halaman Guest

```powershell
npm run dev
```

Buka URL lokal yang muncul (biasanya `http://localhost:5173/`):
- Halaman utama (`/`) akan langsung tampil memakai **Default Snapshot (Schema v3)** lengkap dengan 69 dekorasi bawaan.
- Klik tombol **CLICK HERE** (atau buka `/#/contact-detail`) untuk memastikan halaman Contact Detail & form **Text Me** terbuka normal.

### Langkah 7 — Buat Akun Admin Pertama (One-Time Bootstrap)

Saat database masih baru (`admin_memberships` masih kosong), akun pertama yang masuk akan otomatis diangkat menjadi Admin lewat RPC `bootstrap_first_admin()`.

#### Cara Paling Lancar *(Anti Terhambat Konfirmasi Email)*
1. Buka **Supabase Dashboard → Authentication → Users → Add user → Create new user**.
2. Isi **Email** dan **Password** admin Anda, lalu centang **Auto Confirm User** → klik **Create user**.
3. Buka aplikasi di browser pada alamat **`http://localhost:5173/#/admin/login`**.
4. Login dengan email & password tersebut. Aplikasi otomatis memanggil `bootstrap_first_admin()` dan mengarahkan Anda masuk ke **Admin Dashboard (`/#/admin`)**.

#### Alternatif via Halaman Bootstrap UI
- Jika ingin mendaftar langsung dari UI **`/#/admin/bootstrap`**, pastikan dulu **Confirm email** sedang OFF di **Supabase Dashboard → Authentication → Providers → Email** (karena alur bootstrap membutuhkan sesi aktif langsung setelah sign-up).

> **Saran Keamanan Setelah Admin Pertama Aktif:** Di **Supabase Dashboard → Authentication → Providers → Email**, Anda dapat mematikan **Allow new users to sign up** agar tidak ada pihak luar yang bisa membuat akun Auth baru.

### Langkah 8 — Edit Konten & Publish Pertama

1. Dari Admin Dashboard, buka **Edit (`/#/admin/edit`)**.
2. Anda bisa langsung:
   - Mengunggah & mengganti foto di **Manage Media** / klik bingkai foto.
   - Mengedit teks langsung (double-click di kanvas atau panel Inspector), termasuk badge **`COLLEGE`** & **`SHS`**.
   - Mengganti warna 5 aksen tetap (panah scroll Main, garis kiri Paragraf 2 About, sobekan kertas bawah About, timeline Experience, garis pembagi Certificate).
   - Menambah/menggeser/mengubah warna/ukuran/rotasi dekorasi latar melalui tombol **`Elements`** (di sebelah tombol `[Palette]`, 23 motif sistem, maks 30/section termasuk `Contact Detail` & `Text Me`).
3. Klik **Save Draft** (`Ctrl+S`), lalu klik **Publish** (`Ctrl+P`).
4. Buka halaman Guest (`http://localhost:5173/`) dan refresh — tampilan publik kini sudah mengambil revisi Published dari Supabase.

---

## Backup, Restore & Pindah ke Akun Supabase Baru

Karena paket gratis Supabase tidak menyertakan fitur backup berbayar, lakukan backup rutin langsung dari aplikasi dalam **1 klik**:

1. Buka **`/#/admin/maintenance`** → klik **Export**.
2. Klik **Download Full Archive (.zip)** untuk mengunduh satu arsip `.zip` lengkap yang membungkus:
   - **Published site** aktif + **semua Draft (s.d. 10)** + **Favorites (s.d. 8)** + **Design System** (`activeTheme`, tokens, presets).
   - **Seluruh Media Galeri** (baik yang terpasang di Draft/Published maupun file WEBP/GIF & dokumen sertifikat yang berstatus *Unused* di Galeri) sebagai biner asli di folder `media/`.
   - **Data Manage Certifikat** (`certificates` & `certificate_images`), **Contact Links** (`WhatsApp`, `LinkedIn`, `CV`, & `Email Tujuan`), dan **seluruh Messages** (loved & unloved dengan tanggal masuk `created_at` dan jadwal auto-destroy `expires_at`).
   - Tersedia pula **Drafts Archive (.zip)** dan **Favorites Archive (.zip)** bila hanya ingin mengarsipkan koleksi draft tertentu.

### Urutan Restore di Akun Supabase Baru
1. Jalankan **Langkah 2 s.d. Langkah 7** di atas (buat project baru → buat bucket publik `portfolio-media` → jalankan migrasi `0001..0043` → set `.env` → buat & login Admin pertama).
2. Buka **`/#/admin/maintenance`** → klik **Validate & Restore** → pilih file **`.zip`** Full Archive Anda *(proses validasi & unggah membaca ZIP per-potongan/`File.slice` sehingga tetap ringan pada perangkat RAM kecil)*.
3. Klik **`Restore Full Archive (1-Click)`** (centang opsi *Also restore & publish exported live site* bila ingin langsung mempublikasikan site live). Seluruh gambar/GIF otomatis diunggah ulang via Web UI, seluruh Draft & Favorites terpasang kembali, Contact link terisi otomatis, dan Messages terpulihkan dengan sisa waktu auto-destroy asli.
   - *(Opsional)* Gunakan dropdown **Snapshot to import as Draft** + **`Import Snapshot as New Draft`** bila hanya ingin mengimpor 1 revisi tertentu saja.
4. **Retensi Otomatis Riwayat Publish (`Maks 5`) & Reset System**:
   - Setiap Publish atau Rollback ke-6 dst., sistem otomatis menyimpan hanya **5 revisi Published terbaru** (`0043`) dan membersihkan salinan Storage `published/<uuid>/...` yang sudah tidak direferensikan, sementara **Manage Media (`draft/library/*`, `published/certificates/*`), seluruh Drafts, dan aset yang masih dipakai tetap aman**. Menghapus Draft juga hanya menghapus baris draft dan tidak merusak file di Manage Media.
   - Fitur **Reset System** di `/#/admin/maintenance` (konfirmasi ketik `RESET`) menghapus revisi Published & Publish History sehingga Guest kembali ke Default Snapshot v3, sambil **tetap menjaga Draft, Favorite, Media, Certificates, Contact, dan Messages** aman.

Lihat juga panduan pemulihan lebih detail di [RECOVERY-GUIDE.md](RECOVERY-GUIDE.md).

---

## Build Produksi & Deploy

```powershell
npm ci
npx vue-tsc --noEmit
npm run build
```

- Deploy folder hasil build **`dist/`** ke root domain melalui **HTTPS** (mis. Vercel, Netlify, Cloudflare Pages, atau static host lainnya).
- Aplikasi memakai **hash routing**, sehingga tidak perlu konfigurasi rewrite SPA khusus di server.
- Pastikan environment produksi mengisi **`VITE_SITE_URL`** (serta `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY`) saat proses build agar file `robots.txt`, `sitemap.xml`, manifest PWA, dan social preview mengarah ke domain produksi (bukan `http://localhost`).
- Setelah mengganti `.env` di platform hosting, selalu jalankan ulang build agar variabel `VITE_*` ikut ter-bundle.

---

## Validasi & Suite Pengujian

Jalankan perintah berikut untuk memverifikasi type-check, build, dan unit test permanen:

```powershell
npx vue-tsc --noEmit
npm run build
node tests/decoration-instances-unit.mjs
node tests/touch-desktop-mode-unit.mjs
node tests/mobile-dynamic-layout-unit.mjs
git diff --check
```

Untuk pengujian runtime browser headless (memerlukan Google Chrome/Chromium lokal):

```powershell
$env:CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node tests/default-guest-runtime.mjs
```

---

## Dokumentasi Terkait

- [Deployment Guide](DEPLOYMENT-GUIDE.md)
- [Architecture](ARCHITECTURE.md)
- [Recovery Guide](RECOVERY-GUIDE.md)
- [Production Checklist](DEPLOYMENT-CHECKLIST.md)
- [Known Limitations](KNOWN-LIMITATIONS.md)
