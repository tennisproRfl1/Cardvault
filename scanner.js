(()=> {
const API='https://api.tcgdex.net/v2/en';
const VISION_PROXY=window.CARDTRELLIS_VISION_PROXY||'';
const SCAN_INTERVAL=900;
const STABLE_WINDOW=9000;
const STABLE_REQUIRED=2;
const OCR_MAX_WIDTH=1400;
const $=selector=>document.querySelector(selector);
let stream=null,worker=null,busy=false,timer=null,lastText='',lastRun=0,lastLookupKey='',lastLookupAt=0,candidateHistory=[],visionBusy=false,lastVisionAt=0,scanGeneration=0,activeController=null,visualModelPromise=null,nameIndexPromise=null,lastVisualFrame='';
const searchCache=new Map(),detailCache=new Map(),visualCache=new Map(),nameCanvas=document.createElement('canvas'),nameCtx=nameCanvas.getContext('2d',{willReadFrequently:true}),focusCanvas=document.createElement('canvas'),focusCtx=focusCanvas.getContext('2d',{willReadFrequently:true}),focusNameCanvas=document.createElement('canvas'),focusNameCtx=focusNameCanvas.getContext('2d',{willReadFrequently:true});
const start=$('#startCamera'),stop=$('#stopCamera'),video=$('#scannerVideo'),canvas=$('#scannerCanvas'),ctx=canvas?.getContext('2d',{willReadFrequently:true});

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
function current(generation){return generation===scanGeneration}
function resetRecognition(){
  lastText='';
  lastRun=0;
  lastLookupKey='';
  lastLookupAt=0;
  candidateHistory=[];
  lastVisualFrame='';
}
function hasStableCandidate(card,rank,runnerUpRank=0){
  const key=card?.id||card?.name;
  if(!key)return false;
  candidateHistory=[...candidateHistory.filter(item=>Date.now()-item.at<STABLE_WINDOW),{key,card,rank,at:Date.now()}].slice(-8);
  const recent=candidateHistory.filter(item=>item.key===key);
  return recent.length>=STABLE_REQUIRED&&rank>=8&&(rank-runnerUpRank>=3);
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
    stopCamera(false);
    resetRecognition();
    stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:1920}}});
    video.srcObject=stream;
    await video.play();
    $('#cameraStage').classList.add('camera-on');
    start.disabled=true;
    stop.disabled=false;
    guide('Camera is running','Place one card inside the frame. Recognition runs automatically—there is no shutter.','good');
    progress(true,'Preparing text recognition',5);
    await loadWorker();
    if(!stream)return;
    progress(false);
    guide('Looking for card text','Keep the card steady and fill most of the frame.');
    loop();
  }catch(error){
    progress(false);
    if(error.name!=='AbortError')guide('Camera could not start',error.message||'Check camera permission and try again.','warn');
  }
}
function stopCamera(showGuidance=true){
  scanGeneration++;
  clearTimeout(timer);
  activeController?.abort();
  activeController=null;
  if(stream)stream.getTracks().forEach(track=>track.stop());
  stream=null;
  if(video)video.srcObject=null;
  $('#cameraStage')?.classList.remove('camera-on');
  if(start)start.disabled=false;
  if(stop)stop.disabled=true;
  progress(false);
  resetRecognition();
  if(showGuidance)guide('Camera stopped','Start the camera when ready.');
}
function loop(){
  if(!stream)return;
  const generation=scanGeneration;
  timer=setTimeout(async()=>{
    if(!stream||!current(generation))return;
    if(!busy&&video.readyState>=2){
      busy=true;
      try{await inspectFrame(generation)}catch(error){
        if(error.name!=='AbortError'&&current(generation))guide('Scan hiccup','Keep the card visible. The scanner will try again.','warn');
      }
      busy=false;
    }
    loop();
  },SCAN_INTERVAL);
}
function sourceDimensions(source){
  return {width:source.videoWidth||source.naturalWidth||source.width||0,height:source.videoHeight||source.naturalHeight||source.height||0};
}
function drawVariantsFromSource(source){
  const {width,height}=sourceDimensions(source);
  if(!width||!height||!ctx)return null;
  const cropX=Math.round(width*.10),cropY=Math.round(height*.08);
  const cropWidth=Math.round(width*.80),cropHeight=Math.round(height*.84);
  const scale=Math.min(1.25,OCR_MAX_WIDTH/cropWidth);
  canvas.width=Math.max(1,Math.round(cropWidth*scale));
  canvas.height=Math.max(1,Math.round(cropHeight*scale));
  ctx.filter='none';
  ctx.drawImage(source,cropX,cropY,cropWidth,cropHeight,0,0,canvas.width,canvas.height);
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
  const nameHeight=Math.round(cropHeight*.30);
  const nameScale=Math.min(1.35,OCR_MAX_WIDTH/cropWidth);
  nameCanvas.width=Math.max(1,Math.round(cropWidth*nameScale));
  nameCanvas.height=Math.max(1,Math.round(nameHeight*nameScale));
  nameCtx.filter='none';
  nameCtx.drawImage(source,cropX,cropY,cropWidth,nameHeight,0,0,nameCanvas.width,nameCanvas.height);
  const nameNormal=nameCanvas.toDataURL('image/jpeg',.96);
  const nameImage=nameCtx.getImageData(0,0,nameCanvas.width,nameCanvas.height);
  const nameData=nameImage.data;
  for(let index=0;index<nameData.length;index+=4){
    const gray=.299*nameData[index]+.587*nameData[index+1]+.114*nameData[index+2];
    const contrast=Math.max(0,Math.min(255,(gray-118)*1.8+128));
    nameData[index]=nameData[index+1]=nameData[index+2]=contrast;
  }
  nameCtx.putImageData(nameImage,0,0);
  const nameEnhanced=nameCanvas.toDataURL('image/jpeg',.98);
  const focusX=Math.round(width*.22),focusY=Math.round(height*.04);
  const focusWidth=Math.round(width*.56),focusHeight=Math.round(height*.92);
  const focusScale=Math.min(1.7,OCR_MAX_WIDTH/focusWidth);
  focusCanvas.width=Math.max(1,Math.round(focusWidth*focusScale));
  focusCanvas.height=Math.max(1,Math.round(focusHeight*focusScale));
  focusCtx.filter='none';
  focusCtx.drawImage(source,focusX,focusY,focusWidth,focusHeight,0,0,focusCanvas.width,focusCanvas.height);
  const focusNormal=focusCanvas.toDataURL('image/jpeg',.96);
  const focusImage=focusCtx.getImageData(0,0,focusCanvas.width,focusCanvas.height);
  const focusData=focusImage.data;
  for(let index=0;index<focusData.length;index+=4){
    const gray=.299*focusData[index]+.587*focusData[index+1]+.114*focusData[index+2];
    const contrast=Math.max(0,Math.min(255,(gray-118)*1.8+128));
    focusData[index]=focusData[index+1]=focusData[index+2]=contrast;
  }
  focusCtx.putImageData(focusImage,0,0);
  const focusEnhanced=focusCanvas.toDataURL('image/jpeg',.98);
  const focusNameHeight=Math.round(focusHeight*.30);
  focusNameCanvas.width=Math.max(1,Math.round(focusWidth*focusScale));
  focusNameCanvas.height=Math.max(1,Math.round(focusNameHeight*focusScale));
  focusNameCtx.filter='none';
  focusNameCtx.drawImage(source,focusX,focusY,focusWidth,focusNameHeight,0,0,focusNameCanvas.width,focusNameCanvas.height);
  const focusNameNormal=focusNameCanvas.toDataURL('image/jpeg',.98);
  const focusNameImage=focusNameCtx.getImageData(0,0,focusNameCanvas.width,focusNameCanvas.height);
  const focusNameData=focusNameImage.data;
  for(let index=0;index<focusNameData.length;index+=4){
    const gray=.299*focusNameData[index]+.587*focusNameData[index+1]+.114*focusNameData[index+2];
    const contrast=Math.max(0,Math.min(255,(gray-118)*1.9+128));
    focusNameData[index]=focusNameData[index+1]=focusNameData[index+2]=contrast;
  }
  focusNameCtx.putImageData(focusNameImage,0,0);
  const focusNameEnhanced=focusNameCanvas.toDataURL('image/jpeg',.98);
  return {normal,enhanced,binary:canvas.toDataURL('image/png'),nameNormal,nameEnhanced,focusNormal,focusEnhanced,focusNameNormal,focusNameEnhanced};
}
function drawVariants(){return drawVariantsFromSource(video)}
async function identifyWithVision(dataUrl,signal){
  if(!VISION_PROXY)return null;
  const blob=await (await fetch(dataUrl)).blob();
  const form=new FormData();
  form.append('image',blob,'card.jpg');
  form.append('games','pokemon');
  const response=await fetch(VISION_PROXY,{method:'POST',body:form,signal});
  if(!response.ok)throw Error('Vision provider returned '+response.status);
  const payload=await response.json();
  const raw=payload?.data?.[0]||payload?.card||payload?.cards?.[0]||payload;
  const name=raw?.name||raw?.translation?.en?.name;
  if(!name)return null;
  const number=String(raw?.number||raw?.localId||raw?.printed_number||'').split('/')[0];
  const response2=await fetch(API+'/cards?name='+encodeURIComponent(name),{signal});
  const candidates=response2.ok?await response2.json():[];
  const card=(Array.isArray(candidates)?candidates:[]).find(item=>number&&String(item.localId)===number)||candidates?.[0];
  if(!card)return null;
  return {card,confidence:Number(raw?.confidence||raw?.score||0),source:'Scrydex Vision'};
}
async function inspectFrame(generation){
  const variants=drawVariants();
  if(!variants)return;
  const controller=new AbortController();
  activeController=controller;
  try{
    await recognizeVariants(variants,generation,controller,'Browser OCR',false);
  }finally{
    if(activeController===controller)activeController=null;
  }
}
async function recognizeVariants(variants,generation,controller,source,forceStable){
  const signal=controller.signal;
  lastVisualFrame=variants.normal||lastVisualFrame;
  if(VISION_PROXY&&!visionBusy&&Date.now()-lastVisionAt>1400){
    visionBusy=true;
    lastVisionAt=Date.now();
    try{
      const vision=await identifyWithVision(variants.normal,signal);
      if(vision&&current(generation)){
        renderMatches([{card:vision.card,score:Math.max(vision.confidence,20)}],true,vision.source);
        guide('Card recognised automatically','Confirm the name, set and number before adding it.','good');
        return;
      }
    }catch(error){
      if(error.name==='AbortError')throw error;
      if(current(generation))guide('Vision provider unavailable','Using the local browser fallback while the provider reconnects.','warn');
    }finally{visionBusy=false}
  }
  if(!current(generation))return;
  guide(source==='Photo OCR'?'Reading the card photo':'Reading the card','Trying the focused card region and enhanced text versions.','good');
  const results=[await worker.recognize(variants.focusNameNormal||variants.nameNormal||variants.normal)];
  if((results[0].data.confidence||0)<72)results.push(await worker.recognize(variants.focusNameEnhanced||variants.nameEnhanced||variants.enhanced));
  if((results[0].data.confidence||0)<64)results.push(await worker.recognize(variants.nameNormal||variants.normal));
  if((results[0].data.confidence||0)<56)results.push(await worker.recognize(variants.focusNormal||variants.normal));
  if((results[0].data.confidence||0)<45)results.push(await worker.recognize(variants.binary));
  if(!current(generation))return;
  const best=results.reduce((highest,result)=>(result.data.confidence||0)>(highest.data.confidence||0)?result:highest,results[0]);
  const combined=[...new Set(results.map(result=>result.data.text||'').join('\n').split(/\n/).map(line=>line.trim()).filter(Boolean))].join('\n');
  const confidence=best.data.confidence||0;
  if(!combined.trim()){guide('Still trying to read the card','Tilt it slightly if a reflection crosses the text.','warn');return}
  if(confidence<35)guide('Text is difficult to read','Try a small tilt. CardTrellis will still search the recovered text.','warn');
  else if(confidence<58)guide('Partial text found','Checking possible card matches.','normal');
  else guide('Checking card database','Text found. Looking for the closest printings.','good');
  const now=Date.now();
  if(!forceStable&&combined===lastText&&now-lastRun<1600){
    await findMatches(combined,best,generation,signal,source,forceStable);
    return;
  }
  lastText=combined;
  lastRun=now;
  await findMatches(combined,best,generation,signal,source,forceStable);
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
  return [...new Set([...top,...all,...wordVariants].map(line=>line.replace(/\s+/g,' ').trim()).filter(line=>tokens(line).length>0))].slice(0,5);
}

function normalizeName(value){
  return String(value||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/1/g,'l').replace(/0/g,'o').replace(/5/g,'s').replace(/8/g,'b').replace(/[^a-z0-9]/g,'');
}
function editDistance(left,right){
  const previous=Array.from({length:right.length+1},(_,index)=>index);
  for(let row=1;row<=left.length;row++){
    let diagonal=previous[0];
    previous[0]=row;
    for(let column=1;column<=right.length;column++){
      const saved=previous[column];
      previous[column]=left[row-1]===right[column-1]?diagonal:Math.min(previous[column]+1,previous[column-1]+1,diagonal+1);
      diagonal=saved;
    }
  }
  return previous[right.length];
}
function nameSimilarity(query,name){
  const left=normalizeName(query),right=normalizeName(name);
  if(!left||!right)return 0;
  if(left===right)return 1;
  if(right.includes(left)||left.includes(right))return .94;
  return 1-editDistance(left,right)/Math.max(left.length,right.length);
}
async function loadNameIndex(signal){
  if(nameIndexPromise)return nameIndexPromise;
  nameIndexPromise=fetch(API+'/cards?pagination:itemsPerPage=100000',{signal}).then(response=>{
    if(!response.ok)throw Error('Card name index unavailable');
    return response.json();
  }).then(cards=>Array.isArray(cards)?cards:[]).catch(error=>{
    nameIndexPromise=null;
    if(error.name==='AbortError')throw error;
    return [];
  });
  return nameIndexPromise;
}
async function recoverNames(text,best,signal){
  const raw=[...queries(text,best),...tokens(text)].filter(value=>value.length>=3);
  if(!raw.length)return [];
  const cards=await loadNameIndex(signal);
  const names=[...new Map(cards.filter(card=>card?.name).map(card=>[normalizeName(card.name),card.name])).values()];
  const recovered=[];
  for(const query of raw){
    const matches=names.map(name=>({name,score:nameSimilarity(query,name)})).filter(item=>item.score>=.72).sort((left,right)=>right.score-left.score).slice(0,3);
    recovered.push(...matches.map(item=>item.name));
  }
  return [...new Set(recovered)].slice(0,8);
}
function loadScript(src){
  return new Promise((resolve,reject)=>{
    const existing=[...document.scripts].find(script=>script.src===src);
    if(existing){existing.addEventListener('load',resolve,{once:true});existing.addEventListener('error',reject,{once:true});if(existing.dataset.loaded==='yes')resolve();return}
    const script=document.createElement('script');
    script.src=src;
    script.onload=()=>{script.dataset.loaded='yes';resolve()};
    script.onerror=()=>reject(Error('Local visual model could not load'));
    document.head.appendChild(script);
  });
}
async function loadVisualModel(){
  if(visualModelPromise)return visualModelPromise;
  visualModelPromise=(async()=>{
    if(!window.tf)await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js');
    if(!window.mobilenet)await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js');
    return window.mobilenet.load({version:2,alpha:.5});
  })().catch(error=>{visualModelPromise=null;throw error});
  return visualModelPromise;
}
function loadImage(source){
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.crossOrigin='anonymous';
    image.onload=()=>resolve(image);
    image.onerror=()=>reject(Error('Card artwork could not load'));
    image.src=source;
  });
}
async function embedding(model,source){
  const image=await loadImage(source);
  const tensor=model.infer(image,true);
  const values=Array.from(tensor.dataSync());
  tensor.dispose();
  return values;
}
function cosine(left,right){
  let dot=0,leftNorm=0,rightNorm=0;
  for(let index=0;index<Math.min(left.length,right.length);index++){
    dot+=left[index]*right[index];
    leftNorm+=left[index]*left[index];
    rightNorm+=right[index]*right[index];
  }
  return dot/(Math.sqrt(leftNorm)*Math.sqrt(rightNorm)||1);
}
async function visualRank(ranked,dataUrl,signal){
  if(!ranked.length||signal.aborted)return {ranked,used:false};
  const model=await loadVisualModel();
  const input=await embedding(model,dataUrl);
  const scored=await Promise.all(ranked.slice(0,8).map(async item=>{
    if(signal.aborted)throw Error('AbortError');
    const url=item.card?.image?item.card.image.replace(/\/+$/,'')+'/low.webp':'';
    if(!url)return {...item,visual:0};
    try{
      let vector=visualCache.get(item.card.id);
      if(!vector){vector=await embedding(model,url);visualCache.set(item.card.id,vector)}
      const visual=cosine(input,vector);
      return {...item,visual,score:item.score+Math.max(0,visual)*10};
    }catch{return {...item,visual:0}}
  }));
  return {ranked:scored.sort((left,right)=>right.score-left.score),used:scored.some(item=>item.visual>0)};
}

async function lookupSearch(term,signal){
  const key=term.toLowerCase();
  if(searchCache.has(key))return searchCache.get(key);
  const response=await fetch(API+'/cards?name='+encodeURIComponent(term),{signal});
  const cards=response.ok?await response.json():[];
  const result=Array.isArray(cards)?cards:[];
  searchCache.set(key,result);
  return result;
}
async function lookupDetail(id,signal){
  if(detailCache.has(id))return detailCache.get(id);
  const response=await fetch(API+'/cards/'+encodeURIComponent(id),{signal});
  const card=response.ok?await response.json():null;
  const result=card||null;
  if(result)detailCache.set(id,result);
  return result;
}
async function findMatches(text,best,generation,signal,source='Browser OCR',forceStable=false){
  const searchTerms=queries(text,best);
  const lookupKey=[...new Set(tokens(text))].sort().join('|');
  lastLookupKey=lookupKey;
  lastLookupAt=Date.now();
  let responses=await Promise.all(searchTerms.map(term=>lookupSearch(term,signal)));
  if(!current(generation))return;
  let briefs=responses.flatMap(cards=>cards.slice(0,18));
  let unique=[...new Map(briefs.map(card=>[card.id,card])).values()].slice(0,32);
  let recovered=[];
  if(!unique.length||(best?.data?.confidence||0)<56){
    recovered=await recoverNames(text,best,signal);
    if(recovered.length){
      const recoveredResponses=await Promise.all(recovered.map(term=>lookupSearch(term,signal)));
      responses=[...responses,...recoveredResponses];
      briefs=responses.flatMap(cards=>cards.slice(0,18));
      unique=[...new Map(briefs.map(card=>[card.id,card])).values()].slice(0,32);
    }
  }
  if(!current(generation))return;
  if(!unique.length){
    $('#scannerMatches').innerHTML='<div class="info-card"><strong>No database candidates yet</strong><p>Try again or search for the Pokémon name manually.</p></div>';
    guide('No match found yet','The scan is still learning the text. Try a brighter angle or use manual search.','warn');
    return;
  }
  const details=(await Promise.all(unique.map(card=>lookupDetail(card.id,signal)))).filter(Boolean);
  if(!current(generation))return;
  let ranked=details.map(card=>({card,score:score(card,text+' '+recovered.join(' '))})).sort((left,right)=>right.score-left.score).slice(0,8);
  let visualUsed=false;
  const ambiguous=ranked.length>1&&(ranked[0].score-ranked[1].score<7||(best?.data?.confidence||0)<56);
  if(ambiguous||forceStable){
    try{
      const visual=await visualRank(ranked,lastVisualFrame,signal);
      ranked=visual.ranked;
      visualUsed=visual.used;
    }catch(error){
      if(error.message==='AbortError')throw error;
    }
  }
  if(!current(generation))return;
  const stable=forceStable||Boolean(ranked[0]&&hasStableCandidate(ranked[0].card,ranked[0].score,ranked[1]?.score||0));
  const resultSource=visualUsed?'Local visual match + OCR':source;
  renderMatches(ranked.slice(0,6),stable,resultSource);
  if(stable)guide('Card recognised automatically','The same match is ready. Confirm the name, set and number before adding it.','good');
  else if(recovered.length)guide('Card name recovered','Correcting difficult text locally and checking the closest printings.','normal');
  else guide('Possible matches found','Hold the card steady for one more frame to stabilise the result.','normal');
}
function renderMatches(ranked,stable=false,source='Browser OCR'){
  const cards=ranked.map(item=>item.card);
  $('#scannerMatches').innerHTML=ranked.map(({card,score:rank},index)=>{
    const rawPrice=card.pricing?.cardmarket?.trend??card.pricing?.cardmarket?.avg??null;
    const price=Number.isFinite(Number(rawPrice))?Number(rawPrice):null;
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
async function recognizeImage(file){
  if(!file)return;
  const generation=++scanGeneration;
  activeController?.abort();
  resetRecognition();
  const controller=new AbortController();
  activeController=controller;
  progress(true,'Preparing card photo',8);
  try{
    const image=await new Promise((resolve,reject)=>{
      const url=URL.createObjectURL(file);
      const element=new Image();
      element.onload=()=>{URL.revokeObjectURL(url);resolve(element)};
      element.onerror=()=>{URL.revokeObjectURL(url);reject(Error('Card photo could not be read'))};
      element.src=url;
    });
    const variants=drawVariantsFromSource(image);
    if(!variants)throw Error('Card photo has no readable dimensions');
    await loadWorker();
    await recognizeVariants(variants,generation,controller,'Photo OCR',true);
  }finally{
    progress(false);
    if(activeController===controller)activeController=null;
  }
}
start.onclick=startCamera;
stop.onclick=()=>stopCamera(true);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&stream)stopCamera()});
window.addEventListener('pagehide',()=>stopCamera(false));
window.CardTrellisRecognizeImage=recognizeImage;
})();