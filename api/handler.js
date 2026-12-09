/**
 * Satu fungsi serverless untuk 3 aksi:
 *   POST /api/handler?action=inquiry   -> formulir kontak -> Telegram
 *   POST /api/handler?action=visit     -> hitung kunjungan
 *   POST /api/handler?action=telegram  -> webhook bot (balas pengunjung via email, /stats)
 * Semua rahasia dibaca dari Environment Variables Vercel, bukan dari kode.
 */
const T = process.env.TELEGRAM_BOT_TOKEN;
const C = process.env.TELEGRAM_CHAT_ID;
const RU = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const RT = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const ADMIN_WA = process.env.ADMIN_WA || ''; // opsional, contoh: +62 8xx-xxxx-xxxx

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const oneLine = (s) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim();

async function tgSend(text, chat, replyTo) {
  const body = { chat_id: chat || C, text, parse_mode: 'HTML', disable_web_page_preview: true };
  if (replyTo) body.reply_parameters = { message_id: replyTo, allow_sending_without_reply: true };
  const r = await fetch(`https://api.telegram.org/bot${T}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error('Telegram ' + r.status);
}

// Penyimpanan angka statistik (opsional, Upstash Redis). null bila belum dikonfigurasi.
async function redis(cmd) {
  if (!RU || !RT) return null;
  try {
    const r = await fetch(`${RU}/${cmd}`, { method: 'POST', headers: { Authorization: `Bearer ${RT}` } });
    return (await r.json()).result;
  } catch (e) { return null; }
}

async function sendMail(to, name, body) {
  const nodemailer = require('nodemailer');
  const tr = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD }
  });
  await tr.sendMail({
    from: `"PT Nusantara Cyber Defense" <${process.env.GMAIL_USER}>`,
    to,
    replyTo: process.env.GMAIL_USER,
    subject: 'Tindak lanjut konsultasi keamanan siber | PT Nusantara Cyber Defense',
    text: `Yth. ${oneLine(name) || 'Bapak/Ibu'},\n\n${body}\n\nSalam hormat,\nTim PT Nusantara Cyber Defense\nTasikmalaya, Jawa Barat, Indonesia${ADMIN_WA ? `\nWhatsApp: ${ADMIN_WA}` : ''}`
  });
}

const hits = new Map(); // pembatas laju sederhana per IP (best-effort)

// Tolak permintaan lintas-situs: Origin harus sama dengan host situs ini
function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch (e) { return false; }
}

async function inquiry(req, res) {
  if (!sameOrigin(req)) return res.status(403).json({ ok: false });
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 600000);
  if (recent.length >= 5) return res.status(429).json({ ok: false });
  recent.push(now); hits.set(ip, recent);

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  b = b || {};
  if (b.website) return res.status(200).json({ ok: true }); // honeypot: bot diam-diam diabaikan
  const d = {
    nama: oneLine(b.nama).slice(0, 100), perusahaan: oneLine(b.perusahaan).slice(0, 150),
    email: oneLine(b.email).slice(0, 120), layanan: oneLine(b.layanan).slice(0, 100),
    pesan: String(b.pesan || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, 1000)
  };
  if (!d.nama || !d.perusahaan || !d.layanan || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) {
    return res.status(400).json({ ok: false });
  }

  const total = await redis('incr/inquiries');
  const wib = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' });
  const text =
    `🔔 <b>Pengajuan Konsultasi Baru</b>${total ? ` (#${total})` : ''}\n\n` +
    `Nama: ${esc(d.nama)}\nPerusahaan: ${esc(d.perusahaan)}\nEmail: ${esc(d.email)}\n` +
    `Layanan: ${esc(d.layanan)}\n` + (d.pesan ? `Pesan: ${esc(d.pesan)}\n` : '') +
    `\n🕒 ${wib} WIB\n\n↩️ <i>Balas (reply) pesan ini untuk mengirim jawaban ke email pengunjung.</i>`;

  try { await tgSend(text); } catch (e) { return res.status(502).json({ ok: false }); }
  return res.status(200).json({ ok: true });
}

async function telegram(req, res) {
  if (req.headers['x-telegram-bot-api-secret-token'] !== process.env.TELEGRAM_WEBHOOK_SECRET) return res.status(401).end();
  const m = req.body && req.body.message;
  // Hanya chat/grup admin yang dilayani
  if (!m || !m.text || String(m.chat.id) !== String(C)) return res.status(200).json({ ok: true });

  try {
    const rep = m.reply_to_message;
    if (rep && rep.from && rep.from.is_bot && !m.text.startsWith('/')) {
      // Balasan admin pada pesan pengajuan -> kirim email ke pengunjung
      const src = rep.text || '';
      const email = (src.match(/^Email:\s*(\S+@\S+\.\S+)\s*$/m) || [])[1];
      const nama = (src.match(/^Nama:\s*(.+)$/m) || [])[1];
      if (!email) {
        await tgSend('⚠️ Email pengunjung tidak ditemukan. Balas langsung pada pesan "Pengajuan Konsultasi Baru".', m.chat.id, m.message_id);
      } else if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
        await tgSend('⚠️ Pengiriman email belum dikonfigurasi (GMAIL_USER / GMAIL_APP_PASSWORD).', m.chat.id, m.message_id);
      } else {
        try {
          await sendMail(email, nama, m.text.slice(0, 4000));
          await tgSend(`✅ Balasan terkirim ke ${esc(email)}`, m.chat.id, m.message_id);
        } catch (e) {
          await tgSend('❌ Gagal mengirim email. Periksa konfigurasi Gmail App Password.', m.chat.id, m.message_id);
        }
      }
    } else {
      const cmd = m.text.split(/[\s@]/)[0];
      if (cmd === '/stats') {
        const [v, i] = await Promise.all([redis('get/visits'), redis('get/inquiries')]);
        const f = (x) => (x === null ? 'belum aktif' : Number(x || 0).toLocaleString('id-ID'));
        await tgSend(`📊 <b>Statistik Situs</b>\n\nTotal kunjungan: <b>${f(v)}</b>\nTotal pengajuan: <b>${f(i)}</b>`);
      } else if (cmd === '/start' || cmd === '/help') {
        await tgSend('Bot monitoring PT Nusantara Cyber Defense.\n\n• Pengajuan baru masuk ke chat ini otomatis.\n• Balas (reply) pesan pengajuan untuk mengirim jawaban ke email pengunjung.\n• /stats untuk statistik kunjungan dan pengajuan.');
      }
    }
  } catch (e) { /* abaikan agar Telegram tidak mengulang pengiriman */ }
  return res.status(200).json({ ok: true });
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const action = (req.query && req.query.action) || '';
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  if (action === 'inquiry') return inquiry(req, res);
  if (action === 'visit') { if (!sameOrigin(req)) return res.status(403).end(); await redis('incr/visits'); return res.status(204).end(); }
  if (action === 'telegram') return telegram(req, res);
  return res.status(404).json({ ok: false });
};
