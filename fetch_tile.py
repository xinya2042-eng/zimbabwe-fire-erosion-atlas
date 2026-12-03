"""Resume a verified range download of Zenodo's public tile."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import file_digest
import json
import os
from pathlib import Path
from threading import Lock
import time
from urllib.request import Request, urlopen
import shutil

CACHE=Path(__file__).resolve().parent/'source_cache'
RECORD='https://zenodo.org/api/records/17404150'
CHUNK=4*1024*1024
WORKERS=20

def main():
    CACHE.mkdir(exist_ok=True)
    with urlopen(RECORD,timeout=30) as r:
        meta=json.load(r)
    record=next(f for f in meta['files'] if f['key']=='90.zip')
    if meta['metadata']['license']['id']!='cc-by-4.0':
        raise ValueError('Unexpected publisher license')
    size=record['size']
    md5=record['checksum'].split(':',1)[1]
    (CACHE/'tile-metadata.json').write_text(json.dumps({'id':17404150,'size':size,'md5':md5,'license':'CC BY 4.0','file':record}),encoding='utf8')
    target=CACHE/'90-range.zip'
    if target.exists() and target.stat().st_size==size:
        with target.open('rb') as f:
            if file_digest(f,'md5').hexdigest()==md5:
                print('Verified',md5,flush=True)
                return
    cache=CACHE/'parts'
    cache.mkdir(exist_ok=True)
    count=(size+CHUNK-1)//CHUNK
    tally=0
    lock=Lock()
    started=time.monotonic()
    def segment(i):
        nonlocal tally
        start=i*CHUNK;end=min(size,start+CHUNK)-1
        part=cache/f'{i:04d}.bin'
        need=end-start+1
        if not part.exists() or part.stat().st_size!=need:
            partial=part.with_suffix('.part')
            for attempt in range(6):
                try:
                    current=partial.stat().st_size if partial.exists() else 0
                    if current<need:
                        offset=start+current
                        request=Request(record['links']['self'],headers={'Range':f'bytes={offset}-{end}'})
                        with urlopen(request,timeout=45) as r:
                            if r.status!=206 or r.headers.get('Content-Range')!=f'bytes {offset}-{end}/{size}':
                                raise OSError('Unexpected response to range request')
                            with partial.open('ab') as out:
                                while True:
                                    block=r.read(65536)
                                    if not block:break
                                    out.write(block)
                    if partial.stat().st_size!=need:
                        raise OSError('Incomplete response')
                    partial.replace(part)
                    break
                except OSError:
                    if attempt==5:raise
                    time.sleep(min(attempt+1,4))
        with lock:
            tally+=1
            if tally%10==0 or tally==count:
                print(f'{tally}/{count} ranges verified ({round(time.monotonic()-started)} s)',flush=True)
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        list(pool.map(segment,range(count)))
    temporary=target.with_suffix('.part')
    with temporary.open('wb') as out:
        for i in range(count):
            with (cache/f'{i:04d}.bin').open('rb') as source:
                shutil.copyfileobj(source,out)
    with temporary.open('rb') as f:
        if file_digest(f,'md5').hexdigest()!=md5:
            raise ValueError('Download MD5 mismatch')
    temporary.replace(target)
    print('Verified',md5,flush=True)
if __name__=='__main__':
    main()

