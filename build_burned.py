import argparse,csv,json,math,os,sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen
import ee,numpy as np,rasterio
from rasterio.features import rasterize
from rasterio.warp import reproject,Resampling,transform_bounds,transform_geom
from rasterio.transform import from_origin, Affine
from rasterio.io import MemoryFile

def main():
    cli=argparse.ArgumentParser()
    cli.add_argument('atlas',type=Path)
    cli.add_argument('--project',default=os.environ.get('EE_PROJECT'))
    args=cli.parse_args()
    sys.path.insert(0,str(args.atlas))
    from prepare_public import create_tiles
    out=Path(__file__).resolve().parent/'data'
    out.mkdir(exist_ok=True)
    cache=Path(__file__).resolve().parent/'source_cache'/'modis'
    cache.mkdir(parents=True,exist_ok=True)
    ee.Initialize(project=args.project)
    ee.data.setDeadline(85000)
    src=ee.ImageCollection('MODIS/061/MCD64A1').filterDate('2001-01-01','2020-01-01')
    months=src.aggregate_histogram('system:index').getInfo()
    assert len(months)==228, len(months)
    west,south,east,north=transform_bounds('EPSG:4326','EPSG:6933',25.2,-22.6,33.2,-15.5)
    native=src.first().select('BurnDate').projection().getInfo()
    native_crs=rasterio.crs.CRS.from_string('+proj=sinu +R=6371007.181 +nadgrids=@null +wktext +units=m +no_defs')
    nwest,nsouth,neast,nnorth=transform_bounds('EPSG:4326',native_crs,25.2,-22.6,33.2,-15.5)
    pixel,_,x0,_,neg_pixel,y0=native['transform']
    assert abs(pixel+neg_pixel)<1e-6
    x0+=math.floor((nwest-x0)/pixel)*pixel
    y0+=math.ceil((nnorth-y0)/pixel)*pixel
    native_t=from_origin(x0,y0,pixel,pixel)
    native_w,native_h=math.ceil((neast-x0)/pixel),math.ceil((y0-nsouth)/pixel)
    step=500
    w,h=math.ceil((east-west)/step),math.ceil((north-south)/step)
    t=from_origin(west,north,step,step)
    polys=[(transform_geom('EPSG:4326','EPSG:6933',f['geometry']),1)
           for f in json.loads((args.atlas/'data/provinces.geojson').read_text(encoding='utf8'))['features']]
    country=rasterize(polys,out_shape=(h,w),transform=t,dtype='uint8')>0
    def monthly(im):
        qa=im.select('QA')
        date=im.select('BurnDate')
        good=qa.bitwiseAnd(3).eq(3)
        burn=date.gt(0).And(good).rename('burn')
        observed=good.And(qa.bitwiseAnd(4).eq(0)).And(date.gte(0)).rename('complete')
        return burn.addBands(observed).unmask(0).toUint8()
    def process(y):
        file=cache/f'{y}.tif'
        if not file.is_file():
            dates=src.filterDate(f'{y}-01-01',f'{y+1}-01-01').map(monthly)
            b=dates.select('burn').max()
            obs=dates.select('complete').sum()
            annual=obs.eq(12).add(b.multiply(2)).where(b.eq(1),2).rename('class').toUint8()
            link=annual.getDownloadURL({'crs':native['crs'],'crs_transform':list(native_t)[:6],'dimensions':[native_w,native_h],'format':'GEO_TIFF'})
            with urlopen(link,timeout=120) as r: payload=r.read()
            with MemoryFile(payload) as mf, mf.open() as ds:
                assert ds.shape==(native_h,native_w) and ds.transform.almost_equals(native_t)
            file.write_bytes(payload)
        with rasterio.open(file) as ds:
            assert ds.shape==(native_h,native_w) and ds.transform.almost_equals(native_t)
            a=np.zeros((h,w),'uint8')
            reproject(ds.read(1),a,src_transform=native_t,src_crs=native_crs,dst_transform=t,dst_crs='EPSG:6933',resampling=Resampling.nearest)
        assert np.isin(a,[0,1,2]).all()
        burned=(a==2)&country
        no_detection=(a==1)&country
        cells=int(burned.sum())
        assert cells>0
        with rasterio.open(args.atlas/'data'/f'{y}.tif') as ds:
            d=ds.read(3,masked=True)
            hit=np.zeros(ds.shape,'uint8')
            reproject(burned.astype('uint8'),hit,src_transform=t,src_crs='EPSG:6933',dst_transform=ds.transform,dst_crs=ds.crs,resampling=Resampling.nearest)
            overlap=(hit==1)&~np.ma.getmaskarray(d)&np.isfinite(d.data)
            area=abs(ds.transform.a*ds.transform.e)/1e6
            mean=float(d.data[overlap].mean(dtype='float64')) if overlap.any() else None
        result={'year':y,'burned_km2':cells*.25,'incomplete_km2':int((country&~burned&~no_detection).sum())*.25,
                'overlap_km2':round(int(overlap.sum())*area,5),'mean_delta_mg':mean}
        print(y,result['burned_km2'],flush=True)
        return result,burned,no_detection
    with ThreadPoolExecutor(max_workers=4) as pool:
        completed=list(pool.map(process,range(2001,2020)))
    counts=np.zeros(country.shape,'uint8')
    valid=np.zeros_like(counts)
    for result,burned,not_burned in completed:
        counts+=burned
        valid+=burned|not_burned
        assert create_tiles(out/f"burned-{result['year']}.pmtiles",burned.astype('uint8'),t,['#aa205d'])
    # Color zero only where all 19 years were observable; amber denotes incomplete observing history.
    palette=['#d8e5dc','#facfc8','#f79f98','#ec6b85','#d33779','#940852','#530333','#e7b256']
    codes=np.where(country,np.digitize(counts,[1,2,3,5,8,12])+1,0).astype('uint8')
    codes[country&(counts==0)&(valid<19)]=8
    assert create_tiles(out/'burn-frequency.pmtiles',codes,t,palette)
    rows=[r for r,*_ in completed]
    with (out/'burned-area.csv').open('w',newline='',encoding='utf-8-sig') as f:
        writer=csv.DictWriter(f,fieldnames=list(rows[0]));writer.writeheader();writer.writerows(rows)
    (out/'burned-area.json').write_text(json.dumps({'annual':rows,'frequency_colors':palette,
        'frequency_labels':['0（19 年均有完整观测）','1 年','2 年','3–4 年','5–7 年','8–11 年','12–19 年','0 次检出，观测不全'],
        'source':'NASA MCD64A1 Collection 6.1','license':'NASA LP DAAC 无再分发限制','monthly_images':len(months),
        'country_grid_km2':int(country.sum())*.25},ensure_ascii=False),encoding='utf8')
if __name__=='__main__':
    main()



