(()=> {
const config=window.CARDTRELLIS_SYNC_CONFIG||{};
let client=null,loading=null;
function configured(){return config.provider==='supabase'&&config.url&&config.anonKey}
function status(){return configured()?'Supabase is configured. Sign in to enable encrypted account-backed collection sync.':'Supabase sync is prepared but not connected. Add the project URL and public anon key outside the repository first.'}
async function loadClient(){
  if(client)return client;
  if(!configured())throw Error(status());
  if(!loading)loading=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
    script.onload=()=>resolve(window.supabase.createClient(config.url,config.anonKey));
    script.onerror=()=>reject(Error('Supabase client could not load'));
    document.head.appendChild(script);
  });
  client=await loading;
  return client;
}
async function connect(email,collectionProvider){
  if(!email)throw Error('Enter an email address to receive the secure sign-in link.');
  const supabase=await loadClient();
  const redirect=location.href.split('#')[0];
  const result=await supabase.auth.signInWithOtp({email,options:{emailRedirectTo:redirect}});
  if(result.error)throw result.error;
  window.CardTrellisSync.setCollectionProvider(collectionProvider);
  return 'Check your email for the secure CardTrellis sign-in link.';
}
async function syncCollection(collectionProvider){
  const supabase=await loadClient();
  const session=(await supabase.auth.getSession()).data.session;
  if(!session)throw Error('Sign in before syncing.');
  const collection=collectionProvider?.()||[];
  const rows=collection.map(card=>({user_id:session.user.id,card_key:card.key,card,updated_at:new Date().toISOString()}));
  const table=encodeURIComponent(config.table||'cardtrellis_cards');
  const response=await fetch(config.url+'/rest/v1/'+table+'?on_conflict=user_id,card_key',{
    method:'POST',
   headers:{apikey:config.anonKey,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates'},
   body:JSON.stringify(rows)
  });
  if(!response.ok)throw Error('Collection sync failed with status '+response.status);
  return rows.length;
}
window.CardTrellisSync={
  status,
  connect,
  syncCollection,
  setCollectionProvider(provider){window.__cardTrellisCollectionProvider=provider}
};
})();