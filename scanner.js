(()=> {
const API='https://api.tcgdex.net/v2/en';
const VISION_PROXY=window.CARDTRELLIS_VISION_PROXY||'';
const $=selector=>document.querySelector(selector);
let stream=null,worker=null,busy=false,timer=null,lastText='',lastRun=0,candidateHistory=[],visionBusy=false,lastVisionAt=0;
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
function hasStableCandidate(card,rank){
  const key=card?.id||card?.name;
  if(!key)return false;
  candidateHistory=[...candidateHistory.filter(item=>Date.now()-item.at<9000),{key,card,rank,at:Date.now()}].slice(-5);
  const recent=candidateHistory.filter(item=>item.key===key);
  return recent.length>=2&&rank>=8;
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
    guide('Camera is running','Place one card inside the frame. Recognition runs automatically—there is no shutter.','good');
    progress(true,'Preparing text recognition',5);
    await loadWorker();
    progress(false);
    guide('Looking for card text','Keep the card steady and fill most of the frame.');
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
  candidateHistory=[];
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
  },900);
}
function drawVariants(){
  const width=video.videoWidth,height=video.videoHeight;
  if(!width||!height)return null;
  const cropX=Math.round(width*.10),cropY=Math.round(height*.08);
  const cropWidth=Math.round(width*.80),cropHeight=Math.round(height*.84);
  const scale=Math.min(1.45,1800/cropWidth);
  canvas.width=Math.max(1,Math.round(cropWidth*scale));
  canvas.height=Math.max(1,Math.round(cropHeight*scale));
  ctx.filter='none';
  ctx.drawImage(video,cropX,cropY,cropWidth,cropHeight,0,0,canvas.width,canvas.height);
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
async function identifyWithVision(dataUrl){
  if(!VISION_PROXY)return null;
  const blob=await (await fetch(dataUrl)).blob();
  const form=new FormData();
  form.append('image',blob,'card.jpg');
  form.append('games','pokemon');
  const response=await fetch(VISION_PROXY,{method:'POST',body:form});
  if(!response.ok)throw Error('Vision provider returned '+response.status);
  const payload=await response.json();
  const raw=payload?.data?.[0]||payload?.card||payload?.cards?.[0]||payload;
  const name=raw?.name||raw?.translation?.en?.name;
  if(!name)return null;
  const number=String(raw?.number||raw?.localId||raw?.printed_number||'').split('/')[0];
  const response2=await fetch(API+'/cards?name='+encodeURIComponent(name));
  const candidates=response2.ok?await response2.json():[];
  const card=(Array.isArray(candidates)?candidates:[]).find(item=>number&&String(item.localId)===number)||candidates?.[0];
  if(!card)return null;
  return {card,confidence:Number(raw?.confidence||raw?.score||0),source:'Scrydex Vision'};
}
async function inspectFrame(){
  const variants=drawVariants();
  if(!variants)return;
  if(VISION_PROXY&&!visionBusy&&Date.now()-lastVisionAt>1400){
    visionBusy=true;
    lastVisionAt=Date.now();
    try{
      const vision=await identifyWithVision(variants.normal);
      if(vision){
        renderMatches([{card:vision.card,score:Math.max(vision.confidence,20)}],true,vision.source);
        guide('Card recognised automatically','Confirm the name, set and number before adding it.','good');
        return;
      }
    }catch{guide('Vision provider unavailable','Using the local browser fallback while the provider reconnects.','warn')}
    finally{visionBusy=false}
  }
  guide('Reading the card','Trying the focused card region and enhanced text versions.','good');
  const results=[await worker.recognize(variants.normal)];
  if((results[0].data.confidence||0)<68)results.push(await worker.recognize(variants.enhanced));
  if((results[0].data.confidence||0)<45)results.push(await worker.recognize(variants.binary));
  const best=results[0];
  const combined=[...new Set(results.map(result=>result.data.text||'').join('\n').split(/\n/).map(line=>line.trim()).filter(Boolean))].join('\n');
  const confidence=best.data.confidence||0;
  if(!combined.trim()){guide('Still trying to read the card','Tilt it slightly if a reflection crosses the text.','warn');return}
  if(confidence<35)guide('Text is difficult to read','Try a small tilt. CardTrellis will still search the recovered text.','warn');
  else if(confidence<58)guide('Partial text found','Checking possible card matches.','normal');
  else guide('Checking card database','Text found. Looking for the closest printings.','good');
  if(combined===lastText&&Date.now()-lastRun<1600)return;
  lastText=combined;
  lastRun=Date.now();
  await findMatches(combined,best);
}
function tokens(value){
  return String(value||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]/g,' ').split(/\s+/).filter(token=>token.length>1&&!['pokemon','basic','stage','weakness','resistance','retreat','ability','trainer','illustrator','rule','card','evolves','from','energy'].includes(token));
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
  const lines=(best?.data?.lines||[]).map(line=>({text:(line.text||'').trim(),y:line.bbox?.y0??999,height:(line.bbox?.y1??0)-(line.bbox?.y0??0)})).filter(line=>line.text.length>=2&&line.text.length<=36);
  lines.sort((a,b)=>a.y-b.y);
  const top=lines.filter(line=>line.y<canvas.height*.52).sort((a,b)=>b.height-a.height).map(line=>line.text);
  const all=text.split(/\n/).map(line=>line.replace(/[^A-Za-z0-9 -]/g,' ').trim()).filter(line=>line.length>=2&&line.length<=36);
  const wordVariants=all.flatMap(line=>tokens(line).filter(token=>token.length>=3&&!/^\d+$/.test(token)).flatMap(token=>[token,token.replace(/1/g,'l'),token.replace(/0/g,'o'),token.replace(/5/g,'s'),token.replace(/8/g,'b')]));
  return [...new Set([...top,...all,...wordVariants].map(line=>line.replace(/\s+/g,' ').trim()).filter(line=>tokens(line).length>0))].slice(0,10);
}
async function findMatches(text,best){
  const searchTerms=queries(text,best);
  const responses=await Promise.all(searchTerms.map(async term=>{
    try{
      const response=await fetch(API+'/cards?name='+encodeURIComponent(term));
      return response.ok?await response.json():[];
    }catch{return []}
  }));
  const briefs=responses.flatMap(cards=>Array.isArray(cards)?cards.slice(0,18):[]);
  const unique=[...new Map(briefs.map(card=>[card.id,card])).values()].slice(0,30);
  if(!unique.length){
    $('#scannerMatches').innerHTML='<div class="info-card"><strong>No database candidates yet</strong><p>Try again or search for the Pokémon name manually.</p></div>';
    guide('No match found yet','The scan was not rejected. You can try again or search manually.','warn');
    return;
  }
  const details=await Promise.all(unique.slice(0,24).map(async brief=>{try{const response=await fetch(API+'/cards/'+encodeURIComponent(brief.id));return response.ok?await response.json():brief}catch{return brief}}));
  const ranked=details.map(card=>({card,score:score(card,text)})).sort((a,b)=>b.score-a.score).slice(0,6);
  const stable=ranked[0]&&hasStableCandidate(ranked[0].card,ranked[0].score);
  renderMatches(ranked,stable,'Browser OCR');
  if(stable)guide('Card recognised automatically','The same match was found in consecutive frames. Confirm the details before adding it.','good');
  else guide('Possible matches found','Hold the card steady for one more frame to stabilise the result.','normal');
}
function renderMatches(ranked,stable=false,source='Browser OCR'){
  const cards=ranked.map(item=>item.card);
  $('#scannerMatches').innerHTML=ranked.map(({card,score:rank},index)=>{
    const price=card.pricing?.cardmarket?.trend??card.pricing?.cardmarket?.avg??null;
    const image=window.CardTrellisCardImage?.(card,'low')||'';
    const artwork=image?'<img class="card-art" src="'+safe(image)+'" data-fallback="'+safe(window.CardTrellisCardImage(card,'high'))+'" alt="'+safe(card.name)+' card artwork" loading="lazy">':'<div class="card-art artwork">No artwork available</div>';
    const label=index===0&&stable?'Auto-detected · confirm before adding':source;
    return '<div class="result-card '+(index===0&&stable?'result-card-detected':'')+'">'+artwork+'<div class="result-meta"><strong>'+safe(card.name)+'</strong><p>'+safe(card.set?.name||'Set unavailable')+' · #'+safe(card.localId||'?')+'<br>'+safe(card.rarity||'Rarity unavailable')+' · '+safe(card.illustrator||'Illustrator unavailable')+'</p><span class="price">'+(price===null?'No EUR price':'Cardmarket trend '+price.toFixed(2)+' EUR')+'</span><small class="recognition-source">'+safe(label)+'</small></div><button class="add-button" type="button" data-scan-index="'+index+'" '+(image?'':'disabled')+'>'+(image?'Review & add':'No image')+'</button></div>';
  }).join('');
  $('#scannerMatches').querySelectorAll('[data-scan-index]').forEach(button=>button.onclick=()=>window.CardTrellisAddCard?.(cards[Number(button.dataset.scanIndex)]));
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
