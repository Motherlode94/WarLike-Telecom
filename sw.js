self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});const client=windows.find(c=>new URL(c.url).origin===self.location.origin);if(client)return client.focus();return self.clients.openWindow('/');})());});

self.addEventListener('push',event=>{let d;try{d=event.data?.json();}catch{return;}if(!['call','message'].includes(d?.kind))return;event.waitUntil(self.registration.showNotification('WarLike Telecom',{body:d.kind==='call'?'Vous avez un appel entrant.':'Vous avez un nouveau message.',tag:d.kind==='call'?'warlike-call':'warlike-message'}));});

// Coque hors ligne : l'application installée s'ouvre même sans réseau.
// Réseau d'abord (en ligne, on sert toujours la dernière version), cache en secours. L'API n'est jamais mise en cache.
const SHELL = 'warlike-telecom-shell-v1';
const PRECACHE = ['/', '/style.css', '/app.js', '/lib/dial.js', '/lib/labels.js', '/lib/messages.js', '/lib/rtc-stats.js', '/warlike-update-status.css', '/icon.svg', '/manifest.webmanifest'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(PRECACHE)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('warlike-telecom-shell-') && key !== SHELL) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(SHELL);
    try {
      const response = await fetch(request);
      // Rangé sous le chemin seul : « /app.js?v=4 » et « /app.js » partagent la même copie de secours.
      if (response.ok && response.type === 'basic') await cache.put(url.pathname, response.clone());
      return response;
    } catch (error) {
      const cached = await cache.match(url.pathname) || (request.mode === 'navigate' ? await cache.match('/') : null);
      if (cached) return cached;
      throw error;
    }
  })());
});
