// Akun pemain + simpan progres. Data disimpan di Vercel Blob (privat):
//   akun/<nama>.json   -> { salt, hash, dibuat }   (kata sandi di-hash dengan scrypt)
//   simpan/<nama>.json -> { t, data }              (progres permainan)
const { put, get } = require('@vercel/blob');
const crypto = require('crypto');

const HARI = 864e5, MASA_TOKEN = 180 * HARI, MAKS_DATA = 100000;
const kunci = () => crypto.createHash('sha256').update('akun:' + process.env.BLOB_READ_WRITE_TOKEN).digest();
const b64 = s => Buffer.from(s).toString('base64url');
const tanda = s => crypto.createHmac('sha256', kunci()).update(s).digest('base64url');
const buatToken = nama => { const p = b64(nama + '|' + (Date.now() + MASA_TOKEN)); return p + '.' + tanda(p); };
function bacaToken(t) {
  if (typeof t !== 'string') return null;
  const [p, s] = t.split('.'); if (!p || !s) return null;
  const a = Buffer.from(s), b = Buffer.from(tanda(p));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const [nama, exp] = Buffer.from(p, 'base64url').toString().split('|');
  return +exp > Date.now() ? nama : null;
}
const hash = (sandi, salt) => new Promise((ok, no) => crypto.scrypt(sandi, salt, 64, (e, k) => e ? no(e) : ok(k)));
async function baca(path) {
  const r = await get(path, { access: 'private', useCache: false });
  if (!r || !r.stream) return null;
  try { return JSON.parse(await new Response(r.stream).text()); } catch (e) { return null; }
}
const tulis = (path, o, timpa) => put(path, JSON.stringify(o), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: timpa });
const dataSah = d => d && typeof d === 'object' && !Array.isArray(d) && JSON.stringify(d).length <= MAKS_DATA;
const jeda = ms => new Promise(r => setTimeout(r, ms));

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ galat: 'Metode tidak didukung.' });
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = null; } }
  if (!b || typeof b !== 'object') return res.status(400).json({ galat: 'Permintaan tidak sah.' });
  try {
    if (b.aksi === 'daftar' || b.aksi === 'masuk') {
      const nama = String(b.nama || '').trim().toLowerCase(), sandi = String(b.sandi || '');
      if (!/^[a-z0-9_]{3,20}$/.test(nama)) return res.status(400).json({ galat: 'Nama 3–20 karakter: huruf, angka, atau garis bawah.' });
      if (sandi.length < 6 || sandi.length > 100) return res.status(400).json({ galat: 'Kata sandi minimal 6 karakter.' });
      const akun = await baca('akun/' + nama + '.json');
      if (b.aksi === 'daftar') {
        if (akun) return res.status(409).json({ galat: 'Nama itu sudah dipakai.' });
        const salt = crypto.randomBytes(16).toString('hex');
        try { await tulis('akun/' + nama + '.json', { salt, hash: (await hash(sandi, salt)).toString('hex'), dibuat: Date.now() }, false); }
        catch (e) { return res.status(409).json({ galat: 'Nama itu sudah dipakai.' }); }
        let t = 0; if (dataSah(b.data)) { t = Date.now(); await tulis('simpan/' + nama + '.json', { t, data: b.data }, true); }
        return res.status(200).json({ nama, token: buatToken(nama), t });
      }
      const k = akun && await hash(sandi, akun.salt), h = akun && Buffer.from(akun.hash, 'hex');
      if (!akun || k.length !== h.length || !crypto.timingSafeEqual(k, h)) { await jeda(500); return res.status(401).json({ galat: 'Nama atau kata sandi salah.' }); }
      return res.status(200).json({ nama, token: buatToken(nama), simpan: await baca('simpan/' + nama + '.json') });
    }
    const nama = bacaToken(b.token);
    if (!nama) return res.status(401).json({ galat: 'Sesi habis. Silakan masuk lagi.' });
    if (b.aksi === 'simpan') {
      if (!dataSah(b.data)) return res.status(400).json({ galat: 'Data simpanan tidak sah.' });
      // Tolak bila akun sudah punya simpanan lebih baru dari yang dikenal perangkat ini (dasar),
      // supaya progres dari perangkat lain tidak tertimpa; klien lalu menggabungkan keduanya.
      if (b.dasar != null) {
        const ada = await baca('simpan/' + nama + '.json');
        if (ada && ada.data && ada.t > (+b.dasar || 0) + 500) return res.status(409).json({ galat: 'Ada progres lebih baru di akun.', simpan: ada });
      }
      const t = Date.now(); await tulis('simpan/' + nama + '.json', { t, data: b.data }, true);
      return res.status(200).json({ t });
    }
    if (b.aksi === 'muat') return res.status(200).json({ simpan: await baca('simpan/' + nama + '.json') });
    return res.status(400).json({ galat: 'Aksi tidak dikenal.' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ galat: 'Server bermasalah. Coba lagi sebentar.' });
  }
};
