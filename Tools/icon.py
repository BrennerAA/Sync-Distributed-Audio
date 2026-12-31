from PIL import Image,ImageDraw
s=4
im=Image.new('RGB',(1024*s,1024*s),'#101214')
d=ImageDraw.Draw(im)
for i,height in enumerate([150,392,610,325,145]):
    x=(512+162*(i-2))*s
    d.rounded_rectangle((x-55*s,(512-height/2-55)*s,x+55*s,(512+height/2+55)*s),55*s,fill='#c0fa62')
im=im.transform(im.size,Image.Transform.AFFINE,(1,.2,-.2*512*s,0,1,0),Image.Resampling.BICUBIC,fillcolor='#101214')
im.resize((1024,1024),Image.Resampling.LANCZOS).save('Sync/Assets.xcassets/AppIcon.appiconset/icon.png')
im.resize((180,180),Image.Resampling.LANCZOS).save('Sync/Web/icon.png')
