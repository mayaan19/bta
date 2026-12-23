# Builds the tileable 512 px ground albedo set in src/assets/ground/ from photographs (Pexels licence, free to use).
# Each photo is squared, relit flat (large-scale shading removed so it does not read as a repeating blotch),
# colour-balanced for a Caribbean limestone island and made seamless by cross-fading with a half-rolled copy.
# The runtime derives normal, height and roughness maps from these (src/render/ground.ts).
#   python3 tools/textures.py
import io,os,urllib.request,numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as blur
OUT='src/assets/ground/';CACHE='/tmp/isla-textures/';N=512
# layer: (pexels photo id, photographer, crop fraction of the short side, saturation, brightness, already seamless)
SRC={
 'grass':(13083599,'Engin Akyurt',1.0,.92,1.12,False),
 'lawn':(413195,'Michael Fallarme',1.0,.52,.9,False),
 'scrub':(6568461,'Tom Fisk',.9,.8,1.02,False),
 'dirt':(3859201,'Engin Akyurt',1.0,.58,1.12,False),
 'sand':(8407017,'Tara Winstead',.62,.9,1.2,False),
 'rock':(9064235,'Pavel Danilyuk',1.0,.8,.92,False),
 'gravel':(6166527,'Eva Bronzini',.8,.45,1.95,False), # brightened to the island's crushed limestone
 'pavers':(11255187,'Seamlesstextures',1.0,.7,1.05,True),
}
os.makedirs(OUT,exist_ok=True);os.makedirs(CACHE,exist_ok=True)
total=0
for name,(pid,author,crop,sat,gain,seamless) in SRC.items():
 path=f'{CACHE}{pid}.jpg'
 if not os.path.exists(path):
  req=urllib.request.Request(f'https://images.pexels.com/photos/{pid}/pexels-photo-{pid}.jpeg?auto=compress&cs=tinysrgb&w=1400',headers={'User-Agent':'Mozilla/5.0'})
  open(path,'wb').write(urllib.request.urlopen(req,timeout=60).read())
 im=Image.open(path).convert('RGB');s=int(min(im.size)*crop);x=(im.width-s)//2;y=(im.height-s)//2
 a=np.asarray(im.crop((x,y,x+s,y+s)).resize((N,N),Image.LANCZOS),np.float32)/255
 lum=a.mean(axis=2,keepdims=True)
 # Flat relight: divide out shading broader than ~1/5 of the tile, keeping the mean.
 if not seamless:
  low=np.stack([blur(np.pad(lum[:,:,0],N//4,mode='reflect'),N/5)[N//4:-N//4,N//4:-N//4]],axis=2)
  a=a*(lum.mean()/np.maximum(low,.05))**.85
 lum=a.mean(axis=2,keepdims=True);a=(lum+(a-lum)*sat)*gain
 if not seamless:
  u=np.abs(np.arange(N)-N/2+.5)/(N/2);m=np.clip((np.maximum(u[:,None],u[None,:])-.52)/.4,0,1);m=(m*m*(3-2*m))[:,:,None]
  a=a*(1-m)+np.roll(a,(N//2,N//2),axis=(0,1))*m
 buf=io.BytesIO();Image.fromarray((np.clip(a,0,1)*255+.5).astype('uint8')).save(buf,'JPEG',quality=70,optimize=True)
 open(f'{OUT}{name}.jpg','wb').write(buf.getvalue());total+=buf.tell()
 print(f'{name:7s} pexels {pid:9d} by {author:18s} {buf.tell()/1024:6.1f} kB  mean rgb {tuple(int(v*255) for v in a.mean(axis=(0,1)))}')
print(f'total {total/1024:.0f} kB')
