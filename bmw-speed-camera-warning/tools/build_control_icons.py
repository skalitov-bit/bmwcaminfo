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
 rim=(4,4,395,395)
 d.ellipse(rim,fill='#030609',outline=red,width=25)
 def line(pts,w=20):
  d.line(pts,white,w,joint='curve')
  for x,y in [pts[0],pts[-1]]:
   d.ellipse((x-w/2,y-w/2,x+w/2,y+w/2),white)
 if kind==0:
  # Inset the dial equally on every side of the rim, including the half-pixel centre.
  cx,cy=(rim[0]+rim[2])/2,(rim[1]+rim[3])/2
  d.arc((rim[0]+76,rim[1]+76,rim[2]-76,rim[3]-76),153,387,white,23)
  for angle in [166,200,234,270,340,374]:
   a=math.radians(angle)
   line([(cx+r*math.cos(a),cy+r*math.sin(a)) for r in (76,89)],12)
  line([(cx,cy),(cx+66,cy-65)],21)
  d.ellipse((cx-20,cy-20,cx+20,cy+20),white)
  line([(cx-45,cy+76),(cx+45,cy+76)],17)
 if kind==1:
  d.ellipse((161,71,235,145),white)
  d.rounded_rectangle((122,157,273,303),radius=47,fill=white)
  d.polygon([(123,201),(273,201),(291,280),(105,280)],fill=white)
  d.line([(289,137),(117,297)],'#030609',48)
  line([(289,137),(117,297)],23)
  d.line([(106,264),(295,264)],'#030609',37)
  line([(106,264),(295,264)],19)
 if kind==2:
  # Solid handset with mirrored ear and mouth pieces for small HUD sizes.
  half=[(166,234)]
  def curve(cx,cy,x,y):
   a,b=half[-1]
   for i in range(1,17):
    t=i/16
    half.append(((1-t)**2*a+2*t*(1-t)*cx+t*t*x,
                 (1-t)**2*b+2*t*(1-t)*cy+t*t*y))
  curve(98,166,102,114)
  curve(103,99,117,92)
  half.append((143,81))
  curve(157,76,164,90)
  half.append((185,136))
  curve(190,148,180,157)
  half.append((161,174))
  curve(171,189,188,212)
  d.polygon(half+[(400-y,400-x) for x,y in reversed(half)],fill=white)
 return im
@lru_cache(1024)
def ico(i,size):
 if size==8:
  dot=Image.new('RGBA',(80,80))
  ImageDraw.Draw(dot).ellipse((0,0,79,79),fill=red)
  return dot.resize((8,8),Image.Resampling.LANCZOS)
 return pict(i).resize((size,size),Image.Resampling.LANCZOS)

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
    for size in (8,36,64,76,77,172):
        atlas[size] = [pack(ico(i,size)) for i in range(3)]
    dest=Path(__file__).resolve().parents[1]/'apps/aurelm_speed_camera_warning/control-icons.json'
    dest.write_text(json.dumps(atlas,separators=(',',':'))+'\n',encoding='ascii')
