"""Route reusable SKY130A layout instances. Coordinates are in 0.01 micrometres."""
import argparse
import json
from build_hierarchy import example
from build_sequential import CELLS


class Assembly:
    def __init__(self, source):
        self.cell=example(source)
        self.cell.update(placements=[],rects=[],labels=[])

    def place(self, name, cell, x, y=0, orient="R0"):
        self.cell["placements"].append(dict(name=name,cell=cell,x=x,y=y,orient=orient))

    def port(self,name,layer,x,y):
        self.cell["labels"].append([name,layer,x,y])

    def box(self,layer,x,y,u,v):
        assert x<u and y<v
        self.cell["rects"].append([layer,x,y,u,v])

    def track(self,layer,x,y,u,v,half=22):
        assert x==u or y==v
        self.box(layer,min(x,u)-half,min(y,v)-half,max(x,u)+half,max(y,v)+half)

    def m2(self,x,u,y):
        self.track("metal2",x,y,u,y)

    def bridge(self,x,y,v):
        self.track("metal1",x,y,x,v)
        for row in (y,v):
            self.track("via1",x,row,x,row,14)

    def inverter(self, name, x):
        self.place(name,"inv",x)
        # inv uses local-interconnect data ports. Land a viali inside each stub.
        for offset in (75,270):
            self.track("viali",x+offset,305,x+offset,305,10)
        self.track("metal1",x+170,798,x+170,1245)

    def supply(self,width):
        for name,y in (("VDD",1245),("VSS",50)):
            self.box("metal1",0,y-28,width,y+28)
            self.port(name,"metal1",70,y)


def latch():
    a=Assembly("tg_latch")
    a.place("XIN","tg",200)
    a.inverter("XA",760)
    a.inverter("XB",1320)
    a.place("XFB","tg",2200,orient="MY")
    # D -> input TG -> XA -> XB -> Q. XFB feeds Q back to XA.
    a.m2(22,224,540)
    a.m2(494,1906,620)
    a.track("metal1",835,305,835,620)
    a.track("via1",835,620,835,620,14)
    a.track("metal1",1030,305,1395,305)
    a.track("metal1",1590,305,1590,540)
    a.track("via1",1590,540,1590,540,14)
    a.m2(1590,2378,540)
    # Opposite controls for input and feedback. Expose both phases on both edges.
    for x,pin,local,bus in ((140,224,380,180),(60,224,780,970),
                            (2260,2176,380,970),(2340,2176,780,180)):
        a.m2(x,pin,local)
        a.bridge(x,local,bus)
    for name,y in (("CLK",180),("CLKB",970)):
        a.m2(22,2378,y)
    for name,x,y in (("D",32,540),("Q",2368,540),("CLK",32,180),("CLKB",32,970)):
        a.port(name,"metal2",x,y)
    a.supply(2400)
    return a.cell


def dff():
    a=Assembly("tg_dff")
    for inst in a.cell["instances"]:
        if inst["cell"]=="tg_latch":
            inst["cell"]="hier_latch"
    a.place("XMASTER","hier_latch",600)
    a.place("XSLAVE","hier_latch",3360)
    a.inverter("XCLK",0)
    a.supply(5850)
    a.m2(22,632,540)
    a.m2(2968,3392,540)
    a.m2(5728,5828,540)
    # Leave XCLK.IN on M2 before crossing the inverter's local M1 VDD rail.
    a.track("metal1",75,305,75,305)
    a.track("via1",75,305,75,305,14)
    a.m2(75,410,305)
    a.bridge(410,305,970)
    a.track("metal1",270,305,270,180)
    a.track("via1",270,180,270,180,14)
    a.m2(22,632,970)
    a.m2(270,632,180)
    # Exchange the two phases between the master and slave on M1 / M2.
    a.m2(2968,3180,180)
    a.bridge(3180,180,970)
    a.m2(3180,3392,970)
    a.m2(2968,3090,970)
    a.bridge(3090,970,700)
    a.m2(3090,3270,700)
    a.bridge(3270,700,180)
    a.m2(3270,3392,180)
    for name,x,y in (("D",32,540),("Q",5818,540),("CLK",32,970)):
        a.port(name,"metal2",x,y)
    return a.cell


def designs():
    return {"hier_latch":latch(),"hier_dff":dff()}


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write",action="store_true",required=True)
    args=parser.parse_args()
    for name,cell in designs().items():
        path=CELLS/(name+".json")
        if path.exists():
            print(f"Keeping existing {path.name}")
            continue
        with path.open("x") as out:
            rows=[]
            for k,v in cell.items():
                text=json.dumps(v)
                if isinstance(v,list) and v:
                    text="[\n    "+",\n    ".join(map(json.dumps,v))+"\n  ]"
                rows.append(f'  "{k}": '+text)
            out.write("{\n"+",\n".join(rows)+"\n}\n")
