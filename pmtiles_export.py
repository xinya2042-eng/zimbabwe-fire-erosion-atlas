import gzip
import json
import math
import math
import struct
import zlib
from pathlib import Path


HERE = Path(__file__).resolve().parent
DATA = HERE / 'data'
COLORS = ['#ffffb2', '#fed976', '#feb24c', '#fd8d3c', '#f03b20', '#bd0026']
WORLD = 20037508.342789244
TILE = 256
MIN_Z, MAX_Z = 4, 10

def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf8')

def png(pixels):
    def chunk(name, payload):
        return struct.pack('>I', len(payload)) + name + payload + struct.pack('>I', zlib.crc32(name + payload))
    palette = bytes([0,0,0] + [int(c[i:i+2], 16) for c in COLORS for i in (1,3,5)])
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', TILE,TILE,8,3,0,0,0))
            + chunk(b'PLTE', palette) + chunk(b'tRNS', b'\x00')
            + chunk(b'IDAT', zlib.compress(b''.join(b'\0'+row.tobytes() for row in pixels), 6))
            + chunk(b'IEND', b''))

def tile_id(z, x, y):
    distance = ((1 << (2*z)) - 1) // 3
    for s in (1 << i for i in reversed(range(z))):
        rx, ry = int(bool(x & s)), int(bool(y & s))
        distance += s*s*((3*rx)^ry)
        if not ry:
            if rx:
                x, y = s-1-x, s-1-y
            x,y = y,x
    return distance

def varint(n):
    b = bytearray()
    while n > 127:
        b.append((n & 127) | 128)
        n >>= 7
    b.append(n)
    return b

def archive(path, tiles, bounds, title):
    items = sorted(tiles.items())
    directory = bytearray(varint(len(items)))
    previous = 0
    for key, _ in items:
        directory.extend(varint(key-previous))
        previous = key
    directory.extend(b'\x01'*len(items))
    for _, data in items:
        directory.extend(varint(len(data)))
    directory.extend(b'\x01'+b'\x00'*(len(items)-1))
    root = gzip.compress(directory, mtime=0)
    meta = gzip.compress(json.dumps({'name':title,'format':'png'}).encode(), mtime=0)
    assert len(root)+127 <= 16384
    base = 127+len(root)+len(meta)
    coords = [round(i*1e7) for i in bounds]
    center = [round((coords[i]+coords[i+2])/2) for i in range(2)]
    n = len(items)
    head = b'PMTiles\x03' + struct.pack('<11Q',127,len(root),127+len(root),len(meta),base,0,base,sum(len(t) for _,t in items),n,n,n)
    head += struct.pack('<6B4iB2i',1,2,1,2,MIN_Z,MAX_Z,*coords,6,*center)
    assert len(head)==127
    with path.open('wb') as f:
        f.write(head+root+meta)
        for _, tile in items:
            f.write(tile)




