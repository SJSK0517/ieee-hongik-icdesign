"""Draw the two examples using the same library instances as the interactive editor."""
import argparse
import json

from build_sequential import CELLS, columns, latch, layout


def instance(name, cell, x, y, flip=False):
    return dict(name=name,cell=cell,x=x,y=y,flip=flip)


def example(name):
    if name=="tg_latch":
        # Complementary enable pins are exposed so the DFF shares one clock inverter.
        parts=[instance("XIN","tg",0,0),instance("XA","inv",260,0),
               instance("XB","inv",500,0),instance("XFB","tg",260,330,True)]
        pins=[["D","pulse",-200,0],["Q","probe",680,0],["CLK","clock",-200,450],
              ["CLKB","clock_b",-200,490],["VDD","power",-200,-140],["VSS","ground",-200,550]]
        paths=[
            [(-200,0),(-100,0)],[(100,0),(140,0),(190,0)],[(330,0),(430,0)],
            [(570,0),(620,0),(680,0)],[(620,0),(620,330),(360,330)],
            [(160,330),(140,330),(140,0)],
            [(-200,-140),(0,-140),(260,-140),(380,-140),(500,-140)],
            [(0,-140),(0,-80)],[(260,-140),(260,-60)],[(500,-140),(500,-60)],
            [(380,-140),(380,190),(260,190),(260,250)],
            [(-200,550),(50,550),(100,550),(210,550),(500,550)],
            [(50,80),(50,550)],[(260,60),(260,100),(100,100),(100,550)],
            [(210,410),(210,550)],[(500,60),(500,550)],
            [(-200,450),(-50,450),(260,450),(260,410)],[(-50,80),(-50,450)],
            [(-200,490),(0,490),(310,490),(310,410)],[(0,80),(0,490)]]
        cols=latch("D","Q","L",True)
        kind,bench="latch","d_latch"
    elif name=="tg_dff":
        parts=[instance("XMASTER","tg_latch",300,0),instance("XSLAVE","tg_latch",680,0),
               instance("XCLK","inv",0,270)]
        pins=[["D","pulse",-160,0],["Q","probe",910,0],["CLK","clock",-160,270],
              ["VDD","power",-160,-160],["VSS","ground",-160,400]]
        paths=[
            [(-160,0),(190,0)],[(410,0),(570,0)],[(790,0),(910,0)],
            [(-160,270),(-110,270),(-70,270)],[(-110,270),(-110,160),(300,160),(630,160)],
            [(300,160),(300,90)],[(630,160),(630,90)],
            [(70,270),(250,270),(680,270)],[(250,270),(250,90)],[(680,270),(680,90)],
            [(-160,-160),(0,-160),(300,-160),(680,-160)],[(0,-160),(0,210)],
            [(300,-160),(300,-90)],[(680,-160),(680,-90)],
            [(-160,400),(0,400),(350,400),(730,400)],[(0,330),(0,400)],
            [(350,400),(350,90)],[(730,400),(730,90)]]
        cols=columns("dff")
        kind,bench="dff","dff"
    else:
        raise ValueError(name)
    # Wp is 3 um in the actual inv cell and 2 um in tg. Route the physical
    # implementation independently, then use LVS against the schematic hierarchy.
    rects,locations=layout(name,cols,inv_width=300)
    return dict(devices=[],instances=parts,symbol=dict(kind=kind),pins=pins,
                wires=[[*a,*b] for path in paths for a,b in zip(path,path[1:])],
                rects=rects,labels=[[p[0],*locations[p[0]]] for p in pins],
                test=dict(vdd=1.8,load=20,corner="tt",rise=50,bench=bench))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write",action="store_true",required=True)
    args=parser.parse_args()
    for name in ("tg_latch","tg_dff"):
        path=CELLS/(name+".json")
        if path.exists():
            print(f"Keeping existing {path.name}")
            continue
        with path.open("x") as out:
            out.write("{\n")
            items=[]
            for k,v in example(name).items():
                value=json.dumps(v)
                if isinstance(v,list) and v:
                    value="[\n    "+",\n    ".join(map(json.dumps,v))+"\n  ]"
                items.append(f'  "{k}": '+value)
            out.write(",\n".join(items)+"\n}\n")
