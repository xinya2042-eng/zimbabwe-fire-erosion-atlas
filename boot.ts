async function start(){
  [outline,locations,stream]=await Promise.all(['provinces','places','rivers'].map(k=>json(asset(k+'.geojson'))));
  fireData=await json(asset('burned-area.json'));
  const catalog=await json(asset('background.json'));
  if(catalog.landcover)landCover=await json(asset('landcover-2019.json'));
  if(catalog.rain)rainBackground=await json(asset('rain-background.json'));
  const availability=await fetch(asset('atlas.json'));
  if(availability.ok)data=await availability.json();
  else if(availability.status!==404)throw Error('数据清单响应异常');
  const pm=new (window as any).pmtiles.Protocol();
  const c=document.createElement('canvas');c.width=c.height=1;
  const transparent=Uint8Array.from(atob(c.toDataURL().split(',')[1]),s=>s.charCodeAt(0));
  lib.addProtocol('pmtiles',async (request:any,abort:any)=>{
    const r=await pm.tile(request,abort);return r.data===null?{data:transparent.slice()}:r;
  });
  map=create('map-left');(window as any).atlasMap=map;
  map.on('click',clickMap);
  map.on('idle',()=>{document.body.dataset.mapReady='true';});
  const cities=new Set(['Harare','Bulawayo','Chinhoyi','Kariba','Hwange','Mutare','Gweru','Masvingo']);
  map.on('load',()=>{
    for(const f of locations.features.filter((f:any)=>cities.has(f.properties.name))){
      const label=document.createElement('span');label.className='city-label';label.textContent=f.properties.name;
      new lib.Marker({element:label,anchor:'left',offset:[5,-2]}).setLngLat(f.geometry.coordinates).addTo(map);
    }
    redraw();
  });
  const lookup=new Map<string,any>();
  for(const f of [...locations.features,...outline.features]){
    if(!f.properties.name)continue;
    const option=document.createElement('option');option.value=f.properties.name;
    $('locations').append(option);lookup.set(option.value.toLowerCase(),f);
  }
  $('search-form').onsubmit=e=>{
    e.preventDefault();
    const aliases:Record<string,string>={'哈拉雷':'harare','布拉瓦约':'bulawayo','圭鲁':'gweru','穆塔雷':'mutare','马斯温戈':'masvingo'};
    const q=value('search').trim().toLowerCase(),name=aliases[q]||q;
    const f=lookup.get(name)||[...lookup.keys()].find(k=>name.length>=3&&k.startsWith(name))&&lookup.get([...lookup.keys()].find(k=>name.length>=3&&k.startsWith(name))!);
    const xy=q.split(/[,，\s]+/).map(Number);
    if(f?.geometry.type==='Point')map.jumpTo({center:f.geometry.coordinates,zoom:8});
    else if(f){
      const extent=[Infinity,Infinity,-Infinity,-Infinity];
      function walk(v:any){if(typeof v[0]==='number'){
        extent[0]=Math.min(extent[0],v[0]);extent[1]=Math.min(extent[1],v[1]);
        extent[2]=Math.max(extent[2],v[0]);extent[3]=Math.max(extent[3],v[1]);
      }else v.forEach(walk);}
      walk(f.geometry.coordinates);map.fitBounds([[extent[0],extent[1]],[extent[2],extent[3]]],{padding:45,animate:false});
    }else if(xy.length===2&&xy.every(Number.isFinite)&&xy[0]>=24&&xy[0]<=34&&xy[1]>=-24&&xy[1]<=-14)map.jumpTo({center:xy,zoom:8.5});
    else{$('search-result').textContent='输入城市、省名或经度、纬度';return;}
    $('search-result').textContent=f?.properties.name||'坐标已定位';
  };
  $('years').innerHTML=Y.map(y=>`<button data-year="${y}" aria-label="${y} 年" ${data?.ready?'':'disabled'}>${y}</button>`).join('');
  ($('play') as HTMLButtonElement).disabled=!data?.ready;
  const stop=()=>{clearInterval(timer);timer=undefined;$('play').textContent='▶ 播放';};
  const choose=(y:number)=>{year=y;report=null;alertMap();redraw();};
  $('years').onclick=e=>{const b=(e.target as HTMLElement).closest('button');if(b&&!b.disabled){stop();choose(Number(b.dataset.year));}};
  $('play').onclick=()=>{
    if(!data?.ready)return;
    if(timer!==undefined){stop();return;}
    $('play').textContent='Ⅱ 暂停';timer=window.setInterval(()=>choose(Y[(Y.indexOf(year)+1)%Y.length]),1450);
  };
  $('tabs').onclick=e=>{
    const b=(e.target as HTMLElement).closest('button');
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
    moveCurtain(p);const s=document.getElementById('curtain') as HTMLInputElement;if(s)s.value=String(p);
  };
  redraw();
}
start().catch(error=>{alertMap('初始化失败');console.error(error);});



