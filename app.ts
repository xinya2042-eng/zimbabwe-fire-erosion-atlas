type Pair=[number,number];
type Metric={pixels:number;area_km2:number;pre:number|null;post:number|null;delta:number|null;name?:string;id?:number};
type Year=Metric&{year:number;hot_km2:number;provinces:Metric[];tiles:Record<string,number>};
type Atlas={ready:boolean;years:number[];unit:string;hot:number;cuts:Record<string,number[]>;palettes:Record<string,string[]>;year_summary:Year[];provinces:{id:number;name:string}[]};
const Y=Array.from({length:19},(_,i)=>2001+i);
const bounds=[[25.2,-22.6],[33.2,-15.5]];
const names:Record<string,string>={pre:'火前估算',post:'火后估算',delta:'火后 − 火前',hot:'多年增量热点',burned:'卫星检出的当年过火面积'};
const tabs:Record<string,string>={map:'专题地图',compare:'卷帘与分屏',region:'区域统计',trend:'时空演变',hot:'热点追踪',methods:'研究方法'};
const $=(id:string)=>document.getElementById(id)!;
const value=(id:string)=>($(id) as HTMLInputElement).value;
const asset=(file:string)=>new URL('data/'+file,location.href).href;
const lib=(window as any).maplibregl, geo=(window as any).GeoTIFF, project=(window as any).proj4;
const fmt=(n:number|null|undefined,d=2)=>n===null||n===undefined?'—':n.toLocaleString('zh-CN',{maximumFractionDigits:d});
const escape=(x:any)=>String(x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
const blank=()=>({type:'FeatureCollection',features:[]});
async function json(uri:string){const r=await fetch(uri);if(!r.ok)throw Error('HTTP '+r.status);return r.json();}
function alertMap(text=''){$('map-status').textContent=text;$('map-status').hidden=!text;}
function opt(list:any[],selected:any){return list.map(x=>{const [v,n]=Array.isArray(x)?x:[x,x];return `<option value="${escape(v)}" ${v===selected?'selected':''}>${escape(n)}</option>`;}).join('');}
const select=(id:string,label:string,choices:any[],v:any)=>`<label>${label}<select id="${id}">${opt(choices,v)}</select></label>`;
const btn=(id:string,label:string)=>`<button id="${id}">${label}</button>`;
function table(headers:string[],rows:string[][]){
  return '<div class="scroll-table"><table class="table"><thead><tr>'+headers.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function download(name:string,blob:Blob){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1200);
}
function csv(name:string,rows:any[][]){
  const lines=rows.map(row=>row.map(c=>'"'+String(c??'').replaceAll('"','""')+'"').join(','));
  download(name+'.csv',new Blob(['\uFEFF',lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
}
const charts=[['pre','#1c7c70'],['post','#b74125'],['delta','#586a9d']] as const;
const keys=charts.map(([key])=>key);
function plot(id:string,stats:Record<string,number|null>[],unit:string,series:ReadonlyArray<readonly [string,string]>=charts){
  const keys=series.map(([key])=>key);
  const canvas=document.getElementById(id) as HTMLCanvasElement|null;
  if(!canvas)return;
  canvas.width=640;canvas.height=270;
  canvas.setAttribute('aria-label',unit+'。'+stats.map((s,i)=>Y[i]+' 年 '+keys.map(k=>names[k]+' '+fmt(s[k])).join('，')).join('。'));
  const ctx=canvas.getContext('2d')!;ctx.scale(2,2);ctx.font='10px Microsoft YaHei';ctx.fillStyle='#466370';
  const all=stats.flatMap(s=>keys.map(k=>s[k]).filter(v=>v!==null)) as number[];
  if(!all.length){ctx.fillText('无配对有效值',20,42);return;}
  const min=Math.min(0,...all),max=Math.max(.00001,...all);
  const xy=(i:number,v:number)=>[30+i*15,105-88*(v-min)/(max-min)];
  const [,zero]=xy(0,0);
  ctx.strokeStyle='#e1e9ea';ctx.beginPath();ctx.moveTo(29,zero);ctx.lineTo(301,zero);ctx.stroke();
  for(const [key,color] of series){
    ctx.strokeStyle=color;ctx.lineWidth=1.8;ctx.beginPath();let connected=false;
    stats.forEach((s,i)=>{const v=s[key];if(v===null){connected=false;return;}
      const [x,y]=xy(i,v);if(connected)ctx.lineTo(x,y);else ctx.moveTo(x,y);connected=true;});
    ctx.stroke();
  }
  ctx.fillText(fmt(max),3,18);ctx.fillText(fmt(min),3,107);
  [0,4,9,14,18].forEach(i=>ctx.fillText(String(Y[i]),21+i*15,126));
}
type BurnYear={year:number;burned_km2:number;incomplete_km2:number;overlap_km2:number;mean_delta_mg:number|null};
let fireData:{annual:BurnYear[];frequency_colors:string[];frequency_labels:string[]}|null=null;
let fireMode='off';
const canShowFire=()=>Boolean(fireData)&&(tab==='map'||tab==='trend');
let data:Atlas|null=null;
let landCover:any=null;
let rainBackground:any=null;
let tab='map',year=2019,layer='post',left=2019,rightYear=2019,leftLayer='pre',rightLayer='post',mode='swipe',curtain=50,alpha=.92;
let map:any,second:any,timer:number|undefined,pointSeq=0,province=0,first:Pair|null=null,box:number[]|null=null,boxing=false;
let sampleData:{location:Pair;rows:Metric[]}|null=null;
let report:any=null;
let outline:any=blank(),locations:any=blank(),stream:any=blank();
const images=new Map<number,Promise<any>>();
const row=()=>data?.year_summary.find(s=>s.year===year);
const choice=[['pre','火前'],['post','火后'],['delta','增量']];
function mark(key:string,m:any){
  if(!m?.getLayer('reference-boundary')||m.activeKey===key)return;
  if(m.getLayer('erosion'))m.removeLayer('erosion');
  if(m.getSource('erosion'))m.removeSource('erosion');
  m.activeKey=key;
  const [k,y]=key.split('-');
  if(!data?.ready || (k!=='hot' && !data.year_summary.find(s=>s.year===+y)?.tiles[k]))return;
  m.addSource('erosion',{type:'raster',tileSize:256,url:'pmtiles://'+asset(key+'.pmtiles'),attribution:'Vieira 等 · CC BY 4.0'});
  m.addLayer({id:'erosion',type:'raster',source:'erosion',paint:{'raster-opacity':alpha,'raster-fade-duration':120,'raster-resampling':'nearest'}},'river');
}
function create(id:string){
  const m=new lib.Map({container:id,bounds,fitBoundsOptions:{padding:22},renderWorldCopies:false,dragRotate:false,minZoom:3,maxZoom:12,
     canvasContextAttributes:{preserveDrawingBuffer:true},
     style:{version:8,sources:{provinces:{type:'geojson',data:outline},cities:{type:'geojson',data:locations},rivers:{type:'geojson',data:stream},box:{type:'geojson',data:blank()}},
       layers:[{id:'base',type:'background',paint:{'background-color':'#deebf1'}},
         {id:'land',type:'fill',source:'provinces',paint:{'fill-color':'#bdd0ce'}},
         {id:'river',type:'line',source:'rivers',paint:{'line-color':'#537c9c','line-width':1.2}},
         {id:'active-province',type:'fill',source:'provinces',paint:{'fill-color':'#078b81','fill-opacity':0}},
         {id:'reference-boundary',type:'line',source:'provinces',paint:{'line-color':'#395b69','line-width':1}},
         {id:'cities',type:'circle',source:'cities',paint:{'circle-color':'#234860','circle-radius':3,'circle-stroke-color':'white','circle-stroke-width':1}},
         {id:'box',type:'line',source:'box',paint:{'line-color':'#008378','line-width':2,'line-dasharray':[3,2]}}]}});
  m.touchZoomRotate.disableRotation();
  m.addControl(new lib.NavigationControl({showCompass:true}),'top-right');
  m.addControl(new lib.ScaleControl({unit:'metric',maxWidth:110}),'bottom-left');
  m.on('error',(e:any)=>{alertMap('地图资源读取失败');console.error(e.error);});
  return m;
}
function camera(){
  const comparing=tab==='compare',split=comparing&&mode==='split';
  $('map-frame').classList.toggle('split',split);
  $('map-right').hidden=!comparing;$('compare-labels').hidden=!comparing;$('divider').hidden=!comparing||split;
  map.resize();
  if(!comparing)return;
  if(!second){
    second=create('map-right');
    (window as any).atlasRight=second;
    second.on('load',()=>mark(rightLayer+'-'+rightYear,second));
    second.on('click',clickMap);
    let updating=false;
    const sync=(a:any,b:any)=>{if(updating||tab!=='compare')return;updating=true;b.jumpTo({zoom:a.getZoom(),center:a.getCenter()});updating=false;};
    map.on('move',()=>sync(map,second));second.on('move',()=>sync(second,map));
  }
  second.resize();second.jumpTo({zoom:map.getZoom(),center:map.getCenter()});
  $('map-right').style.clipPath=split?'none':'inset(0 0 0 '+curtain+'%)';
  $('map-right').style.pointerEvents=split?'auto':'none';$('divider').style.left=curtain+'%';
  $('left-label').textContent=left+' · '+names[leftLayer];$('right-label').textContent=rightYear+' · '+names[rightLayer];
  mark(rightLayer+'-'+rightYear,second);
}
function paintBox(){
  if(!map.getSource('box'))return;
  const features=[];
  if(box&&tab==='region'){
    const [w,s,e,n]=box;
    features.push({type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[[[w,s],[e,s],[e,n],[w,n],[w,s]]]}});
  }
  map.getSource('box').setData({type:'FeatureCollection',features});
  map.setPaintProperty('active-province','fill-opacity',['case',['==',['get','id'],tab==='region'?province:0],.32,0]);
}
function drawFire(){
  if(!map.getLayer('reference-boundary'))return;
  const mode=canShowFire()?fireMode:'off';
  const key=mode==='frequency'?'burn-frequency':mode==='off'?null:'burned-'+year;
  if(map.fireKey!==key){
    if(map.getLayer('fire'))map.removeLayer('fire');
    if(map.getSource('fire'))map.removeSource('fire');
    map.fireKey=key;
    if(key){
      map.addSource('fire',{type:'raster',tileSize:256,url:'pmtiles://'+asset(key+'.pmtiles'),attribution:'NASA MODIS MCD64A1.061'});
      map.addLayer({id:'fire',type:'raster',source:'fire',paint:{'raster-opacity':0.95,'raster-resampling':'nearest','raster-fade-duration':0}},'river');
    }
  }
  if(map.getLayer('erosion'))map.setLayoutProperty('erosion','visibility',mode==='only'||mode==='frequency'?'none':'visible');
}
function legends(){
  const style=tab==='compare'?leftLayer:tab==='hot'?'hot':layer;
  const keys=tab==='compare'&&leftLayer!==rightLayer?[leftLayer,rightLayer]:[style];
  $('legend').hidden=!data?.ready || tab==='methods';
  if(!data?.ready)return;
  const mode=canShowFire()?fireMode:'off';
  const row=(color:string,label:string)=>`<div class="legend-row"><i class="swatch" style="background:${color}"></i>${label}</div>`;
  if(mode==='frequency'){
    $('legend').innerHTML='<strong>卫星检出过火的年数</strong><small>2001—2019 · 每年最多计一次</small>'+
      fireData!.frequency_labels.map((label,i)=>row(fireData!.frequency_colors[i],label)).join('');
    return;
  }
  const annualLegend='<strong>当年卫星检出</strong>'+row('#aa205d','检出过火');
  if(mode==='only'){
    $('legend').innerHTML=annualLegend+row('#bdd0ce','未检出（含观测不足）');
    return;
  }
  $('legend').innerHTML=keys.map(k=>{
    const cuts=data!.cuts[k], colors=data!.palettes[k];
    return `<strong>${names[k]}</strong><small>${k==='hot'?'达到阈值的年数':escape(data!.unit)}</small>`+
      colors.map((c,i)=>`<div class="legend-row"><i class="swatch" style="background:${c}"></i>${i===0?'＜ '+fmt(cuts[0],4):i===cuts.length?'≥ '+fmt(cuts[i-1],4):'['+fmt(cuts[i-1],4)+', '+fmt(cuts[i],4)+')'}</div>`).join('');
  }).join('')+'<div class="legend-row"><i class="swatch" style="background:#bdd0ce"></i>无火前／火后配对值</div>'+(mode==='overlay'?annualLegend:'');
}
function redraw(){
  document.body.dataset.module=tab;
  $('tabs').querySelectorAll('button').forEach(b=>b.dataset.tab===tab?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  $('years').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.year)===year)));
  $('timeline').hidden=['compare','methods','hot'].includes(tab);
  $('map-kicker').textContent=tabs[tab];
  $('map-title').textContent=tab==='methods'?'研究区与数据口径':tab==='compare'?'火前、火后与年际对比':tab==='hot'?'增量热点出现年数':year+' 年 · '+names[layer];
  camera();
  mark(tab==='methods'?'none':tab==='compare'?leftLayer+'-'+left:tab==='hot'?'hot':layer+'-'+year,map);
  drawFire();
  if(canShowFire()&&fireMode==='only')$('map-title').textContent=year+' 年 · MODIS 过火区域';
  if(canShowFire()&&fireMode==='frequency')$('map-title').textContent='2001—2019 年累计过火次数';
  paintBox();legends();panels();
}
function pointAt(m:any,x:number,y:number){return m.unproject([x,y]);}
const gridProjection='+proj=cea +lat_ts=30 +lon_0=0 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs';
const gridPoint=(pos:Pair)=>project('EPSG:4326',gridProjection,pos);
async function rasterImage(key:string|number){
  if(!images.has(key as number)){
    const promise=geo.fromUrl(asset(key+'.tif'),{allowFullFile:false,maxRanges:1}).then((file:any)=>file.getImage());
    images.set(key as number,promise);
    promise.catch(()=>images.delete(key as number));
  }
  return images.get(key as number)!;
}
async function sampleRaster(key:string|number,pos:Pair){
  const ds=await rasterImage(key);
  const [x,y]=gridPoint(pos);
  if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('无法将点击位置转换至原始网格');
  const [ox,oy]=ds.getOrigin(),[sx,sy]=ds.getResolution(),c=Math.floor((x-ox)/sx),r=Math.floor((y-oy)/sy);
  if(c<0||r<0||c>=ds.getWidth()||r>=ds.getHeight())return null;
  const out=await ds.readRasters({window:[c,r,c+1,r+1],interleave:true});
  return Array.from(out,(v:number)=>Number.isFinite(v)&&v!==ds.getGDALNoData()?v:null);
}
async function clickMap(e:any){
  if(!data?.ready||tab==='methods')return;
  const pos:Pair=[e.lngLat.lng,e.lngLat.lat];
  if(tab==='region'){
    if(boxing){
      if(!first){first=pos;alertMap('点击矩形的另一角');return;}
      box=[Math.min(pos[0],first[0]),Math.min(pos[1],first[1]),Math.max(pos[0],first[0]),Math.max(pos[1],first[1])];
      boxing=false;first=null;paintBox();void region();return;
    }
    const provinceHit=map.queryRenderedFeatures(e.point,{layers:['active-province']})[0];
    if(provinceHit){province=+provinceHit.properties.id;paintBox();panels();return;}
  }
  const seq=++pointSeq;alertMap('读取像元时序');
  try{
    const values=await Promise.all(Y.map(y=>sampleRaster(y,pos)));
    if(seq!==pointSeq)return;
    sampleData={location:pos,rows:values.map(v=>({pre:v?.[0]??null,post:v?.[1]??null,delta:v?.[2]??null,pixels:Number(v?.[0]!=null),area_km2:0}))};
    if(tab==='hot'){
      const counts=await sampleRaster('hot',pos);
      if(seq===pointSeq)alertMap(counts?.[1]?('达到阈值 '+counts[0]+' 年，有效 '+counts[1]+' 年'):'无配对估算');
    }else alertMap(values.some(v=>v?.[0]!=null)?'':'无配对估算');
    panels();
  }catch(err){if(seq===pointSeq){alertMap('读取像元失败');console.error(err);}}
}
async function region(){
  if(!data?.ready||!box)return;
  const y=year,bounds=box,variable=layer;
  const input=document.getElementById('threshold') as HTMLInputElement|null;
  const threshold=input?.value.trim()&&input.checkValidity()?input.valueAsNumber:null;
  alertMap('在原始网格计算框选统计');
  try{
    const ds=await rasterImage(y);
    const [xMin,yMin]=gridPoint([bounds[0],bounds[1]]);
    const [xMax,yMax]=gridPoint([bounds[2],bounds[3]]);
    const [ox,oy]=ds.getOrigin(),[sx,sy]=ds.getResolution();
    // Projected longitude and latitude remain separable in EPSG:6933.
    // A selected cell must have its center inside the box.
    const start=(v:number,o:number,step:number,limit:number)=>Math.max(0,Math.min(limit,Math.ceil((v-o)/step-.5)));
    const end=(v:number,o:number,step:number,limit:number)=>Math.max(0,Math.min(limit,Math.floor((v-o)/step-.5)+1));
    const window=[start(xMin,ox,sx,ds.getWidth()),start(yMax,oy,sy,ds.getHeight()),
      end(xMax,ox,sx,ds.getWidth()),end(yMin,oy,sy,ds.getHeight())];
    const band={pre:0,post:1,delta:2}[variable as 'pre'|'post'|'delta'];
    let pixels=0,total=0,above=0;
    if(window[0]<window[2]&&window[1]<window[3]){
      const cells=await ds.readRasters({window,samples:[band],interleave:true});
      const empty=ds.getGDALNoData();
      for(const v of cells){
        if(!Number.isFinite(v)||v===empty)continue;
        pixels++;total+=v;
        if(threshold!==null&&v>=threshold)above++;
      }
    }
    if(year!==y||tab!=='region'||box!==bounds||layer!==variable)return;
    const pixelArea=Math.abs(sx*sy)/1e6;
    report={year:y,layer:variable,bounds,pixels,area_km2:pixels*pixelArea,
      mean:pixels?total/pixels:null,threshold,threshold_km2:threshold===null?null:above*pixelArea};
    alertMap();panels();
  }catch(error){alertMap('框选计算失败');console.error(error);}
}
