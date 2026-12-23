"""Generate tool inputs from a restricted cell document. Never run user scripts."""
import json
import math
import zipfile
import hierarchy
from lvs_debug import read_debug
import pcell
from hierarchy import pin_role
import sequential
import sweep
import timing
import timing_grid
import characterize as arc
import os
import re
import subprocess
from pathlib import Path

BASE = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("PDK_ROOT", Path.home() / "ieee-pdk/ff08")).resolve()
PDK = ROOT / "sky130A"
TECH = PDK / "libs.tech"
MAGIC = os.environ.get('MAGIC_BIN',str(Path.home() / 'ieee-tools/bin/magic'))
ENV = dict(os.environ, PDK_ROOT=str(ROOT), PDK="sky130A", PDKPATH=str(PDK),
           MAGIC_RCFILE=str(TECH / "magic/sky130A.magicrc"), LC_ALL="C.UTF-8")
# Same Magic paint dimensions (0.01 µm units) for the canvas and export.
VIA=json.loads((BASE/"ui"/"via.json").read_text())
PATH_LAYERS=tuple(VIA["layers"])
LAYERS=["nwell","psubdiff","nsubdiff","ndiff","pdiff",*PATH_LAYERS,
        "psubdiffcont","nsubdiffcont","polycont","ndiffc","pdiffc",*VIA["cuts"][1:]]
PIN_NAME = re.compile(r"[A-Za-z][A-Za-z0-9_]{0,63}")
PIN_ROLES = {"pulse","clock","clock_b","high","low","probe","out","io","power","ground"}

CORNERS = ("tt","ss","ff","sf","fs")

def require(ok, msg):
    if not ok:
        raise ValueError(msg)

def number(v, lo, hi):
    require(type(v) in (int,float) and lo <= v <= hi, f"허용 범위 {lo} ~ {hi}")

def coords(values, grid=1):
    require(all(type(v) is int and abs(v) <= 20000 and v % grid == 0 for v in values),
            "좌표 또는 그리드 오류")

def path_rects(path):
    """Manhattan path with square caps. Odd widths extend one extra grid unit to +X/+Y."""
    points=path["points"]
    lo=path["width"]//2
    hi=path["width"]-lo
    for (x,y),(u,v) in zip(points,points[1:]):
        require((x==u) != (y==v),"Path는 길이가 있는 수평·수직 선분으로 그리세요.")
        yield [path["layer"],min(x,u)-lo,min(y,v)-lo,max(x,u)+hi,max(y,v)+hi]


def via_rects(via):
    """A body tap includes diffusion, LI and M1, with two cuts per site."""
    geometry=VIA["geometry"][via["type"]]
    tap=geometry.get("tap")
    if tap:
        layers=("locali","metal1",tap)
    else:
        i=VIA["cuts"].index(via["type"])
        layers=VIA["layers"][i:i+2]
    pitch=geometry["pitch"]
    x,y=via["x"],via["y"]
    dx,dy=(via["cols"]-1)*pitch//2,(via["rows"]-1)*pitch//2
    for layer,size in zip(layers,geometry["pads"]):
        half=size//2
        yield [layer,x-dx-half,y-dy-half,x+dx+half,y+dy+half]
    h=geometry["paint"]//2
    for cy in range(y-dy,y+dy+1,pitch):
        for cx in range(x-dx,x+dx+1,pitch):
            yield [via["type"],cx-h,cy-h,cx+h,cy+h]
            if tap:
                yield ["viali",cx-h,cy-h,cx+h,cy+h]


def layout_rects(c):
    yield from c["rects"]
    for path in c.get("paths",[]):
        yield from path_rects(path)
    for via in c.get("vias",[]):
        yield from via_rects(via)


def validate(c):
    require(set(c)-{"instances","symbol","placements","paths","vias"}=={"devices","wires","pins","rects","labels","test"}, "잘못된 셀 형식")
    for k,limit in (("devices",80),("wires",600),("rects",1200)):
        require(isinstance(c[k],list) and len(c[k]) <= limit, f"{k} 개수 초과")
    for d in c["devices"]:
        require(d["kind"] in ("pmos","nmos"), "소자 오류")
        coords([d["x"],d["y"]],10)
        number(d["w"],.42,10)
        number(d["l"],.15,8)
        require(type(d.get("nf",1)) is int and 1<=d.get("nf",1)<=16,"MOS 핑거 수 오류")
        pcell.check_contacts(d)
        if "layoutName" in d:
            require(hierarchy.INSTANCE_NAME.fullmatch(d["layoutName"]),"연결된 MOS 이름 오류")
    for x,y,u,v in c["wires"]:
        coords([x,y,u,v],10)
        require((x==u) != (y==v),"배선은 가로 또는 세로만 지원합니다.")
    for k in ("pins","labels"):
        require(isinstance(c[k],list),"핀 목록 오류")
        names = set()
        for row in c[k]:
            require(isinstance(row,list) and len(row) in ((3,4) if k=="pins" else (4,)),
                    "핀 형식 오류")
            require(isinstance(row[0],str) and PIN_NAME.fullmatch(row[0]),
                    "핀 이름은 영문자로 시작하는 영문·숫자·밑줄 1~64자입니다.")
            require(row[0].upper() not in names, f"중복 핀 {row[0]}")
            names.add(row[0].upper())
            if k=="labels":
                require(row[1] in LAYERS, "레이어 오류")
            else:
                require(pin_role(row,c["test"]) in PIN_ROLES,"핀 역할 오류")
            coords(row[-2:],10 if k=="pins" else 1)
    paths=c.get("paths",[])
    require(isinstance(paths,list) and len(paths)<=600,"Path 목록 오류 · 최대 600개")
    segments=0
    for p in paths:
        require(isinstance(p,dict) and set(p)=={"layer","width","points"} and
                p["layer"] in PATH_LAYERS,"Path 레이어 또는 형식 오류")
        require(type(p["width"]) is int and 1<=p["width"]<=10000,"배선 폭은 0.01~100 µm입니다.")
        pts=p["points"]
        require(isinstance(pts,list) and 2<=len(pts)<=601,"Path 점 개수 오류")
        segments+=len(pts)-1
        require(segments<=2400,"Path 선분은 최대 2400개입니다.")
        for point in pts:
            require(isinstance(point,list) and len(point)==2,"Path 좌표 오류")
            coords(point)
    vias=c.get("vias",[])
    require(isinstance(vias,list) and len(vias)<=VIA["maxVias"],"Via 목록 오류")
    cuts=0
    for via in vias:
        require(isinstance(via,dict) and set(via)=={"type","x","y","rows","cols"}
                and isinstance(via["type"],str) and via["type"] in VIA["geometry"],"Via 종류 또는 형식 오류")
        coords([via["x"],via["y"]])
        require(all(type(via[k]) is int and 1<=via[k]<=VIA["maxSide"] for k in ("rows","cols")),
                "Via 행·열 수 오류")
        cuts+=via["rows"]*via["cols"]*(2 if "tap" in VIA["geometry"][via["type"]] else 1)
        require(cuts<=VIA["maxCuts"],"Via 컷 개수 초과")
    for layer,x,y,u,v in layout_rects(c):
        coords([x,y,u,v])
        require(layer in LAYERS and x<u and y<v,"도형 오류")
    hierarchy.validate(c)
    for inst in c.get("instances",[]):
        coords([inst["x"],inst["y"]],10)
    for inst in c.get("placements",[]):
        coords([inst["x"],inst["y"]])
    t=c["test"]
    require(t.get("bench","dc") in sequential.MODES | {"dc"},"테스트벤치 종류 오류")
    require(t["corner"] in CORNERS,"코너 오류")
    require(t.get("b",1) in (0,1), "B는 0 또는 1이어야 합니다.")
    number(t["vdd"],1.2,1.98)
    number(t["load"],.1,1000)
    number(t["rise"],5,500)

def schematic(c,name="design"):
    kind=hierarchy.symbol(name,c)["kind"]
    lines=["v {xschem version=3.4.4 file_version=1.2}","G {}","K {}","V {}","S {}","E {}"]
    for x,y,u,v in c["wires"]:
        lines.append(f"N {x} {y} {u} {v} {{}}")
    for i,d in enumerate(c["devices"],1):
        model=d["kind"][0]+"fet_01v8"
        w=d["w"]
        lines.append(f"C {{sky130_fd_pr/{model}.sym}} {d['x']} {d['y']} 0 0 "
                     f"{{name=M{i} L={d['l']} W={w} nf=1 ad={w*.29:.7g} as={w*.29:.7g} "
                     f"pd={2*(w+.29):.7g} ps={2*(w+.29):.7g} nrd={.29/w:.7g} nrs={.29/w:.7g} "
                     f"mult={d.get('nf',1)} model={model} spiceprefix=X}}")
    for item in c.get("instances",[]):
        lines.append(f"C {{hc_{item['cell']}.sym}} {item['x']} {item['y']} 0 {int(item.get('flip',False))} "
                     f"{{name={item['name']}}}")
    for i,row in enumerate(c["pins"],1):
        pin,x,y=row[0],*row[-2:]
        role=pin_role(row,c["test"])
        device={"in":"ipin","out":"opin","inout":"iopin"}[hierarchy.direction(kind,role)]
        lines.append(f"C {{devices/{device}.sym}} {x} {y} 0 {int(role in ('power','ground'))} {{name=p{i} lab={pin}}}")
    return "\n".join(lines)+"\n"

def paint_cell(c,base):
    # Magic's SKY130A lambda is 0.01 um. Paint conductor planes before cuts.
    lines=[f"load {base}","snap lambda"]
    for inst in c.get("placements",[]):
        op=hierarchy.ORIENT[inst.get("orient","R0")]
        transform=f" {op} 0 0" if op else ""
        lines.append(f"getcell hc_{inst['cell']} child 0 0 parent {inst['x']} {inst['y']}{transform}")
        lines.append(f"identify {inst['name']}")
    for layer,x,y,u,v in sorted(layout_rects(c),key=lambda z: LAYERS.index(z[0])):
        lines.extend([f"box values {x} {y} {u} {v}",f"paint {layer}"])
    for i,(pin,layer,x,y) in enumerate(c["labels"],1):
        lines.extend([f"box values {x} {y} {x} {y}", f"label {pin} center {layer}",f"port make {i}"])
    lines.extend(["select top cell","expand",f"save {base}"])
    return lines


def layout(c,children=None,post=False):
    children=children or {}
    lines=["drc off"]
    done=set()
    def emit(doc,base):
        if base in done:
            return
        for item in doc.get("placements",[]):
            emit(children[item["cell"]],"hc_"+item["cell"])
        lines.extend(paint_cell(doc,base))
        done.add(base)
    emit(c,"design")
    lines.append("""select top cell
expand
drc style drc(full)
drc on
drc check
drc catchup
drc count total
foreach {reason boxes} [drc listall why] {
    foreach b $boxes {puts "VIOLATION|$b|$reason"}
}""")
    if post:
        lines.extend(["extract do capacitance","extract do coupling"])
    lines.append("""extract all
ext2spice lvs
ext2spice hierarchy on
ext2spice -o extracted.spice
gds write design.gds""")
    if post:
        # Keep the hierarchical LVS deck intact. Flatten the simulation deck
        # so coupling spans cell boundaries. -d distributes diffusion AD/AS.
        lines.extend(["ext2spice hierarchy off","ext2spice subcircuit top on",
                      "ext2spice cthresh 0","ext2spice -d -o post.spice"])
    lines.append("""
puts "LAYOUT_DONE"
quit -noprompt""")
    return "\n".join(lines)+"\n"

def invoke(work,cmd,log,stdin=None):
    try:
        p=subprocess.run(cmd,input=stdin or "",cwd=work,env=dict(ENV, PWD=str(work)),text=True,errors="replace",
                         stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=75)
    except subprocess.TimeoutExpired:
        raise ValueError(f"{cmd[0]} 시간 초과") from None
    (work/log).write_text(p.stdout)
    require(p.returncode==0,f"{cmd[0]} 종료 코드 {p.returncode}\n{p.stdout[-800:]}")
    return p.stdout

def netlist(work,c,name="design",children=None):
    children=children or {}
    sources=[]
    for key,doc in [(name,c),*children.items()]:
        base="design" if doc is c else "hc_"+key
        for suffix,text in ((".sch",schematic(doc,key)),(".sym",hierarchy.xschem_symbol(key,doc))):
            source=work/(base+suffix)
            source.write_text(text)
            sources.append(source)
    with zipfile.ZipFile(work/"xschem.zip","w",zipfile.ZIP_DEFLATED) as bundle:
        for source in sources:
            bundle.write(source,source.name)
    out=invoke(work,["xschem","--rcfile",str(TECH/"xschem/xschemrc"),"-x","-q","-n","-s",
                     "-o",str(work),"design.sch"],"xschem.log")
    net=(work/"design.spice").read_text()
    require("IS MISSING" not in net and "not found" not in out.lower()
            and "UNCONNECTED" not in net.upper() and not re.search(r"^Error:",out,re.M|re.I),
            "미연결 단자 또는 누락된 심벌이 있습니다. Xschem 로그를 확인하세요.")
    docs=[c,*children.values()]
    mos=sum(len(doc["devices"]) for doc in docs)
    require(mos and len(re.findall(r"^XM\d+\s",net,re.M))==mos,"소자 넷리스트 생성 실패")
    for child in children:
        require(re.search(rf"^\.subckt hc_{child}\s",net,re.M|re.I),f"{child} 하위 회로가 없습니다.")
    top=net.replace("**.subckt",".subckt").replace("**.ends",".ends")
    require(".subckt design " in top,"셀 핀을 확인하세요.")
    (work/"schematic.spice").write_text(top)
    return top

def extract(work,c,children=None,post=False):
    require(hierarchy.has_layout(c),"레이아웃에 도형이 없습니다.")
    children=children or {}
    script=layout(c,children,post)
    (work/"layout.tcl").write_text(script)
    out=invoke(work,[MAGIC,"-dnull","-noconsole","-rcfile",str(TECH/"magic/sky130A.magicrc")],
               "magic.log",script)
    count=re.search(r"Total DRC errors found: (\d+)",out)
    require("LAYOUT_DONE" in out and 'Using technology "sky130A"' in out and count and
            (work/"design.mag").exists(),"Magic 실행 실패. magic.log를 확인하세요.")
    if children:
        with zipfile.ZipFile(work/"magic.zip","w",zipfile.ZIP_DEFLATED) as bundle:
            for key,doc in [("design",c),*(("hc_"+n,d) for n,d in children.items())]:
                f=work/(key+".mag")
                require(f.is_file(),key+" 레이아웃 저장 실패")
                uses=re.findall(r"^use (\S+)\s+(\S+)",f.read_text(),re.M)
                expected=[("hc_"+i["cell"],i["name"]) for i in doc.get("placements",[])]
                require(sorted(uses)==sorted(expected),key+" 하위 레이아웃 배치 실패")
                bundle.write(f,f.name)
    issues=[]
    for box,reason in re.findall(r"^VIOLATION\|([^|\n]*)\|(.*)$",out,re.M):
        issues.append({"box":[float(n)/2 for n in box.split()],"reason":reason})
    return {"count":int(count[1]),"issues":issues[:200]}

def compare(work):
    cmd=["netgen-lvs","-batch","lvs","schematic.spice design","extracted.spice design",
         str(TECH/"netgen/sky130A_setup.tcl"),"compare.out"]
    attachment=work/"compare.json"
    attachment.unlink(missing_ok=True)
    try:
        out=invoke(work,cmd+["-json"],"netgen.log")
    except ValueError as exc:
        if "-json" not in str(exc):
            raise
        out=""
    if not out or not (work/"compare.out").exists():
        attachment.unlink(missing_ok=True)
        out=invoke(work,cmd,"netgen.log")
    report=(work/"compare.out").read_text()
    flags=re.search(r"property errors?|mismatch|do not match|not equivalent|failed|invalid command|pin.*differ|not matching|error:",report+"\n"+out,re.I)
    # An earlier equivalent child must not mask a disconnected top-level
    # port. Netgen may still report a unique match after altering pin lists.
    pins=report.rsplit("Subcircuit pins:",1)[-1]
    passed=("Result: Circuits match uniquely." in out and
            "Cell pin lists are equivalent." in pins and "(no matching pin)" not in pins and not flags)
    detail=next((x.strip() for x in report.splitlines() if "delta=" in x),None)
    if not passed and "(no matching pin)" in pins:
        detail="연결되지 않은 포트가 있습니다. 핀 이름과 배선을 확인하세요."
    return {"match":passed,"debug":read_debug(attachment),
            "detail":detail or ("핀 · 연결 · 소자 속성 일치" if passed else "compare.out에서 소자와 핀을 확인하세요.")}

def capacitance(net,output):
    """Sum explicit Magic capacitors touching one port, before adding the test load."""
    scale={"a":.001,"f":1,"p":1e3,"n":1e6,"u":1e9,"m":1e12,"":1e15}
    terms={}
    count=0
    for a,b,raw in re.findall(r"(?im)^C\d+\s+(\S+)\s+(\S+)\s+(\S+)",net):
        unit=raw[-1].lower() if raw[-1].isalpha() else ""
        require(unit in scale,"기생 커패시턴스 단위를 확인하세요.")
        value=float(raw[:-1] if unit else raw)*scale[unit]
        require(math.isfinite(value),"기생 커패시턴스 값을 확인하세요.")
        if value==0 or a.upper()==b.upper():
            continue
        count+=1
        if output.upper() in (a.upper(),b.upper()):
            other=b if output.upper()==a.upper() else a
            terms[other]=terms.get(other,0)+value
    require(count,"기생 커패시턴스가 추출되지 않았습니다. magic.log를 확인하세요.")
    return {"count":count,"outputFf":round(sum(terms.values()),6),
            "terms":[[n,round(v,6)] for n,v in sorted(terms.items(),key=lambda pair:-pair[1])]}

def simulation_header(c,net):
    t=c["test"]
    v=t["vdd"]
    temp=t.get("temperature",27)
    number(temp,-40,125)
    match=re.search(r"^\.subckt design[ \t]+(.+)$",re.sub(r"\n\+", " ",net),re.M|re.I)
    require(match,"design 넷리스트의 포트를 확인하세요.")
    pins=match[1].split()
    roles={p[0].upper():pin_role(p,t) for p in c["pins"]}
    require(len(pins)==len(roles) and {p.upper() for p in pins}==set(roles),
            "회로도와 넷리스트의 핀 목록이 다릅니다. 단락 또는 핀 연결을 확인하세요.")
    bench_type=t.get("bench","dc")
    timed=bench_type in sequential.MODES
    complement=bench_type=="tg" or (bench_type=="d_latch" and "clock_b" in roles.values())
    for role,count in (("clock",int(timed)),("clock_b",int(complement))):
        require(list(roles.values()).count(role)==count,
                "클럭 역할과 테스트벤치를 확인하세요. TG는 EN·ENB, 래치와 DFF는 CLK 하나가 필요합니다.")
    for role in ("pulse","probe"):
        require(list(roles.values()).count(role)==1,
                "테스트벤치에서 펄스 입력과 측정 출력을 각각 하나씩 지정하세요.")
    # Read each deck's own port order. Magic and Xschem can order pins differently.
    nodes, sources, signals = [], [], {}
    for i,pin in enumerate(pins):
        role=roles[pin.upper()]
        aliases={"pulse":"in","probe":"out","clock":"clk","clock_b":"clkb"}
        if role in aliases:
            signals[role]=pin
            nodes.append(aliases[role])
        else:
            nodes.append(f"port{i}")
            if role in ("high","low","power","ground"):
                level=v if role in ("high","power") else 0
                sources.append(f"Vbias{i} port{i} 0 {level}")
    bias="\n".join(sources)
    subckt=re.sub(r'(?im)^\.end\s*$', '',net)
    bench=f"""SKY130A CMOS transient and DC
.lib {TECH}/ngspice/sky130.lib.spice {t['corner']}
.temp {temp}
{subckt}
XU {' '.join(nodes)} design
{bias}
"""
    return bench,signals

def simulate(work,c,net,post=False):
    t=c["test"]
    v=t["vdd"]
    prefix="post." if post else ""
    bench,signals=simulation_header(c,net)
    timed=t.get("bench") in sequential.MODES
    complement="clock_b" in signals
    if timed:
        bench+=sequential.stimulus(t,complement,prefix)
    else:
        pulse=f"PULSE(0 {v} 1n {t['rise']}p {t['rise']}p 2n 4n)"
        bench+=f"""VIN IN 0 {pulse}
CL OUT 0 {t['load']}f
.control
set numdgt=10
set wr_singlescale
dc VIN 0 {v} {v/180:.12g}
wrdata {prefix}dc.dat v(in) v(out)
tran 2p 9n
write {prefix}tran.raw v(in) v(out)
wrdata {prefix}tran.dat v(in) v(out)
meas tran tphl TRIG v(in) VAL={v/2} RISE=1 TARG v(out) VAL={v/2} FALL=1
meas tran tplh TRIG v(in) VAL={v/2} FALL=1 TARG v(out) VAL={v/2} RISE=1
quit
.endc
.end
"""
    deck,log=prefix+"test.cir",prefix+"ngspice.log"
    (work/deck).write_text(bench)
    out=invoke(work,["ngspice","-b",deck],log)
    def delay(k):
        m=re.search(r"^"+k+r"\s*=\s*([-+0-9.eE]+)",out,re.M)
        return round(float(m[1])*1e12,2) if m else None
    def series(k,factor):
        data=work/(prefix+k+".dat")
        require(data.exists(),f"ngspice {k} 해석 실패. {log}를 확인하세요.")
        points=[]
        for row in data.read_text().splitlines():
            x,*volts=map(float,row.split())
            require(len(volts)==2+int(timed)+int(complement) and all(math.isfinite(v) for v in [x,*volts]),
                    f"ngspice 출력 오류. {log}를 확인하세요.")
            points.append([round(x*factor,7),*(round(value,6) for value in volts)])
        stop=sequential.STOP if timed else 9
        require(len(points)>1 and (k!="tran" or points[-1][0]>=stop-.001), "해석이 중간에 멈췄습니다.")
        return points
    tran=series("tran",1e9)
    if timed:
        return {"signals":signals, "tran":tran, "check":sequential.analyze(tran,t)}
    return {"signals":signals,"tran":tran,"dc":series("dc",1),"tphl":delay("tphl"),"tplh":delay("tplh")}

def post_deck(work,output):
    path=work/"post.spice"
    require(path.is_file(),"레이아웃 추출 실패. magic.log를 확인하세요.")
    net=path.read_text()
    return net,capacitance(net,output)

def simulate_post(work,c,pre):
    net,caps=post_deck(work,pre["signals"]["probe"])
    return {**simulate(work,c,net,post=True),"parasitics":caps}

def catalog(folder):
    cells={}
    for path in sorted(folder.glob("*.json")):
        if re.fullmatch(hierarchy.CELL_NAME,path.stem):
            try:
                cell=json.loads(path.read_text())
                validate(cell)
                cells[path.stem]=cell
            except (OSError,ValueError,KeyError,TypeError,IndexError,AttributeError):
                # A broken, unrelated file should not block opening a good cell.
                continue
    return cells

def run(work,c,mode,name="design",library=None,*,corners=None,voltages=None,temperatures=None,progress=None,options=None):
    validate(c)
    table=mode in ("table","table_post")
    if table:
        cfg=arc.settings(c["test"],options,CORNERS)
    grid=mode in ("timing_grid","timing_grid_post")
    measuring=grid or mode in ("timing","timing_post")
    if measuring:
        if grid:
            require(isinstance(options,dict) and set(options)<= {"step","limit"} and corners is not None and
                    voltages is not None and temperatures is not None,"PVT 측정 조건을 확인하세요.")
        cfg=timing.settings(c["test"],{} if options is None else options,CORNERS)
    sweeping=grid or mode in ("sweep","sweep_post")
    if sweeping:
        if corners is None:
            corners=list(CORNERS)
        require(isinstance(corners,list) and 1<=len(corners)<=len(CORNERS) and
                all(k in CORNERS for k in corners) and len(corners)==len(set(corners)),
                "중복 없이 비교할 공정 코너를 선택하세요.")
        corners=[key for key in CORNERS if key in corners]
        axes=sweep.axes(corners,c["test"]["vdd"],voltages,temperatures)
    if library is None and (c.get("instances") or c.get("placements")):
        library=catalog(BASE/"cells")
    children=hierarchy.resolve(name,c,library or {})
    masks=hierarchy.resolve(name,c,library or {},physical=True)
    for child in {**children,**masks}.values():
        validate(child)
    sch,children=pcell.expand(c,children,False)
    mask,masks=pcell.expand(c,masks,True)
    require(table or measuring or sweeping or mode in ("sim","drc","lvs","post","all"),"실행 모드 오류")
    paired=mode in ("post","all") or mode.endswith("_post")
    results={}
    def attempt(stage,fn):
        try:
            return fn()
        except (ValueError,OSError,subprocess.SubprocessError) as e:
            results[stage]={"error":str(e)}
    if mode!="drc":
        net=attempt("net",lambda:netlist(work,sch,name,children))
    if paired or mode in ("drc","lvs"):
        drc=attempt("drc",lambda:extract(work,mask,masks,post=paired))
        if drc is not None:
            results["drc"]=drc
    if mode=="lvs" or paired:
        def lvs():
            require(net and drc,"넷리스트 또는 레이아웃 추출 실패")
            require((work/"extracted.spice").exists(),"레이아웃에서 회로를 추출할 수 없습니다.")
            physical=(work/"extracted.spice").read_text()
            sch={p[0].upper() for p in c["pins"]}
            mag={p[0].upper() for p in c["labels"]}
            require(sch==mag,"핀 불일치 · 레이아웃에 없음 " + (", ".join(sorted(sch-mag)) or "—")
                    + " · 회로도에 없음 " + (", ".join(sorted(mag-sch)) or "—"))
            require(".subckt design " in physical, "추출된 레이아웃의 포트를 확인하세요.")
            return compare(work)
        value=attempt("lvs",lvs)
        if value:
            results["lvs"]=value
    if sweeping or measuring or table:
        stage="table" if table else "timingGrid" if grid else "timing" if measuring else "sweep"
        if not net or (paired and not results["lvs"].get("match")):
            (work/"post.spice").unlink(missing_ok=True)
            results[stage]={"skipped":"넷리스트와 LVS 결과를 확인하세요."}
        else:
            def characterize():
                physical=None
                if paired:
                    output=next((p[0] for p in c["pins"] if pin_role(p,c["test"])=="probe"),"")
                    physical,_=post_deck(work,output)
                if measuring or table:
                    decks={"pre":net}
                    if paired:
                        decks["post"]=physical
                    if table:
                        return arc.run(work,name,c,cfg,decks,simulation_header,invoke,progress)
                    if grid:
                        return timing_grid.run(work,c,axes,cfg,decks,simulation_header,invoke,progress)
                    return timing.run(work,c,cfg,decks,simulation_header,invoke,progress)
                return sweep.run(work,c,axes,net,physical,simulate,progress)
            value=attempt(stage,characterize)
            if value:
                results[stage]=value
        return results
    if mode=="sim" or paired:
        if net:
            s=attempt("sim",lambda:simulate(work,c,net))
            if s:
                results["sim"]=s
        else:
            results["sim"]=results["net"]
    if paired:
        if not results["lvs"].get("match") or "error" in results["sim"]:
            (work/"post.spice").unlink(missing_ok=True)
            results["post"]={"skipped":"LVS 일치와 회로도 시뮬레이션 완료 후 비교할 수 있습니다."}
        else:
            post=attempt("post",lambda:simulate_post(work,c,results["sim"]))
            if post:
                results["post"]=post
    return results
