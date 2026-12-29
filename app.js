const API='https://api.tcgdex.net/v2/en';
const STORAGE_KEY='cardtrellis_collection_v1';
const CURRENCY_KEY='cardtrellis_currency';
const $=selector=>document.querySelector(selector);
const $$=selector=>[...document.querySelectorAll(selector)];
const currencies={
  EUR:{label:'Euro',symbol:'€',rate:1},
  USD:{label:'US dollar',symbol:'$',rate:1.08},
  GBP:{label:'British pound',symbol:'£',rate:.86},
  JPY:{label:'Japanese yen',symbol:'¥',rate:162},
  BRL:{label:'Brazilian real',symbol:'R$',rate:5.85},
  CNY:{label:'Chinese yuan',symbol:'¥',rate:7.82},
  CAD:{label:'Canadian dollar',symbol:'CA$',rate:1.48},
  AUD:{label:'Australian dollar',symbol:'A$',rate:1.67},
  CHF:{label:'Swiss franc',symbol:'CHF',rate:.96},
  KRW:{label:'South Korean won',symbol:'₩',rate:1530}
};
let selectedCurrency=localStorage.getItem(CURRENCY_KEY)||'EUR';
if(!currencies[selectedCurrency])selectedCurrency='EUR';
let collection=loadCollection();
let toastTimer;

function loadCollection(){
  try{
    const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]');
    return Array.isArray(saved)?saved.filter(card=>card&&card.id&&card.image):[];
  }catch{return []}
}
function save(){localStorage.setItem(STORAGE_KEY,JSON.stringify(collection));renderAll()}
function esc(value){return String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))}
function showToast(message){const node=$('#toast');node.textContent=message;node.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>node.classList.remove('show'),2400)}
function go(viewId){$$('.view').forEach(view=>view.classList.toggle('active',view.id===viewId));$$('.tab').forEach(tab=>tab.classList.toggle('active',tab.dataset.tab===viewId));window.scrollTo({top:0,behavior:'smooth'})}
function cardImageUrl(card,quality='high'){
  const base=typeof card?.image==='string'?card.image.replace(/\/+$/,''):'';
  return base?base+'/'+quality+'.webp':'';
}
function storedImageMarkup(record){
  const source=record.image||'';
  if(!source)return '<div class="card-art artwork">No artwork available</div>';
  return '<img class="card-art" src="'+esc(source)+'" data-fallback="'+esc(source.replace('/high.webp','/low.webp'))+'" alt="'+esc(record.name)+' card artwork" loading="lazy">';
}
function cardImageMarkup(card){
  const high=cardImageUrl(card,'high');
  const low=cardImageUrl(card,'low');
  if(!low)return '<div class="card-art artwork">No artwork available</div>';
  return '<img class="card-art" src="'+esc(high)+'" data-fallback="'+esc(low)+'" alt="'+esc(card.name)+' card artwork" loading="lazy">';
}
function wireImageFallbacks(root=document){
  root.querySelectorAll('img[data-fallback]').forEach(image=>{
    image.addEventListener('error',()=>{
      if(image.dataset.fallbackTried!=='yes'){
        image.dataset.fallbackTried='yes';
        image.src=image.dataset.fallback;
        return;
      }
      const replacement=document.createElement('div');
      replacement.className='card-art artwork';
      replacement.textContent='Artwork unavailable';
      image.replaceWith(replacement);
    });
  });
}
function priceFor(card){
  const market=card?.pricing?.cardmarket;
  if(!market)return null;
  const value=market.trend??market.avg??market.low;
  return typeof value==='number'&&Number.isFinite(value)?value:null;
}
function money(eur){
  if(typeof eur!=='number'||!Number.isFinite(eur))return '—';
  const config=currencies[selectedCurrency];
  return new Intl.NumberFormat(undefined,{style:'currency',currency:selectedCurrency,maximumFractionDigits:selectedCurrency==='JPY'||selectedCurrency==='KRW'?0:2}).format(eur*config.rate).replace(selectedCurrency==='EUR'?'EUR':'',config.symbol);
}
function rowHTML(card){
  return '<div class="card-row">'+storedImageMarkup(card)+'<div class="card-info"><strong>'+esc(card.name)+'</strong><small>'+esc(card.setName||'Unknown set')+' · #'+esc(card.localId||'?')+'<br>'+esc(card.variant||'normal')+' · Qty '+String(card.quantity||1)+'</small></div><div class="card-price">'+money(card.price)+'</div><button class="mini-button" type="button" data-remove="'+esc(card.key)+'">Remove</button></div>';
}
function renderAll(){
  const unique=collection.length;
  const copies=collection.reduce((sum,card)=>sum+(card.quantity||1),0);
  const total=collection.reduce((sum,card)=>sum+(typeof card.price==='number'?card.price*(card.quantity||1):0),0);
  const priced=collection.filter(card=>typeof card.price==='number').length;
  $('#totalValue').textContent=money(total);
  $('#currencyTag').textContent=selectedCurrency+' '+currencies[selectedCurrency].symbol;
  $('#cardCount').textContent=unique;
  $('#copyCount').textContent=copies;
  $('#setCount').textContent=new Set(collection.map(card=>card.setName).filter(Boolean)).size;
  $('#pricedCount').textContent=priced?priced+' of '+unique+' cards have a price reference':'No priced cards yet';
  const recent=[...collection].reverse().slice(0,4);
  $('#recentCards').className='card-list'+(recent.length?'':' empty-state');
  $('#recentCards').innerHTML=recent.length?recent.map(rowHTML).join(''):'<div class="empty-mark">+</div><strong>Your collection starts here</strong><p>No demo cards are loaded. Add a real card by searching or scanning it.</p><button class="primary-button" type="button" data-tab="addView">Add a card</button>';
  $('#collectionCards').className='card-list'+(collection.length?'':' empty-state');
  renderCollection();
  wireImageFallbacks();
  $$('[data-tab]').forEach(button=>button.onclick=()=>go(button.dataset.tab));
}
function renderCollection(){
  const query=($('#collectionFilter')?.value||'').trim().toLowerCase();
  const matches=collection.filter(card=>(card.name+' '+card.setName+' '+card.localId).toLowerCase().includes(query));
  $('#collectionCards').innerHTML=matches.length?matches.map(rowHTML).join(''):'<div class="empty-mark">+</div><strong>'+(collection.length?'No matching cards':'No cards saved yet')+'</strong><p>'+(collection.length?'Try another search.':'Search the card database to add your first card.')+'</p>';
  $$('[data-remove]').forEach(button=>button.onclick=()=>{collection=collection.filter(card=>card.key!==button.dataset.remove);save();showToast('Card removed')});
  wireImageFallbacks($('#collectionCards'));
}
async function searchCards(){
  const query=$('#cardSearch').value.trim();
  if(query.length<2){showToast('Enter at least two characters');return}
  const box=$('#searchResults');
  box.innerHTML='<div class="empty-state compact"><strong>Searching</strong><p>Loading card records and artwork.</p></div>';
  try{
    const response=await fetch(API+'/cards?name='+encodeURIComponent(query)+'&pagination:itemsPerPage=24');
    if(!response.ok)throw new Error('search failed');
    const briefs=await response.json();
    if(!Array.isArray(briefs)||!briefs.length){box.innerHTML='<div class="empty-state compact"><strong>No cards found</strong><p>Try a different spelling.</p></div>';return}
    const details=await Promise.all(briefs.slice(0,24).map(async brief=>{try{const result=await fetch(API+'/cards/'+encodeURIComponent(brief.id));return result.ok?await result.json():brief}catch{return brief}}));
    box.innerHTML=details.map((card,index)=>{
      const price=priceFor(card);
      const hasArtwork=Boolean(cardImageUrl(card,'low'));
      return '<div class="result-card">'+cardImageMarkup(card)+'<div class="result-meta"><strong>'+esc(card.name)+'</strong><p>'+esc(card.set?.name||'Set unavailable')+' · #'+esc(card.localId||'?')+'<br>'+esc(card.rarity||'Rarity not listed')+'</p><span class="price">'+(price===null?'No EUR price':'Cardmarket trend '+money(price))+'</span></div><button class="add-button" type="button" data-result-index="'+index+'" '+(hasArtwork?'':'disabled')+'>'+(hasArtwork?'Add':'No image')+'</button></div>';
    }).join('');
    box.querySelectorAll('[data-result-index]').forEach(button=>button.onclick=()=>addCard(details[Number(button.dataset.resultIndex)]));
    wireImageFallbacks(box);
  }catch{box.innerHTML='<div class="empty-state compact"><strong>Database unavailable</strong><p>Check your connection and try again.</p></div>'}
}
function addCard(card){
  const image=cardImageUrl(card,'high')||cardImageUrl(card,'low');
  if(!image){showToast('This record has no card artwork yet');return}
  const key=card.id+'|normal';
  const existing=collection.find(item=>item.key===key);
  if(existing){existing.quantity=(existing.quantity||1)+1;save();showToast('Another copy added');return}
  collection.push({key,id:card.id,name:card.name,localId:card.localId||'',setName:card.set?.name||'',rarity:card.rarity||'',illustrator:card.illustrator||'',image,price:priceFor(card),quantity:1,variant:'normal',source:'user-search-or-scan',addedAt:new Date().toISOString()});
  save();
  showToast(card.name+' added');
}
function populateCurrencies(){
  const select=$('#currencySelect');
  select.innerHTML=Object.entries(currencies).map(([code,item])=>'<option value="'+code+'">'+code+' · '+item.label+'</option>').join('');
  select.value=selectedCurrency;
  select.onchange=()=>{selectedCurrency=select.value;localStorage.setItem(CURRENCY_KEY,selectedCurrency);renderAll();showToast('Currency updated')};
}
$('#settingsBtn').onclick=()=>go('settingsView');
$('#collectionFilter').oninput=renderCollection;
$('#searchBtn').onclick=searchCards;
$('#cardSearch').onkeydown=event=>{if(event.key==='Enter')searchCards()};
$('#exportBtn').onclick=()=>{
  const blob=new Blob([JSON.stringify({app:'CardTrellis',version:1,exportedAt:new Date().toISOString(),collection},null,2)],{type:'application/json'});
  const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='cardtrellis-backup.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);showToast('Backup exported');
};
$('#clearBtn').onclick=()=>{if(confirm('Clear every CardTrellis card saved in this browser?')){collection=[];save();showToast('Collection cleared')}};
window.CardTrellisAddCard=addCard;
window.CardTrellisCardImage=cardImageUrl;
populateCurrencies();
renderAll();
if('serviceWorker' in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').catch(()=>{});
