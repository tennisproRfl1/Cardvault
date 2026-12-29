(()=>{
const api='https://api.tcgdex.net/v2/en';
const indexBase='https://raw.githubusercontent.com/tennisproRfl1/Cardvault/codex/cardtrellis-visual-index/visual-index/';
const element=id=>document.getElementById(id);
const video=element('scannerVideo'),stage=element('cameraStage');
const frame=document.createElement('canvas'),context=frame.getContext('2d',{willReadFrequently:true});
const crop=document.createElement('canvas'),cropContext=crop.getContext('2d',{willReadFrequently:true});
let stream=null,workerPromise=null,timer=null,generation=0,indexPromise=null,lastId='',lastSeen=0;
let visualPromise=null;
const details=new Map(),features=new Map();
function guide(title,message){element('guidanceTitle').textContent=title;element('guidanceText').textContent=message}
function progress(show,message=''){element('scanProgress').classList.toggle('hidden',!show);element('scanProgressText').textContent=message}
function normalize(value){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'')}
function distance(left,right){
  const row=Array.from({length:right.length+1},(_,index)=>index);
  for(let index=1;index<=left.length;index++){
    let diagonal=row[0];row[0]=index;
    for(let column=1;column<=right.length;column++){
      const previous=row[column];row[column]=Math.min(row[column]+1,row[column-1]+1,diagonal+(left[index-1]===right[column-1]?0:1));diagonal=previous;
    }
  }
  return row[right.length];
}
function similarity(left,right){return 1-distance(left,right)/Math.max(left.length,right.length,1)}
async function getJson(url){const response=await fetch(url);if(!response.ok)throw Error('Card catalogue unavailable ('+response.status+')');return response.json()}
function catalogue(){
  if(!indexPromise)indexPromise=getJson(api+'/cards?pagination:itemsPerPage=100000').then(cards=>{
    if(!Array.isArray(cards)||!cards.length)throw Error('Empty card catalogue');
    return cards;
  }).catch(error=>{indexPromise=null;throw error});
  return indexPromise;
}
function getWorker(){
  if(!workerPromise)workerPromise=(async()=>{
    if(!window.Tesseract)await new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
      script.onload=resolve;script.onerror=()=>reject(Error('Text recognition could not load'));document.head.appendChild(script);
    });
    const worker=await window.Tesseract.createWorker('eng',1);
    await worker.setParameters({tessedit_pageseg_mode:'7'});
    return worker;
  })().catch(error=>{workerPromise=null;throw error});
  return workerPromise;
}
function dimensions(source){return [source.videoWidth||source.naturalWidth||source.width,source.videoHeight||source.naturalHeight||source.height]}
function draw(source){
  const [width,height]=dimensions(source);if(!width||!height)throw Error('Camera image is not ready');
  const scale=Math.min(1,1200/Math.max(width,height));frame.width=Math.round(width*scale);frame.height=Math.round(height*scale);
  context.drawImage(source,0,0,frame.width,frame.height);
  return locate();
}
function locate(){
  const width=frame.width,height=frame.height;
  if(Math.abs(width/height-.716)<.045)return {x:0,y:0,width,height};
  const pixels=context.getImageData(0,0,width,height).data;
  const columns=new Uint32Array(width),rows=new Uint32Array(height);
  const corners=[null,null,null,null],extremes=[Infinity,-Infinity,-Infinity,Infinity];
  for(let y=0;y<height;y+=2)for(let x=0;x<width;x+=2){
    const offset=(y*width+x)*4,red=pixels[offset],green=pixels[offset+1],blue=pixels[offset+2];
    if(red>135&&green>105&&red>blue*1.22&&green>blue*1.18&&red>green*.88){
      columns[x]++;rows[y]++;
      const scores=[x+y,x-y,x+y,x-y];
      for(let index=0;index<4;index++)if(index===0||index===3?scores[index]<extremes[index]:scores[index]>extremes[index]){
        extremes[index]=scores[index];corners[index]={x,y};
      }
    }
  }
  function bounds(counts,minimum){
    const active=[];for(let index=0;index<counts.length;index++)if(counts[index]>=minimum)active.push(index);
    return active.length?[active[0],active[active.length-1]]:null;
  }
  const horizontal=bounds(columns,Math.max(3,height*.007)),vertical=bounds(rows,Math.max(3,width*.006));
  if(horizontal&&vertical){
    const [left,right]=horizontal,[top,bottom]=vertical,boxWidth=right-left,boxHeight=bottom-top;
    if(boxWidth>width*.18&&boxHeight>height*.25&&boxWidth/boxHeight>.48&&boxWidth/boxHeight<.95){
      return {x:left,y:top,width:boxWidth,height:boxHeight,corners:corners.every(Boolean)?corners:null};
    }
  }
  const boxHeight=Math.min(height*.88,width*.88/.716),boxWidth=boxHeight*.716;
  return {x:(width-boxWidth)/2,y:(height-boxHeight)/2,width:boxWidth,height:boxHeight};
}
function region(box,left,top,width,height,outputWidth,outputHeight){
  crop.width=outputWidth;crop.height=outputHeight;
  cropContext.drawImage(frame,box.x+box.width*left,box.y+box.height*top,box.width*width,box.height*height,0,0,outputWidth,outputHeight);
  return crop;
}
function descriptor(source,box){
  const small=document.createElement('canvas');small.width=24;small.height=16;
  const drawing=small.getContext('2d',{willReadFrequently:true});
  const [width,height]=dimensions(source);const area=box||{x:0,y:0,width,height};
  drawing.drawImage(source,area.x+area.width*.08,area.y+area.height*.25,area.width*.84,area.height*.36,0,0,24,16);
  const pixels=drawing.getImageData(0,0,24,16).data;
  const values=[];for(let offset=0;offset<pixels.length;offset+=4){
    values.push(pixels[offset],pixels[offset+1],pixels[offset+2]);
  }
  return values;
}
function imageDistance(left,right){let total=0;for(let index=0;index<left.length;index++)total+=Math.abs(left[index]-right[index]);return total/left.length}
function visualSignature(source,box){
  const sample=document.createElement('canvas');sample.width=24;sample.height=36;
  const drawing=sample.getContext('2d',{willReadFrequently:true});
  if(box.corners){
    const [topLeft,topRight,bottomRight,bottomLeft]=box.corners;
    const sourcePixels=context.getImageData(0,0,frame.width,frame.height).data;
    const image=drawing.createImageData(24,36);
    for(let row=0;row<36;row++)for(let column=0;column<24;column++){
      const across=(column+.5)/24,down=(row+.5)/36;
      const x=Math.round((1-down)*(topLeft.x*(1-across)+topRight.x*across)+down*(bottomLeft.x*(1-across)+bottomRight.x*across));
      const y=Math.round((1-down)*(topLeft.y*(1-across)+topRight.y*across)+down*(bottomLeft.y*(1-across)+bottomRight.y*across));
      const offset=(Math.max(0,Math.min(frame.height-1,y))*frame.width+Math.max(0,Math.min(frame.width-1,x)))*4;
      const target=(row*24+column)*4;
      for(let channel=0;channel<4;channel++)image.data[target+channel]=sourcePixels[offset+channel];
    }
    drawing.putImageData(image,0,0);
  }else drawing.drawImage(source,box.x,box.y,box.width,box.height,0,0,24,36);
  const pixels=drawing.getImageData(0,0,24,36).data,values=[];
  for(let row=0;row<12;row++)for(let column=0;column<8;column++){
    for(let channel=0;channel<3;channel++){
      let sum=0;
      for(let subY=0;subY<3;subY++)for(let subX=0;subX<3;subX++)sum+=pixels[((row*3+subY)*24+column*3+subX)*4+channel];
      values.push(Math.min(15,Math.round(sum/9/17)));
    }
  }
  return values;
}
function unpackSignature(encoded){
  const bytes=atob(encoded),values=[];
  for(let index=0;index<bytes.length;index++){const byte=bytes.charCodeAt(index);values.push(byte>>4,byte&15)}
  return values;
}
function visualDistance(left,right){
  let difference=0;
  for(let index=0;index<left.length;index++)difference+=left[index]-right[index];
  const shift=Math.max(-2,Math.min(2,difference/left.length));
  let error=0;
  for(let index=0;index<left.length;index++)error+=Math.abs(left[index]-right[index]-shift);
  return error/left.length;
}
function visualIndex(){
  if(!visualPromise)visualPromise=(async()=>{
    let records=window.CARDTRELLIS_EMBEDDED_INDEX;
    if(!records){
      const manifest=await getJson(indexBase+'manifest.json');
      const parts=await Promise.all(manifest.parts.map(part=>getJson(indexBase+part)));
      records=parts.flat();
    }
    return records.map(([id,hash])=>({id,values:unpackSignature(hash)}));
  })().catch(error=>{visualPromise=null;throw error});
  return visualPromise;
}
async function recognizeVisual(source,box,token){
  const [index,cards]=await Promise.all([visualIndex(),catalogue()]);
  if(token!==generation)return true;
  const input=visualSignature(frame,box);
  const ranked=index.map(record=>({id:record.id,distance:visualDistance(input,record.values)})).sort((left,right)=>left.distance-right.distance).slice(0,6);
  const lookup=new Map(cards.map(card=>[card.id,card]));
  const matches=ranked.map(record=>lookup.get(record.id)).filter(Boolean);
  if(!matches.length||ranked[0].distance>3.1)return false;
  const resolved=await Promise.all(matches.slice(0,4).map(detail));
  if(token!==generation)return true;
  const confident=ranked[0].distance<1.6&&ranked[1].distance-ranked[0].distance>.18;
  show(resolved,confident);
  guide(confident?'Visual match found':'Possible visual matches','Check the artwork, set and number before adding.');
  lastId=resolved[0].id;lastSeen=Date.now();
  if(!confident){
    try{
      const worker=await getWorker();if(token!==generation)return true;
      const nameResult=await worker.recognize(region(box,.15,.015,.70,.12,520,100));
      const numberResult=await worker.recognize(region(box,.04,.90,.44,.085,420,90));
      if(token!==generation)return true;
      const name=normalize(nameResult.data.text),number=(numberResult.data.text||'').match(/\b\d{1,3}\b/g)||[];
      const refined=resolved.map((card,index)=>({card,rank:ranked[index].distance
        -(name&&name.includes(normalize(card.name))?.35:0)
        -(number.some(value=>Number(value)===Number(card.localId))?.45:0)})).sort((left,right)=>left.rank-right.rank);
      show(refined.map(item=>item.card),false);
    }catch{}
  }
  return true;
}
function reference(card){
  if(!features.has(card.id))features.set(card.id,new Promise((resolve,reject)=>{
    if(!card.image){reject(Error('No artwork'));return}
    const image=new Image();image.crossOrigin='anonymous';
    image.onload=()=>{try{resolve(descriptor(image))}catch(error){reject(error)}};
    image.onerror=()=>reject(Error('Artwork unavailable'));image.src=card.image.replace(/\/$/,'')+'/low.webp';
  }).catch(()=>null));
  return features.get(card.id);
}
async function detail(card){
  if(!details.has(card.id))details.set(card.id,getJson(api+'/cards/'+encodeURIComponent(card.id)).catch(()=>card));
  return details.get(card.id);
}
function show(cards,stable){
  const container=element('scannerMatches');container.replaceChildren();
  for(const [index,card] of cards.entries()){
    const row=document.createElement('div');row.className='result-card';
    const image=document.createElement('img');image.className='card-art';image.alt=card.name+' card artwork';
    if(card.image)image.src=card.image.replace(/\/$/,'')+'/low.webp';
    const info=document.createElement('div');info.className='result-meta';
    const title=document.createElement('strong');title.textContent=card.name;
    const description=document.createElement('p');description.textContent=(card.set?.name||card.set?.id||'Set unknown')+' · #'+card.localId;
    const price=document.createElement('small');const market=card.pricing?.cardmarket;
    const value=market?.trend??market?.avg;
    price.textContent=typeof value==='number'?'Cardmarket reference €'+value.toFixed(2):'Price unavailable';
    info.append(title,description,price);
    const button=document.createElement('button');button.className='add-button';button.textContent='Review & add';
    button.onclick=()=>window.CardTrellisAddCard?.(card);
    row.append(image,info,button);container.append(row);
    if(index===0&&stable)row.classList.add('result-card-detected');
  }
}
async function recognize(source,token){
  const box=draw(source);
  try{if(await recognizeVisual(source,box,token))return}catch(error){
    guide('Visual index unavailable','Trying text recognition. Check your connection if this continues.');
  }
  if(token!==generation)return;
  const input=descriptor(frame,box);
  const nameImage=region(box,.17,.015,.60,.115,520,100);
  const worker=await getWorker();if(token!==generation)return;
  const result=await worker.recognize(nameImage);
  if(token!==generation)return;
  let text=result.data.text||'';
  if((result.data.confidence||0)<65||!/[a-zA-Z]{4,}/.test(text)){
    const wider=region(box,.06,.015,.88,.17,700,140);
    const retry=await worker.recognize(wider);
    if(token!==generation)return;
    text+=' '+(retry.data.text||'');
  }
  const words=text.match(/[a-zA-Z]{3,}/g)||[];
  const cards=await catalogue();if(token!==generation)return;
  const queries=words.map(normalize);
  if(!queries.length){guide('Looking for the card name','Move closer and keep the top of the card clear.');return}
  const names=new Map();
  for(const card of cards){
    const name=normalize(card.name);if(!name)continue;
    if(!names.has(name))names.set(name,Math.max(...queries.map(query=>similarity(query,name))));
  }
  const bestNames=[...names].filter(entry=>entry[1]>=.68).sort((left,right)=>right[1]-left[1]).slice(0,3);
  const nameScores=new Map(bestNames);
  const candidates=cards.filter(card=>nameScores.has(normalize(card.name))).sort((left,right)=>nameScores.get(normalize(right.name))-nameScores.get(normalize(left.name))).slice(0,40);
  if(!candidates.length){guide('No confident name found','Keep the card upright and move closer. You can also use a card photo.');return}
  const scored=await Promise.all(candidates.map(async card=>{
    const referenceFeature=await reference(card);
    const visual=referenceFeature?imageDistance(input,referenceFeature):100;
    return {card,score:nameScores.get(normalize(card.name))*100-visual*.65};
  }));
  if(token!==generation)return;
  scored.sort((left,right)=>right.score-left.score);
  const matched=await Promise.all(scored.slice(0,4).map(item=>detail(item.card)));
  if(token!==generation)return;
  const best=matched[0];const stable=best.id===lastId&&Date.now()-lastSeen<12000;
  lastId=best.id;lastSeen=Date.now();show(matched,stable);
  guide(stable?'Card match found':'Possible card matches','Check the artwork, set and number before adding.');
}
function stop(showMessage=true){
  generation++;clearTimeout(timer);if(stream)stream.getTracks().forEach(track=>track.stop());stream=null;
  video.srcObject=null;stage.classList.remove('camera-on');element('startCamera').disabled=false;element('stopCamera').disabled=true;
  progress(false);lastId='';if(showMessage)guide('Camera stopped','Start the camera when ready.');
}
async function tick(token){
  if(!stream||token!==generation)return;
  try{if(video.readyState>=2)await recognize(video,token)}catch(error){
    if(token===generation)guide('Recognition unavailable',error.message+'. Check your connection and try again.');
  }
  if(stream&&token===generation)timer=setTimeout(()=>tick(token),900);
}
element('startCamera').onclick=async()=>{
  stop(false);const token=generation;
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera access requires a secure page and camera permission');
    const acquired=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}});
    if(token!==generation){acquired.getTracks().forEach(track=>track.stop());return}
    stream=acquired;video.srcObject=stream;await video.play();stage.classList.add('camera-on');
    element('startCamera').disabled=true;element('stopCamera').disabled=false;
    guide('Preparing recognition','The first scan downloads the text model and card catalogue.');progress(true,'Loading recognition');
    await Promise.all([visualIndex(),catalogue()]);if(token!==generation)return;
    progress(false);guide('Looking for a card','Place one upright card inside the frame.');tick(token);
  }catch(error){if(token===generation){stop(false);guide('Could not start scanning',error.message||'Check camera permission.')}}
};
element('stopCamera').onclick=()=>stop();
window.CardTrellisRecognizeImage=async file=>{
  stop(false);const token=generation;progress(true,'Reading card photo');
  const url=URL.createObjectURL(file);
  try{
    const image=await new Promise((resolve,reject)=>{const picture=new Image();picture.onload=()=>resolve(picture);picture.onerror=()=>reject(Error('Photo could not be opened'));picture.src=url});
    await recognize(image,token);
  }catch(error){guide('Recognition unavailable',error.message);throw error}
  finally{URL.revokeObjectURL(url);progress(false)}
};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&stream)stop()});
window.addEventListener('pagehide',()=>stop(false));
})();
