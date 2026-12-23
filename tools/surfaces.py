# Synthesises the tileable 512 px urban surface set in src/assets/ground/ (concrete, asphalt, stone, brick, deck,
# shrub, litter). Companion of tools/textures.py, which builds the natural set from photographs.
# Everything is periodic by construction: noise is filtered in the frequency domain and every drawn element is
# repeated across the tile edges. The runtime derives normal, height and roughness maps from the albedo.
#   python3 tools/surfaces.py
import io,numpy as np
from PIL import Image,ImageDraw
OUT='src/assets/ground/';N=1024
rng=np.random.default_rng(20)
fx=np.fft.fftfreq(N)*N;F=np.hypot(*np.meshgrid(fx,fx))
def noise(lo,hi,slope=1.,sx=1.,sy=1.):
 """Periodic band-limited noise, unit variance. lo/hi in cycles per tile; sx, sy stretch it."""
 f=np.hypot(fx[None,:]*sx,fx[:,None]*sy);amp=np.where((f>=lo)&(f<=hi),1/np.maximum(f,1)**slope,0)
 a=np.fft.ifft2(np.fft.fft2(rng.standard_normal((N,N)))*amp).real;return (a/a.std()).astype(np.float32)
def layer(rgb,lum):return np.clip(np.array(rgb,np.float32)[None,None]*(1+lum[:,:,None]),0,255)
def save(name,a,q=72):
 im=Image.fromarray(np.clip(a,0,255).astype(np.uint8)).resize((512,512),Image.LANCZOS)
 b=io.BytesIO();im.save(b,'JPEG',quality=q,optimize=True);open(OUT+name+'.jpg','wb').write(b.getvalue());print(name,round(b.tell()/1024),'kB',tuple(int(v) for v in np.asarray(im).mean((0,1))));return im
def cracks(n,steps,step,dark):
 im=Image.new('L',(N,N));d=ImageDraw.Draw(im)
 for _ in range(n):
  x,y=rng.random(2)*N;a=rng.random()*6.28
  for _ in range(int(rng.integers(steps//2,steps))):
   a+=rng.normal(0,.35);u,v=x+np.cos(a)*step,y+np.sin(a)*step
   for ox in (-N,0,N):
    for oy in (-N,0,N):d.line([x+ox,y+oy,u+ox,v+oy],int(rng.integers(120,255)),2)
   x,y=u%N,v%N
 return np.asarray(im,np.float32)/255*dark
S={}
# Cast concrete, broom finished: cloudy tone, fine sand grain, pin holes, a few hairline cracks.
pits=np.clip(noise(150,400)-2.35,0,1)
S['concrete']=save('concrete',layer((177,175,170),.01*noise(1,9)+.011*noise(10,60)+.05*noise(120,500,.2)+.022*noise(40,400,.5,.06,1)-.28*pits-cracks(5,34,9,.2)))
# Asphalt: bright and dark aggregate in a bitumen binder.
st=noise(95,230,.3);agg=np.clip(st-.9,0,1.6)
warm=noise(90,260,.3)[:,:,None]*np.array([3.2,1.2,-1.6],np.float32)
S['asphalt']=save('asphalt',layer((82,83,85),.06*noise(1,10)+.04*noise(12,60)+.24*agg-.13*np.clip(-st-.6,0,1.2)+.07*noise(200,500,.1)-cracks(3,46,8,.28))+warm)
# Honed stone slabs, 6 x 6 per tile, each with its own tone and cast.
K=6;c=N/K;yy,xx=np.mgrid[0:N,0:N];i=(yy//c).astype(int);j=(xx//c).astype(int)
tone=rng.normal(0,.045,(K,K))[i,j].astype(np.float32);cast=(rng.normal(0,1,(K,K,3))*np.array([2.5,1.2,3.2]))[i,j]
ex=np.minimum(xx%c,c-1-xx%c);ey=np.minimum(yy%c,c-1-yy%c);jt=np.clip(1-(np.minimum(ex,ey)-2.2)/2,0,1)
S['stone']=save('stone',layer((184,181,175),tone+.03*noise(3,20)+.055*noise(140,500,.2)+.03*noise(20,90)-.42*jt)+cast)
# Clay pavers in a 90 degree herringbone, 12 x 12 modules per tile.
M=24;m=N/M;im=np.zeros((N,N,3),np.float32);jo=np.ones((N,N),np.float32)
def brick(x,y,w,h,t):
 X=(np.arange(int(round(w*m)))+int(round(x*m)))%N;Y=(np.arange(int(round(h*m)))+int(round(y*m)))%N
 u=np.minimum(np.arange(len(X)),np.arange(len(X))[::-1]);v=np.minimum(np.arange(len(Y)),np.arange(len(Y))[::-1])
 e=np.minimum(u[None],v[:,None]);im[np.ix_(Y,X)]=t;jo[np.ix_(Y,X)]=np.clip(1-(e-1.6)/2.2,0,1)
for a in range(M):
 for b in range(M):
  k=(a-b)%4
  col=np.array([152,108,90],np.float32)*(1+rng.normal(0,.085))+rng.normal(0,1,3)*np.array([5,4,4])
  if k==0:brick(a,b,2,1,col)
  elif k==3:brick(a,b,1,2,col)
S['brick']=save('brick',im*(1+.07*noise(60,420,.3)+.05*noise(2,12))[:,:,None]*(1-.5*jo[:,:,None])+jo[:,:,None]*np.array([34,31,27],np.float32)*.6,76)
# Weathered hardwood boardwalk, 14 boards per tile.
B=14;w=N/B;bi=(yy//w).astype(int);gr=noise(18,420,.6,.035,1);bt=rng.normal(0,.07,B)[bi].astype(np.float32)
gap=np.clip(1-(np.minimum(yy%w,w-1-yy%w)-1.6)/2,0,1);bx=(rng.random(B)*N)[bi];butt=np.clip(1-(np.abs((xx-bx+N/2)%N-N/2)-1.2)/1.5,0,1)
S['deck']=save('deck',layer((150,124,96),bt+.085*gr+.03*noise(2,9)-.62*np.maximum(gap,butt)))
# Dense planting and leaf litter: thousands of overlapping leaves, dark at the bottom, lit on top.
def leaves(n,size,cols,bg):
 im=Image.new('RGB',(N,N),bg);d=ImageDraw.Draw(im);cl=noise(3,14)
 for k in range(n):
  x,y=rng.random(2)*N;t=k/n;c=np.array(cols[int(rng.integers(len(cols)))],np.float32)*(.42+.62*t+rng.normal(0,.07)+.1*cl[int(y),int(x)])
  a=rng.random()*6.28;l=size*(.6+.8*rng.random());b=l*(.3+.2*rng.random())
  p=[(np.cos(a)*u*l-np.sin(a)*v*b,np.sin(a)*u*l+np.cos(a)*v*b) for u,v in ((-1,0),(-.4,.85),(.35,.8),(1,0),(.35,-.8),(-.4,-.85))]
  for ox in ((0,) if size<x<N-size else (-N,0,N)):
   for oy in ((0,) if size<y<N-size else (-N,0,N)):d.polygon([(x+u+ox,y+v+oy) for u,v in p],tuple(int(np.clip(q,0,255)) for q in c))
 return np.asarray(im,np.float32)
S['shrub']=save('shrub',leaves(15000,15,[(88,124,58),(74,112,52),(106,138,66),(64,98,48),(120,146,78)],(20,30,16)),70)
S['litter']=save('litter',leaves(13000,13,[(128,104,70),(112,88,58),(96,92,54),(142,120,84),(84,82,48),(104,76,50)],(46,38,27))*(1+.1*noise(2,10))[:,:,None],70)
sheet=Image.new('RGB',(512*4,1024))
for k,(n,a) in enumerate(S.items()):sheet.paste(a,(512*(k%4),512*(k//4)))
sheet.resize((1400,700)).save('.work/surfaces.png')
