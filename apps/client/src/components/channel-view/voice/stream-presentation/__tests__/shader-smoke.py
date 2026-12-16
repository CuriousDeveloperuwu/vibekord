# Optional Linux shader verification with Mesa EGL/GLES, no Python dependencies.
# This exercises GLSL ES, not Chromium's ANGLE/video upload or actual GPU speed.
import ctypes as C
import pathlib
import re
import os
os.environ['EGL_PLATFORM']='surfaceless'
os.environ['LIBGL_ALWAYS_SOFTWARE']='1'
E=C.CDLL('libEGL.so.1')
G=C.CDLL('libGLESv2.so.2')
I=C.c_int; U=C.c_uint; P=C.c_void_p; F=C.c_float; S=C.c_char_p
def bind(lib,name,restype,*args):
 f=getattr(lib,name); f.restype=restype; f.argtypes=list(args); return f
def egl(name,r,*args): return bind(E,name,r,*args)
def gl(name,r,*args): return bind(G,'gl'+name,r,*args)
d=egl('eglGetDisplay',P,P)(None)
a,b=I(),I()
assert egl('eglInitialize',U,P,P,P)(d,C.byref(a),C.byref(b)), 'eglInitialize'
assert egl('eglBindAPI',U,U)(0x30A0)
attrs=(I*13)(0x3033,1,0x3040,0x40,0x3024,8,0x3023,8,0x3022,8,0x3021,8,0x3038)
config=P(); count=I()
assert egl('eglChooseConfig',U,P,P,P,I,P)(d,attrs,C.byref(config),1,C.byref(count)) and count.value
surf=egl('eglCreatePbufferSurface',P,P,P,P)(d,config,(I*5)(0x3057,64,0x3056,64,0x3038))
ctx=egl('eglCreateContext',P,P,P,P,P)(d,config,None,(I*3)(0x3098,3,0x3038))
assert surf and ctx and egl('eglMakeCurrent',U,P,P,P,P)(d,surf,surf,ctx)
print(gl('GetString',S,U)(0x1F01), gl('GetString',S,U)(0x1F02))
root=pathlib.Path(__file__).resolve().parents[1]
common=(root/'shaders/common.glsl').read_text()
vertex='#version 300 es\nvoid main(){ vec2 p=vec2(float((gl_VertexID << 1) & 2),float(gl_VertexID & 2)); gl_Position=vec4(p*2.0-1.0,0.0,1.0); }'
def compile(src,typ):
 sh=gl('CreateShader',U,U)(typ)
 src=src.encode(); ptr=S(src)
 gl('ShaderSource',None,U,I,P,P)(sh,1,C.byref(ptr),None)
 gl('CompileShader',None,U)(sh)
 ok=I(); gl('GetShaderiv',None,U,U,P)(sh,0x8B81,C.byref(ok))
 if not ok.value:
  log=C.create_string_buffer(16384); gl('GetShaderInfoLog',None,U,I,P,P)(sh,len(log),None,log); raise RuntimeError(log.value.decode())
 return sh
def program(fragment):
 p=gl('CreateProgram',U)()
 for src,t in [(vertex,0x8B31),(common+'\n'+fragment,0x8B30)]:
  sh=compile(src,t); gl('AttachShader',None,U,U)(p,sh); gl('DeleteShader',None,U)(sh)
 gl('LinkProgram',None,U)(p)
 ok=I();gl('GetProgramiv',None,U,U,P)(p,0x8B82,C.byref(ok))
 if not ok.value:
  log=C.create_string_buffer(16384);gl('GetProgramInfoLog',None,U,I,P,P)(p,len(log),None,log);raise RuntimeError(log.value.decode())
 return p
programs={}
for name in ['bilinear','easu','rcas','cas','nis']:
 programs[name]=program((root/f'shaders/{name}.glsl').read_text())
 print('compiled + linked',name)
def texture(unit,w,h,data,internal=0x8058,fmt=0x1908,typ=0x1401,linear=True):
 t=U();gl('GenTextures',None,I,P)(1,C.byref(t));gl('ActiveTexture',None,U)(0x84C0+unit);gl('BindTexture',None,U,U)(0x0DE1,t)
 for k,v in [(0x2801,0x2601 if linear else 0x2600),(0x2800,0x2601 if linear else 0x2600),(0x2802,0x812F),(0x2803,0x812F)]:
  gl('TexParameteri',None,U,U,I)(0x0DE1,k,v)
 gl('TexImage2D',None,U,I,I,I,I,I,U,U,P)(0x0DE1,0,internal,w,h,0,fmt,typ,data)
 return t
coeff_src=(root/'nis-coefficients.ts').read_text().split('new Float32Array([')[1].split('])')[0]
coeff=[float(s) for s in re.findall(r'[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?',coeff_src)]
assert len(coeff)==768
ct=texture(1,6,128,(F*len(coeff))(*coeff),0x822E,0x1903,0x1406,False)
# input video rows: red surround, crop has only top-green / bottom-blue.
def make_input(gradient=False):
 data=[]
 for y in range(8):
  for x in range(10):
   if x<2 or x>=8: rgba=(255,0,0,255)
   elif gradient: rgba=(0,30+20*y+x*2,100+5*x,255)
   else: rgba=(0,90,160,255)
   data.extend(rgba)
 return texture(0,10,8,(C.c_ubyte*len(data))(*data))
vao=U();gl('GenVertexArrays',None,I,P)(1,C.byref(vao));gl('BindVertexArray',None,U)(vao)
def draw(name,source,crop,target,flip,sharp=0.5):
 p=programs[name]
 gl('UseProgram',None,U)(p)
 gl('ActiveTexture',None,U)(0x84C0);gl('BindTexture',None,U,U)(0x0DE1,source)
 loc=lambda n: gl('GetUniformLocation',I,U,S)(p,n.encode())
 gl('Uniform1i',None,I,I)(loc('uSource'),0)
 gl('Uniform1i',None,I,I)(loc('uCoefficients'),1)
 gl('Uniform4i',None,I,I,I,I,I)(loc('uCrop'),*crop)
 gl('Uniform2i',None,I,I,I)(loc('uOutput'),*target)
 gl('Uniform1i',None,I,I)(loc('uFlip'),int(flip))
 gl('Uniform1f',None,I,F)(loc('uSharpness'),sharp)
 gl('Viewport',None,I,I,I,I)(0,0,*target)
 gl('DrawArrays',None,U,I,I)(4,0,3)
 err=gl('GetError',U)()
 assert err==0,hex(err)
def read(w,h):
 data=(C.c_ubyte*(w*h*4))();gl('ReadPixels',None,I,I,I,I,U,U,P)(0,0,w,h,0x1908,0x1401,data)
 return [tuple(data[i:i+4]) for i in range(0,len(data),4)]
# Each filter preserves a constant crop, including all boundary pixels.
source=make_input()
for name in programs:
 target=(12,16) if name in ['bilinear','easu','nis'] else (6,8)
 draw(name,source,(2,0,6,8),target,True)
 pixels=read(*target)
 assert all(max(abs(c-v) for c,v in zip(pixel,(0,90,160,255)))<=2 for pixel in pixels), (name,pixels[:10])
 print('flat color, crop edge clamp, alpha',name)
# Non-symmetric frame catches flipped rows and stale/black output.
source=make_input(True)
for name in programs:
 w,h=(12,16) if name in ['bilinear','easu','nis'] else (6,8)
 draw(name,source,(2,0,6,8),(w,h),True)
 pixels=read(w,h)
 assert pixels[w//2][1]>pixels[(h-1)*w+w//2][1]+70,(name,pixels[w//2],pixels[-w//2])
 print('vertical orientation, non-flat output',name)
# two-pass actual FBO orientation: EASU -> RCAS, bilinear -> CAS/NIS.
fbo=U();gl('GenFramebuffers',None,I,P)(1,C.byref(fbo))
tmp=texture(0,12,16,None)
for first,second in [('easu','rcas'),('bilinear','cas'),('bilinear','nis')]:
 gl('BindFramebuffer',None,U,U)(0x8D40,fbo)
 gl('FramebufferTexture2D',None,U,U,U,U,I)(0x8D40,0x8CE0,0x0DE1,tmp,0)
 assert gl('CheckFramebufferStatus',U,U)(0x8D40)==0x8CD5
 draw(first,source,(2,0,6,8),(12,16),False,0)
 gl('BindFramebuffer',None,U,U)(0x8D40,0)
 draw(second,tmp,(0,0,12,16),(12,16),True,0.5)
 pixels=read(12,16)
 assert pixels[6][1]>pixels[15*12+6][1]+70,(first,second,pixels[6],pixels[-6])
 print('two pass orientation',first,second)
print('all shader checks passed')
