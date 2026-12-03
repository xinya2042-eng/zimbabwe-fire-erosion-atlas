"""Read two independent GloREDa climatological months, using ZIP ranges."""
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
import struct
from urllib.request import Request,urlopen
import zlib

import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.transform import from_origin
from rasterio.windows import from_bounds
from rasterio.warp import reproject, transform_bounds, transform_geom, Resampling

HERE=Path(__file__).resolve().parent
DATA=HERE/'data'
CACHE=HERE/'source_cache'
URL='https://zenodo.org/api/records/8036998/files/GloREDa.zip/content'
ENTRIES={'January': (706291921,148373801), 'July': (854665771,247127522)}
STEP=4*1024*1024

def span(start,end):
    for attempt in range(5):
        try:
            with urlopen(Request(URL,headers={'Range':f'bytes={start}-{end}'}),timeout=35) as r:
                if r.status!=206:raise OSError('Range unsupported')
                b=r.read(end-start+1)
                if len(b)!=end-start+1:raise OSError('Partial transfer')
                return b
        except OSError:
            if attempt==4:raise

def unpack(month,pool):
    path=CACHE/f'Rfactor_{month}.tif'
    if path.exists():return path
    local,size=ENTRIES[month]
    header=span(local,local+29)
    assert header[:4]==b'PK\x03\x04'
    n,x=struct.unpack_from('<HH',header,26)
    start=local+30+n+x
    futures=[pool.submit(span,o,min(o+STEP,start+size)-1) for o in range(start,start+size,STEP)]
    codec=zlib.decompressobj(-15)
    temp=path.with_suffix('.part')
    with temp.open('wb') as out:
        for future in futures:
            out.write(codec.decompress(future.result()))
        out.write(codec.flush())
    if not codec.eof:raise OSError('Unterminated ZIP member')
    temp.replace(path)
    return path

def main():
    g=json.loads((DATA/'provinces.geojson').read_text(encoding='utf8'))['features']
    polys=[(transform_geom('EPSG:4326','EPSG:6933',f['geometry']),1) for f in g]
    bounds=(25.2,-22.6,33.2,-15.5)
    w,s,e,n=transform_bounds('EPSG:4326','EPSG:6933',*bounds)
    transform=from_origin(w,n,1000,1000)
    shape=(math.ceil((n-s)/1000),math.ceil((e-w)/1000))
    geometry=rasterize(polys,out_shape=shape,transform=transform,dtype='uint8')>0
    months={}
    with ThreadPoolExecutor(max_workers=12) as pool:
        for month in ENTRIES:
            path=unpack(month,pool)
            with rasterio.open(path) as src:
                limits=transform_bounds('EPSG:4326',src.crs,*bounds)
                window=from_bounds(*limits,src.transform).round_offsets().round_lengths()
                data=src.read(1,window=window,masked=True)
                image=np.full(shape,np.nan,'float32')
                source_unit=src.units[0]
                data=data.astype('float32')*src.scales[0]+src.offsets[0]
                reproject(data.filled(np.nan),image,src_transform=src.window_transform(window),src_crs=src.crs,
                          src_nodata=np.nan,dst_crs='EPSG:6933',dst_transform=transform,dst_nodata=np.nan,resampling=Resampling.nearest)
            v=image[geometry&np.isfinite(image)]
            if not v.size:raise ValueError('No cells in the study area')
            months[month]={'mean':float(v.mean(dtype='float64')),'pixels':int(v.size),'source_unit':source_unit}
    (DATA/'rain-background.json').write_text(json.dumps({'label':'GloREDa 月侵蚀力气候均值','unit':'MJ·mm/(ha·h)',
          'months':months,'year_scope':'monthly climatology','analysis_grid':'1 km equal-area nearest-neighbour sampling',
          'doi':'10.5281/zenodo.8036998','license':'CC BY 4.0'},ensure_ascii=False,indent=2),encoding='utf8')

if __name__=='__main__':
    main()


