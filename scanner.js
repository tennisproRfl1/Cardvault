(()=>{
const API='https://api.tcgdex.net/v2/en';
const $=selector=>document.querySelector(selector);
let stream=null,worker=null,busy=false,timer=null,lastText='',lastRun=0;
const start=$('#startCamera'),stop=$('#stopCamera'),video=$('#scannerVideo'),canvas=$('#scannerCanvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
function guide(title,body,kind='normal'){
  $('#guidanceTitle').textContent=title;
  $('#guidanceText').textContent=body;
  const dot=document.querySelector('.guidance-dot');
  if(dot)dot.style.background=kind==='good'?'#5267d8':kind==='warn'?'#b477c4':'#91a0bf';
}
function progress(show,text='',width=0){
  $('#scanProgress').classList.toggle('hidden',!show);
  $('#scanProgressText').textContent=text;
  $('#scanProgressBar').style.width=width+'%';
}
async function loadWorker(){
  if(worker)return worker;
  if(!window.Tesseract)await new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    script.onload=resolve;
    script.onerror=()=>reject(Error('Text recognition library could not load'));
    document.head.appendChild(script);
  });
  worker=await Tesseract.createWorker('eng',1,{logger:message=>{
    if(message.status==='recognizing text')progress(true,'Reading card text',Math.round((message.progress||0)*100));
  }});
  return worker;
}
async function startCamera(){
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera access requires HTTPS and a supported browser.');
    stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1600},height:{ideal:2000}}});
    video.srcObject=stream;
    await video.play();
    $('#cameraStage').classList.add('camera-on');
    start.disabled=true;
    stop.disabled=false;
    guide('Camera is running','Keep one full card inside the frame. The scanner will keep trying.');
    progress(true,'Preparing text recognition',5);
    await loadWorker();
    progress(false);
    guide('Looking for card text','The scanner can work with imperfect lighting.');
    loop();
  }catch(error){
    progress(false);
    guide('Camera could not start',error.message||'Check camera permission and try again.','warn');
  }
}
function stopCamera(){
  clearTimeout(timer);
  if(stream)stream.getTracks().forEach(track=>track.stop());
  stream=null;
  video.srcObject=null;
  $('#cameraStage').classList.remove('camera-on');
  start.disabled=false;
  stop.disabled=true;
  progress(false);
  guide('Camera stopped','Start the camera when ready.');
}
function loop(){
  if(!stream)return;
  timer=setTimeout(async()=>{
    if(!busy&&video.readyState>=2){
      busy=true;
      try{await inspectFrame()}catch{guide('Scan hiccup','Keep the card visible. The scanner will try again.','warn')}
      busy=false;
    }
    loop();
  },2600);
}
function drawVariants(){
  const width=video.videoWidth,height=video.videoHeight;
  if(!width||!height)return null;
  const scale=Math.min(1.35,1500/width);
  canvas.width=Math.round(width*scale);
  canvas.height=Math.round(height*scale);
  ctx.filter='none';
  ctx.drawImage(video,0,0,canvas.width,canvas.height);
  const normal=canvas.toDataURL('image/jpeg',.94);
  const image=ctx.getImageData(0,0,canvas.width,canvas.height);
  const data=image.data;
  let sum=0;
  for(let index=0;index<data.length;index+=4)sum+=.299*data[index]+.587*data[index+1]+.114*data[index+2];
  const mean=sum/(data.length/4),cut=Math.max(95,Math.min(190,mean*.82));
  for(let index=0;index<data.length;index+=4){
    const gray=.299*data[index]+.587*data[index+1]+.114*data[index+2];
    const contrast=Math.max(0,Math.min(255,(gray-118)*1.65+128));
    data[index]=data[index+1]=data[index+2]=contrast;
  }
  ctx.putImageData(image,0,0);
  const enhanced=canvas.toDataURL('image/jpeg',.96);
  for(let index=0;index<data.length;index+=4){
    const gray=.299*data[index]+.587*data[index+1]+.114*data[index+2],value=gray>cut?255:0;
    data[index]=data[index+1]=data[index+2]=value;
  }
  ctx.putImageData(image,0,0);
  return {normal,enhanced,binary:canvas.toDataURL('image/png')};
}
async function inspectFrame(){
  const variants=drawVariants();
  if(!variants)return;
  guide('Reading the card','Trying the original and enhanced text versions.','good');
  const results=[];
  for(const source of [variants.normal,variants.enhanced,variants.binary])results.push(await worker.recognize(source));
  results.sort((a,b)=>(b.data.confidence||0)-(a.data.confidence||0));
  const best=results[0];
  const combined=[...new Set(results.map(result=>result.data.text||'').join('\n').split(/\n/).map(line=>line.trim()).filter(Boolean))].join('\n');
  const confidence=best.data.confidence||0;
  if(!combined.trim()){guide('Still trying to read the card','Tilt it slightly if a reflection crosses the text.','warn');return}
  if(confidence<35)guide('Text is difficult to read','Try a small tilt. CardTrellis will still search the text it recovered.','warn');
  else if(confidence<58)guide('Partial text found','Checking possible card matches.','normal');
  else guide('Checking card database','Text found. Looking for the closest printings.','good');
  if(combined===lastText&&Date.now()-lastRun<6500)return;
  lastText=combined;
  lastRun=Date.now();
  await findMatches(combined,best);
}
function tokens(value){
  return String(value||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,' ').split(/\s+/).filter(token=>token.length>1&&!['pokemon','basic','stage','weakness','resistance','retreat','ability','trainer','illustrator','rule','card','evolves','from','energy'].includes(token));
}
function score(card,text){
  const input=tokens(text);
  const fields=tokens([card.name,card.localId,card.rarity,card.illustrator,card.set?.name,card.category,(card.types||[]).join(' ')].join(' '));
  const name=tokens(card.name);
  let hits=0;
  for(const token of input)if(fields.includes(token))hits++;
  const nameHits=name.filter(token=>input.includes(token)).length;
  return hits+nameHits*5+(name.length&&nameHits===name.length?12:0);
}
function queries(text,best){
  const lines=(best?.data?.lines||[]).map(line=>({text:(line.text||'').trim(),y:line.bbox?.y0??999,height:(line.bbox?.y1??0)-(line.bbox?.y0??0)})).filter(line=>line.text.length>=3&&line.text.length<=36);
  lines.sort((a,b)=>a.y-b.y);
  const top=lines.filter(line=>line.y<canvas.height*.52).sort((a,b)=>b.height-a.height).map(line=>line.text);
  const all=text.split(/\n/).map(line=>line.replace(/[^A-Za-z0-9 -]/g,' ').trim()).filter(line=>line.length>=3&&line.length<=36);
  return [...new Set([...top,...all].map(line=>line.replace(/\s+/g,' ').trim()).filter(line=>tokens(line).length>0))].slice(0,8);
}
async function findMatches(text,best){
  const searchTerms=queries(text,best);
  let briefs=[];
  for(const term of searchTerms){
    try{
      const response=await fetch(API+'/cards?name='+encodeURIComponent(term));
      if(response.ok){
        const cards=await response.json();
        if(Array.isArray(cards))briefs.push(...cards.slice(0,18));
      }
    }catch{}
    if(briefs.length>=65)break;
  }
  const unique=[...new Map(briefs.map(card=>[card.id,card])).values()].slice(0,30);
  if(!unique.length){
    $('#scannerMatches').innerHTML='<div class="info-card"><strong>No database candidates yet</strong><p>Try again or search for the Pokémon name manually.</p></div>';
    guide('No match found yet','The scan was not rejected. You can try again or search manually.','warn');
    return;
  }
  const details=await Promise.all(unique.slice(0,24).map(async brief=>{try{const response=await fetch(API+'/cards/'+encodeURIComponent(brief.id));return response.ok?await response.json():brief}catch{return brief}}));
  const ranked=details.map(card=>({card,score:score(card,text)})).sort((a,b)=>b.score-a.score).slice(0,6);
  $('#scannerMatches').innerHTML=ranked.map(({card,score:rank},index)=>{
    const price=card.pricing?.cardmarket?.trend??card.pricing?.cardmarket?.avg??null;
    const image=window.CardTrellisCardImage?.(card,'low')||'';
    const artwork=image?'<img class="card-art" src="'+safe(image)+'" data-fallback="'+safe(window.CardTrellisCardImage(card,'high'))+'" alt="'+safe(card.name)+' card artwork" loading="lazy">':'<div class="card-art artwork">No artwork available</div>';
    return '<div class="result-card">'+artwork+'<div class="result-meta"><strong>'+safe(card.name)+'</strong><p>'+safe(card.set?.name||'Set unavailable')+' · #'+safe(card.localId||'?')+'<br>'+safe(card.rarity||'Rarity unavailable')+' · '+safe(card.illustrator||'Illustrator unavailable')+'</p><span class="price">'+(price===null?'No EUR price':'Cardmarket trend '+price.toFixed(2)+' EUR')+'</span></div><button class="add-button" type="button" data-scan-index="'+index+'" '+(image?'':'disabled')+'>'+(image?'Review & add':'No image')+'</button></div>';
  }).join('');
  const rankedCards=ranked.map(item=>item.card);
  $('#scannerMatches').querySelectorAll('[data-scan-index]').forEach(button=>button.onclick=()=>window.CardTrellisAddCard?.(rankedCards[Number(button.dataset.scanIndex)]));
  guide('Possible matches found','Check the card name, set and collector number before adding it.','good');
  $('#scannerMatches').querySelectorAll('img[data-fallback]').forEach(image=>image.addEventListener('error',()=>{
    if(image.dataset.fallbackTried!=='yes'){image.dataset.fallbackTried='yes';image.src=image.dataset.fallback}
  }));
}
function safe(value){return String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))}
start.onclick=startCamera;
stop.onclick=stopCamera;
document.addEventListener('visibilitychange',()=>{if(document.hidden&&stream)stopCamera()});
window.addEventListener('pagehide',stopCamera);
})();