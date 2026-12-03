function bind(id:string,event:string,fn:(v:string)=>void){document.getElementById(id)?.addEventListener(event,e=>fn((e.target as HTMLInputElement).value));}
function metric(label:string,v:number|null|undefined,units:string){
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
    const r=fireData!.annual.find(item=>item.year===year)!;
    top+='<h3>卫星过火图层</h3><div class="row">'+select('fire-mode','模式',
      [['off','仅侵蚀'],['overlay','叠加当年过火'],['only','仅当年过火'],['frequency','累计过火次数']],fireMode)+'</div>'+
      '<p>紫色表示当年卫星检出过火。侵蚀配对有效区的范围与当年过火范围可以不同。</p>';
    const fireSummary='<h2>'+year+' 年 · 过火与侵蚀</h2><div class="metrics">'+metric('过火面积',r.burned_km2,'km²')+
      metric('与侵蚀有效域重叠',r.overlap_km2,'km²')+metric('重叠区平均增量',r.mean_delta_mg,unit)+'</div>'+
      '<p>平均增量只对重叠区计算，仍含历史火灾影响。未检出且观测不全的面积为 '+fmt(r.incomplete_km2)+' km²。</p>'+
      '<h3>全国年度检出过火面积（km²）</h3><canvas id="burn-chart" class="chart" role="img"></canvas>'+
      '<details><summary>查看 19 年面积数据表</summary>'+
      table(['年份','检出过火面积（km²）'],fireData!.annual.map(item=>[String(item.year),fmt(item.burned_km2)]))+'</details>'+
      btn('burn-csv','导出过火面积 CSV')+'<hr>';
    summary=fireMode!=='off'||tab==='trend'?fireSummary+summary:summary+fireSummary;
  }
  $('tools').innerHTML=top;$('results').innerHTML=panelPoint()+summary;
  if(fireData)plot('burn-chart',fireData.annual.map(r=>({burned:r.burned_km2})),'km²',[['burned','#aa205d']]);
  bind('fire-mode','change',v=>{fireMode=v;redraw();});
  bind('burn-csv','click',()=>csv('津巴布韦年度过火面积',[
    ['年份','检出过火面积 km²','未检出且观测不全 km²','与侵蚀有效域重叠 km²','重叠区平均增量 Mg'],
    ...fireData!.annual.map(r=>[r.year,r.burned_km2,r.incomplete_km2,r.overlap_km2,r.mean_delta_mg])]));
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
  $('results').querySelectorAll<HTMLButtonElement>('[data-province]').forEach(b=>b.onclick=()=>{province=Number(b.dataset.province);paintBox();panels();});
  bind('box','click',()=>{boxing=true;first=null;alertMap('点击矩形的第一角');});
  bind('clear','click',()=>{boxing=false;first=null;box=null;report=null;alertMap();paintBox();panels();});
  bind('recalc','click',()=>{if(box)void region();else alertMap('请先框选区域');});
  bind('point-csv','click',()=>csv('像元时序',[['年','经度','纬度','火前 '+unit,'火后 '+unit,'增量 '+unit],
    ...Y.map((y,i)=>[y,...sampleData!.location,...keys.map(k=>sampleData!.rows[i][k])])]));
  bind('annual-csv','click',()=>csv('年度统计',[['年','配对面积 km²','火前均值 '+unit,'火后均值 '+unit,'增量均值 '+unit,'热点 km²'],
    ...data!.year_summary.map(s=>[s.year,s.area_km2,...keys.map(k=>s[k]),s.hot_km2])]));
  bind('province-csv','click',()=>csv('省级统计',[['年','省份','配对面积 km²','火前均值 '+unit,'火后均值 '+unit,'增量均值 '+unit],
    ...data!.year_summary.flatMap(s=>s.provinces.map(p=>[s.year,p.name,p.area_km2,...keys.map(k=>p[k])]))]));
  bind('region-csv','click',()=>csv('框选统计',[Object.keys(report),Object.values(report)]));
}
function moveCurtain(position:number){
  curtain=position;$('divider').style.left=position+'%';$('map-right').style.clipPath='inset(0 0 0 '+position+'%)';
}
function exportMap(){
  const f=$('map-frame'),w=f.clientWidth,h=f.clientHeight;
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h+75;
  const ctx=canvas.getContext('2d')!;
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
  const legend=[...$('legend').querySelectorAll<HTMLElement>('.legend-row')];
  ctx.font='10px Microsoft YaHei';ctx.fillStyle='white';ctx.fillRect(w-134,h+26-legend.length*12,128,legend.length*12+7);
  legend.forEach((r,i)=>{
    const y=h+29-(legend.length-i)*12;ctx.fillStyle=(r.firstElementChild as HTMLElement).style.background;ctx.fillRect(w-128,y,10,7);
    ctx.fillStyle='#234454';ctx.fillText(r.textContent||'',w-114,y+7,100);
  });
  const scale=$('map-left').querySelector('.maplibregl-ctrl-scale') as HTMLElement|null;
  if(scale){ctx.fillStyle='white';ctx.fillRect(7,h+5,scale.offsetWidth+10,20);ctx.fillStyle='#234454';ctx.fillRect(10,h+21,scale.offsetWidth,2);ctx.fillText(scale.textContent||'',11,h+17);}
  ctx.fillStyle='#234454';ctx.fillText('N ↑',10,85);
  ctx.fillText('Vieira 等 · CC BY 4.0 · '+(data?.unit||'参考地图')+' · geoBoundaries / Natural Earth',10,h+53,w-15);
  canvas.toBlob(b=>{if(b)download('津巴布韦-'+tab+'-'+year+'.png',b);});
}






