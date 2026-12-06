// Penjaga Rimba: service worker supaya game bisa dibuka tanpa internet.
// Halaman utama: ambil dari jaringan dulu (supaya versi baru langsung dipakai), kalau gagal pakai simpanan.
// Berkas lain (Three.js, font, ikon): pakai simpanan dulu, lalu diperbarui di latar.
const CACHE = 'penjaga-rimba-v1';
const AWAL = [
  './', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
  'https://fonts.googleapis.com/css2?family=Baloo+2:wght@600;800&family=Nunito:wght@600;800&display=swap',
];
const LUAR = ['cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(AWAL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('penjaga-rimba-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const simpan = (req, res) => {
  if (res && (res.ok || res.type === 'opaque')) { const salin = res.clone(); caches.open(CACHE).then(c => c.put(req, salin)).catch(() => {}); }
  return res;
};
const batas = (p, ms) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error('lambat')), ms); p.then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); no(e); }); });

self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url), sama = url.origin === self.location.origin;
  if (url.pathname.includes('/api/')) return;               // akun selalu lewat jaringan
  if (!sama && !LUAR.includes(url.hostname)) return;
  if (req.mode === 'navigate') {
    const jar = fetch(req).then(r => simpan('./', r));
    e.respondWith(batas(jar, 5000).catch(() => caches.match('./').then(r => r || jar)));
    return;
  }
  e.respondWith(caches.match(req).then(ada => {
    const jar = fetch(req).then(r => simpan(req, r));
    if (ada) { jar.catch(() => {}); return ada; }
    return jar;
  }));
});
