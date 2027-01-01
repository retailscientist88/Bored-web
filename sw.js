'use strict';
// Shows notifications about waves, chats and messages. They say nothing about who or what, since lock screens are public.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
const SAY = {
  wave: ['Someone waved at you', 'Open Halo to see who. Their wave lasts 5 minutes.'],
  chat: ['They waved back', 'Your chat is open. Come and say hello.'],
  message: ['New message', 'Open Halo to read it.']
};
self.addEventListener('push', e => e.waitUntil((async () => {
  let kind = '';
  try { kind = e.data.json().kind; } catch {}
  const [title, body] = SAY[kind] || ['Something new in Halo', 'Open Halo to see it.'];
  const open = (await self.clients.matchAll({ type: 'window' })).some(c => c.visibilityState === 'visible');
  await self.registration.showNotification(title, { body, tag: 'halo-' + kind, renotify: !open, silent: open, icon: 'icons/192.png', badge: 'icons/badge.png', data: { kind } });
  // Phones insist on a notification for every push. If Halo is already on screen, clear it at once.
  if (open) for (const n of await self.registration.getNotifications()) n.close();
})()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const message = (e.notification.data || {}).kind === 'message';
  e.waitUntil((async () => {
    const [w] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!w) return self.clients.openWindow(message ? './?open=chats' : './');
    if (message) w.postMessage({ open: 'chats' });
    return w.focus();
  })());
});
