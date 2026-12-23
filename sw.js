// ============================================================
// Service Worker — KPI-Driver
// Strategi: cache-first untuk app shell, network-first untuk HTML
// ============================================================

// Naikkan angka versi ini SETIAP KALI Anda mengubah isi cache
// (misal tambah file baru atau ganti isi app.js/style.css)
const CACHE_VERSION = 'kpi-driver-v1';
const CACHE_NAME = CACHE_VERSION;

// Daftar file "app shell" yang harus tersedia saat offline
const APP_SHELL = [
  './',
  './index.html',
  './driver.html',        // hapus baris ini jika belum ada driver.html
  './manifest.json',      // hapus jika belum ada
  './css/style.css',      // sesuaikan dengan path CSS Anda
  './js/app.js',          // sesuaikan dengan path JS Anda
  './icons/icon-192.png',
  './icons/icon-512.png',
];

// ---------- INSTALL: simpan app shell ke cache ----------
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // addAll gagal total jika satu file 404.
      // Karena itu kita pakai add satu per satu agar file yang
      // belum ada (misal driver.html) tidak menggagalkan semuanya.
      return Promise.all(
        APP_SHELL.map((url) =>
          cache.add(url).catch((err) => {
            console.warn('[SW] Gagal cache:', url, err);
          })
        )
      );
    }).then(() => self.skipWaiting())
  );
});

// ---------- ACTIVATE: buang cache versi lama ----------
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

// ---------- FETCH: tangani permintaan ----------
self.addEventListener('fetch', (event) => {
  const request = event.request;

  // 1. Hanya tangani GET. POST (kirim laporan ke GAS) jangan disentuh.
  if (request.method !== 'GET') return;

  // 2. Jangan cache request ke domain lain (GAS, Google, dll.)
  //    Biarkan browser menanganinya langsung.
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 3. Jangan cache permintaan ke Google Apps Script
  //    (script.google.com bukan origin yang sama, sudah tertangani di atas,
  //    tapi ini pengaman tambahan)
  if (url.hostname.includes('script.google.com')) return;

  // 4. Untuk navigasi HTML → network-first, fallback ke cache
  //    (supaya supir selalu dapat versi terbaru saat online,
  //     tapi tetap bisa buka halaman saat offline)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Simpan salinan terbaru ke cache
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => {
          // Offline → ambil dari cache, fallback ke index.html
          return caches.match(request).then((cached) => {
            return cached || caches.match('./index.html');
          });
        })
    );
    return;
  }

  // 5. Untuk aset statis (CSS, JS, gambar) → cache-first, lalu network
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        // Simpan ke cache hanya jika respons sukses
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(() => {
        // Offline dan tidak ada di cache → kembalikan respons kosong
        return new Response('Offline', {
          status: 503,
          statusText: 'Offline',
        });
      });
    })
  );
});

// ---------- Terima pesan dari halaman (opsional) ----------
// Misal halaman mengirim { type: 'SKIP_WAITING' } agar SW baru
// langsung aktif setelah update.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
