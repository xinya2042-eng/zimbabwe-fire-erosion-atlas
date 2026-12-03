                          
                                                                                                                       
                                                                                             
                                                                                                                                                                                       
const Y=Array.from({length:19},(_,i)=>2001+i);
const bounds=[[25.2,-22.6],[33.2,-15.5]];
const names                      ={pre:'火前估算',post:'火后估算',delta:'火后 − 火前',hot:'多年增量热点',burned:'卫星检出的当年过火面积'};
const tabs                      ={map:'专题地图',compare:'卷帘与分屏',region:'区域统计',trend:'时空演变',hot:'热点追踪',methods:'研究方法'};
const $=(id       )=>document.getElementById(id) ;
const value=(id       )=>($(id)                    ).value;
const asset=(file       )=>new URL('data/'+file,location.href).href;
const lib=(window       ).maplibregl, geo=(window       ).GeoTIFF, project=(window       ).proj4;
const fmt=(n                      ,d=2)=>n===null||n===undefined?'—':n.toLocaleString('zh-CN',{maximumFractionDigits:d});
const escape=(x    )=>String(x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c] ));
const blank=()=>({type:'FeatureCollection',features:[]});
async function json(uri       ){const r=await fetch(uri);if(!r.ok)throw Error('HTTP '+r.status);return r.json();}
function alertMap(text=''){$('map-status').textContent=text;$('map-status').hidden=!text;}
function opt(list      ,selected    ){return list.map(x=>{const [v,n]=Array.isArray(x)?x:[x,x];return `<option value="${escape(v)}" ${v===selected?'selected':''}>${escape(n)}</option>`;}).join('');}
const select=(id       ,label       ,choices      ,v    )=>`<label>${label}<select id="${id}">${opt(choices,v)}</select></label>`;
const btn=(id       ,label       )=>`<button id="${id}">${label}</button>`;
function table(headers         ,rows           ){
  return '<div class="scroll-table"><table class="table"><thead><tr>'+headers.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function download(name       ,blob     ){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1200);
}
function csv(name       ,rows        ){
  const lines=rows.map(row=>row.map(c=>'"'+String(c??'').replaceAll('"','""')+'"').join(','));
  download(name+'.csv',new Blob(['\uFEFF',lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
}
const charts=[['pre','#1c7c70'],['post','#b74125'],['delta','#586a9d']]         ;
const keys=charts.map(([key])=>key);
function plot(id       ,stats                             ,unit       ,series                                        =charts){
  const keys=series.map(([key])=>key);
  const canvas=document.getElementById(id)                          ;
  if(!canvas)return;
  canvas.width=640;canvas.height=270;
  canvas.setAttribute('aria-label',unit+'。'+stats.map((s,i)=>Y[i]+' 年 '+keys.map(k=>names[k]+' '+fmt(s[k])).join('，')).join('。'));
  const ctx=canvas.getContext('2d') ;ctx.scale(2,2);ctx.font='10px Microsoft YaHei';ctx.fillStyle='#466370';
  const all=stats.flatMap(s=>keys.map(k=>s[k]).filter(v=>v!==null))            ;
  if(!all.length){ctx.fillText('无配对有效值',20,42);return;}
  const min=Math.min(0,...all),max=Math.max(.00001,...all);
  const xy=(i       ,v       )=>[30+i*15,105-88*(v-min)/(max-min)];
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
                                                                                                                 
let fireData                                                                             =null;
let fireMode='off';
const canShowFire=()=>Boolean(fireData)&&(tab==='map'||tab==='trend');
let data           =null;
let landCover    =null;
let rainBackground    =null;
let tab='map',year=2019,layer='post',left=2019,rightYear=2019,leftLayer='pre',rightLayer='post',mode='swipe',curtain=50,alpha=.92;
let map    ,second    ,timer                 ,pointSeq=0,province=0,first          =null,box              =null,boxing=false;
let sampleData                                   =null;
let report    =null;
let outline    =blank(),locations    =blank(),stream    =blank();
const images=new Map                     ();
const row=()=>data?.year_summary.find(s=>s.year===year);
const choice=[['pre','火前'],['post','火后'],['delta','增量']];
function mark(key       ,m    ){
  if(!m?.getLayer('reference-boundary')||m.activeKey===key)return;
  if(m.getLayer('erosion'))m.removeLayer('erosion');
  if(m.getSource('erosion'))m.removeSource('erosion');
  m.activeKey=key;
  const [k,y]=key.split('-');
  if(!data?.ready || (k!=='hot' && !data.year_summary.find(s=>s.year===+y)?.tiles[k]))return;
  m.addSource('erosion',{type:'raster',tileSize:256,url:'pmtiles://'+asset(key+'.pmtiles'),attribution:'Vieira 等 · CC BY 4.0'});
  m.addLayer({id:'erosion',type:'raster',source:'erosion',paint:{'raster-opacity':alpha,'raster-fade-duration':120,'raster-resampling':'nearest'}},'river');
}
function create(id       ){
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
  m.on('error',(e    )=>{alertMap('地图资源读取失败');console.error(e.error);});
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
    (window       ).atlasRight=second;
    second.on('load',()=>mark(rightLayer+'-'+rightYear,second));
    second.on('click',clickMap);
    let updating=false;
    const sync=(a    ,b    )=>{if(updating||tab!=='compare')return;updating=true;b.jumpTo({zoom:a.getZoom(),center:a.getCenter()});updating=false;};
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
  const row=(color       ,label       )=>`<div class="legend-row"><i class="swatch" style="background:${color}"></i>${label}</div>`;
  if(mode==='frequency'){
    $('legend').innerHTML='<strong>卫星检出过火的年数</strong><small>2001—2019 · 每年最多计一次</small>'+
      fireData .frequency_labels.map((label,i)=>row(fireData .frequency_colors[i],label)).join('');
    return;
  }
  const annualLegend='<strong>当年卫星检出</strong>'+row('#aa205d','检出过火');
  if(mode==='only'){
    $('legend').innerHTML=annualLegend+row('#bdd0ce','未检出（含观测不足）');
    return;
  }
  $('legend').innerHTML=keys.map(k=>{
    const cuts=data .cuts[k], colors=data .palettes[k];
    return `<strong>${names[k]}</strong><small>${k==='hot'?'达到阈值的年数':escape(data .unit)}</small>`+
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
function pointAt(m    ,x       ,y       ){return m.unproject([x,y]);}
const gridProjection='+proj=cea +lat_ts=30 +lon_0=0 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs';
const gridPoint=(pos     )=>project('EPSG:4326',gridProjection,pos);
async function rasterImage(key              ){
  if(!images.has(key          )){
    const promise=geo.fromUrl(asset(key+'.tif'),{allowFullFile:false,maxRanges:1}).then((file    )=>file.getImage());
    images.set(key          ,promise);
    promise.catch(()=>images.delete(key          ));
  }
  return images.get(key          ) ;
}
async function sampleRaster(key              ,pos     ){
  const ds=await rasterImage(key);
  const [x,y]=gridPoint(pos);
  if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('无法将点击位置转换至原始网格');
  const [ox,oy]=ds.getOrigin(),[sx,sy]=ds.getResolution(),c=Math.floor((x-ox)/sx),r=Math.floor((y-oy)/sy);
  if(c<0||r<0||c>=ds.getWidth()||r>=ds.getHeight())return null;
  const out=await ds.readRasters({window:[c,r,c+1,r+1],interleave:true});
  return Array.from(out,(v       )=>Number.isFinite(v)&&v!==ds.getGDALNoData()?v:null);
}
async function clickMap(e    ){
  if(!data?.ready||tab==='methods')return;
  const pos     =[e.lngLat.lng,e.lngLat.lat];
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
  const input=document.getElementById('threshold')                         ;
  const threshold=input?.value.trim()&&input.checkValidity()?input.valueAsNumber:null;
  alertMap('在原始网格计算框选统计');
  try{
    const ds=await rasterImage(y);
    const [xMin,yMin]=gridPoint([bounds[0],bounds[1]]);
    const [xMax,yMax]=gridPoint([bounds[2],bounds[3]]);
    const [ox,oy]=ds.getOrigin(),[sx,sy]=ds.getResolution();
    // Projected longitude and latitude remain separable in EPSG:6933.
    // A selected cell must have its center inside the box.
    const start=(v       ,o       ,step       ,limit       )=>Math.max(0,Math.min(limit,Math.ceil((v-o)/step-.5)));
    const end=(v       ,o       ,step       ,limit       )=>Math.max(0,Math.min(limit,Math.floor((v-o)/step-.5)+1));
    const window=[start(xMin,ox,sx,ds.getWidth()),start(yMax,oy,sy,ds.getHeight()),
      end(xMax,ox,sx,ds.getWidth()),end(yMin,oy,sy,ds.getHeight())];
    const band={pre:0,post:1,delta:2}[variable                        ];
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

function bind(id       ,event       ,fn                 ){document.getElementById(id)?.addEventListener(event,e=>fn((e.target                    ).value));}
function metric(label       ,v                      ,units       ){
  return `<div class="metric"><span>${label}</span><strong>${fmt(v,3)}</strong><small>${escape(units)}</small></div>`;
}
const chartLabels=charts.map(([k,c])=>`<span><i class="swatch" style="background:${c}"></i> ${names[k]}</span>`).join(' ');
const controls=()=>'<label>不透明度<input id="alpha" type="range" min="0" max="100" value="'+Math.round(alpha*100)+'"></label>';
const refLinks='<p><a href="https://doi.org/10.5281/zenodo.17404150" target="_blank" rel="noreferrer">Vieira 等原始数据 · CC BY 4.0</a> · <a href="https://doi.org/10.1038/s41561-025-01876-0" target="_blank" rel="noreferrer">论文</a></p>';
function methods(){
  return '<h2>研究对象与统计口径</h2><p>Vieira 等以 RUSLE 模拟火灾前与火灾影响下的坡面土壤流失。火后情景包含此前火灾及随后的植被恢复影响。火前与火后层是同一年度的模型情景。</p>'+
    '<h3>过火与侵蚀是两套数据</h3><p>同一像元并非每年都过火。过火层来自 NASA MCD64A1.061 月度 BurnDate 与 QA，按年去重。火后估算包含当年火灾和过去火灾的累积影响及植被恢复。火前与火后是同年模型情景，并非两次实测。侵蚀图上的灰色表示缺少有效配对估算。过火图的灰底或透明位置表示当年未检出，可能是未烧、漏检或资料不全。</p><p>按原生约 463 m MODIS 网格判读，最近邻投影到 500 m 等面积网格计算检出面积。累计数指检出过火的年数，同一像元一年最多计一次。只有 12 个月均为陆地有效观测且均未标记观测期缩短，才计为该年完整观测。其余未检出的区域单列为观测不全。累计图的正值是检出年数，漏检或缺测可能使该数偏低。 <a href="https://developers.google.com/earth-engine/datasets/catalog/MODIS_061_MCD64A1" target="_blank" rel="noreferrer">NASA 数据与许可</a></p><h3>共同像元与年际比较</h3><p>每年只统计津巴布韦境内当年 PRE 与 POST 均有效的像元。像元中心确定归属，原始 EPSG:6933 网格每 200 m 像元面积为 0.04 km²。各年覆盖范围可能改变，时间图应结合有效面积解读。资料缺失与真实零值分别记录。</p>'+
    '<h3>数据来源与许可</h3>'+refLinks+'<p>省界采用 geoBoundaries 发布的 2020 年 ADM1，原始数据来源为 ZIMSTAT 等，CC BY 3.0 IGO。城市和河流为 Natural Earth 公开领域数据。</p>';
}
function context(){
  const land=landCover?('<p>2019 年耕地约占 '+fmt(landCover.cropland_percent,1)+'%，来自 '+fmt(landCover.pixels,0)+' 个 1 km 等面积网格的最近邻样本。</p>'):'';
  const rain=rainBackground?('<p>'+escape(rainBackground.label)+' · '+('1 月 '+fmt(rainBackground.months.January.mean,2)+'，7 月 '+fmt(rainBackground.months.July.mean,2))+' '+escape(rainBackground.unit)+'。此结果为独立背景统计。</p>'):'';
  return '<h2>独立背景资料</h2><p>以下资料用于解释背景。网页地图的 PRE、POST 和两者差值均取自 Vieira 等的公开结果。</p>'+
   '<h3>降雨侵蚀力</h3><p>GloREDa 全球 1 km 月气候均值，反映降雨侵蚀力的季节性背景。 <a href="https://doi.org/10.5281/zenodo.8036998" target="_blank" rel="noreferrer">数据及许可</a></p>'+rain+
   '<h3>土地覆盖背景</h3><p>GLC_FCS30D 30 m 年度土地覆盖，适合提供耕地、林地和草地的空间背景。 <a href="https://zenodo.org/records/15063683" target="_blank" rel="noreferrer">数据及许可</a></p>'+land;
}
function panelPoint(){
  if(!sampleData||tab==='methods')return '';
  const rows=sampleData.rows;
  return '<section id="point"><div class="actions"><h2>像元时序</h2>'+btn('close-point','关闭')+'</div><p>'+fmt(sampleData.location[0],5)+'°E，'+fmt(-sampleData.location[1],5)+'°S</p>'+
    '<p class="chart-key">'+chartLabels+'</p><canvas id="point-chart" class="chart" role="img"></canvas>'+
    table(['年份','火前','火后','增量'],Y.map((y,i)=>[String(y),...keys.map(k=>fmt(rows[i][k],4))]))+btn('point-csv','导出像元 CSV')+'</section><hr>';
}
function panels(){
  const unit=data?.unit||'';
  const stats=row();
  let top='',summary='';
  if(tab==='methods'){top=methods();summary=context();}
  else if(!data?.ready){
    top='<h2>数据准备进度</h2><p class="note">公开栅格正在获取或等待核验。当前地图可查看公开省界、水系和城市。</p>'+refLinks;
    summary='<h2>'+tabs[tab]+'</h2><p>专题交互将在原始栅格校验及裁剪完成后启用。</p>';
  }else if(tab==='compare'){
    top='<h2>选择年份与情景</h2><div class="row">'+select('left','左期',Y,left)+select('left-layer','左图',choice,leftLayer)+'</div><div class="row">'+
      select('right','右期',Y,rightYear)+select('right-layer','右图',choice,rightLayer)+'</div><div class="row">'+btn('swipe','卷帘')+btn('split','同步分屏')+'</div>'+
      (mode==='swipe'?'<label>卷帘位置<input id="curtain" type="range" min="2" max="98" value="'+curtain+'"></label>':'')+controls();
    summary='<h2>对比口径</h2><p>同年对比使用同一批 PRE/POST 配对有效像元。跨年两侧可见范围随各年资料覆盖改变。</p>';
  }else if(tab==='region'){
    const list=[...(stats?.provinces||[])].filter(p=>p.pixels>0).sort((a,b)=>(b.delta??0)-(a.delta??0));
    top='<h2>分区与框选</h2><div class="row">'+select('province','省份',[[0,'全国'],...data.provinces.map(p=>[p.id,p.name])],province)+'</div>'+
      '<div class="row">'+btn('box','框选两角')+btn('clear','清除')+'</div><div class="row">'+select('layer','变量',choice,layer)+
      '<label>阈值<input id="threshold" type="number" step="any"></label>'+btn('recalc','计算')+'</div>';
    summary='<h2>分省排序 · '+year+'</h2><p>按平均火后增量排序。面积为 PRE/POST 配对有效域。</p>'+
     table(['省份','配对 km²','增量'],list.map(r=>[`<button data-province="${r.id}">${escape(r.name)}</button>`,fmt(r.area_km2),fmt(r.delta,3)]))+
     btn('province-csv','导出分省 CSV');
    if(province)summary+='<h3>选中省份 · '+escape(unit)+'</h3><canvas class="chart" id="province-chart" role="img"></canvas>';
    if(report)summary+='<h3>框选结果 · '+report.year+'</h3><div class="metrics">'+metric('有效面积',report.area_km2,'km²')+
      metric('像元均值',report.mean,unit)+(report.threshold_km2===null?'':metric('阈值命中',report.threshold_km2,'km²'))+'</div>'+btn('region-csv','导出框选 CSV');
  }else if(tab==='hot'){
    top='<h2>火后增量热点</h2><p>热点阈值为整个研究期正增量样本的第 90 百分位，固定为 '+fmt(data.hot,5)+' '+escape(unit)+'。颜色表示达到阈值的年份数。</p>'+controls();
    summary='<h2>各年命中面积</h2><p>点击像元可同时查看命中年数和有效年数。年份命中数受年度估算覆盖范围影响。</p>'+
      table(['年份','配对 km²','热点 km²'],data.year_summary.map(s=>[String(s.year),fmt(s.area_km2),fmt(s.hot_km2)]))+btn('annual-csv','导出年度 CSV');
  }else{
    top='<h2>侵蚀情景</h2><div class="row">'+select('layer','图层',choice,layer)+'</div>'+controls();
    summary='<h2>'+year+' 年 · 配对有效域</h2><div class="metrics">'+metric('有效面积',stats?.area_km2,'km²')+metric('火前均值',stats?.pre,unit)+
      metric('火后均值',stats?.post,unit)+'</div><p>火后增量均值 '+fmt(stats?.delta,4)+' '+escape(unit)+'。</p>'+
      '<h3>全国配对估算趋势</h3><p class="chart-key">'+chartLabels+'</p><canvas class="chart" id="national-chart" role="img"></canvas>'+
      '<p>各年有效域面积随资料覆盖变化。</p>'+btn('annual-csv','导出年度 CSV');
    if(tab==='trend')summary+=table(['年份','配对 km²','火前','火后','增量'],data.year_summary.map(s=>[String(s.year),fmt(s.area_km2),...keys.map(k=>fmt(s[k],3))]));
  }
  if(canShowFire()){
    const r=fireData .annual.find(item=>item.year===year) ;
    top+='<h3>卫星过火图层</h3><div class="row">'+select('fire-mode','模式',
      [['off','仅侵蚀'],['overlay','叠加当年过火'],['only','仅当年过火'],['frequency','累计过火次数']],fireMode)+'</div>'+
      '<p>紫色表示当年卫星检出过火。侵蚀配对有效区的范围与当年过火范围可以不同。</p>';
    const fireSummary='<h2>'+year+' 年 · 过火与侵蚀</h2><div class="metrics">'+metric('过火面积',r.burned_km2,'km²')+
      metric('与侵蚀有效域重叠',r.overlap_km2,'km²')+metric('重叠区平均增量',r.mean_delta_mg,unit)+'</div>'+
      '<p>平均增量只对重叠区计算，仍含历史火灾影响。未检出且观测不全的面积为 '+fmt(r.incomplete_km2)+' km²。</p>'+
      '<h3>全国年度检出过火面积（km²）</h3><canvas id="burn-chart" class="chart" role="img"></canvas>'+
      '<details><summary>查看 19 年面积数据表</summary>'+
      table(['年份','检出过火面积（km²）'],fireData .annual.map(item=>[String(item.year),fmt(item.burned_km2)]))+'</details>'+
      btn('burn-csv','导出过火面积 CSV')+'<hr>';
    summary=fireMode!=='off'||tab==='trend'?fireSummary+summary:summary+fireSummary;
  }
  $('tools').innerHTML=top;$('results').innerHTML=panelPoint()+summary;
  if(fireData)plot('burn-chart',fireData.annual.map(r=>({burned:r.burned_km2})),'km²',[['burned','#aa205d']]);
  bind('fire-mode','change',v=>{fireMode=v;redraw();});
  bind('burn-csv','click',()=>csv('津巴布韦年度过火面积',[
    ['年份','检出过火面积 km²','未检出且观测不全 km²','与侵蚀有效域重叠 km²','重叠区平均增量 Mg'],
    ...fireData .annual.map(r=>[r.year,r.burned_km2,r.incomplete_km2,r.overlap_km2,r.mean_delta_mg])]));
  if(!data?.ready)return;
  const nullMetric={pre:null,post:null,delta:null};
  plot('national-chart',data.year_summary,unit);
  plot('province-chart',data.year_summary.map(s=>s.provinces.find(p=>p.id===province)??nullMetric),unit);
  if(sampleData)plot('point-chart',sampleData.rows,unit);
  bind('close-point','click',()=>{pointSeq++;sampleData=null;panels();});
  bind('alpha','input',v=>{alpha=+v/100;for(const m of [map,second].filter(Boolean))if(m.getLayer('erosion'))m.setPaintProperty('erosion','raster-opacity',alpha);});
  bind('layer','change',v=>{layer=v;redraw();});
  bind('left','change',v=>{left=+v;redraw();});bind('right','change',v=>{rightYear=+v;redraw();});
  bind('left-layer','change',v=>{leftLayer=v;redraw();});bind('right-layer','change',v=>{rightLayer=v;redraw();});
  bind('swipe','click',()=>{mode='swipe';redraw();});bind('split','click',()=>{mode='split';redraw();});
  bind('curtain','input',v=>moveCurtain(+v));
  bind('province','change',v=>{province=+v;paintBox();panels();});
  $('results').querySelectorAll                   ('[data-province]').forEach(b=>b.onclick=()=>{province=Number(b.dataset.province);paintBox();panels();});
  bind('box','click',()=>{boxing=true;first=null;alertMap('点击矩形的第一角');});
  bind('clear','click',()=>{boxing=false;first=null;box=null;report=null;alertMap();paintBox();panels();});
  bind('recalc','click',()=>{if(box)void region();else alertMap('请先框选区域');});
  bind('point-csv','click',()=>csv('像元时序',[['年','经度','纬度','火前 '+unit,'火后 '+unit,'增量 '+unit],
    ...Y.map((y,i)=>[y,...sampleData .location,...keys.map(k=>sampleData .rows[i][k])])]));
  bind('annual-csv','click',()=>csv('年度统计',[['年','配对面积 km²','火前均值 '+unit,'火后均值 '+unit,'增量均值 '+unit,'热点 km²'],
    ...data .year_summary.map(s=>[s.year,s.area_km2,...keys.map(k=>s[k]),s.hot_km2])]));
  bind('province-csv','click',()=>csv('省级统计',[['年','省份','配对面积 km²','火前均值 '+unit,'火后均值 '+unit,'增量均值 '+unit],
    ...data .year_summary.flatMap(s=>s.provinces.map(p=>[s.year,p.name,p.area_km2,...keys.map(k=>p[k])]))]));
  bind('region-csv','click',()=>csv('框选统计',[Object.keys(report),Object.values(report)]));
}
function moveCurtain(position       ){
  curtain=position;$('divider').style.left=position+'%';$('map-right').style.clipPath='inset(0 0 0 '+position+'%)';
}
function exportMap(){
  const f=$('map-frame'),w=f.clientWidth,h=f.clientHeight;
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h+75;
  const ctx=canvas.getContext('2d') ;
  ctx.fillStyle='white';ctx.fillRect(0,0,w,h+75);
  ctx.fillStyle='#234454';ctx.font='bold 16px Microsoft YaHei';ctx.fillText('津巴布韦 · '+$('map-title').textContent,10,24,w-20);
  const paired=tab==='compare'&&second,split=paired&&mode==='split';
  const x=paired?Math.round(w*(split?.5:curtain/100)):w;
  ctx.drawImage(map.getCanvas(),0,34,split?x:w,h);
  if(paired){
    ctx.save();ctx.beginPath();ctx.rect(x,34,w-x,h);ctx.clip();ctx.drawImage(second.getCanvas(),split?x:0,34,split?w-x:w,h);ctx.restore();
    ctx.fillStyle='#234454';ctx.fillRect(x-1,34,2,h);ctx.font='12px Microsoft YaHei';
    ctx.fillText($('left-label').textContent||'',12,53);ctx.fillText($('right-label').textContent||'',Math.max(x+6,w-150),53,w-(x+8));
  }
  const legend=[...$('legend').querySelectorAll             ('.legend-row')];
  ctx.font='10px Microsoft YaHei';ctx.fillStyle='white';ctx.fillRect(w-134,h+26-legend.length*12,128,legend.length*12+7);
  legend.forEach((r,i)=>{
    const y=h+29-(legend.length-i)*12;ctx.fillStyle=(r.firstElementChild               ).style.background;ctx.fillRect(w-128,y,10,7);
    ctx.fillStyle='#234454';ctx.fillText(r.textContent||'',w-114,y+7,100);
  });
  const scale=$('map-left').querySelector('.maplibregl-ctrl-scale')                    ;
  if(scale){ctx.fillStyle='white';ctx.fillRect(7,h+5,scale.offsetWidth+10,20);ctx.fillStyle='#234454';ctx.fillRect(10,h+21,scale.offsetWidth,2);ctx.fillText(scale.textContent||'',11,h+17);}
  ctx.fillStyle='#234454';ctx.fillText('N ↑',10,85);
  ctx.fillText('Vieira 等 · CC BY 4.0 · '+(data?.unit||'参考地图')+' · geoBoundaries / Natural Earth',10,h+53,w-15);
  canvas.toBlob(b=>{if(b)download('津巴布韦-'+tab+'-'+year+'.png',b);});
}







async function start(){
  [outline,locations,stream]=await Promise.all(['provinces','places','rivers'].map(k=>json(asset(k+'.geojson'))));
  fireData=await json(asset('burned-area.json'));
  const catalog=await json(asset('background.json'));
  if(catalog.landcover)landCover=await json(asset('landcover-2019.json'));
  if(catalog.rain)rainBackground=await json(asset('rain-background.json'));
  const availability=await fetch(asset('atlas.json'));
  if(availability.ok)data=await availability.json();
  else if(availability.status!==404)throw Error('数据清单响应异常');
  const pm=new (window       ).pmtiles.Protocol();
  const c=document.createElement('canvas');c.width=c.height=1;
  const transparent=Uint8Array.from(atob(c.toDataURL().split(',')[1]),s=>s.charCodeAt(0));
  lib.addProtocol('pmtiles',async (request    ,abort    )=>{
    const r=await pm.tile(request,abort);return r.data===null?{data:transparent.slice()}:r;
  });
  map=create('map-left');(window       ).atlasMap=map;
  map.on('click',clickMap);
  map.on('idle',()=>{document.body.dataset.mapReady='true';});
  const cities=new Set(['Harare','Bulawayo','Chinhoyi','Kariba','Hwange','Mutare','Gweru','Masvingo']);
  map.on('load',()=>{
    for(const f of locations.features.filter((f    )=>cities.has(f.properties.name))){
      const label=document.createElement('span');label.className='city-label';label.textContent=f.properties.name;
      new lib.Marker({element:label,anchor:'left',offset:[5,-2]}).setLngLat(f.geometry.coordinates).addTo(map);
    }
    redraw();
  });
  const lookup=new Map            ();
  for(const f of [...locations.features,...outline.features]){
    if(!f.properties.name)continue;
    const option=document.createElement('option');option.value=f.properties.name;
    $('locations').append(option);lookup.set(option.value.toLowerCase(),f);
  }
  $('search-form').onsubmit=e=>{
    e.preventDefault();
    const aliases                      ={'哈拉雷':'harare','布拉瓦约':'bulawayo','圭鲁':'gweru','穆塔雷':'mutare','马斯温戈':'masvingo'};
    const q=value('search').trim().toLowerCase(),name=aliases[q]||q;
    const f=lookup.get(name)||[...lookup.keys()].find(k=>name.length>=3&&k.startsWith(name))&&lookup.get([...lookup.keys()].find(k=>name.length>=3&&k.startsWith(name)) );
    const xy=q.split(/[,，\s]+/).map(Number);
    if(f?.geometry.type==='Point')map.jumpTo({center:f.geometry.coordinates,zoom:8});
    else if(f){
      const extent=[Infinity,Infinity,-Infinity,-Infinity];
      function walk(v    ){if(typeof v[0]==='number'){
        extent[0]=Math.min(extent[0],v[0]);extent[1]=Math.min(extent[1],v[1]);
        extent[2]=Math.max(extent[2],v[0]);extent[3]=Math.max(extent[3],v[1]);
      }else v.forEach(walk);}
      walk(f.geometry.coordinates);map.fitBounds([[extent[0],extent[1]],[extent[2],extent[3]]],{padding:45,animate:false});
    }else if(xy.length===2&&xy.every(Number.isFinite)&&xy[0]>=24&&xy[0]<=34&&xy[1]>=-24&&xy[1]<=-14)map.jumpTo({center:xy,zoom:8.5});
    else{$('search-result').textContent='输入城市、省名或经度、纬度';return;}
    $('search-result').textContent=f?.properties.name||'坐标已定位';
  };
  $('years').innerHTML=Y.map(y=>`<button data-year="${y}" aria-label="${y} 年" ${data?.ready?'':'disabled'}>${y}</button>`).join('');
  ($('play')                     ).disabled=!data?.ready;
  const stop=()=>{clearInterval(timer);timer=undefined;$('play').textContent='▶ 播放';};
  const choose=(y       )=>{year=y;report=null;alertMap();redraw();};
  $('years').onclick=e=>{const b=(e.target               ).closest('button');if(b&&!b.disabled){stop();choose(Number(b.dataset.year));}};
  $('play').onclick=()=>{
    if(!data?.ready)return;
    if(timer!==undefined){stop();return;}
    $('play').textContent='Ⅱ 暂停';timer=window.setInterval(()=>choose(Y[(Y.indexOf(year)+1)%Y.length]),1450);
  };
  $('tabs').onclick=e=>{
    const b=(e.target               ).closest('button');
    if(!b?.dataset.tab)return;
    stop();pointSeq++;sampleData=null;tab=b.dataset.tab;alertMap();redraw();
  };
  $('home').onclick=()=>map.fitBounds(bounds,{padding:22,animate:false});
  $('png').onclick=exportMap;
  const d=$('divider');
  d.onpointerdown=e=>d.setPointerCapture(e.pointerId);
  d.onpointermove=e=>{
    if(!d.hasPointerCapture(e.pointerId))return;
    const r=$('map-frame').getBoundingClientRect(),p=Math.min(98,Math.max(2,(e.clientX-r.x)/r.width*100));
    moveCurtain(p);const s=document.getElementById('curtain')                    ;if(s)s.value=String(p);
  };
  redraw();
}
start().catch(error=>{alertMap('初始化失败');console.error(error);});



