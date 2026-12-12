"""Generate the banner sprite atlas. The car only needs the packed RGBA data."""
from pathlib import Path
from PIL import Image, ImageDraw
from functools import lru_cache
import base64, json, math, zlib

white='#f3f8ff'
red='#ed3542'
def pict(kind):
 im=Image.new('RGBA',(400,400))
 d=ImageDraw.Draw(im)
 d.ellipse((4,4,395,395),fill='#030609',outline=red,width=25)
 def line(pts,w=20):
  d.line(pts,white,w,joint='curve')
  for x,y in [pts[0],pts[-1]]:
   d.ellipse((x-w/2,y-w/2,x+w/2,y+w/2),white)
 if kind==0:
  d.arc((80,98,320,338),153,387,white,23)
  for angle in [166,200,234,270,340,374]:
   a=math.radians(angle)
   line([(200+r*math.cos(a),218+r*math.sin(a)) for r in (76,89)],12)
  line([(200,218),(266,153)],21)
  d.ellipse((180,198,220,238),white)
  line([(155,276),(245,276)],17)
 if kind==1:
  d.ellipse((161,71,235,145),white)
  d.rounded_rectangle((122,157,273,303),radius=47,fill=white)
  d.polygon([(123,201),(273,201),(291,280),(105,280)],fill=white)
  d.line([(289,137),(117,297)],'#030609',48)
  line([(289,137),(117,297)],23)
  d.line([(106,264),(295,264)],'#030609',37)
  line([(106,264),(295,264)],19)
 if kind==2:
  d.rounded_rectangle((130,74,270,326),radius=25,outline=white,width=23)
  line([(181,108),(219,108)],11)
  line([(182,287),(218,287)],14)
 return im
@lru_cache(1024)
def ico(i,size):return pict(i).resize((size,size),Image.Resampling.LANCZOS)

def slots(cx,cy):return [(cx-15,cy+10),(cx-15,cy-10),(cx+5,cy)]
@lru_cache(None)
def camera(cx,cy):
 im=Image.new('RGBA',(720,640));d=ImageDraw.Draw(im)
 def rect(x,y,w,h,r,fill=None,outline=white,line=2):
  d.rounded_rectangle(((x+36)*10,(y+32)*10,(x+w+36)*10,(y+h+32)*10),r*10,fill,outline,round(line*10))
 rect(-30,-24.75,60,49.5,4,'#030609')
 rect(-26,-21,43,42,6,None,white,1.3)
 rect(19,-11,2,22,1,white,None)
 rect(23,-7,3,14,1,white,None)
 for x,y in slots(0,0):
  d.ellipse(((36+x-8.5)*10,(32+y-8.5)*10,(36+x+8.5)*10,(32+y+8.5)*10),outline='#738292',width=13)
 return im.resize((144,128),Image.Resampling.LANCZOS)

if __name__ == '__main__':
    atlas = {}
    def pack(im):
        return base64.b64encode(zlib.compress(im.tobytes(), 9)).decode('ascii')
    atlas['camera'] = pack(camera(0,0))
    for size in (36,56,76):
        atlas[size] = [pack(ico(i,size)) for i in range(3)]
    dest=Path(__file__).resolve().parents[1]/'apps/aurelm_speed_camera_warning/control-icons.json'
    dest.write_text(json.dumps(atlas,separators=(',',':'))+'\n',encoding='ascii')
