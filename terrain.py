# Bake step 3 of 3. Grades the surveyed ground for the roads, the developed plots and the airfield, and writes the
# runtime height lattice and the ground-cover maps the terrain shader blends from.
# Inputs: data/coast.png, beaches.geojson and /tmp/isla/{net.json,tri_*.f32,plan.pkl} from bake.ts and planner/.
# The waterline is never regraded, so the island keeps its surveyed outline and dimensions. Heights are stored as an
# image (not .dat) so that they travel with the repository like every other asset.
import json,pickle,sys,os,numpy as np
from scipy.ndimage import binary_fill_holes,gaussian_filter as blur,distance_transform_edt as dist,zoom
from PIL import Image,ImageDraw
sys.path.insert(0,'planner')
from forms import parts
T='/tmp/isla/';OUT='src/assets/';W,H=2400,3886
a=np.asarray(Image.open('data/coast.png'));h=(a[:,:,0].astype(np.float32)*256+a[:,:,1]-20000)/100;del a
land=h>0
sd=dist(land).astype(np.float32);sd-=dist(~land).astype(np.float32);sd*=1.843
P=pickle.load(open(T+'plan.pkl','rb'));net=json.load(open(T+'net.json'))
cell=lambda x,z:((x+2211.66)/1.843,(z+3580.76)/1.843)
def raster(geoms,v=255):
 im=Image.new('L',(W,H));pen=ImageDraw.Draw(im)
 for p in sorted((p for g in geoms for p in parts(g)),key=lambda p:-(p.bounds[2]-p.bounds[0])*(p.bounds[3]-p.bounds[1])): # nested parts after the holes they sit in
  pen.polygon([cell(x,z) for x,z in p.exterior.coords],v)
  for r in p.interiors:pen.polygon([cell(x,z) for x,z in r.coords],0)
 return np.asarray(im,np.float32)/255
mask=Image.new('L',(W,H));d=ImageDraw.Draw(mask)
for p in net['paths']:d.line([cell(q[0],q[1]) for q in p['list']],255,width=[32,30,19,22,21][p['type']])
nodes=[(j['x'],j['z'],j['radius']) for j in net['js'] if not j['join']]+[(*p['list'][-1][:2],15) for p in net['paths'] if p['bulb']]
for x,z,r in nodes:
 x,z=cell(x,z);r=(r+16)/1.843;d.ellipse((x-r,z-r,x+r,z+r),255)
# Ocean-connected cells only. Inland banks never enter the beach blend.
ocean=~binary_fill_holes(land);ocean_distance=dist(~ocean).astype(np.float32)
beach=ocean_distance<np.minimum(42,sd+6)
# Sand only where Isla Mujeres really has beach: surveyed WGS84 polygons, projected like geo.ts world().
sand=Image.new('L',(W,H));pen=ImageDraw.Draw(sand);lat0,lon0=np.radians([21.233534812927246,-86.73171997070312])
for f in json.load(open('beaches.geojson',encoding='utf8'))['features']:
 if f['properties']['class']!='beach':continue
 lon,lat=np.radians(np.array(f['geometry']['coordinates'][0])[:,:2]).T
 x=6378137*np.arctanh(np.cos(lat)*np.sin(lon-lon0));z=6378137*(lat0-np.arctan2(np.tan(lat),np.cos(lon-lon0)))
 pen.polygon(list(zip((x+2211.66)/1.843,(z+3580.76)/1.843)),255)
beach=beach*blur(np.asarray(sand,np.float32)/255,2)
pavement=np.zeros_like(land)
for name in ['road','slab']:
 x,y,z=np.fromfile(T+f'tri_{name}.f32',np.float32).reshape(-1,3).T
 u=((x+2211.66)/1.843).astype(int);v=((z+3580.76)/1.843).astype(int);pavement[v,u]=True
 ground=y<.55
 if np.min(sd[v[ground],u[ground]])<7:raise ValueError(name+' violates ground setback')
roads=pavement.copy()
built=raster([P['developed']]);air=raster([P['airzone']]);airground=raster([P['airground']])
# Plots, promenades and the airfield are hard ground too: no beach sand drifts across them.
pavement|=(built>0)|(airground>0)
verge=np.minimum(np.clip((dist(~pavement)*1.843-1.5)/5,0,1),np.clip((dist(np.asarray(mask)==0)*1.843-2)/6+(dist(~roads)*1.843>14),0,1))
# Separate wave exposure from sand so a lake has neither beach nor ocean surf.
exposure=np.clip((sd+14-ocean_distance)/7,0,1);exposure[(sd<0)&(ocean_distance==0)]=1
beach=(beach*verge).astype(np.float32);del ocean,ocean_distance,verge
# Streets and every developed plot share one long-wave street grade, so blocks meet the footways without steps and
# no plot is steeper than the street in front of it.
shorefade=np.clip((sd-3)/6,0,1)
grade=np.maximum(blur(np.asarray(mask,np.float32)/255,3),blur(raster([P['developed'].buffer(5)]),3)*shorefade)
L=land.astype(np.float32);smooth=blur(np.maximum(h,0),57)/np.maximum(.001,blur(L,57));smooth=np.maximum(1.18,smooth);del L
level=blur(np.clip(h,-1,25),2);weight=np.minimum(1,grade*2.1);level=level*(1-weight)+smooth*weight
for x,z,r in nodes:
 if r<25:continue
 x,z=(round(q) for q in cell(x,z))
 window=level[z-42:z+43,x-42:x+43];u,v=np.mgrid[-42:43,-42:43];f=np.clip((np.hypot(u,v)*1.843-r-6)/30,0,1);f=f*f*(3-2*f)
 window[:]=window*f+level[z,x]*(1-f)
# Shared subgrade at the interchange, with smooth approach transitions.
cx,cz=(round(q) for q in cell(655,1450));u,v=np.mgrid[-365:366,-365:366]*1.843
s,t=(u*2+v)/np.sqrt(5),(u-2*v)/np.sqrt(5)
def ramp(t):
 f=np.clip(t,0,1);return f*f*(3-2*f)
blend=1-(1-ramp((abs(s)-435)/160))*(1-ramp((abs(t)-97)/190))
window=level[cz-365:cz+366,cx-365:cx+366];window[:]=window*blend+(10.15+s*.0105)*(1-blend)
# Never regrade the waterline: full grading starts 9 m inland, none within 3 m of any shore.
ab=blur(air,3)*shorefade;level=level*(1-ab)+smooth*ab
level=blur(level,1.2)
# Country houses stand on small level pads cut into the natural slope.
for p in P['pads']:
 c=p.centroid;u,v=(int(q) for q in cell(c.x,c.y));e=float(level[max(0,v-2):v+3,max(0,u-2):u+3].mean())
 n=22;x0,z0=u-n,v-n;im=Image.new('L',(2*n,2*n));ImageDraw.Draw(im).polygon([(x-x0,z-z0) for x,z in (cell(*q) for q in p.buffer(4).exterior.coords)],255)
 k=np.clip(blur(np.asarray(im,np.float32)/255,1.6)*1.6,0,1);k=k*shorefade[z0:z0+2*n,x0:x0+2*n];w=level[z0:z0+2*n,x0:x0+2*n];w[:]=w*(1-k)+e*k
# Natural micro-relief on undeveloped land only.
soft=np.maximum(blur(np.maximum(built,raster([p.buffer(7) for p in P['pads']]+[g.buffer(1) for g in P['tracks']])),2),ab)
rng=np.random.default_rng(91);relief=np.zeros(h.shape,np.float32)
for i,a in ((80,.5),(170,.3),(380,.2)):
 j=round(i*1.62);relief+=a*zoom(rng.standard_normal((j,i),dtype=np.float32),(H/j,W/i),order=3)
level+=.22*relief*(1-np.minimum(1,grade*2.6))*(1-np.minimum(1,soft*1.5))*np.clip((sd-10)/25,0,1);del relief
# bed.png: 1200 x 1943 lattice. R*256+G = centimetres + 20000. B = 255 where the city surface fully covers the ground,
# so the app can leave those terrain triangles out.
q=np.clip(np.round(level[::2,::2]*100),-300,3000).astype(np.int32);q=np.where((sd[::2,::2]<-24)&(grade[::2,::2]<.002),-100,q)+20000 # open sea is flat; bridges keep their datum
under=raster([P['developed'].buffer(-2.4,join_style='mitre')])[::2,::2]>.5
Image.fromarray(np.stack([q>>8,q&255,under*255],-1).astype(np.uint8)).save(OUT+'bed.png',optimize=True)
print('graded: developed %.2f km2, %d country pads, steepest developed cell %.1f%%'%(built.sum()*1.843**2/1e6,len(P['pads']),100*np.percentile((np.hypot(*np.gradient(level,1.843))*(built>0))[built>0],99.5)))
# zones.png: R woodland floor, G bare soil (yards, worn verges, tracks), B dry airfield turf.
vd=dist(~roads)*1.843
soil=np.maximum(blur(raster(P['yards']),2.4)*.8,blur(raster([g.buffer(.8) for g in P['tracks']]),1)*.75)
soil=np.maximum(soil,.2*np.clip(1-(vd-1.2)/3.2,0,1)*(vd>0))
Z=np.stack([np.clip(P['forest'],0,1),soil,blur(raster([P['airgrass']]),1.5)*.62],-1)*(1-np.minimum(1,built)[:,:,None])
z=np.asarray(Image.fromarray((255*Z).astype('uint8')).resize((1500,2428)),np.float32)
Image.fromarray((np.round(z/255*20)*255/20).astype('uint8')).save(OUT+'zones.png',optimize=True)
B=np.asarray(Image.fromarray((255*np.stack([beach,exposure,np.zeros_like(beach)],-1)).astype('uint8')).resize((1500,2428)),np.float32)
Image.fromarray((np.round(B/255*51)*5).astype('uint8')).save(OUT+'beach.png',optimize=True)
print({f:os.path.getsize(OUT+f)//1024 for f in ('bed.png','zones.png','beach.png')},'kB')
