"""Download CC0 material maps from https://polyhaven.com/license."""
from pathlib import Path
import requests
from concurrent.futures import ThreadPoolExecutor

folder = Path(__file__).parent / 'maps'
folder.mkdir(exist_ok=True)
def download(name):
    files = requests.get('https://api.polyhaven.com/files/' + name,timeout=25).json()
    for channel in ['Diffuse','nor_gl','Rough']:
        path = folder / (name + '_' + channel + '.jpg')
        if path.exists(): continue
        item = files[channel]['1k']['jpg']
        r = requests.get(item['url'],timeout=40)
        r.raise_for_status()
        assert len(r.content)==item['size']
        path.write_bytes(r.content)
    print(name)

with ThreadPoolExecutor(5) as workers:
    list(workers.map(download,['rough_wood','monastery_stone_floor','castle_brick_01','dark_rock','rusty_metal_03','brown_leather']))
