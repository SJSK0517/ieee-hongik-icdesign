"""Single-row SKY130A 1.8 V MOS cells, on the editor's 0.01 µm grid."""
from math import isfinite

VERSION="sky130a-mos-1"
KINDS=("nmos","pmos")
CONTACTS=("bodyContact","gateContact")


def check_contacts(p):
    if any(type(p.get(k,True)) is not bool for k in CONTACTS):
        raise ValueError("바디·게이트 컨택 옵션은 각각 켜거나 끄세요.")


def params(d):
    """Parameters of a schematic primitive, excluding its position and binding."""
    return dict(w=d["w"],l=d["l"],nf=d.get("nf",1),
                **{k:d[k] for k in CONTACTS if k in d})


def grid(value,minimum,maximum):
    if type(value) not in (float,int) or not minimum<=value<=maximum or not isfinite(value):
        raise ValueError(f"{minimum}~{maximum} µm 범위로 지정하세요.")
    n=round(value*100)
    if abs(n-value*100)>1e-7:
        raise ValueError("MOS 치수는 0.01 µm 단위로 지정하세요.")
    return n


def spec(kind,p):
    if kind not in KINDS or not isinstance(p,dict) or set(p).difference(CONTACTS)!={"w","l","nf"}:
        raise ValueError("MOS 인스턴스에는 W, L, nf가 필요합니다.")
    check_contacts(p)
    nf=p["nf"]
    if type(nf) is not int or not 1<=nf<=16:
        raise ValueError("핑거 수는 1~16 사이의 정수입니다.")
    return grid(p["w"],.42,10),grid(p["l"],.15,8),nf


def key(kind,p):
    w,l,nf=spec(kind,p)
    # User cell identifiers cannot begin with an underscore.
    suffix=("" if p.get("bodyContact",True) else "_nb")+("" if p.get("gateContact",True) else "_ng")
    return f"_{kind}_w{w}_l{l}_f{nf}"+suffix


def layout(kind,p):
    w,l,nf=spec(kind,p)
    pm=kind=="pmos"
    body=p.get("bodyContact",True)
    contacted=p.get("gateContact",True)
    diff="pdiff" if pm else "ndiff"
    tap="nsubdiff" if pm else "psubdiff"
    pitch=l+125
    first,last=80,80+nf*pitch
    y=150+w//2
    rects=[]
    def flip(a):
        return w+300-a if pm else a

    def box(layer,x,b,u,t):
        b,t=flip(b),flip(t)
        rects.append([layer,x,min(b,t),u,max(b,t)])

    def pad(x,ys,cut):
        box("locali",x-23,ys[0]-23,x+23,ys[-1]+23)
        box("metal1",x-22,ys[0]-22,x+22,ys[-1]+22)
        for v in ys:
            box(cut,x-10,v-10,x+10,v+10)
            box("viali",x-10,v-10,x+10,v+10)

    if pm:
        box("nwell",-5,0,last+85,210+w)
    if body:
        # Distribute body taps along wide arrays, independent of the S rail.
        for i in range(nf+1 if nf>1 or pitch>=800 else 1):
            x=first+i*pitch
            box(tap,x-35,21,x+35,79)
            pad(x,[50],tap+"cont")
        if nf>1 or pitch>=800:
            box("metal1",first-20,30,last+20,70)
    box(diff,first-32,150,last+32,150+w)
    # The diffusion is continuous. Even columns are S, odd columns D.
    rows=max(1,w//60)
    contacts=[y+(2*j-rows+1)*30 for j in range(rows)]
    for j in range(nf+1):
        x=first+j*pitch
        pad(x,contacts,diff+"c")
        if j%2==0 and nf>=2:
            box("metal1",x-22,90,x+22,y+20)
        if j%2 and nf>=3:
            box("metal1",x-22,y-20,x+22,w+202)
    if nf>=2:
        box("metal1",first-22,90,first+2*(nf//2)*pitch+22,130)
    if nf>=3:
        box("metal1",first+pitch-22,w+166,first+(nf if nf%2 else nf-1)*pitch+22,w+202)

    gate=first+pitch//2
    labels=[["D","metal1",first+pitch,flip(y)]]
    for j in range(nf):
        x=gate+j*pitch
        left=first+63+j*pitch
        if not contacted:
            # Each finger ends on its own strip of poly. Keep its access point
            # clear of the drain strap so a parent can add a contact here.
            box("poly",left,125,left+l,w+248)
            labels.append(["G" if not j else f"G{j+1}","poly",x,flip(w+240)])
            continue
        box("poly",left,125,left+l,w+240)
        box("poly",x-27,w+214,x+27,w+266)
        pad(x,[w+240],"polycont")
    if contacted and nf>1:
        # An M1 drain route can cross this local-interconnect gate strap.
        box("locali",gate-23,w+217,gate+(nf-1)*pitch+23,w+263)
    if contacted:
        labels.append(["G","metal1",gate,flip(w+240)])
    labels.append(["S","metal1",first,flip(y)])
    if body:
        labels.append(["B","metal1",first,flip(50)])
    view=dict(rects=rects,labels=labels,placements=[],mos=dict(kind=kind,**p))
    if not body:
        view["tapGuide"]=dict(type=tap+"cont",
                              points=[[first+i*pitch,flip(50)] for i in range(nf+1)])
    return view


def device_cell(kind,p,template):
    """Create an independent subcircuit with nf parallel, single-finger devices."""
    view=layout(kind,p)
    # Keep port order and symbol locations compatible with the four-terminal master.
    if {pin[0] for pin in template["pins"]}!={"D","G","S","B"}:
        raise ValueError(kind+" 기본 셀의 D, G, S, B 핀을 확인하세요.")
    pm=kind=="pmos"
    pin_xy={"G":(-80,0),"B":(100,0),"D":(20,80 if pm else -80),"S":(20,-80 if pm else 80)}
    pins=[[a[0],a[1] if len(a)==4 else "io",*pin_xy[a[0]]] for a in template["pins"]]
    devices=[]
    wires=[]
    for i in range(p["nf"]):
        x=i*300
        devices.append(dict(kind=kind,x=x,y=0,w=p["w"],l=p["l"]))
        wires.extend([[x+20,-80,x+20,-30],[x+20,30,x+20,80],
                      [x-80,0,x-20,0],[x+20,0,x+100,0]])
        if p["nf"]>1:
            wires.extend([[x-80,0,x-80,-130],[x+100,0,x+100,130]])
        if i:
            for a,b in ((20,-80),(20,80),(-80,-130),(100,130)):
                wires.append([x+a-300,b,x+a,b])
    return dict(devices=devices,wires=wires,pins=pins,rects=view["rects"],labels=view["labels"],
                test=template["test"],symbol=template.get("symbol",{}))


def expand(top,children,physical):
    """Specialise only the tool inputs. The editor stores compact instance parameters."""
    field="placements" if physical else "instances"
    resolved={}
    def visit(cell):
        if not cell.get(field):
            return cell
        uses=[]
        for inst in cell[field]:
            name=inst["cell"]
            if "params" in inst:
                p=inst["params"]
                # Contact options affect the mask only. The schematic keeps
                # its original four terminals and parallel transistor count.
                if not physical:
                    p={k:p[k] for k in ("w","l","nf")}
                variant=key(name,p)
                if variant not in resolved:
                    resolved[variant]=device_cell(name,p,children[name])
                inst=dict(inst,cell=variant)
            elif name not in resolved:
                resolved[name]=visit(children[name])
            uses.append(inst)
        return {**cell,field:uses}
    return visit(top),resolved
