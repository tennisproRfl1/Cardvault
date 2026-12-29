(()=>{
const api='https://api.tcgdex.net/v2/en';
const indexBase='https://raw.githubusercontent.com/tennisproRfl1/Cardvault/8b1ff4c26f9d8e853b618f1ef79ca57706db586c/visual-index/';
const dataBase='https://raw.githubusercontent.com/tennisproRfl1/Cardvault/codex/cardtrellis-speed-catalogue/';
const element=id=>document.getElementById(id);
const video=element('scannerVideo'),stage=element('cameraStage');
const frame=document.createElement('canvas'),context=frame.getContext('2d',{willReadFrequently:true});
const crop=document.createElement('canvas'),cropContext=crop.getContext('2d',{willReadFrequently:true});
const tracking=document.createElement('canvas'),trackingContext=tracking.getContext('2d',{willReadFrequently:true});
const detection=document.createElement('canvas'),detectionContext=detection.getContext('2d',{willReadFrequently:true});
let stream=null,workerPromise=null,timer=null,generation=0,indexPromise=null,lastId='',lastSeen=0;
let visualPromise=null,lookup=null,trackedBox=null,trackedAt=0;
let lastBatchId='',missingBatchFrames=0;
let stableFrames=0;
const outline=document.createElementNS('http://www.w3.org/2000/svg','svg');
const polygon=document.createElementNS('http://www.w3.org/2000/svg','path');
outline.setAttribute('preserveAspectRatio','xMidYMid slice');
outline.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3;display:none';
polygon.setAttribute('fill','rgba(82,103,216,.10)');polygon.setAttribute('stroke','#5267d8');
polygon.setAttribute('stroke-width','3');polygon.setAttribute('vector-effect','non-scaling-stroke');
outline.appendChild(polygon);stage.appendChild(outline);
function updateOutline(box,width,height){
  if(!box){outline.style.display='none';return}
  outline.setAttribute('viewBox','0 0 '+width+' '+height);
  const points=box.corners||[{x:box.x,y:box.y},{x:box.x+box.width,y:box.y},{x:box.x+box.width,y:box.y+box.height},{x:box.x,y:box.y+box.height}];
  const rounded=points.map((point,index)=>{
    const previous=points[(index+3)%4],next=points[(index+1)%4];
    const toward=other=>{
      const length=Math.hypot(other.x-point.x,other.y-point.y)||1;
      const radius=Math.min(length*.18,Math.min(width,height)*.025);
      return {x:point.x+(other.x-point.x)*radius/length,y:point.y+(other.y-point.y)*radius/length};
    };
    return {entry:toward(previous),corner:point,exit:toward(next)};
  });
  const coordinates=point=>point.x.toFixed(2)+' '+point.y.toFixed(2);
  polygon.setAttribute('d','M '+coordinates(rounded[0].entry)+' '+rounded.map((part,index)=>
    (index?'L '+coordinates(part.entry)+' ':'')+'Q '+coordinates(part.corner)+' '+coordinates(part.exit)
  ).join(' ')+' Z');
  polygon.setAttribute('stroke',box.detected?'#5267d8':'#a0a9ba');
  outline.style.display='block';
}
const details=new Map(),detailReady=new Map(),features=new Map();
function guide(title,message){element('guidanceTitle').textContent=title;element('guidanceText').textContent=message}
function diagnostic(message){
  const output=element('scanDiagnostics');if(output)output.textContent=message;
}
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
  if(!indexPromise)indexPromise=Promise.resolve(window.CARDTRELLIS_EMBEDDED_CATALOGUE||
    getJson(dataBase+'catalogue-parts/manifest.json').then(parts=>Promise.all(parts.map(part=>getJson(dataBase+'catalogue-parts/'+part)))).then(parts=>parts.flat())
  ).then(cards=>{
    if(!Array.isArray(cards)||!cards.length)throw Error('Empty card catalogue');
    lookup=new Map(cards.map(card=>[card.id,card]));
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
  const scale=Math.min(1,900/Math.max(width,height));frame.width=Math.round(width*scale);frame.height=Math.round(height*scale);
  context.drawImage(source,0,0,frame.width,frame.height);
  if(source===video&&trackedBox&&performance.now()-trackedAt<450){
    const corners=trackedBox.map(point=>({x:point.x*frame.width,y:point.y*frame.height}));
    const xs=corners.map(point=>point.x),ys=corners.map(point=>point.y),x=Math.min(...xs),y=Math.min(...ys);
    return {x,y,width:Math.max(...xs)-x,height:Math.max(...ys)-y,corners,detected:true};
  }
  return locate(frame,context,source!==video);
}
function locate(surface,painter,isPhoto=false){
  const width=surface.width,height=surface.height;
  const scale=Math.min(1,360/Math.max(width,height));
  const cols=Math.max(1,Math.round(width*scale)),rows=Math.max(1,Math.round(height*scale));
  detection.width=cols;detection.height=rows;
  detectionContext.drawImage(surface,0,0,cols,rows);
  const pixels=detectionContext.getImageData(0,0,cols,rows).data;
  const gray=new Float32Array(cols*rows),yellow=new Uint8Array(cols*rows);
  for(let index=0;index<gray.length;index++){
    const offset=index*4,red=pixels[offset],green=pixels[offset+1],blue=pixels[offset+2];
    gray[index]=red*.299+green*.587+blue*.114;
    yellow[index]=red>135&&green>105&&red>blue*1.22&&green>blue*1.18&&red>green*.88?1:0;
  }
  const gradient=new Float32Array(gray.length),histogram=new Uint32Array(256);
  for(let y=1;y<rows-1;y++)for(let x=1;x<cols-1;x++){
    const index=y*cols+x;
    const value=Math.min(255,Math.abs(gray[index+1]-gray[index-1])+Math.abs(gray[index+cols]-gray[index-cols]));
    gradient[index]=value;histogram[Math.round(value)]++;
  }
  let threshold=0,count=0;
  for(;threshold<255;threshold++){count+=histogram[threshold];if(count>gray.length*.82)break}
  threshold=Math.max(20,threshold);
  const edges=Uint8Array.from(gradient,value=>value>=threshold?1:0);
  function cross(origin,a,b){return (a.x-origin.x)*(b.y-origin.y)-(a.y-origin.y)*(b.x-origin.x)}
  function hull(points){
    points.sort((a,b)=>a.x-b.x||a.y-b.y);
    const lower=[],upper=[];
    for(const point of points){while(lower.length>=2&&cross(lower.at(-2),lower.at(-1),point)<=0)lower.pop();lower.push(point)}
    for(const point of points.slice().reverse()){while(upper.length>=2&&cross(upper.at(-2),upper.at(-1),point)<=0)upper.pop();upper.push(point)}
    return lower.slice(0,-1).concat(upper.slice(0,-1));
  }
  const area=points=>Math.abs(points.reduce((sum,point,index)=>{
    const next=points[(index+1)%points.length];return sum+point.x*next.y-next.x*point.y;
  },0))/2;
  const length=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  let best=null,bestScore=0;
  for(const [mask,weight] of [[yellow,1.12],[edges,1]]){
    const expanded=new Uint8Array(gray.length);
    for(let y=1;y<rows-1;y++)for(let x=1;x<cols-1;x++)if(mask[y*cols+x]){
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)expanded[(y+dy)*cols+x+dx]=1;
    }
    const queue=new Int32Array(gray.length);
    for(let start=0;start<expanded.length;start++){
      if(!expanded[start])continue;
      let head=0,tail=1;queue[0]=start;expanded[start]=0;
      const minimum=new Int32Array(rows).fill(cols),maximum=new Int32Array(rows).fill(-1);
      while(head<tail){
        const index=queue[head++],x=index%cols,y=Math.floor(index/cols);
        minimum[y]=Math.min(minimum[y],x);maximum[y]=Math.max(maximum[y],x);
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          const next=index+dy*cols+dx;
          if(x+dx<0||x+dx>=cols||y+dy<0||y+dy>=rows||!expanded[next])continue;
          expanded[next]=0;queue[tail++]=next;
        }
      }
      if(tail<Math.min(cols,rows)*.65)continue;
      const points=[];
      for(let y=0;y<rows;y++)if(maximum[y]>=0){points.push({x:minimum[y],y},{x:maximum[y],y})}
      const polygon=hull(points),hullArea=area(polygon);
      if(hullArea<cols*rows*.055||hullArea>cols*rows*.94)continue;
      while(polygon.length>4){
        let smallest=Infinity,remove=0;
        for(let index=0;index<polygon.length;index++){
          const value=Math.abs(cross(polygon[(index+polygon.length-1)%polygon.length],polygon[index],polygon[(index+1)%polygon.length]));
          if(value<smallest){smallest=value;remove=index}
        }
        polygon.splice(remove,1);
      }
      if(polygon.length!==4)continue;
      const first=polygon.reduce((bestIndex,point,index)=>point.x+point.y<polygon[bestIndex].x+polygon[bestIndex].y?index:bestIndex,0);
      const quad=polygon.map((_,index)=>polygon[(first+index)%4]);
      const sides=quad.map((point,index)=>length(point,quad[(index+1)%4]));
      const horizontal=(sides[0]+sides[2])/2,vertical=(sides[1]+sides[3])/2;
      const ratio=horizontal/vertical,rectangularity=area(quad)/hullArea;
      if(ratio<.48||ratio>.98||rectangularity<.78||Math.min(...sides)<12)continue;
      const balance=Math.min(sides[0],sides[2])/Math.max(sides[0],sides[2])
        *Math.min(sides[1],sides[3])/Math.max(sides[1],sides[3]);
      const score=weight*rectangularity*balance*Math.exp(-Math.abs(Math.log(ratio/.716)))*Math.pow(hullArea/(cols*rows),.35);
      if(score>bestScore&&score>.22){bestScore=score;best=quad}
    }
  }
  if(!best&&isPhoto&&Math.abs(width/height-.716)<.045)best=[{x:0,y:0},{x:cols-1,y:0},{x:cols-1,y:rows-1},{x:0,y:rows-1}];
  if(best){
    const corners=best.map(point=>({x:point.x*width/cols,y:point.y*height/rows}));
    const xs=corners.map(point=>point.x),ys=corners.map(point=>point.y);
    const x=Math.min(...xs),y=Math.min(...ys);
    return {x,y,width:Math.max(...xs)-x,height:Math.max(...ys)-y,corners,detected:true};
  }
  return {x:0,y:0,width,height,detected:false};
}
let trackingHandle=null,lastTracking=0,trackedPoints=null,pendingPoints=null,pendingCount=0,lastDetection=0;
function smoothOutline(box,width,height,time){
  if(!box.detected){
    if(time-lastDetection>350){trackedPoints=null;pendingPoints=null;pendingCount=0;updateOutline(null)}
    return;
  }
  lastDetection=time;
  const incoming=box.corners.map(point=>({x:point.x/width,y:point.y/height}));
  const difference=(left,right)=>Math.max(...left.map((point,index)=>Math.hypot(point.x-right[index].x,point.y-right[index].y)));
  if(!trackedPoints)trackedPoints=incoming;
  else if(difference(trackedPoints,incoming)>.20){
    pendingCount=pendingPoints&&difference(pendingPoints,incoming)<.07?pendingCount+1:1;
    pendingPoints=incoming;
    if(pendingCount>=3){trackedPoints=incoming;pendingPoints=null;pendingCount=0}
  }else{
    pendingPoints=null;pendingCount=0;
    trackedPoints=trackedPoints.map((point,index)=>({x:point.x*.72+incoming[index].x*.28,y:point.y*.72+incoming[index].y*.28}));
  }
  const corners=trackedPoints.map(point=>({x:point.x*width,y:point.y*height}));
  updateOutline({corners,detected:true},width,height);
}
function track(time){
  if(!stream)return;
  if(video.readyState>=2&&time-lastTracking>110){
    lastTracking=time;
    const [width,height]=dimensions(video),scale=Math.min(1,320/Math.max(width,height));
    if(width&&height){
      tracking.width=Math.round(width*scale);tracking.height=Math.round(height*scale);
      trackingContext.drawImage(video,0,0,tracking.width,tracking.height);
      const box=locate(tracking,trackingContext);
      if(box.detected){trackedBox=box.corners.map(point=>({x:point.x/tracking.width,y:point.y/tracking.height}));trackedAt=performance.now()}
      else if(performance.now()-trackedAt>350)trackedBox=null;
      smoothOutline(box,tracking.width,tracking.height,time);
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
  const bytes=atob(encoded),values=new Uint8Array(bytes.length*2);
  let sum=0;
  for(let index=0;index<bytes.length;index++){const byte=bytes.charCodeAt(index);values[index*2]=byte>>4;values[index*2+1]=byte&15;sum+=(byte>>4)+(byte&15)}
  return {values,mean:sum/values.length};
}
function visualDistance(left,right,shift,limit){
  let error=0;
  const bound=limit*left.length;
  for(let index=0;index<left.length;index++){
    error+=Math.abs(left[index]-right[index]-shift);
    if(error>bound)return Infinity;
  }
  return error/left.length;
}
function fineFeature(source,box=null){
  const sample=document.createElement('canvas');sample.width=48;sample.height=68;
  const drawing=sample.getContext('2d',{willReadFrequently:true});
  if(box?.corners){
    const [topLeft,topRight,bottomRight,bottomLeft]=box.corners;
    const pixels=context.getImageData(0,0,frame.width,frame.height).data;
    const image=drawing.createImageData(48,68);
    for(let row=0;row<68;row++)for(let column=0;column<48;column++){
      const across=(column+.5)/48,down=(row+.5)/68;
      const x=(1-down)*(topLeft.x*(1-across)+topRight.x*across)+down*(bottomLeft.x*(1-across)+bottomRight.x*across);
      const y=(1-down)*(topLeft.y*(1-across)+topRight.y*across)+down*(bottomLeft.y*(1-across)+bottomRight.y*across);
      const left=Math.max(0,Math.min(frame.width-1,Math.floor(x))),top=Math.max(0,Math.min(frame.height-1,Math.floor(y)));
      const offset=(top*frame.width+left)*4,target=(row*48+column)*4;
      for(let channel=0;channel<4;channel++)image.data[target+channel]=pixels[offset+channel];
    }
    drawing.putImageData(image,0,0);
  }else drawing.drawImage(source,0,0,48,68);
  const pixels=drawing.getImageData(0,0,48,68).data,gray=new Float32Array(48*68);
  let mean=0,variance=0;
  for(let index=0;index<gray.length;index++){
    const offset=index*4;gray[index]=pixels[offset]*.299+pixels[offset+1]*.587+pixels[offset+2]*.114;mean+=gray[index];
  }
  mean/=gray.length;
  for(const value of gray)variance+=(value-mean)**2;
  const deviation=Math.sqrt(variance/gray.length)+8;
  return {gray:Float32Array.from(gray,value=>(value-mean)/deviation),pixels};
}
function fineDistance(left,right){
  let light=0,gradient=0,color=0,count=0;
  for(let row=2;row<66;row++)for(let column=2;column<46;column++){
    const index=row*48+column,offset=index*4;
    light+=Math.abs(left.gray[index]-right.gray[index]);
    gradient+=Math.abs((left.gray[index+1]-left.gray[index-1])-(right.gray[index+1]-right.gray[index-1]));
    gradient+=Math.abs((left.gray[index+48]-left.gray[index-48])-(right.gray[index+48]-right.gray[index-48]));
    for(let channel=0;channel<2;channel++){
      const a=left.pixels[offset+channel]-left.pixels[offset+2],b=right.pixels[offset+channel]-right.pixels[offset+2];
      color+=Math.abs(a-b)/128;
    }
    count++;
  }
  return (light*.5+gradient*.18+color*.12)/count;
}
const fineReady=new Map(),evidence=new Map();
function artworkUrl(card,quality='low'){
  const image=card?.image||'';
  return /\.(png|webp|jpe?g)(\?|$)/i.test(image)?image:image.replace(/\/$/,'')+'/'+quality+'.webp';
}
function fineReference(card){
  if(!features.has(card.id))features.set(card.id,new Promise(resolve=>{
    if(!card.image){resolve(null);return}
    const image=new Image();image.crossOrigin='anonymous';
    const timeout=setTimeout(()=>resolve(null),5000);
    image.onload=()=>{clearTimeout(timeout);try{const result=fineFeature(image);fineReady.set(card.id,result);resolve(result)}catch{resolve(null)}};
    image.onerror=()=>{clearTimeout(timeout);resolve(null)};
    image.src=artworkUrl(card);
  }).then(result=>{if(!result)features.delete(card.id);return result}));
  return features.get(card.id);
}
function visualIndex(){
  if(!visualPromise)visualPromise=(async()=>{
    let records=window.CARDTRELLIS_EMBEDDED_INDEX;
    if(!records){
      const manifest=await getJson(indexBase+'manifest.json');
      const parts=await Promise.all(manifest.parts.map(part=>getJson(indexBase+part)));
      const extra=await getJson(dataBase+'fallback-signatures.json');
      records=parts.flat().concat(extra);
    }
    return records.map(([id,hash])=>({id,...unpackSignature(hash)}));
  })().catch(error=>{visualPromise=null;throw error});
  return visualPromise;
}
function topMatches(input,index){
  const mean=input.reduce((sum,value)=>sum+value,0)/input.length,top=[];
  for(const record of index){
    const shift=Math.max(-2,Math.min(2,mean-record.mean));
    const distance=visualDistance(input,record.values,shift,top.length<6?Infinity:top[5].distance);
    if(!Number.isFinite(distance))continue;
    let position=top.findIndex(item=>distance<item.distance);
    if(position<0)position=top.length;
    top.splice(position,0,{id:record.id,distance});
    if(top.length>6)top.pop();
  }
  return top;
}
function requestEvidence(box,key,token){
  const existing=evidence.get(key);
  if(existing&&Date.now()-existing.time<4000)return existing;
  const entry={time:Date.now(),result:null};evidence.set(key,entry);
  function snapshot(left,top,width,height,w,h){
    const part=region(box,left,top,width,height,w,h),copy=document.createElement('canvas');
    copy.width=w;copy.height=h;copy.getContext('2d').drawImage(part,0,0);return copy;
  }
  const name=snapshot(.15,.015,.70,.12,520,100),number=snapshot(.04,.90,.44,.085,420,90);
  (async()=>{
    const worker=await getWorker();
    const nameResult=await worker.recognize(name),numberResult=await worker.recognize(number);
    if(token===generation)entry.result={name:normalize(nameResult.data.text),number:(numberResult.data.text||'').match(/\b\d{1,3}\b/g)||[]};
  })().catch(()=>{});
  return entry;
}
async function recognizeVisual(source,box,token){
  if(!box.detected){
    if(++missingBatchFrames>=2)lastBatchId='';
    diagnostic('Card outline not found.');guide('Looking for the card','Keep all four edges visible.');stableFrames=0;return true
  }
  missingBatchFrames=0;
  const [index,cards]=await Promise.all([visualIndex(),catalogue()]);
  if(token!==generation)return true;
  const input=visualSignature(frame,box);
  let ranked=topMatches(input,index);
  let matches=ranked.map(record=>lookup.get(record.id)).filter(Boolean);
  if(!matches.length||ranked[0].distance>3.1){
    diagnostic('Outline found. No close artwork match. Best distance '+ranked[0].distance.toFixed(2)+'.');
    stableFrames=0;lastId='';guide('Card outline found','Move closer and reduce reflections while we identify it.');return true;
  }
  let confident=ranked[0].distance<1.6&&ranked[1].distance-ranked[0].distance>.18;
  const strongVisualMatch=ranked[0].distance<1.15&&ranked[1].distance-ranked[0].distance>.30;
  detail(matches[0]).catch(()=>{});
  if(!confident&&ranked[0].distance<2.4){
    const inputFine=fineFeature(frame,box);
    const refined=ranked.filter(record=>lookup.has(record.id)).map(record=>{
      const card=lookup.get(record.id),reference=fineReady.get(record.id);
      if(!reference)fineReference(card);
      return {...record,fine:reference?fineDistance(inputFine,reference):Infinity};
    });
    refined.sort((left,right)=>left.fine-right.fine);
    if(refined.length>1&&Number.isFinite(refined[0].fine)&&refined.every(item=>Number.isFinite(item.fine))){
      ranked=refined;matches=ranked.map(record=>lookup.get(record.id));
      confident=ranked[0].fine<.9&&ranked[1].fine-ranked[0].fine>.035;
    }
  }
  diagnostic('Best candidate '+matches[0]?.id+' · artwork distance '+ranked[0].distance.toFixed(2)
    +' · '+(confident?'confidence check passed':'needs more evidence')+'.');
  const best=matches[0];
  if(lastBatchId===best.id){guide('Card saved','Move this card away and show the next one.');return true}
  function remember(id){
    stableFrames=lastId===id&&Date.now()-lastSeen<1500?stableFrames+1:1;
    lastId=id;lastSeen=Date.now();
  }
  if(confident)remember(best.id);
  if(!confident){
    try{
      const result=requestEvidence(box,ranked.map(item=>item.id).sort().join(','),token).result;
      if(!result){stableFrames=0;lastId='';guide('Checking card details','Hold steady while we check the artwork and collector number.');return true}
      const {name,number}=result;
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
  const batch=Boolean(element('batchScan')?.checked&&stream);
  if((strongVisualMatch&&!batch)||stableFrames>=2||source!==video){await register(best,token);return true}
  guide('Match found','Hold steady for one more scan to save automatically.');
  return true;
}
async function register(card,token){
  const pending=detail(card);
  const resolved=detailReady.get(card.id)||card;
  if(token!==generation)return;
  if(!resolved?.image||!window.CardTrellisAddCard){guide('Could not save','Card details are unavailable. Try again.');return}
  const batch=Boolean(element('batchScan')?.checked&&stream);
  if(batch){lastBatchId=card.id;stableFrames=0;lastId=''}else stop(false);
  try{
    window.CardTrellisAddCard(resolved);
    if(!detailReady.has(card.id))pending.then(updated=>{
      window.CardTrellisUpdateCard?.(updated);
      if(!batch&&updated.pricing?.cardmarket){
        const market=updated.pricing.cardmarket,value=market.trend??market.avg??market.low;
        if(typeof value==='number')guide('Saved to your collection',updated.name+' · '+(updated.set?.name||'Set unknown')+' #'+updated.localId+' · €'+value.toFixed(2)+' Cardmarket reference. Start camera to scan another.');
      }
    }).catch(()=>{});
    const market=resolved.pricing?.cardmarket,value=market?.trend??market?.avg;
    guide('Saved to your collection',resolved.name+' · '+(resolved.set?.name||'Set unknown')+' #'+resolved.localId+' · '+(typeof value==='number'?'€'+value.toFixed(2)+' Cardmarket reference':'EUR price unavailable')+(batch?'. Show the next card.':'. Start camera to scan another.'));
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
  if(!details.has(card.id))details.set(card.id,getJson(api+'/cards/'+encodeURIComponent(card.id)).then(result=>{
    const updated={...card,...result,image:result.image||card.image,set:result.set||card.set};
    detailReady.set(card.id,updated);return updated;
  }).catch(()=>{details.delete(card.id);return card}));
  return details.get(card.id);
}
function show(cards,stable){
  const container=element('scannerMatches');container.replaceChildren();
  for(const [index,card] of cards.entries()){
    const row=document.createElement('div');row.className='result-card';
    const image=document.createElement('img');image.className='card-art';image.alt=card.name+' card artwork';
    if(card.image)image.src=artworkUrl(card);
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
  trackedPoints=null;pendingPoints=null;pendingCount=0;lastDetection=0;lastTracking=0;trackedBox=null;trackedAt=0;
  lastBatchId='';missingBatchFrames=0;
  const fixed=stage.querySelector('.scan-frame');if(fixed)fixed.style.display='';
  video.srcObject=null;stage.classList.remove('camera-on');element('startCamera').disabled=false;element('stopCamera').disabled=true;
  progress(false);lastId='';if(showMessage)guide('Camera stopped','Start the camera when ready.');
}
async function tick(token){
  if(!stream||token!==generation)return;
  const started=Date.now();
  try{if(video.readyState>=2)await recognize(video,token)}catch(error){
    if(token===generation)guide('Recognition unavailable',error.message+'. Check your connection and try again.');
  }
  const output=element('scanDiagnostics');
  if(output&&!output.textContent.includes('Last scan:'))output.textContent+=' Last scan: '+(Date.now()-started)+' ms.';
  if(stream&&token===generation)timer=setTimeout(()=>tick(token),120);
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
    guide('Preparing recognition','Loading the card catalogue. Text recognition loads only when needed.');progress(true,'Loading recognition');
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
window.CardTrellisCatalogue=catalogue;
window.CardTrellisResolveCard=detail;
// Prepare the local index while the user is on the home screen.
setTimeout(()=>{Promise.all([catalogue(),visualIndex()]).catch(()=>{})},50);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&stream)stop()});
window.addEventListener('pagehide',()=>stop(false));
})();
