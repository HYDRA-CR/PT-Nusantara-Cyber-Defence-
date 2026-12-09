PT NUSANTARA CYBER DEFENSE - WEBSITE (Vercel + Telegram Bot)

ISI PAKET
  index.html      Halaman utama
  vercel.json     Header keamanan (CSP, anti-iframe, dll)
  logo.webp       Logo
  banner.png      Banner hero
  package.json    Dependensi (nodemailer untuk balas email)
  api/handler.js  Fungsi server (WAJIB di dalam folder "api")

ENVIRONMENT VARIABLES (Vercel > Settings > Environment Variables)
  TELEGRAM_BOT_TOKEN       token dari @BotFather
  TELEGRAM_CHAT_ID         chat ID admin (atau ID grup, diawali minus)
  TELEGRAM_WEBHOOK_SECRET  teks acak panjang buatan sendiri
  GMAIL_USER               alamat Gmail admin
  GMAIL_APP_PASSWORD       App Password Gmail (16 karakter, bukan sandi biasa)
  ADMIN_WA (opsional)      nomor WA untuk tanda tangan email, contoh +62 8xx-xxxx-xxxx
  (opsional) Upstash Redis dari Vercel Storage untuk statistik /stats

SET WEBHOOK (buka sekali di browser, ganti TOKEN dan SECRET)
  https://api.telegram.org/botTOKEN/setWebhook?url=https%3A%2F%2Fnusantara-five-beta.vercel.app%2Fapi%2Fhandler%3Faction%3Dtelegram&secret_token=SECRET

CARA BALAS PENGUNJUNG
  Di Telegram, tekan lama pesan "Pengajuan Konsultasi Baru" > Reply > tulis jawaban.
  Bot mengirim jawaban itu ke email pengunjung dan mengonfirmasi dengan tanda centang.

PENTING: jadikan repository GitHub PRIVATE (Settings > Danger Zone > Change visibility).
Vercel tetap bisa deploy dari repo private.
