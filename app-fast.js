const API='https://api.tcgdex.net/v2/en';
const RATES_API='https://api.frankfurter.dev/v1/latest?base=EUR';
const STORAGE_KEY=window.CARDTRELLIS_STORAGE_KEY_OVERRIDE||'cardtrellis_collection_v1';
const CURRENCY_KEY='cardtrellis_currency';
const RATES_KEY='cardtrellis_live_rates_v1';
const SETS_KEY='cardtrellis_set_catalog_v1';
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
let setCatalog=loadSetCatalogCache();
let rateState=loadRateState();
let toastTimer;
let activeSearchController=null;

function loadCollection(){
  try{
    const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]');
    return Array.isArray(saved)?saved.filter(card=>card&&card.id&&card.image):[];
  }catch{return []}
}
function loadRateState(){
  try{
    const saved=JSON.parse(localStorage.getItem(RATES_KEY)||'null');
    if(saved?.rates&&typeof saved.rates==='object'){
      Object.entries(saved.rates).forEach(([code,value])=>{if(currencies[code]&&Number.isFinite(Number(value)))currencies[code].rate=Number(value)});
      return {live:true,updatedAt:saved.updatedAt||null};
    }
  }catch{}
  return {live:false,updatedAt:null};
}
function loadSetCatalogCache(){
  try{
    const saved=JSON.parse(localStorage.getItem(SETS_KEY)||'[]');
    return new Map(Array.isArray(saved)?saved.map(item=>[item.id||item.name,item]):[]);
  }catch{return new Map()}
}
function save(){localStorage.setItem(STORAGE_KEY,JSON.stringify(collection));renderAll()}
function esc(value){return String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))}
function showToast(message){const node=$('#toast');node.textContent=message;node.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>node.classList.remove('show'),2400)}
function go(viewId){$$('.view').forEach(view=>view.classList.toggle('active',view.id===viewId));$$('.tab').forEach(tab=>tab.classList.toggle('active',tab.dataset.tab===viewId));window.scrollTo({top:0,behavior:'smooth'})}
function cardImageUrl(card,quality='high'){
  const base=typeof card?.image==='string'?card.image.replace(/\/+$/,''):'';
  if(/\.(png|webp|jpe?g)(\?|$)/i.test(base))return base;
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
  return new Intl.NumberFormat(undefined,{style:'currency',currency:selectedCurrency,maximumFractionDigits:selectedCurrency==='JPY'||selectedCurrency==='KRW'?0:2}).format(eur*config.rate);
}
function rowHTML(card){
  return '<div class="card-row" data-card-row="'+esc(card.key)+'">'+storedImageMarkup(card)+'<div class="card-info"><strong>'+esc(card.name)+'</strong><small>'+esc(card.setName||'Unknown set')+' · #'+esc(card.localId||'?')+'<br>'+esc(card.variant||'normal')+' · Qty '+String(card.quantity||1)+'</small><button class="mini-button details-button" type="button" data-details="'+esc(card.key)+'">Details</button></div><div class="card-price">'+money(card.price)+'</div><button class="mini-button" type="button" data-remove="'+esc(card.key)+'">Remove</button></div>';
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
  populateCollectionSetFilter();
  renderCollection();
  renderSets();
  wireImageFallbacks($('#recentCards'));
  $$('[data-tab]').forEach(button=>button.onclick=()=>go(button.dataset.tab));
}
function wireRowActions(root){
  if(!root)return;
  root.querySelectorAll('[data-remove]').forEach(button=>button.onclick=()=>{collection=collection.filter(card=>card.key!==button.dataset.remove);save();showToast('Card removed')});
  root.querySelectorAll('[data-details]').forEach(button=>button.onclick=()=>openCardDetails(button.dataset.details));
}
function renderCollection(){
  const query=($('#collectionFilter')?.value||'').trim().toLowerCase();
  const sort=($('#collectionSort')?.value||'recent');
  const setFilter=$('#collectionSetFilter')?.value||'all';
  const matches=collection.filter(card=>{
    const haystack=(card.name+' '+card.setName+' '+card.localId).toLowerCase();
    return haystack.includes(query)&&(setFilter==='all'||card.setName===setFilter);
  }).sort((left,right)=>{
    if(sort==='name')return (left.name||'').localeCompare(right.name||'');
    if(sort==='value')return (Number(right.price)||0)*(right.quantity||1)-(Number(left.price)||0)*(left.quantity||1);
    return String(right.addedAt||'').localeCompare(String(left.addedAt||''));
  });
  $('#collectionCards').innerHTML=matches.length?matches.map(rowHTML).join(''):'<div class="empty-mark">+</div><strong>'+(collection.length?'No matching cards':'No cards saved yet')+'</strong><p>'+(collection.length?'Try another search or filter.':'Search the card database to add your first card.')+'</p>';
  wireRowActions($('#collectionCards'));
  wireImageFallbacks($('#collectionCards'));
}
function populateCollectionSetFilter(){
  const select=$('#collectionSetFilter');
  if(!select)return;
  const previous=select.value||'all';
  const sets=[...new Set(collection.map(card=>card.setName).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  select.innerHTML='<option value="all">All sets</option>'+sets.map(set=>'<option value="'+esc(set)+'">'+esc(set)+'</option>').join('');
  select.value=sets.includes(previous)?previous:'all';
}
function renderSets(){
  const box=$('#setsSummary');
  if(!box)return;
  const groups=new Map();
  collection.forEach(card=>{
    const name=card.setName||'Unknown set';
    const id=card.setId||card.id?.split('/')[0]||name;
    const group=groups.get(id)||{id,name,unique:0,copies:0};
    group.unique+=1;group.copies+=card.quantity||1;groups.set(id,group);
  });
  const sets=[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name));
  box.className='set-list'+(sets.length?'':' empty-state');
  box.innerHTML=sets.length?sets.map(group=>{
    const target=setCatalog.get(group.id)||setCatalog.get(group.name);
    const total=Number(target?.cardCount?.total||target?.cardCount||target?.total||0);
    const percent=total?Math.min(100,Math.round(group.unique/total*100)):0;
    const progressLabel=total?percent+'% complete':(setCatalog.size?'Catalogue entry unavailable':'Loading catalogue');
    return '<article class="set-card"><div class="set-card-top"><div><strong>'+esc(group.name)+'</strong><small>'+group.unique+' unique card'+(group.unique===1?'':'s')+' saved'+(total?' of '+total:'')+'</small></div><span class="set-count">'+progressLabel+'</span></div><div class="progress-track" aria-label="'+esc(group.name)+' progress"><i style="width:'+percent+'%"></i></div><p class="set-note">'+(total?'Set progress is based on the TCGdex catalogue.':'Set catalogue target is still loading or unavailable.')+'</p></article>';
  }).join(''):'<div class="empty-mark">+</div><strong>No sets represented yet</strong><p>Add a real card to start a set group.</p>';
}
async function loadSetCatalog(){
  if(setCatalog.size){renderSets();return}
  const ids=[...new Set(collection.map(card=>card.setId||card.id?.split('/')[0]).filter(Boolean))];
  try{
    const response=await fetch(API+'/sets');
    if(response.ok){
      const sets=await response.json();
      if(Array.isArray(sets)){
        setCatalog=new Map(sets.map(set=>[set.id||set.name,set]));
        sets.forEach(set=>{if(set.name)setCatalog.set(set.name,set)});
        localStorage.setItem(SETS_KEY,JSON.stringify(sets));
      }
    }
  }catch{}
  for(const id of ids){
    const current=setCatalog.get(id);
    if(current?.cardCount?.total||current?.cardCount||current?.total)continue;
    try{
      const response=await fetch(API+'/sets/'+encodeURIComponent(id));
      if(!response.ok)continue;
      const set=await response.json();
      if(set?.id||set?.name){
        setCatalog.set(set.id||id,set);
        if(set.name)setCatalog.set(set.name,set);
      }
    }catch{}
  }
  renderSets();
}
async function refreshLiveRates(){
  try{
    const response=await fetch(RATES_API);
    if(!response.ok)throw Error('rate provider unavailable');
    const payload=await response.json();
    const rates={EUR:1};
    Object.keys(currencies).forEach(code=>{if(code!=='EUR'&&Number.isFinite(Number(payload.rates?.[code])))rates[code]=Number(payload.rates[code])});
    Object.entries(rates).forEach(([code,value])=>{currencies[code].rate=value});
    const updatedAt=payload.date||new Date().toISOString();
    localStorage.setItem(RATES_KEY,JSON.stringify({rates,updatedAt}));
    rateState={live:true,updatedAt};
  }catch{rateState={...rateState,live:false}}
  renderRateStatus();
  renderAll();
}
async function refreshMarketReferences(){
  const records=collection.slice();
  let refreshed=0;
  for(const record of records){
    try{
      const response=await fetch(API+'/cards/'+encodeURIComponent(record.id));
      if(!response.ok)continue;
      const card=await response.json();
      const price=priceFor(card);
      if(price!==null){record.price=price;record.pricingUpdatedAt=new Date().toISOString();record.pricingSource='TCGdex / Cardmarket';refreshed++}
      record.setId=record.setId||card.set?.id||record.id?.split('/')[0]||'';
    }catch{}
  }
  localStorage.setItem(STORAGE_KEY,JSON.stringify(collection));
  renderAll();
  renderMarketStatus(refreshed);
  return refreshed;
}
function renderRateStatus(){
  const status=$('#rateDataStatus'),value=$('#rateDataValue');
  if(!status||!value)return;
  if(rateState.live){status.textContent='Frankfurter/ECB reference updated '+(rateState.updatedAt||'');status.className='data-fresh';value.textContent='Live reference';value.className='setting-value data-fresh'}
  else{status.textContent='Provider unavailable; using last saved or fallback rates';status.className='data-fallback';value.textContent='Fallback';value.className='setting-value data-fallback'}
}
function renderMarketStatus(count=null){
  const status=$('#marketDataStatus'),value=$('#marketDataValue');
  if(!status||!value)return;
  const latest=collection.map(card=>card.pricingUpdatedAt).filter(Boolean).sort().pop();
  status.textContent=count===null?(latest?'Last refreshed '+latest:'TCGdex/Cardmarket references on search'):(count+' card reference'+(count===1?'':'s')+' refreshed');
  value.textContent=latest?'Updated':'Reference';
}
function openCardDetails(key){
  const card=collection.find(item=>item.key===key);
  const modal=$('#cardDetailModal');
  if(!card||!modal)return;
  modal.querySelector('[data-modal-content]').innerHTML='<div class="modal-head"><h2>'+esc(card.name)+'</h2><button class="modal-close" id="modalClose" type="button" aria-label="Close">×</button></div><div class="detail-layout">'+storedImageMarkup(card)+'<div class="detail-copy"><strong>'+esc(card.setName||'Unknown set')+'</strong><p>Review the saved printing and your personal collection notes.</p><div class="detail-meta"><div class="detail-field"><span>Collector no.</span><strong>'+esc(card.localId||'—')+'</strong></div><div class="detail-field"><span>Rarity</span><strong>'+esc(card.rarity||'—')+'</strong></div><div class="detail-field"><span>Illustrator</span><strong>'+esc(card.illustrator||'—')+'</strong></div><div class="detail-field"><span>Reference value</span><strong>'+money(card.price)+'</strong></div></div></div></div><div class="detail-editor"><label>Condition<select data-detail-field="condition"><option value="unknown">Not graded</option><option value="near-mint">Near mint</option><option value="excellent">Excellent</option><option value="played">Played</option></select></label><label>Variant<select data-detail-field="variant"><option value="normal">Normal</option><option value="holo">Holo</option><option value="reverse-holo">Reverse holo</option><option value="first-edition">First edition</option></select></label></div><button class="primary-button full-button" type="button" data-modal-add>Another copy</button>';
  const condition=modal.querySelector('[data-detail-field="condition"]');
  const variant=modal.querySelector('[data-detail-field="variant"]');
  condition.value=card.condition||'unknown';variant.value=card.variant||'normal';
  [condition,variant].forEach(field=>field.onchange=()=>{card[field.dataset.detailField]=field.value;localStorage.setItem(STORAGE_KEY,JSON.stringify(collection));renderAll();showToast('Card details updated')});
  modal.querySelector('[data-modal-add]').onclick=()=>addCard(card);
  modal.querySelector('#modalClose').onclick=closeCardDetails;
  modal.classList.remove('hidden');
  wireImageFallbacks(modal);
}
function closeCardDetails(){const modal=$('#cardDetailModal');if(modal)modal.classList.add('hidden')}
function importBackup(file){
  if(!file)return;
  file.text().then(raw=>{
    const parsed=JSON.parse(raw);
    const incoming=Array.isArray(parsed)?parsed:parsed.collection;
    if(!Array.isArray(incoming))throw new Error('invalid backup');
    const valid=incoming.filter(card=>card&&card.id&&card.name&&(card.image||card.imageUrl)).map(card=>({...card,key:card.key||card.id+'|'+(card.variant||'normal'),image:card.image||card.imageUrl,setId:card.setId||card.id.split('/')[0]||'',quantity:Math.max(1,Number(card.quantity)||1),source:'imported-backup'}));
    if(!valid.length)throw new Error('empty backup');
    const byKey=new Map(collection.map(card=>[card.key,card]));
    valid.forEach(card=>{const existing=byKey.get(card.key);if(existing)existing.quantity=(existing.quantity||1)+card.quantity;else{byKey.set(card.key,card);collection.push(card)}});
    localStorage.setItem(STORAGE_KEY,JSON.stringify(collection));renderAll();showToast(valid.length+' card record'+(valid.length===1?'':'s')+' restored');
  }).catch(()=>showToast('That file is not a valid CardTrellis backup'));
}
async function searchCards(){
  const query=$('#cardSearch').value.trim();
  if(query.length<2){showToast('Enter at least two characters');return}
  activeSearchController?.abort();
  const controller=new AbortController();
  activeSearchController=controller;
  const box=$('#searchResults');
  box.innerHTML='<div class="empty-state compact"><strong>Searching</strong><p>Loading card records and artwork.</p></div>';
  try{
    let briefs;
    if(window.CardTrellisCatalogue){
      const cards=await window.CardTrellisCatalogue(),term=query.toLowerCase();
      briefs=cards.filter(card=>card.name.toLowerCase().includes(term))
        .sort((a,b)=>Number(b.name.toLowerCase()===term)-Number(a.name.toLowerCase()===term)).slice(0,24);
    }else{
      const response=await fetch(API+'/cards?name='+encodeURIComponent(query)+'&pagination:itemsPerPage=24',{signal:controller.signal});
      if(!response.ok)throw new Error('search failed');
      briefs=await response.json();
    }
    if(!Array.isArray(briefs)||!briefs.length){box.innerHTML='<div class="empty-state compact"><strong>No cards found</strong><p>Try a different spelling.</p></div>';return}
    const details=briefs.slice(0,24);
    if(controller.signal.aborted)return;
    box.innerHTML=details.map((card,index)=>{
      const price=priceFor(card);
      const hasArtwork=Boolean(cardImageUrl(card,'low'));
      return '<div class="result-card">'+cardImageMarkup(card)+'<div class="result-meta"><strong>'+esc(card.name)+'</strong><p>'+esc(card.set?.name||'Set unavailable')+' · #'+esc(card.localId||'?')+'<br>'+esc(card.rarity||'Rarity not listed')+'</p><span class="price">'+(price===null?'No EUR price':'Cardmarket trend '+money(price))+'</span></div><button class="add-button" type="button" data-result-index="'+index+'" '+(hasArtwork?'':'disabled')+'>'+(hasArtwork?'Add':'No image')+'</button></div>';
    }).join('');
    box.querySelectorAll('[data-result-index]').forEach(button=>button.onclick=()=>{
      const card=details[Number(button.dataset.resultIndex)];addCard(card);
      window.CardTrellisResolveCard?.(card).then(updated=>window.CardTrellisUpdateCard?.(updated)).catch(()=>{});
    });
    wireImageFallbacks(box);
  }catch(error){
    if(error.name==='AbortError')return;
    box.innerHTML='<div class="empty-state compact"><strong>Database unavailable</strong><p>Check your connection and try again.</p></div>';
  }finally{
    if(activeSearchController===controller)activeSearchController=null;
  }
}
function addCard(card){
  const image=cardImageUrl(card,'high')||cardImageUrl(card,'low');
  if(!image){showToast('This record has no card artwork yet');return}
  const key=card.id+'|normal';
  const existing=collection.find(item=>item.key===key);
  if(existing){existing.quantity=(existing.quantity||1)+1;save();showToast('Another copy added');return}
  collection.push({key,id:card.id,name:card.name,localId:card.localId||'',setId:card.set?.id||card.id?.split('/')[0]||'',setName:card.set?.name||'',rarity:card.rarity||'',illustrator:card.illustrator||'',image,price:priceFor(card),pricingUpdatedAt:new Date().toISOString(),pricingSource:'TCGdex / Cardmarket',quantity:1,variant:'normal',source:'user-search-or-scan',addedAt:new Date().toISOString()});
  save();
  showToast(card.name+' added');
}
function setupPhotoCapture(){
  const button=$('#captureCardBtn'),input=$('#captureInput'),preview=$('#capturePreview'),image=$('#captureImage'),status=$('#visualStatus');
  if(!button||!input)return;
  button.onclick=()=>input.click();
  input.onchange=async event=>{
    const file=event.target.files?.[0];
    if(!file)return;
    const url=URL.createObjectURL(file);
    image.src=url;
    preview.classList.remove('hidden');
    status.textContent='Photo captured locally. Reading the card and checking possible matches.';
    if(window.CardTrellisRecognizeImage){
      try{
        await window.CardTrellisRecognizeImage(file);
        status.textContent='Photo processed locally. Review the matches below before adding a card.';
      }catch(error){
        status.textContent=error.message||'Photo recognition could not complete. Try the live camera or manual search.';
      }
    }else{
      status.textContent='Photo preview ready. Start the camera or manual search after the scanner loads.';
    }
    showToast('Card photo captured locally');
  };
}
function configureSyncFoundation(){
  const status=$('#syncStatus'),email=$('#syncEmail'),button=$('#syncAccountBtn');
  if(status)status.textContent=window.CardTrellisSync?.status?.()||'Account sync is not configured.';
  if(!button)return;
  button.onclick=async()=>{
    try{
      const message=await window.CardTrellisSync?.connect(email?.value.trim(),()=>collection);
      if(message){status.textContent=message;showToast('Sign-in link requested')}
    }catch(error){status.textContent=error.message||'Account sync is not ready yet.';showToast('Sync setup needs attention')}
  };
}
function populateCurrencies(){
  const select=$('#currencySelect');
  select.innerHTML=Object.entries(currencies).map(([code,item])=>'<option value="'+code+'">'+code+' · '+item.label+'</option>').join('');
  select.value=selectedCurrency;
  renderRateStatus();
  renderMarketStatus();
  select.onchange=()=>{selectedCurrency=select.value;localStorage.setItem(CURRENCY_KEY,selectedCurrency);renderAll();showToast('Currency updated')};
}
$('#settingsBtn').onclick=()=>go('settingsView');
$('#collectionFilter').oninput=renderCollection;
$('#collectionSort').onchange=renderCollection;
$('#collectionSetFilter').onchange=renderCollection;
$('#setsViewBtn').onclick=()=>go('setsView');
$('#refreshDataBtn').onclick=async()=>{showToast('Refreshing market data');await refreshLiveRates();const count=await refreshMarketReferences();showToast(count+' market reference'+(count===1?'':'s')+' refreshed')};
$('#searchBtn').onclick=searchCards;
$('#cardSearch').onkeydown=event=>{if(event.key==='Enter')searchCards()};
$('#exportBtn').onclick=()=>{
  const blob=new Blob([JSON.stringify({app:'CardTrellis',version:1,exportedAt:new Date().toISOString(),collection},null,2)],{type:'application/json'});
  const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='cardtrellis-backup.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);showToast('Backup exported');
};
$('#importBtn').onclick=()=>$('#importInput').click();
$('#importInput').onchange=event=>{importBackup(event.target.files?.[0]);event.target.value=''};
$('#clearBtn').onclick=()=>{if(confirm('Clear every CardTrellis card saved in this browser?')){collection=[];save();showToast('Collection cleared')}};
$('#cardDetailModal').onclick=event=>{if(event.target.id==='cardDetailModal')closeCardDetails()};
window.CardTrellisAddCard=addCard;
window.CardTrellisUpdateCard=card=>{
  const record=collection.find(item=>item.id===card.id);
  if(!record)return;
  const price=priceFor(card);
  if(price!==null){record.price=price;record.pricingUpdatedAt=new Date().toISOString();record.pricingSource='TCGdex / Cardmarket'}
  if(card.set?.name)record.setName=card.set.name;
  if(card.rarity)record.rarity=card.rarity;
  save();
};
window.CardTrellisCardImage=cardImageUrl;
window.CardTrellisCollection=()=>collection;
window.CardTrellisSync?.setCollectionProvider(()=>collection);
populateCurrencies();
setupPhotoCapture();
configureSyncFoundation();
renderAll();
refreshLiveRates();
loadSetCatalog();
if('serviceWorker' in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').catch(()=>{});
