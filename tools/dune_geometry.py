"""Shared geometry for the Cycles render and real-time wind masks."""
from math import radians, sin, cos
from pathlib import Path
import numpy as np

tilt = radians(10)
ca,sa = cos(tilt),sin(tilt)

def terrain(sheet):
    S,C=np.sin,np.cos
    def g(x): return np.exp(-x*x)
    def detail(x,y):
        return .014*S(4.6*x+.44*y)*S(2.9*y+.64*x)+.005*C(13*x+3*y)+.002*S(25*x-8*y)

    def profile(x, knots):
        xs, ys = np.array(knots).T
        slope = np.gradient(ys, xs)
        i = np.clip(np.searchsorted(xs, x)-1, 0, len(xs)-2)
        dx = xs[i+1]-xs[i]
        t = np.clip((x-xs[i])/dx, 0, 1)
        h = ys[i]+t*t*(3.-2.*t)*(ys[i+1]-ys[i])
        return h+dx*t*(1-t)*((1-t)*slope[i]-t*slope[i+1])

    # Normalized camera-space crest elevations. The four sheets overlap
    # at different depths, with a common oblique wind direction.
    ranges = [
        [(0,.443),(.06,.444),(.20,.40),(.35,.348),(.465,.327),(.60,.364),(1,.45)],
        [(0,.466),(.1,.471),(.26,.424),(.38,.373),(.50,.312),(.615,.259),
         (.68,.288),(.75,.318),(.89,.361),(1,.372)],
        [(0,.529),(.13,.496),(.21,.477),(.30,.469),(.36,.481),(.52,.533),(1,.70)],
        [(0,.654),(.16,.591),(.31,.547),(.43,.492),(.57,.423),(.69,.386),
         (.80,.371),(.90,.375),(1,.389)]
    ]
    for i, knots in enumerate(ranges):
        x,q=np.meshgrid(np.linspace(-9,9,1350),np.linspace(-14,3,681))
        y0=[20.,13.,6.,-.9][i]+.45*S(x*.42+i)
        y=y0+q
        # The near edge of the high dune twists left as it runs downhill.
        u=x/16+.5
        if i==1:
            t=np.maximum(-q,0)
            u+=.047*t+.004*t*t
        if i==1:
            left=profile(u,knots[:6])
            right=profile(u,knots[5:])
            h=np.where(u<.615,left,right)
        else:
            h=profile(u,knots)
        h=(1-h)*9.06
        slope=[.27,.30,.25,.27][i]+.034*S(x*.49+i*.81)
        if i==1:
            slope=.24+.012*C(x*.7)
        z=(h-y0*sa)/ca + slope*np.minimum(q,0) - .70*np.maximum(q,0)
        z-=[.037,.064,.037,.023][i]*q*q
        z+=.027*S(x*.62+q*.37)*np.minimum(1,np.abs(q)*.56)+detail(x,y)*.055
        sheet(['Horizon','High dune','Saddle','Near dune'][i],x,y,z)

if __name__ == '__main__':
    # Orthographic screen height of every crest, in the same order as the
    # plate, farthest first. Retain subpixel precision at 4K.
    crests = []
    def project(name, x, y, z):
        top = 1. - (z*ca + y*sa).max(axis=0)/10.
        centers = (np.arange(1024)+.5)/1024
        crests.append(np.interp(centers, x[0]/16+.5, top))

    terrain(project)
    path = Path(__file__).resolve().parents[1] / 'assets/scene/crests.bin'
    np.rint(np.array(crests)*65535).clip(0,65535).astype('<u2').tofile(path)
