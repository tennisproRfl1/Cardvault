(()=>{
const API='https://api.tcgdex.net/v2/en', $=s=>document.querySelector(s);
let stream=null,worker=null,busy=false,timer=null,lastText='',lastRun=0;
const start=$('#startCamera'),stop=$('#stopCamera'),video=$('#scannerVideo'),canvas=$('#scannerCanvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
function guide(title,body,kind='normal'){
 $('#guidanceTitle').textContent=title;$('#guidanceText').textContent=body;
 const dot=document.querySelector('.guidance-dot');if(dot)dot.style.background=kind==='good'?'#53a875':kind==='warn'?'#d18c48':'#b89a56';
}
function progress(show,text='',width=0){$('#scanProgress').classList.toggle('hidden',!show);$('#scanProgressText').textContent=text;$('#scanProgressBar').style.width=width+'%'}
async function loadWorker(){
 if(worker)return worker;
 if(!window.Tesseract)await new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';s.onload=ok;s.onerror=()=>no(Error('Text recognition library could not load'));document.head.appendChild(s)});
 worker=await Tesseract.createWorker('eng',1,{logger:m=>{if(m.status==='recognizing text')progress(true,'Reading card text…',Math.round((m.progress||0)*100))}});
 return worker;
}
async function startCamera(){
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera access requires HTTPS and a supported browser.');
  stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1600},height:{ideal:2000}}});
  video.srcObject=stream;await video.play();$('#cameraStage').classList.add('camera-on');start.disabled=true;stop.disabled=false;
  guide('Camera is running','Place one full card in the frame. The scanner will keep trying even if the image is imperfect.');
  progress(true,'Preparing on-device text recognition…',5);await loadWorker();progress(false);
  guide('Looking for card text','Keep the card reasonably steady. You do not need perfect lighting or exact positioning.');
  loop();
 }catch(e){progress(false);guide('Camera could not start',e.message||'Check camera permission and try again.','warn')}
}
function stopCamera(){clearTimeout(timer);if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;$('#cameraStage').classList.remove('camera-on');start.disabled=false;stop.disabled=true;progress(false);guide('Camera stopped','Start the camera when ready.')}
function loop(){if(!stream)return;timer=setTimeout(async()=>{if(!busy&&video.readyState>=2){busy=true;try{await inspectFrame()}catch(e){guide('Scan hiccup','Keep the card visible. The scanner will try again.','warn')}busy=false}loop()},2600)}
function drawVariants(){
 const vw=video.videoWidth,vh=video.videoHeight;if(!vw||!vh)return false;
 const scale=Math.min(1.35,1500/vw);canvas.width=Math.round(vw*scale);canvas.height=Math.round(vh*scale);
 ctx.filter='none';ctx.drawImage(video,0,0,canvas.width,canvas.height);
 const normal=canvas.toDataURL('image/jpeg',.94);
 const image=ctx.getImageData(0,0,canvas.width,canvas.height),d=image.data;
 let sum=0;for(let i=0;i<d.length;i+=4)sum+=(.299*d[i]+.587*d[i+1]+.114*d[i+2]);
 const mean=sum/(d.length/4),cut=Math.max(95,Math.min(190,mean*.82));
 for(let i=0;i<d.length;i+=4){
  const gray=.299*d[i]+.587*d[i+1]+.114*d[i+2];
  const contrast=Math.max(0,Math.min(255,(gray-118)*1.65+128));
  d[i]=d[i+1]=d[i+2]=contrast;
 }
 ctx.putImageData(image,0,0);const enhanced=canvas.toDataURL('image/jpeg',.96);
 for(let i=0;i<d.length;i+=4){const gray=.299*d[i]+.587*d[i+1]+.114*d[i+2],v=gray>cut?255:0;d[i]=d[i+1]=d[i+2]=v}
 ctx.putImageData(image,0,0);const binary=canvas.toDataURL('image/png');
 return {normal,enhanced,binary};
}
async function inspectFrame(){
 const variants=drawVariants();if(!variants)return;
 guide('Reading the card','Trying the original image and enhanced text versions.','good');
 const results=[];
 for(const src of [variants.normal,variants.enhanced,variants.binary]){
  const r=await worker.recognize(src);results.push(r);
 }
 results.sort((a,b)=>(b.data.confidence||0)-(a.data.confidence||0));
 const best=results[0],text=results.map(r=>r.data.text||'').join('\n'),confidence=best.data.confidence||0;
 const combined=[...new Set(text.split(/\n/).map(x=>x.trim()).filter(Boolean))].join('\n');
 if(!combined.trim()){
  guide('Still trying to read the card','Try holding it steady and tilting it slightly if a light reflection crosses the text.','warn');return;
 }
 if(confidence<35)guide('Text is difficult to read','Try a small tilt to reduce reflections. CardVault will still search the text it recovered.','warn');
 else if(confidence<58)guide('Partial text found','The scan is not perfect, but CardVault is checking possible matches.','normal');
 else guide('Checking card database','Text found. Looking for the closest Pokémon card printings.','good');
 if(combined===lastText&&Date.now()-lastRun<6500)return;
 lastText=combined;lastRun=Date.now();
 await findMatches(combined,best);
}
function tokens(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,' ').split(/\s+/).filter(x=>x.length>1&&!['pokemon','basic','stage','weakness','resistance','retreat','ability','trainer','illustrator','rule','card','evolves','from','energy'].includes(x))}
function score(card,ocr){
 const t=tokens(ocr),name=tokens(card.name),fields=tokens([card.name,card.localId,card.rarity,card.illustrator,card.set?.name,card.category,(card.types||[]).join(' ')].join(' '));
 let hit=0;for(const x of t)if(fields.includes(x))hit++;
 const nameHit=name.filter(x=>t.includes(x)).length;
 const nameBonus=nameHit?nameHit*5:0;
 const exact=name.length&&nameHit===name.length?12:0;
 return hit+nameBonus+exact;
}
function makeQueries(text,best){
 const raw=(best?.data?.lines||[]).map(l=>({text:(l.text||'').trim(),y:l.bbox?.y0??999,h:(l.bbox?.y1??0)-(l.bbox?.y0??0)})).filter(x=>x.text.length>=3&&x.text.length<=36);
 raw.sort((a,b)=>a.y-b.y);
 const top=raw.filter(x=>x.y<canvas.height*.52).sort((a,b)=>b.h-a.h).map(x=>x.text);
 const all=text.split(/\n/).map(x=>x.replace(/[^A-Za-z0-9 -]/g,' ').trim()).filter(x=>x.length>=3&&x.length<=36);
 const queries=[...top,...all].map(x=>x.replace(/\s+/g,' ').trim()).filter(x=>tokens(x).length>0);
 return [...new Set(queries)].slice(0,8);
}
async function findMatches(text,best){
 const queries=makeQueries(text,best);let briefs=[];
 for(const q of queries){
  try{const r=await fetch(API+'/cards?name='+encodeURIComponent(q));if(r.ok){const a=await r.json();if(Array.isArray(a))briefs.push(...a.slice(0,18))}}catch{}
  if(briefs.length>=65)break;
 }
 const unique=[...new Map(briefs.map(x=>[x.id,x])).values()].slice(0,30);
 if(!unique.length){
  $('#scannerMatches').innerHTML='<div class="scanner-empty"><strong>No database candidates yet</strong><p>CardVault read some text but could not find a matching name. Try moving the card into brighter, even light, or use manual search.</p></div>';
  guide('No match found yet','The scan was not rejected. Try again or search for the Pokémon name manually.','warn');return;
 }
 const details=await Promise.all(unique.slice(0,24).map(async b=>{try{const r=await fetch(API+'/cards/'+encodeURIComponent(b.id));return r.ok?await r.json():b}catch{return b}}));
 const ranked=details.map(card=>({card,score:score(card,text)})).sort((a,b)=>b.score-a.score).slice(0,6);
 $('#scannerMatches').innerHTML=ranked.map(({card,score:s})=>{
  const p=card.pricing?.cardmarket?.trend??card.pricing?.cardmarket?.avg??null;
  return '<div class="scanner-result"><img src="'+(card.image?card.image+'/low.webp':'')+'" alt=""><div class="scanner-result-info"><strong>'+safe(card.name)+'</strong><p>'+safe(card.set?.name||'Set unavailable')+' · #'+safe(card.localId||'?')+'<br>'+safe(card.rarity||'Rarity unavailable')+' · '+safe(card.illustrator||'Illustrator unavailable')+'</p><small>'+(p===null?'No EUR price':'Cardmarket trend €'+Number(p).toFixed(2))+' · Candidate score '+s+'</small></div><button data-scan-add="'+safe(card.id)+'">Review & add</button></div>'
 }).join('');
 ranked.forEach(({card})=>{const b=document.querySelector('[data-scan-add="'+CSS.escape(card.id)+'"]');if(b)b.addEventListener('click',()=>window.CardVaultAddCard?.(card))});
 guide('Possible matches found','Check the card name, set and collector number before adding it.','good');
}
function safe(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
start.addEventListener('click',startCamera);stop.addEventListener('click',stopCamera);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&stream)stopCamera()});window.addEventListener('pagehide',stopCamera);
})();