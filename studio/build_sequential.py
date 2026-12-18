"""Generate flat, editable TG / latch / rising-edge DFF examples (SKY130A).
Run with --write to create missing cells; pass --replace explicitly to regenerate.
"""
import argparse
import json
from pathlib import Path

CELLS = Path(__file__).resolve().parent / "cells"

# Each column holds one pMOS and one nMOS. An INV has a common input;
# a TG has a shared data source and independent p/n controls.
def inverter(a, y):
    return (None, y, a, a)

def gate(a, y, active_high):
    p,n = ("CLKB","CLK") if active_high else ("CLK","CLKB")
    return (a,y,p,n)

def latch(d, q, prefix, active_high):
    x,xb = prefix+"X",prefix+"XB"
    return [gate(d,x,active_high), inverter(x,xb), inverter(xb,q),
            gate(q,x,not active_high)]

def columns(kind):
    if kind=="tg":
        return [gate("D","Q",True)]
    clk=[inverter("CLK","CLKB")]
    if kind=="d_latch":
        return clk+latch("D","Q","L",True)
    if kind=="dff":
        return clk+latch("D","M","M",False)+latch("M","Q","S",True)
    raise ValueError(kind)

def ports(kind):
    if kind=="tg":
        return {"D":("A","pulse"),"Q":("Y","probe"),"CLK":("EN","clock"),
                "CLKB":("ENB","clock_b"),"VDD":("VDD","power"),"VSS":("VSS","ground")}
    return {"D":("D","pulse"),"Q":("Q","probe"),"CLK":("CLK","clock"),
            "VDD":("VDD","power"),"VSS":("VSS","ground")}

def schematic(kind,cols):
    devices,segments=[],[]
    pins={}
    rails={y:[] for y in (-220,-190,-150,150,190,220)}

    def wire(x,y,u,v):
        assert x==u or y==v
        if (x,y)!=(u,v):
            segments.append((x,y,u,v))

    def pair(x,y,a,b):
        wire(x,y,a,y)
        wire(a,y,a,b)

    def rail(x,y,v):
        wire(x,y,x,v)
        rails[v].append(x)

    # Keep crossings away from wire endpoints. Only endpoints make junctions.
    pitch=300
    for i,(src,dst,pg,ng) in enumerate(cols):
        x=i*pitch
        for sign,k,w in [(-1,"pmos",2),(1,"nmos",1)]:
            devices.append(dict(kind=k,x=x,y=sign*80,w=w,l=.15))
            wire(x+20,sign*50,x+20,0)
            wire(x+20,sign*80,x+90,sign*80)
            rail(x+90,sign*80,sign*220)
            if src is None:
                rail(x+20,sign*110,sign*220)
            else:
                wire(x+20,sign*110,x+20,sign*120)
                pair(x+20,sign*120,x-90,0)
            ctrl=pg if sign==-1 else ng
            wire(x-20,sign*80,x-50,sign*80)
            if src is None:
                wire(x-50,sign*80,x-50,0)
            elif kind=="tg":
                wire(x-50,sign*80,x-160,sign*80)
                pins[ctrl]=(x-160,sign*80)
            else:
                rail(x-50,sign*80,sign*(150 if ctrl=="CLK" else 190))

        if kind=="tg":
            pins["D"]=(-160,0)
            pins["Q"]=(150,0)
            wire(-160,0,-90,0)
            wire(20,0,150,0)
        elif i==0:
            pins["CLK"]=(-150,0)
            wire(-150,0,-50,0)
            wire(20,0,120,0)
            for sign in (-1,1):
                rail(-50,sign*80,sign*150)
                rail(120,0,sign*190)
        elif (i-1)%4==0:
            if i==1:
                pins["D"]=(x-140,0)
                wire(x-140,0,x-90,0)
            else:
                pair(x-90,0,x-130,-270)
            wire(x+20,0,x+120,0)
            wire(x+120,0,x+120,270)
            wire(x+120,0,x+pitch-50,0)
        elif (i-1)%4==1:
            wire(x+20,0,x+pitch-50,0)
        elif (i-1)%4==2:
            # Tap the buffered output before the feedback gate.
            wire(x+20,0,x+120,0)
            wire(x+120,0,x+pitch-90,0)
            wire(x+120,0,x+120,-270)
            if dst=="Q":
                pins["Q"]=(x+pitch+160,-270)
                wire(x+120,-270,*pins["Q"])
            else:
                wire(x+120,-270,x+2*pitch-130,-270)
        else:
            pair(x+20,0,x+120,270)
            wire(x+120,270,x-3*pitch+120,270)

    for y,xs in rails.items():
        if not xs:
            continue
        if abs(y)==220:
            pins["VDD" if y<0 else "VSS"]=(0,y)
            xs.append(0)
        xs=sorted(set(xs))
        for a,b in zip(xs,xs[1:]):
            wire(a,y,b,y)
    return devices,segments,pins

def layout(kind,cols,inv_width=200):
    # Units are 10 nm. The standalone TG stops at M1. In the flat arrays
    # vertical M1 links meet horizontal M2 tracks at via1.
    # Two copies of each phase flank the data tracks; the clock inverter
    # joins them. This allows TG pairs to alternate transparent phases.
    rects=[]
    pins={}
    def box(layer,x,y,u,v):
        assert x<u and y<v
        rects.append([layer,x,y,u,v])
    def pad(layer,x,y,h):
        box(layer,x-h,y-h,x+h,y+h)
    def contact(layer,x,y):
        pad("locali",x,y,21)
        pad(layer,x,y,10)
        pad("viali",x,y,10)
    def m1(x,y,v):
        box("metal1",x-22,min(y,v)-22,x+22,max(y,v)+22)

    data=list(dict.fromkeys(n for col in cols for n in col if n and n not in ("CLK","CLKB")))
    tracks=[("CLK","n"),("CLKB","n")]+[(n,"data") for n in data]+[("CLK","p"),("CLKB","p")]
    level={t:380+80*i for i,t in enumerate(tracks)}
    routes={t:[] for t in tracks}
    def via(x,net,plane="data"):
        k=(net,plane)
        y=level[k]
        routes[k].append(x)
        pad("via1",x,y,14)
        return y

    top=max(level.values())+180
    vdd=top+max(200,inv_width)+85
    # Both phases enter the standalone, eight-transistor latch from the left.
    margin=200 if kind=="tg_latch" else 0
    width=margin+len(cols)*320
    if margin:
        for x,net in [(50,"CLK"),(140,"CLKB")]:
            m1(x,via(x,net,"n"),via(x,net,"p"))
    box("nwell",0,top-35,width,vdd+75)
    for y,net in [(50,"VSS"),(vdd,"VDD")]:
        box("metal1",0,y-28,width,y+28)
        pins[net]=("metal1",35,y)
    for i,(src,dst,pg,ng) in enumerate(cols):
        x=margin+160+320*i
        wp=inv_width if src is None else 200
        a,b=x-70,x+70
        for p,gate_net in [(False,ng),(True,pg)]:
            y0,y1=(top,top+wp) if p else (135,235)
            diff="pdiff" if p else "ndiff"
            tap="nsubdiff" if p else "psubdiff"
            bulk=vdd if p else 50
            mid=(y0+y1)//2
            g=top-65 if p else 300
            box(tap,x-36,bulk-29,x+36,bulk+29)
            contact(tap+"cont",x,bulk)
            box(diff,x-100,y0,x+100,y1)
            box("poly",x-8,min(g,y0-25),x+7,max(g,y1+25))
            pad("poly",x,g,25)
            contact("polycont",x,g)
            for col in (a,b):
                contact(diff+"c",col,mid)
            if kind=="tg":
                # Keep the gate between the two data straps. The parent
                # decides where to switch layers to cross a data strap.
                row=level[gate_net,"p" if p else "n"]
                m1(x,g,row)
                pins[gate_net]=("metal1",x,row)
            elif src is None:
                m1(a,mid,bulk)
            else:
                m1(x,g,via(x,gate_net,"p" if p else "n"))
        m1(b,185,top+wp//2)
        if kind=="tg":
            m1(a,185,top+wp//2)
            for net,left,right,pin in ((src,0,a+22,24),(dst,b-22,width,width-26)):
                row=level[net,"data"]
                box("metal1",left,row-22,right,row+22)
                pins[net]=("metal1",pin,row)
            continue
        if src is None:
            m1(x,300,top-65)
        else:
            m1(a,185,top+wp//2)
            via(a,src)
        if dst=="CLKB":
            for side in ("n","p"):
                via(b,"CLKB",side)
                via(x,"CLK",side)
        else:
            via(b,dst)
            if src is None:
                via(x,pg)

    for (net,plane),xs in routes.items():
        if not xs:continue
        y=level[(net,plane)]
        left,right=min(xs)-28,max(xs)+28
        if (net in ports(kind) or (kind=="tg_latch" and net=="CLKB")) and net not in pins:
            if net=="Q":
                right=width
                pins[net]=("metal2",width-26,y)
            else:
                left=0
                pins[net]=("metal2",24,y)
        box("metal2",left,y-22,right,y+22)
    return rects,pins

def build(kind):
    cols=columns(kind)
    devices,wires,sch=schematic(kind,cols)
    rects,mag=layout(kind,cols)
    return dict(devices=devices,wires=wires,
                pins=[[name,role,*sch[k]] for k,(name,role) in ports(kind).items()],
                labels=[[name,*mag[k]] for k,(name,_) in ports(kind).items()],
                rects=rects,test=dict(vdd=1.8,load=20,corner="tt",rise=50,bench=kind))

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write",action="store_true",required=True)
    parser.add_argument("--replace",action="store_true")
    args=parser.parse_args()
    for kind in ("tg","d_latch","dff"):
        path=CELLS/(kind+".json")
        if path.exists() and not args.replace:
            print(f"Keeping existing {path.name}")
            continue
        obj=build(kind)
        with path.open("w" if args.replace else "x") as out:
            out.write("{\n")
            for key in ("devices","wires","pins","labels","rects"):
                out.write(f'  "{key}": [\n    '+",\n    ".join(map(json.dumps,obj[key]))+"\n  ],\n")
            out.write('  "test": '+json.dumps(obj["test"])+"\n}\n")
