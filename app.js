const API='https://api.tcgdex.net/v2/en';
const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];
let collection=JSON.parse(localStorage.getItem('cardvault_collection')||'[]');
let toastTimer;
function money(n){return typeof n==='number'&&Number.isFinite(n)?new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'}).format(n):'—'}
function priceFor(card,variant='normal'){
  const cm=card?.pricing?.cardmarket;
  if(!cm)return null;
  const detailed=(card.variants_detailed||[]).find(v=>v.type===variant&&v.pricing?.cardmarket);
  const p=detailed?.pricing?.cardmarket||cm;
  const holo=variant==='holo'||variant==='reverse';
  const value=holo?(p.trend??p.avg??p['trend-holo']??p['avg-holo']):(p.trend??p.avg);
  return typeof value==='number'?value:null;
}
function save(){localStorage.setItem('cardvault_collection',JSON.stringify(collection));renderAll()}
function showToast(t){const el=$('#toast');el.textContent=t;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2300)}
function go(id){$$('.view').forEach(v=>v.classList.toggle('active',v.id===id));$$('.tab').forEach(t=>t.classList.toggle('active',t.dataset.tab===id));window.scrollTo({top:0,behavior:'smooth'})}
$$('[data-tab]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.tab)));
$$('[data-go]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.go)));
$('#settingsBtn').addEventListener('click',()=>go('settingsView'));
$('#goSearchFromScan').addEventListener('click',()=>go('addView'));
function renderAll(){
  const unique=collection.length,copies=collection.reduce((s,c)=>s+(c.quantity||1),0);
  const total=collection.reduce((s,c)=>s+(typeof c.price==='number'?c.price*(c.quantity||1):0),0);
  const priced=collection.filter(c=>typeof c.price==='number').length;
  $('#totalValue').textContent=money(total);$('#cardCount').textContent=unique;$('#copyCount').textContent=copies;
  $('#setCount').textContent=new Set(collection.map(c=>c.setName).filter(Boolean)).size;
  $('#pricedCount').textContent=priced?`${priced} of ${unique} cards have a price reference`:'No priced cards yet';
  const recent=[...collection].reverse().slice(0,4);
  $('#recentCards').className='card-list'+(recent.length?'':' empty-state');
  $('#recentCards').innerHTML=recent.length?recent.map(c=>rowHTML(c,false)).join(''):`<div class="empty-icon">✧</div><strong>Your collection starts here</strong><p>Add your first card using the search or scanner.</p><button class="primary-button" data-go="addView">Add a card</button>`;
  $('#recentCards').querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.go)));
  renderCollection();
}
function rowHTML(c,removable=true){
 return `<div class="card-row"><img src="${esc(c.image||'')}" alt="" loading="lazy"><div class="card-info"><strong>${esc(c.name)}</strong><small>${esc(c.setName||'Unknown set')} · #${esc(c.localId||'?')}<br>${esc(c.variant||'normal')} · ${esc(c.condition||'Unverified condition')} · Qty ${c.quantity||1}</small></div><div class="card-price">${money(c.price)}</div>${removable?`<button class="mini-button" data-remove="${esc(c.key)}">Remove</button>`:''}</div>`;
}
function renderCollection(){
 const q=$('#collectionFilter').value.toLowerCase();
 const arr=collection.filter(c=>(c.name+' '+c.setName).toLowerCase().includes(q));
 $('#collectionCards').className='card-list'+(arr.length?'':' empty-state');
 $('#collectionCards').innerHTML=arr.length?arr.map(c=>rowHTML(c,true)).join(''):`<div class="empty-icon">▤</div><strong>${collection.length?'No matching cards':'No cards saved yet'}</strong><p>${collection.length?'Try another search.':'Search the card database to add cards.'}</p>`;
 $$('[data-remove]').forEach(b=>b.addEventListener('click',()=>{collection=collection.filter(c=>c.key!==b.dataset.remove);save();showToast('Card removed from your collection')}));
}
$('#collectionFilter').addEventListener('input',renderCollection);
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
async function searchCards(){
 const q=$('#cardSearch').value.trim();if(q.length<2){showToast('Enter at least two characters');return}
 const box=$('#searchResults');box.innerHTML='<div class="empty-state compact">Searching the card database…</div>';
 try{
   const url=`${API}/cards?name=${encodeURIComponent(q)}&pagination:itemsPerPage=30`;
   const res=await fetch(url);if(!res.ok)throw new Error('Database request failed');
   const briefs=await res.json();
   if(!Array.isArray(briefs)||!briefs.length){box.innerHTML='<div class="empty-state compact">No cards found. Try a different spelling.</div>';return}
   const details=await Promise.all(briefs.slice(0,24).map(async b=>{try{const r=await fetch(`${API}/cards/${encodeURIComponent(b.id)}`);return r.ok?await r.json():b}catch{return b}}));
   box.innerHTML=details.map(card=>{
     const price=priceFor(card);
     return `<div class="result-card"><img src="${esc(card.image?card.image+'/low.webp':'')}" alt="" loading="lazy"><div class="result-meta"><strong>${esc(card.name)}</strong><p>${esc(card.set?.name||'Set unavailable')} · #${esc(card.localId||'?')}<br>${esc(card.rarity||'Rarity not listed')}</p><span class="price">${price===null?'No EUR price available':`Cardmarket trend ${money(price)}`}</span></div><button class="add-button" data-add="${esc(card.id)}">Add</button></div>`;
   }).join('');
   details.forEach(card=>{const b=box.querySelector(`[data-add="${CSS.escape(card.id)}"]`);if(b)b.addEventListener('click',()=>addCard(card))});
 }catch(e){box.innerHTML='<div class="empty-state compact">Could not reach the card database. Check your internet connection and try again.</div>'}
}
$('#searchBtn').addEventListener('click',searchCards);
$('#cardSearch').addEventListener('keydown',e=>{if(e.key==='Enter')searchCards()});
async function addCard(card){
 const key=card.id+'|normal';
 const existing=collection.find(c=>c.key===key);
 if(existing){existing.quantity=(existing.quantity||1)+1;save();showToast('Copy added');return}
 const price=priceFor(card,'normal');
 const condition=prompt('Card condition (choose a description): Near Mint, Lightly Played, Moderately Played, Heavily Played or Damaged','Unverified');
 const safeCondition=(condition||'Unverified').trim()||'Unverified';
 collection.push({key,id:card.id,name:card.name,localId:card.localId,setName:card.set?.name||'',rarity:card.rarity||'',illustrator:card.illustrator||'',category:card.category||card.types?.join(', ')||'',image:card.image?card.image+'/low.webp':'',price,quantity:1,variant:'normal',condition:safeCondition,addedAt:new Date().toISOString()});
 save();showToast('Card added to your collection');
}
window.CardVaultAddCard=addCard;
function handlePhoto(input,label){
 const file=input.files?.[0];if(!file)return;
 if(file.size>12*1024*1024){showToast('Choose an image smaller than 12 MB');input.value='';return}
 const url=URL.createObjectURL(file);$('#previewImage').src=url;$('#previewTitle').textContent=label+' photo ready';
 $('#previewDescription').textContent='Photo loaded. Match the card or cards using the database search; automatic recognition is not active yet.';
 $('#scanPreview').classList.remove('hidden');showToast('Photo loaded');
}
$('#singlePhoto').addEventListener('change',e=>handlePhoto(e.target,'Single card'));
$('#binderPhoto').addEventListener('change',e=>handlePhoto(e.target,'Binder page'));
$('#exportBtn').addEventListener('click',()=>{
 const blob=new Blob([JSON.stringify({app:'CardVault',version:1,exportedAt:new Date().toISOString(),collection},null,2)],{type:'application/json'});
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='cardvault-backup.json';a.click();URL.revokeObjectURL(a.href);showToast('Backup exported');
});
$('#clearBtn').addEventListener('click',()=>{if(confirm('Delete every saved card from this device? This cannot be undone unless you exported a backup.')){collection=[];save();showToast('Collection cleared')}});
if('serviceWorker' in navigator && location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').catch(()=>{});
renderAll();
