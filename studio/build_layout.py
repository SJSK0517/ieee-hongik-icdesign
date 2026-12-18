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

    def port(self,name,x,y):
        self.cell["labels"].append([name,"metal1",x,y])

    def box(self,layer,x,y,u,v):
        assert x<u and y<v
        self.cell["rects"].append([layer,x,y,u,v])

    def track(self,layer,x,y,u,v,half=22):
        assert x==u or y==v
        self.box(layer,min(x,u)-half,min(y,v)-half,max(x,u)+half,max(y,v)+half)

    def via(self,x,y):
        self.track("via1",x,y,x,y,14)

    def crossover(self,x,u,y):
        """Run over other M1 nets, landing on M1 at both ends."""
        self.track("metal2",x,y,u,y)
        self.via(x,y)
        self.via(u,y)

    def edge_stub(self,y,right=None):
        # Keep the label (32 units from the edge) off the via cut. Magic
        # otherwise attaches it to via1 instead of the M1 pin on export.
        if right is None:
            self.track("metal1",22,y,60,y)
        else:
            self.track("metal1",right-60,y,right-22,y)

    def inverter(self, name, x):
        self.place(name,"inv",x)
        # Extend the shorter inverter's VDD rail to the common rail.
        self.track("metal1",x+170,798,x+170,1245)

    def supply(self,width):
        for name,y in (("VDD",1245),("VSS",50)):
            self.box("metal1",0,y-28,width,y+28)
            self.port(name,70,y)


def latch():
    a=Assembly("tg_latch")
    a.place("XIN","tg",200)
    a.inverter("XA",760)
    a.inverter("XB",1320)
    a.place("XFB","tg",2200,orient="MY")
    # XIN.Y and mirrored XFB.Y share XA.IN. Connect XA.OUT to XB.IN on M1.
    a.track("metal1",22,540,224,540)
    a.crossover(494,1906,620)
    a.track("metal1",812,305,812,620)
    a.via(812,620)
    a.track("metal1",1038,305,1372,305)
    a.track("metal1",1598,305,1598,540)
    a.crossover(1598,2176,540)
    a.track("metal1",2176,540,2378,540)
    # XIN gates run straight to their buses. Cross the feedback control
    # phases in the channel between XB and the mirrored TG.
    for gate,bus in ((380,180),(780,970)):
        a.track("metal1",360,gate,360,bus)
        a.via(360,bus)
    for x,gate,bus in ((1800,380,970),(1720,780,180)):
        a.crossover(x,2040,gate)
        a.track("metal1",x,gate,x,bus)
        a.via(x,bus)
    for y in (180,970):
        a.edge_stub(y)
        a.edge_stub(y,right=2400)
        a.crossover(60,2340,y)
    for name,x,y in (("D",32,540),("Q",2368,540),("CLK",32,180),("CLKB",32,970)):
        a.port(name,x,y)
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
    a.edge_stub(540)
    a.crossover(60,632,540)
    a.crossover(2968,3392,540)
    a.track("metal1",5728,540,5828,540)
    # Cross the inverter's M1 VDD riser on M2. One M1 bridge feeds both
    # XCLK.IN and the master's CLKB. XCLK.OUT drives CLK directly on M1.
    a.edge_stub(970)
    a.crossover(60,500,970)
    a.crossover(52,500,305)
    a.box("metal1",478,287,522,996)  # Hand-placed clock strap, centred at x=500.
    a.track("metal1",500,970,632,970)
    a.track("metal1",278,305,278,180)
    a.track("metal1",278,180,632,180)
    # Swap clock phases between stages with a single M2 crossover.
    a.track("metal1",2968,180,3180,180)
    a.track("metal1",3180,180,3180,970)
    a.track("metal1",3180,970,3392,970)
    a.track("metal1",2968,970,3090,970)
    a.track("metal1",3090,970,3090,700)
    a.crossover(3090,3270,700)
    a.track("metal1",3270,700,3270,180)
    a.track("metal1",3270,180,3392,180)
    for name,x,y in (("D",32,540),("Q",5818,540),("CLK",32,970)):
        a.port(name,x,y)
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
