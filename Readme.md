# IMPERIAL — AUTHME MANAGER

Aplikasi web administrasi khusus admin server Minecraft **Imperial Hardcore** untuk mencari informasi akun pemain yang terdaftar di **AuthMe** dan membantu reset password secara manual melalui integrasi **Pterodactyl Client API**.

## Struktur Folder

```text
imperial-authme-manager/
├── api/
│   ├── auth/
│   │   ├── login.js           # Login admin (rate-limited, timing-safe)
│   │   ├── logout.js          # Logout aman + CSRF check + revoke session
│   │   └── session.js         # Status sesi & validasi fail-closed env
│   └── players/
│       ├── search.js          # Pencarian akun AuthMe (read-only)
│       └── reset-password.js  # Reset password manual + konfirmasi + CSRF
├── lib/
│   ├── audit.js               # Structured JSON audit log tanpa rahasia
│   ├── authme-config.js       # Parser plugins/AuthMe/config.yml
│   ├── authme-hash.js         # Hashing kompatibel AuthMe (SHA256, BCRYPT, PBKDF2, dll)
│   ├── authme-store.js        # Adapter SQLite (sql.js) & MySQL/MariaDB (mysql2)
│   ├── config.js              # Validasi Environment Variables (fail-closed)
│   ├── pterodactyl.js         # Pterodactyl Client API helper
│   └── security.js            # Session HMAC cookie, CSRF, rate limit
├── public/
│   ├── index.html             # UI login & dashboard minimalis responsif
│   ├── styles.css             # Tema hitam/abu-abu gelap + aksen merah Imperial
│   └── app.js                 # Logika frontend (tanpa menyimpan secret)
├── .env.example
├── .gitignore
├── package.json
└── vercel.json
```

## Environment Variables di Vercel

Atur di **Vercel → Project Settings → Environment Variables**:

### Wajib
| Variabel | Keterangan |
| --- | --- |
| `ADMIN_PASSWORD` | Password untuk masuk ke panel admin. Tidak ada default. |
| `SESSION_SECRET` | String acak panjang (disarankan 32+ karakter) untuk tanda tangan sesi. |
| `PTERODACTYL_URL` | URL panel Pterodactyl (contoh: `https://panel.domainanda.com`). |
| `PTERODACTYL_API_KEY` | Pterodactyl **Client API Key** (bukan Application API Key). |
| `PTERODACTYL_SERVER_ID` | Identifier server Minecraft (contoh: `a1b2c3d4`). |

### Opsional (hanya jika AuthMe menggunakan MySQL / MariaDB eksternal)
| Variabel | Keterangan |
| --- | --- |
| `AUTHME_DB_HOST` | Host server database MySQL/MariaDB |
| `AUTHME_DB_PORT` | Port database (default: `3306`) |
| `AUTHME_DB_NAME` | Nama database AuthMe |
| `AUTHME_DB_USER` | Username database |
| `AUTHME_DB_PASSWORD` | Password database |

### Opsional (override path)
| Variabel | Keterangan |
| --- | --- |
| `AUTHME_CONFIG_PATH` | Path file config AuthMe (default: `plugins/AuthMe/config.yml`) |

## Cara Deploy ke Vercel (bisa lewat HP)

1. Buat repository baru (**Private** disarankan) di GitHub, lalu unggah semua file sesuai struktur folder di atas (pastikan tidak ada file `.env` yang ikut terunggah).
2. Buka [vercel.com](https://www.google.com/search?q=https%3A%2F%2Fvercel.com), login dengan GitHub, lalu klik **Add New → Project** dan pilih repository tersebut.
3. Di bagian **Environment Variables**, isi seluruh variabel wajib di atas.
4. Klik **Deploy** dan tunggu hingga selesai. Setelah ada perubahan Environment Variables, lakukan **Redeploy**.
