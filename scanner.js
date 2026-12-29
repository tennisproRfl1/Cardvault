(()=>{
const api='https://api.tcgdex.net/v2/en';
const indexBase='https://raw.githubusercontent.com/tennisproRfl1/Cardvault/codex/cardtrellis-visual-index/visual-index/';
const element=id=>document.getElementById(id);
const video=element('scannerVideo'),stage=element('cameraStage');
const frame=document.createElement('canvas'),context=frame.getContext('2d',{willReadFrequently:true});
const crop=document.createElement('canvas'),cropContext=crop.getContext('2d',{willReadFrequently:true});
const tracking=document.createElement('canvas'),trackingContext=tracking.getContext('2d',{willReadFrequently:true});
let stream=null,workerPromise=null,timer=null,generation=0,indexPromise=null,lastId='',lastSeen=0;
let visualPromise=null;
let stableFrames=0;
const outline=document.createElementNS('http://www.w3.org/2000/svg','svg');
const polygon=document.createElementNS('http://www.w3.org/2000/svg','polygon');
outline.setAttribute('preserveAspectRatio','xMidYMid slice');
outline.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3;display:none';
polygon.setAttribute('fill','rgba(82,103,216,.10)');polygon.setAttribute('stroke','#5267d8');
polygon.setAttribute('stroke-width','3');polygon.setAttribute('vector-effect','non-scaling-stroke');
outline.appendChild(polygon);stage.appendChild(outline);
function updateOutline(box,width,height){
  if(!box){outline.style.display='none';return}
  outline.setAttribute('viewBox','0 0 '+width+' '+height);
  const points=box.corners||[{x:box.x,y:box.y},{x:box.x+box.width,y:box.y},{x:box.x+box.width,y:box.y+box.height},{x:box.x,y:box.y+box.height}];
  polygon.setAttribute('points',points.map(point=>point.x+','+point.y).join(' '));
  polygon.setAttribute('stroke',box.detected?'#5267d8':'#a0a9ba');
  outline.style.display='block';
}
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
  return locate(frame,context,source!==video);
}
function locate(surface,painter,isPhoto=false){
  const width=surface.width,height=surface.height;
  if(isPhoto&&Math.abs(width/height-.716)<.045)return {x:0,y:0,width,height,detected:true};
  const pixels=painter.getImageData(0,0,width,height).data;
  const columns=new Uint32Array(width),rows=new Uint32Array(height);
  const corners=[null,null,null,null],extremes=[Infinity,-Infinity,-Infinity,Infinity];
  const stride=width<400?1:2;
  for(let y=0;y<height;y+=stride)for(let x=0;x<width;x+=stride){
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
  const horizontal=bounds(columns,Math.max(2,height*.003)),vertical=bounds(rows,Math.max(2,width*.003));
  if(horizontal&&vertical){
    const [left,right]=horizontal,[top,bottom]=vertical,boxWidth=right-left,boxHeight=bottom-top;
    if(boxWidth>width*.18&&boxHeight>height*.25&&boxWidth/boxHeight>.48&&boxWidth/boxHeight<.95){
      return {x:left,y:top,width:boxWidth,height:boxHeight,corners:corners.every(Boolean)?corners:null,detected:true};
    }
  }
  const edgeBox=detectEdges(pixels,width,height);
  if(edgeBox)return edgeBox;
  const boxHeight=Math.min(height*.88,width*.88/.716),boxWidth=boxHeight*.716;
  return {x:(width-boxWidth)/2,y:(height-boxHeight)/2,width:boxWidth,height:boxHeight,detected:false};
}
function detectEdges(pixels,width,height){
  const scale=Math.min(1,200/Math.max(width,height)),cols=Math.floor(width*scale),rows=Math.floor(height*scale);
  const gray=new Float32Array(cols*rows);
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const offset=(Math.floor(y/scale)*width+Math.floor(x/scale))*4;
    gray[y*cols+x]=pixels[offset]*.299+pixels[offset+1]*.587+pixels[offset+2]*.114;
  }
  const at=(x,y)=>gray[Math.max(0,Math.min(rows-1,Math.round(y)))*cols+Math.max(0,Math.min(cols-1,Math.round(x)))];
  const vertical=(x,y)=>Math.abs(at(x+2,y)-at(x-2,y));
  const horizontal=(x,y)=>Math.abs(at(x,y+2)-at(x,y-2));
  let best=null,bestScore=0;
  for(let boxHeight=Math.min(rows*.94,cols*.94/.716);boxHeight>=rows*.25;boxHeight*=.85){
    const boxWidth=boxHeight*.716;
    for(let top=3;top+boxHeight<rows-3;top+=Math.max(4,rows/30)){
      for(let left=3;left+boxWidth<cols-3;left+=Math.max(4,cols/30)){
        const edges=[0,0,0,0],inside=[0,0,0,0];
        for(let step=1;step<=12;step++){
          const fraction=step/13,x=left+boxWidth*fraction,y=top+boxHeight*fraction;
          edges[0]+=horizontal(x,top);edges[1]+=vertical(left+boxWidth,y);
          edges[2]+=horizontal(x,top+boxHeight);edges[3]+=vertical(left,y);
          inside[0]+=horizontal(x,top+boxHeight*.07);inside[1]+=vertical(left+boxWidth*.07,y);
          inside[2]+=horizontal(x,top+boxHeight*.93);inside[3]+=vertical(left+boxWidth*.93,y);
        }
        const strengths=edges.map(value=>value/12);
        const score=strengths.reduce((sum,value,index)=>sum+value-inside[index]/12*.55,0)/4;
        if(Math.min(...strengths)>7&&score>bestScore&&score>13){
          bestScore=score;best={x:left/scale,y:top/scale,width:boxWidth/scale,height:boxHeight/scale,detected:true};
        }
      }
    }
  }
  return best;
}
let trackingHandle=null,lastTracking=0;
function track(time){
  if(!stream)return;
  if(video.readyState>=2&&time-lastTracking>140){
    lastTracking=time;
    const [width,height]=dimensions(video),scale=Math.min(1,320/Math.max(width,height));
    if(width&&height){
      tracking.width=Math.round(width*scale);tracking.height=Math.round(height*scale);
      trackingContext.drawImage(video,0,0,tracking.width,tracking.height);
      const box=locate(tracking,trackingContext);
      updateOutline(box.detected?box:null,tracking.width,tracking.height);
    }
  }
  trackingHandle=requestAnimationFrame(track);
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
  if(!box.detected){guide('Looking for the card','Keep all four edges visible.');stableFrames=0;return true}
  const [index,cards]=await Promise.all([visualIndex(),catalogue()]);
  if(token!==generation)return true;
  const input=visualSignature(frame,box);
  const ranked=index.map(record=>({id:record.id,distance:visualDistance(input,record.values)})).sort((left,right)=>left.distance-right.distance).slice(0,6);
  const lookup=new Map(cards.map(card=>[card.id,card]));
  const matches=ranked.map(record=>lookup.get(record.id)).filter(Boolean);
  if(!matches.length||ranked[0].distance>3.1){
    stableFrames=0;lastId='';guide('Card outline found','Move closer and reduce reflections while we identify it.');return true;
  }
  const confident=ranked[0].distance<1.6&&ranked[1].distance-ranked[0].distance>.18;
  const best=matches[0];
  function remember(id){
    stableFrames=lastId===id&&Date.now()-lastSeen<12000?stableFrames+1:1;
    lastId=id;lastSeen=Date.now();
  }
  if(confident)remember(best.id);
  if(!confident){
    try{
      const worker=await getWorker();if(token!==generation)return true;
      const nameResult=await worker.recognize(region(box,.15,.015,.70,.12,520,100));
      const numberResult=await worker.recognize(region(box,.04,.90,.44,.085,420,90));
      if(token!==generation)return true;
      const name=normalize(nameResult.data.text),number=(numberResult.data.text||'').match(/\b\d{1,3}\b/g)||[];
      const refined=matches.map((card,index)=>({card,rank:ranked[index].distance
        -(name&&name.includes(normalize(card.name))?.35:0)
        -(number.some(value=>Number(value)===Number(card.localId))?.45:0)})).sort((left,right)=>left.rank-right.rank);
      if(refined[0].rank<1.6&&refined[1].rank-refined[0].rank>.25&&number.some(value=>Number(value)===Number(refined[0].card.localId))){
        const verified=refined[0].card;
        remember(verified.id);
        if(stableFrames>=2){await register(verified,token);return true}
      }else{stableFrames=0;lastId=''}
    }catch{}
    if(token===generation)guide('Card detected','Hold steady. Similar printings need a clearer collector number.');
    return true;
  }
  if(stableFrames>=2||source!==video){await register(best,token);return true}
  guide('Match found','Hold steady for one more scan to save automatically.');
  return true;
}
async function register(card,token){
  const resolved=await detail(card);
  if(token!==generation)return;
  if(!resolved?.image||!window.CardTrellisAddCard){guide('Could not save','Card details are unavailable. Try again.');return}
  stop(false);
  try{
    window.CardTrellisAddCard(resolved);
    const market=resolved.pricing?.cardmarket,value=market?.trend??market?.avg;
    guide('Saved to your collection',resolved.name+' · '+(resolved.set?.name||'Set unknown')+' #'+resolved.localId+' · '+(typeof value==='number'?'€'+value.toFixed(2)+' Cardmarket reference':'EUR price unavailable')+'. Start camera to scan another.');
  }catch(error){guide('Could not save',error.message||'Check browser storage and try again.')}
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
  try{await recognizeVisual(source,box,token)}catch(error){
    if(token===generation)guide('Recognition unavailable',error.message||'Check your connection and try again.');
  }
}
function stop(showMessage=true){
  generation++;clearTimeout(timer);if(stream)stream.getTracks().forEach(track=>track.stop());stream=null;
  if(trackingHandle!==null)cancelAnimationFrame(trackingHandle);trackingHandle=null;updateOutline(null);stableFrames=0;
  const fixed=stage.querySelector('.scan-frame');if(fixed)fixed.style.display='';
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
    const fixed=stage.querySelector('.scan-frame');if(fixed)fixed.style.display='none';
    trackingHandle=requestAnimationFrame(track);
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
