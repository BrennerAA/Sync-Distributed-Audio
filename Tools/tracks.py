"""Render the two original instrumentals and the calibration pulse on macOS."""
import math, subprocess, wave
import numpy as np
from pathlib import Path
rng = np.random.default_rng(42)
rate = 44100
twopi = 2*np.pi

def render(name,bpm,bars,roots,melody):
    beat=60/bpm
    out=np.zeros((round(rate*beat*bars*4),2))
    def add(when,x,pan=0):
        i=int(when*rate*beat)
        frame=out[i:i+len(x)]
        frame+=x[:len(frame),None]*np.sqrt([1-pan,1+pan])
    def note(when,midi,length,kind,vol,pan=0):
        t=np.arange(int(rate*length*beat))/rate
        f=440*2**((midi-69)/12)
        a=twopi*f*t
        if kind=='kick':
            y=np.sin(twopi*(51*t+2.7*(1-np.exp(-43*t))))*np.exp(-9*t)
            y+=.13*np.sin(2*twopi*(51*t+2.7*(1-np.exp(-43*t))))*np.exp(-12*t)
        elif kind=='hat':
            y=np.diff(rng.normal(size=len(t)+1))*np.exp(-45*t)
        elif kind=='snap':
            y=rng.normal(size=len(t))*(np.exp(-23*t)+.65*np.exp(-((t-.026)/.006)**2))+.4*np.sin(twopi*198*t)*np.exp(-25*t)
        elif kind=='bass':
            y=np.tanh(1.7*np.sin(a)+.32*np.sin(2*a)+.14*np.sin(3*a))*np.exp(-2.2*t)
        elif kind=='pad':
            y=(np.sin(a)+np.sin(a*1.005)+.24*np.sin(2*a))*(1-np.exp(-9*t))*np.exp(-.9*t)
        elif kind=='click':
            y=(np.sin(a)+.6*np.sin(a*1.48))*np.exp(-70*t)
        else:
            y=np.sin(a+1.6*np.exp(-12*t)*np.sin(2*a))*np.exp(-4*t)
        y*=vol*np.minimum(1,t*1200)*np.minimum(1,(t[-1]-t)*70)
        add(when,y,pan)
        if kind=='bell':
            add(when+.75,y*.27,-.55)
            add(when+1.5,y*.13,.55)
    for i in range(bars):
        start=i*4
        if name=='click':
            for j in range(4): note(start+j,84 if j==0 else 76,.25,'click',.65)
            continue
        root,chord=roots[i%4]
        for j,n in enumerate(chord):
            note(start,n,4,'pad',.054,(-1)**j*.6)
            if 4<=i<20:
                note(start+2.5+.25*j,n+12,1,'bell',.047,(j-1)*.4)
        for j in range(4):
            if i<16 or i>=20:
                note(start+j,0,.8,'kick',.6)
                if j%2: note(start+j,0,.55,'snap',.115)
            note(start+j+.5,0,.38,'hat',.062,.22)
            if i%4==3: note(start+j+.77,0,.2,'hat',.025,-.36)
        for j,d in enumerate([0,.75,1.5,2.5,3.5]):
            if i<16 or i>=20: note(start+d,root+(12 if j in [1,4] else 0),.48,'bass',.24)
        for j,d in enumerate([.25,.75,1.5,2,2.75,3.5]):
            n=melody[i%4][j]
            if n: note(start+d,n+(12 if 8<=i<12 else 0),1.6,'bell',.149,math.sin(j)*.25)
    if name!='click': out[-rate*2:]*=np.linspace(1,0,rate*2)[:,None]
    data=np.tanh(out*1.28)*30000
    wav=Path('.build')/(name+'.wav')
    with wave.open(str(wav),'wb') as f:
        f.setparams((2,2,rate,0,'NONE','NONE'))
        f.writeframes(data.astype('<i2').tobytes())
    subprocess.run(['afconvert','-f','m4af','-d','aac','-b','160000',str(wav),'Sync/Web/'+name+'.m4a'],check=True)

render('tide',112,24,[(38,[53,57,60,64]),(34,[53,57,62,65]),(41,[53,57,60,67]),(36,[52,55,60,62])],
       [[69,72,76,0,74,72],[69,0,65,69,72,0],[67,69,72,0,76,79],[76,0,74,72,67,0]])
render('nova',96,24,[(33,[48,52,55,59]),(41,[53,57,60,64]),(36,[52,55,60,64]),(31,[50,55,59,62])],
       [[0,76,72,71,69,0],[65,69,0,72,0,69],[0,67,72,76,79,0],[74,71,0,67,0,71]])
render('click',120,16,[],[])
