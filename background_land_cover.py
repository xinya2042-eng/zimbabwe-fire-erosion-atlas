"""Create an independent coarse summary of published 2019 land cover."""
import json
import math
from pathlib import Path
from urllib.request import urlopen
import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.transform import from_origin
from rasterio.warp import reproject, transform_geom, transform_bounds, Resampling

BASE='https://data.source.coop/portolan-mirrors/glc-fcs30d/glc_fcs30d/2019'
DATA=Path(__file__).resolve().parent/'data'

def main():
    tiles=[]
    provinces=json.loads((DATA/'provinces.geojson').read_text(encoding='utf8'))['features']
    geom=[(transform_geom('EPSG:4326','EPSG:6933',f['geometry']),1) for f in provinces]
    w,s,e,n=transform_bounds('EPSG:4326','EPSG:6933',25.2,-22.6,33.2,-15.5)
    grid=from_origin(w,n,1000,1000)
    image=np.full((math.ceil((n-s)/1000),math.ceil((e-w)/1000)),255,np.uint8)
    mask=rasterize(geom,out_shape=image.shape,transform=grid,dtype='uint8')>0
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_TIMEOUT='25',GDAL_PAM_ENABLED='NO'):
        for x,band in [(25,'E20-E25'),(30,'E30-E35')]:
            for y in [15,20]:
                tag=f'2019-E{x}S{y}'
                item=f'{BASE}/{band}/{tag}/{tag}.json'
                with urlopen(item,timeout=20) as response:
                    stac=json.load(response)
                href=stac['assets']['data']['href']
                if not href.startswith('https://data.source.coop/'):
                    from urllib.parse import urljoin
                    href=urljoin(item,href)
                with rasterio.open(href) as src:
                    # Use existing source overviews and sample geographic cells for the background only.
                    scale=16
                    data=src.read(1,out_shape=(src.height//scale,src.width//scale),resampling=Resampling.nearest)
                    affine=src.transform*src.transform.scale(src.width/data.shape[1],src.height/data.shape[0])
                    reproject(data,image,src_transform=affine,src_crs=src.crs,dst_transform=grid,dst_crs='EPSG:6933',
                              resampling=Resampling.nearest,src_nodata=src.nodata or 255,dst_nodata=255,init_dest_nodata=False)
                tiles.append(href)
    valid=image[mask&(image!=255)&(image!=0)&(image!=250)]
    known=int(valid.size)
    if known<0.95*int(mask.sum()):
        raise ValueError('Incomplete public background coverage')
    crop=np.isin(valid,[10,11,12,20])
    values={'year':2019,'name':'GLC_FCS30D v2','license':'CC BY 4.0','doi':'10.5281/zenodo.15063683',
            'analysis':'Nearest-neighbour indicative 1 km equal-area samples; separate from the erosion product',
            'pixels':known,'cropland_percent':float(crop.mean()*100),'files':tiles,
            'class_counts':{str(k):int(v) for k,v in zip(*np.unique(valid,return_counts=True))}}
    (DATA/'landcover-2019.json').write_text(json.dumps(values,ensure_ascii=False,indent=2),encoding='utf8')
    print(values['pixels'],values['cropland_percent'])
if __name__=='__main__':
    main()



