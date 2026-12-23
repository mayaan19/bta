# Rebuilds data/coast.png, the surveyed elevation / water-depth input of the terrain bake.
#
#   python3 tools/coast.py path/to/isla_mujeres_heightmap_16bit.png
#
# The heightmap is the INEGI CEM 4.0 survey raster of the `isla` repository (0..24 m, 16 bit, same extent as
# src/geo.ts). The coastline and the water depth come from src/assets/shore.jpg, which has always carried them, so
# the island keeps exactly the outline and dimensions it already had. Only needed if data/coast.png is lost.
#
# Encoding (RGB PNG, 2400 x 3886): value = R * 256 + G, metres = (value - 20000) / 100. B is unused.
import sys,numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt as dist,gaussian_filter as blur,zoom
Image.MAX_IMAGE_PIXELS=None
W,H=2400,3886
src=np.asarray(Image.open(sys.argv[1]));sh,sw=src.shape
print('heightmap',src.shape,src.dtype,'max',src.max()/65535*24)
# Bilinear resample, row by row (the survey spacing is 15 m, so there is nothing finer to lose).
u=(np.arange(W)+.5)/W*sw-.5;i=np.clip(u.astype(int),0,sw-2);a=(u-i).astype(np.float32)
v=(np.arange(H)+.5)/H*sh-.5;j=np.clip(v.astype(int),0,sh-2);b=(v-j).astype(np.float32)
dem=np.empty((H,W),np.float32)
for r in range(H):
 row=src[j[r]].astype(np.float32)*(1-b[r])+src[j[r]+1].astype(np.float32)*b[r]
 dem[r]=row[i]*(1-a)+row[i+1]*a
dem*=24/65535
del src
shore=np.asarray(Image.open('src/assets/shore.jpg').convert('RGB'),np.float32)
def up(c):
 im=Image.fromarray(blur(c,.6));return np.asarray(im.resize((W,H),Image.BICUBIC),np.float32)
land=up(shore[:,:,0])>128
sd=(dist(land)-dist(~land)).astype(np.float32)*1.843
survey=dem>.02
print('land cells',land.sum(),'survey land',survey.sum(),'IoU %.4f'%((land&survey).sum()/(land|survey).sum()))
# Land the survey reads as 0 (clipped shore cells, beach) borrows the nearest surveyed ground, eased by a beach
# ramp, so the shore rises out of the water instead of being a flat 0 m shelf.
k=dist(~(dem>.3),return_distances=False,return_indices=True)
near=dem[k[0],k[1]];del k
ramp=np.clip(.12+sd*.055,.05,2.2)
h=np.where(dem>.3,dem,np.minimum(near,ramp))
h=np.where(land,np.maximum(h,np.minimum(ramp,1.35)),0)
smooth=blur(np.where(land,h,0),2.2)/np.maximum(blur(land.astype(np.float32),2.2),.01)
h=np.where(land,np.maximum(smooth,.04),0)
depth=np.maximum(0,up(shore[:,:,2])-np.maximum(0,-sd)*.19)/7
h=np.where(land,h,-np.maximum(depth,.05))
q=np.round(h*50)*2+20000 # 2 cm steps: the survey itself is quantised to 1 m
q=q.astype(np.uint16)
Image.fromarray(np.stack([q>>8,q&255,np.zeros_like(q)],-1).astype(np.uint8)).save('data/coast.png',optimize=True)
print('elevation max %.1f mean %.2f, depth max %.1f'%(h.max(),h[land].mean(),-h.min()))
np.save('/tmp/isla/h.npy',h)
