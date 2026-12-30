self.addEventListener('push',event=>{
 let data={};
 try{data=event.data?event.data.json():{}}catch(_){}
 const title=data.title||'Mozkovna';
 const options={body:data.body||'Nový kvíz je právě dostupný.',tag:data.tag||'mozkovna-quiz',renotify:false,data:{url:data.url||'./'},badge:'./icon.svg'};
 event.waitUntil(self.registration.showNotification(title,options));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const target=event.notification.data?.url||'./';
 event.waitUntil((async()=>{
  const windows=await clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of windows){
   if('focus'in client){try{await client.navigate(target)}catch(_){}return client.focus();}
  }
  if(clients.openWindow)return clients.openWindow(target);
 })());
});
