// В сборке Vite добавляет полный список файлов, включая ленивые разделы.
const ROOT = self.registration.scope
const PREFIX = 'familyquest-shell:' + ROOT + ':'
const CACHE = PREFIX + '__VERSION__'
const FILES = [/*FILES*/].map(path => new URL(path, ROOT).href)
const INDEX = new URL('index.html', ROOT).href
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE)
    try{
      for(let i=0;i<FILES.length;i+=10)
        await cache.addAll(FILES.slice(i,i+10).map(url=>new Request(url,{cache:'reload'})))
      await self.skipWaiting()
    } catch(error) {
      await caches.delete(CACHE)
      throw error
    }
  })())
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET'||!request.url.startsWith(ROOT))return
  const url=new URL(request.url)
  url.search=''
  const navigation=request.mode==='navigate'
  if(!navigation&&!FILES.includes(url.href))return
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE)
    const saved=await cache.match(navigation?INDEX:url.href)
    if(navigation){
      try{
        const response=await fetch(request,{signal:AbortSignal.timeout(4500)})
        if(response.ok)return response
      }catch{}
    }
    return saved||fetch(request)
  })())
})

// ───────────────────────────── уведомления ─────────────────────────────────

self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = {}
  }

  const title = payload.title || 'FamilyQuest'
  const options = {
    body: payload.body || '',
    icon: './icons/icon-192.png',
    badge: './icons/favicon-32.png',
    lang: 'ru',
    vibrate: [80, 40, 80],
    data: { url: payload.url || './#/today' },
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = (event.notification.data && event.notification.data.url) || './#/today'

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of windows) {
        if ('focus' in client) {
          if ('navigate' in client) {
            try {
              await client.navigate(target)
            } catch {
              /* старая версия браузера — просто фокусируемся */
            }
          }
          return client.focus()
        }
      }
      return self.clients.openWindow(target)
    })(),
  )
})
