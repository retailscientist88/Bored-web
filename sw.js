'use strict';
// Shows a notification when someone waves. It says nothing about who, since lock screens are public.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
const SAY = {
  wave: ['Someone waved at you', 'Open Halo to see who. Their wave lasts 5 minutes.'],
  chat: ['They waved back', 'Your chat is open. Come and say hello.']
};
self.addEventListener('push', e => e.waitUntil((async () => {
  let kind = 'wave';
  try { kind = e.data.json().kind; } catch {}
  const [title, body] = SAY[kind] || SAY.wave;
  const open = (await self.clients.matchAll({ type: 'window' })).some(c => c.visibilityState === 'visible');
  await self.registration.showNotification(title, { body, tag: 'halo-' + kind, renotify: !open, silent: open, icon: 'icons/192.png', badge: 'icons/badge.png', data: { kind } });
  // Phones insist on a notification for every push. If Halo is already on screen, clear it at once.
  if (open) for (const n of await self.registration.getNotifications()) n.close();
})()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const [w] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    return w ? w.focus() : self.clients.openWindow('./');
  })());
});
