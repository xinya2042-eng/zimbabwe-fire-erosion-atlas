"""Prepare Zimbabwe-only web derivatives of the publicly licensed Vieira tile."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import zipfile

import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform_bounds, transform_geom
from rasterio.windows import from_bounds, Window
from rasterio.shutil import copy as copy_raster

import pmtiles_export as pm

HERE = Path(__file__).resolve().parent
CACHE = HERE / 'source_cache'
YEARS = list(range(2001, 2020))
BBOX = (25.2, -22.6, 33.2, -15.5)
PALETTES = {
    'pre': ['#ffffb2','#fed976','#feb24c','#fd8d3c','#f03b20','#bd0026'],
    'post':['#ffffb2','#fed976','#feb24c','#fd8d3c','#f03b20','#bd0026'],
    'delta':['#2166ac','#67a9cf','#d1e5f0','#f7f7f7','#fddbc7','#ef8a62','#b2182b'],
    'hot':['#fff7ec','#fdd49e','#fdbb84','#fc8d59','#ef6548','#d7301f','#990000'],
}
NODATA=-9999.0

def load(name):
    return json.loads((CACHE/name).read_text(encoding='utf-8-sig'))

def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(',',':'), allow_nan=False), encoding='utf8')

def collection(features):
    return {'type':'FeatureCollection','features':features}

def public_references(out):
    source=load('adm1-meta.json')
    if 'CC BY 3.0 IGO' not in source.get('boundaryLicense',''):
        raise ValueError('Unexpected ADM1 license')
    provinces=load('adm1.json')['features']
    for index,feature in enumerate(provinces,1):
        label=feature['properties']['shapeName']
        feature['properties']={'id':index,'name':label}
        feature['id']=index
    write(out/'provinces.geojson',collection(provinces))
    for key in ['places','rivers']:
        features=[]
        for f in load(key+'-query.json')['features']:
            props=f['properties']
            if key=='places' and props.get('ADM0_A3')!='ZWE':
                continue
            if key=='rivers' and int(props.get('scalerank',99))>7:
                continue
            f['properties']={'name':props.get('NAME') or props.get('name') or ''}
            features.append(f)
        write(out/(key+'.geojson'),collection(features))
    return provinces,{'provinces':{k:source[k] for k in ('boundaryID','boundaryYearRepresented','boundaryLicense','boundarySource','licenseSource','gjDownloadURL')},
                      'reference':{'name':'Natural Earth 1:10m','license':'public domain','url':'https://www.naturalearthdata.com/about/terms-of-use/'}}

def open_archive(archive, expected_md5):
    if archive.stat().st_size != 5301799687:
        raise ValueError('90.zip is incomplete')
    with archive.open('rb') as f:
        digest=hashlib.file_digest(f,'md5').hexdigest()
    if digest.lower()!=expected_md5.lower():
        raise ValueError('Zenodo MD5 does not match')
    with zipfile.ZipFile(archive) as z:
        for name in ['PRE_90.tif','POST_90.tif']:
            target=CACHE/name
            if target.is_file() and target.stat().st_size==z.getinfo(name).file_size:
                continue
            temporary=target.with_suffix('.part')
            with z.open(name) as src, temporary.open('wb') as dst:
                shutil.copyfileobj(src,dst,length=8*1024*1024)
            temporary.replace(target)

def describe(s):
    return {'file':Path(s.name).name,'crs':str(s.crs),'shape':s.shape,'resolution':s.res,'count':s.count,
            'nodata':[str(x) if isinstance(x,float) and not np.isfinite(x) else x for x in s.nodatavals],'units':s.units,'descriptions':s.descriptions,'dtype':s.dtypes,
            'tags':s.tags(),'band_tags':[s.tags(i) for i in range(1,s.count+1)]}

def band_years(s, supplied):
    years=[]
    for i,code in enumerate(s.descriptions,1):
        text=' '.join([code or '',*map(str,s.tags(i).values())])
        hits=set(map(int,re.findall(r'\b(?:200[1-9]|201[0-9])\b',text)))
        if len(hits)!=1:
            break
        years.append(hits.pop())
    if len(years)==s.count and set(years)==set(YEARS):
        return {year:i for i,year in enumerate(years,1)}
    if supplied and s.count==19:
        return {year:i for i,year in enumerate(supplied,1)}
    raise ValueError('Band year metadata is ambiguous; supply publisher-verified band order')

def unit(sources, supplied):
    u={str(x).strip() for s in sources for x in s.units if x}
    if len(u)==1:
        return u.pop()
    if supplied:
        return supplied
    raise ValueError('TIFF does not give a single verified unit; supply documented unit')

def cog(out, name, arrays, transform, bandnames, dtype='float32', nodata=NODATA):
    raw=out/(name+'.part.tif')
    shape=arrays[0].shape
    with rasterio.open(raw,'w',driver='GTiff',count=len(arrays),width=shape[1],height=shape[0],
                       crs='EPSG:6933',transform=transform,dtype=dtype,nodata=nodata,compress='deflate',
                       tiled=True,blockxsize=256,blockysize=256) as dst:
        for i,(a,b) in enumerate(zip(arrays,bandnames),1):
            dst.write(a,i);dst.set_band_description(i,b)
    copy_raster(raw,out/(name+'.tif'),driver='COG',BLOCKSIZE=256,COMPRESS='DEFLATE',OVERVIEWS='NONE')
    raw.unlink()

def create_tiles(path,codes,transform,style):
    pm.COLORS=style
    world=pm.WORLD
    h,w=codes.shape
    west,south,east,north=rasterio.transform.array_bounds(h,w,transform)
    extent=transform_bounds('EPSG:6933','EPSG:3857',west,south,east,north)
    box=transform_bounds('EPSG:6933','EPSG:4326',west,south,east,north)
    packages={}
    for z in range(pm.MIN_Z,pm.MAX_Z+1):
        delta=2*world/(1<<z)
        left,right=(int((x+world)//delta) for x in (extent[0],extent[2]))
        top,bottom=(int((world-y)//delta) for y in (extent[3],extent[1]))
        image=np.zeros(((bottom-top+1)*256,(right-left+1)*256),np.uint8)
        reproject(codes,image,src_transform=transform,src_crs='EPSG:6933',src_nodata=0,
                  dst_transform=from_origin(left*delta-world,world-top*delta,delta/256,delta/256),
                  dst_crs='EPSG:3857',dst_nodata=0,resampling=Resampling.nearest)
        for y in range(top,bottom+1):
            for x in range(left,right+1):
                cell=image[(y-top)*256:(y-top+1)*256,(x-left)*256:(x-left+1)*256]
                if cell.any():packages[pm.tile_id(z,x,y)]=pm.png(cell)
    if packages:pm.archive(path,packages,box,path.stem)
    return len(packages)

def statistics(a,b,valid,area):
    n=int(np.count_nonzero(valid))
    return {'pixels':n,'area_km2':n*area/1e6,
            'pre':float(a[valid].mean(dtype='float64')) if n else None,
            'post':float(b[valid].mean(dtype='float64')) if n else None,
            'delta':float(np.mean(b[valid]-a[valid],dtype='float64')) if n else None}

def main(args):
    out=HERE/'data'
    out.mkdir(exist_ok=True)
    evidence=HERE/'evidence'
    evidence.mkdir(exist_ok=True)
    provinces,ref=public_references(out)
    write(out/'references.json',ref)
    if args.references_only:
        return
    open_archive(args.zip,args.md5)
    with rasterio.Env(GDAL_PAM_ENABLED='NO'), rasterio.open(CACHE/'PRE_90.tif') as pre, rasterio.open(CACHE/'POST_90.tif') as post:
        write(evidence/'native_metadata.json',[describe(pre),describe(post)])
        if args.inspect_only:
            return
        if (pre.crs,pre.transform,pre.shape)!=(post.crs,post.transform,post.shape) or pre.crs.to_epsg()!=6933:
            raise ValueError('Unexpected PRE/POST grid')
        if not all(np.isclose(pre.res,200)):
            raise ValueError('Unexpected cell size')
        units=unit((pre,post),args.units)
        pre_bands=band_years(pre,args.band_order)
        post_bands=band_years(post,args.band_order)
        raw=from_bounds(*transform_bounds('EPSG:4326','EPSG:6933',*BBOX),transform=pre.transform)
        window=raw.round_offsets().round_lengths().intersection(Window(0,0,pre.width,pre.height))
        transform=pre.window_transform(window)
        grid=(int(window.height),int(window.width))
        area=abs(transform.a*transform.e)
        assert np.isclose(area,40000)
        map_regions=rasterize([(transform_geom('EPSG:4326',pre.crs,f['geometry']),f['id']) for f in provinces],
                             transform=transform,out_shape=grid,dtype='uint8')
        # The fixed hotspot threshold is the 90th percentile of the positive values in pooled annual increments.
        # Sample positive increments at a reproducible spatial stride. Statistics and counts use all pixels.
        scans=[]
        rate_samples=[]
        for y in YEARS:
            a=pre.read(pre_bands[y],window=window,masked=True)[::13,::13]
            b=post.read(post_bands[y],window=window,masked=True)[::13,::13]
            d=b-a
            mask=(map_regions[::13,::13]>0)&(~np.ma.getmaskarray(d))&(d.filled(0)>0)
            scans.append(d.data[mask])
            both=(map_regions[::13,::13]>0)&(~np.ma.getmaskarray(d))
            for source in (a,b):
                rate_samples.append(source.data[both & (source.filled(0)>0)])
        pooled=np.concatenate(scans)
        if not pooled.size:
            raise ValueError('No positive valid delta samples on the adopted footprint')
        hot=float(np.quantile(pooled,.9))
        shared=np.unique(np.quantile(np.concatenate(rate_samples),[.1,.25,.5,.75,.9])).tolist()
        cuts={'pre':shared, 'post':shared,
              'delta':[-hot,-hot/2,-hot/20,hot/20,hot/2,hot], 'hot':[1,2,4,7,10,15]}
        occurrences=np.zeros(grid,'uint8')
        valid_years=np.zeros(grid,'uint8')
        summaries=[]
        for y in YEARS:
            a=pre.read(pre_bands[y],window=window,masked=True)
            b=post.read(post_bands[y],window=window,masked=True)
            valid=(map_regions>0)&~np.ma.getmaskarray(a)&~np.ma.getmaskarray(b)&np.isfinite(a.data)&np.isfinite(b.data)
            if np.any((a.data[valid]<0)|(b.data[valid]<0)):
                raise ValueError('Negative source soil-loss values in valid cells')
            delta=b.data.astype(np.float64)-a.data
            valid_years+=valid
            occurrences+=valid&(delta>=hot)
            row=statistics(a.data,b.data,valid,area)
            row.update(year=y,hot_km2=float(np.sum(valid&(delta>=hot))*area/1e6),
                       provinces=[{'id':f['id'],'name':f['properties']['name'],**statistics(a.data,b.data,valid&(map_regions==f['id']),area)} for f in provinces],
                       tiles={})
            assert sum(p['pixels'] for p in row['provinces'])==row['pixels']
            packed=[np.where(valid,v,NODATA) for v in (a.data,b.data,delta)]
            cog(out,str(y),packed,transform,['PRE','POST','POST_MINUS_PRE'],dtype='float64')
            with rasterio.open(out/f'{y}.tif') as check:
                assert all(np.array_equal(check.read(i),v) for i,v in enumerate(packed,1))
                assert np.array_equal(check.read_masks(1)>0,valid)
            for key,v in zip(('pre','post','delta'),packed):
                codes=np.where(valid,np.searchsorted(cuts[key],v,side='right')+1,0).astype('uint8')
                row['tiles'][key]=create_tiles(out/f'{key}-{y}.pmtiles',codes,transform,PALETTES[key])
            if valid.any() and (y==2019 or not (evidence/'sample.json').exists()):
                from rasterio.warp import transform as project
                idx=np.flatnonzero(valid); rr,cc=np.unravel_index(idx[len(idx)//2],grid)
                x,y0=rasterio.transform.xy(transform,rr,cc)
                lon,lat=project('EPSG:6933','EPSG:4326',[x],[y0])
                write(evidence/'sample.json',{'year':y,'position':[lon[0],lat[0]],'pre':float(a.data[rr,cc]),'post':float(b.data[rr,cc]),'delta':float(delta[rr,cc])})
            summaries.append(row)
            print('Prepared',y,row['pixels'],flush=True)
        codes=np.where(valid_years>0,np.searchsorted(cuts['hot'],occurrences,side='right')+1,0).astype('uint8')
        create_tiles(out/'hot.pmtiles',codes,transform,PALETTES['hot'])
        cog(out,'hot',[np.where(valid_years>0,occurrences,255),np.where(valid_years>0,valid_years,255)],
            transform,['HOT_YEAR_COUNT','VALID_YEAR_COUNT'],'uint8',255)
        write(out/'atlas.json',{'ready':True,'years':YEARS,'unit':units,'cuts':cuts,'palettes':PALETTES,'hot':hot,
              'year_summary':summaries,'provinces':[{'name':f['properties']['name'],'id':f['id']} for f in provinces],
              'coverage':'PRE/POST paired valid pixels clipped to public ADM1 union','pixel_area_km2':area/1e6,
              'source':'10.5281/zenodo.17404150','license':'CC BY 4.0'})
        write(evidence/'derivatives.json',{'unit':units,'pre_bands':pre_bands,'post_bands':post_bands,
              'pixel_area_km2':area/1e6,'years':[{k:v for k,v in row.items() if k!='provinces'} for row in summaries]})

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--zip',type=Path,default=CACHE/'90.zip')
    parser.add_argument('--md5')
    parser.add_argument('--units',help='Unit confirmed in provider documentation')
    parser.add_argument('--band-order',type=int,nargs=19,help='Provider-confirmed chronological labels in storage order')
    parser.add_argument('--references-only',action='store_true')
    parser.add_argument('--inspect-only',action='store_true')
    args=parser.parse_args()
    if not args.references_only and not args.md5:parser.error('--md5 is required')
    if args.band_order and sorted(args.band_order)!=YEARS:parser.error('--band-order must contain 2001–2019 exactly once')
    main(args)



