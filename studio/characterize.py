"""Measure one sensitized timing arc over a slew/load grid with ngspice.

All times are in ps. Input and output slew use the same 20-80% convention.
Each load gets a fresh transient. Only parsed models are shared within a row.
"""
import csv
import io
import json
import math
from pathlib import Path
import subprocess
import tempfile
import zipfile

from hierarchy import pin_role
from sequential import crossings

UI=Path(__file__).resolve().parent/"ui"
EDGES=("rise","fall")
EXPORTS={"timingtable.csv","timingtable.zip","timingtable.html"}


def settings(test,options,corners):
    if not isinstance(options,dict) or set(options)-{"corner","vdd","temp","slews","loads"}:
        raise ValueError("타이밍 표 설정을 확인하세요.")
    def axis(field,lo,hi):
        values=options.get(field)
        if not isinstance(values,list) or not 1<=len(values)<=7:
            raise ValueError(f"{field} 값은 1~7개를 입력하세요.")
        if any(type(x) not in (float,int) or not lo<=x<=hi for x in values):
            raise ValueError(f"{field} 허용 범위 {lo} ~ {hi}")
        if len(set(values))!=len(values):
            raise ValueError(f"{field} 값이 중복됩니다.")
        return sorted(values)
    corner=options.get("corner",test["corner"])
    if corner not in corners:
        raise ValueError("공정 코너 오류")
    vdd=options.get("vdd",test["vdd"])
    temp=options.get("temp",27)
    if (type(vdd) not in (float,int) or not 1.2<=vdd<=1.98 or
            type(temp) not in (float,int) or not -40<=temp<=125):
        raise ValueError("전압과 온도를 확인하세요.")
    return dict(corner=corner,vdd=vdd,temp=temp,slews=axis("slews",5,500),loads=axis("loads",.1,1000))


def stimulus(test,signals,slew,loads):
    bench=test.get("bench","dc")
    v=test["vdd"]
    ramp=slew/.6
    if bench=="dff":
        # Establish zero on the first clock. Change D midway between captures.
        d=test["rise"]
        shape=f"PULSE(0 {v} {2000-ramp/2:.12g}p {ramp:.12g}p {ramp:.12g}p {3000-ramp:.12g}p 6000p)"
        lines=[f"VIN in 0 PWL(0 0 4750p 0 {4750+d}p {v} 10750p {v} {10750+d}p 0)",
               f"VCLK clk 0 {shape}"]
        probes="v(clk) v(out) v(in)"
        stop=19000
    else:
        # A single rise and fall, centered at 2 and 8 ns. Leave 5 ns to settle.
        h=ramp/2
        lines=[f"VIN in 0 PWL(0 0 {2000-h:.12g}p 0 {2000+h:.12g}p {v} "
               f"{8000-h:.12g}p {v} {8000+h:.12g}p 0)"]
        if "clock" in signals:
            lines.append(f"VCLK clk 0 {v}")
        if "clock_b" in signals:
            lines.append("VENB clkb 0 0")
        probes="v(in) v(out)"
        stop=13000
    lines.extend([f"CL out 0 {loads[0]}f",".control","set numdgt=12","set wr_singlescale"])
    for j,load in enumerate(loads):
        lines.extend([f"alter cl = {load}f","print @cl[capacitance]",
                      f"tran 2p {stop}p 0 {min(slew/5,2):g}p",
                      f"wrdata c{j}.dat {probes}","destroy all"])
    return "\n".join([*lines,"quit",".endc",".end",""])


def read_rows(path,dff):
    if not path.is_file():
        raise ValueError("ngspice 파형 누락")
    rows=[]
    for line in path.read_text().splitlines():
        row=list(map(float,line.split()))
        if len(row)!=3+int(dff) or not all(map(math.isfinite,row)):
            raise ValueError("파형 값 오류")
        row[0]*=1e12
        # A final, tiny adaptive step can print at the same time as the
        # preceding point. Keep one sample only when the voltages agree.
        if rows and row[0]==rows[-1][0] and all(abs(a-b)<=1e-9 for a,b in zip(row[1:],rows[-1][1:])):
            continue
        if rows and row[0]<=rows[-1][0]:
            raise ValueError("파형 시간축 오류")
        rows.append(row)
    if not rows or rows[0][0]>.01 or rows[-1][0]<(19000 if dff else 13000)-.01:
        raise ValueError("과도 해석이 중간에 멈췄습니다.")
    return rows


def transition(rows,col,vdd):
    # A second crossing at any threshold makes this edge ambiguous.
    times=[]
    direction=None
    for f in (.2,.5,.8):
        hits=list(crossings(rows,col,vdd*f))
        if len(hits)!=1:
            raise ValueError("전이 누락" if not hits else "다중 전이")
        t,up=hits[0]
        if direction is not None and direction!=up:
            raise ValueError("전이 방향 불일치")
        direction=up
        times.append(t)
    if not direction:
        times.reverse()
    if not times[0]<times[1]<times[2]:
        raise ValueError("전이 순서 오류")
    return direction,times


def analyze(rows,slew,vdd,dff):
    edges={}
    for i,center in enumerate((8000,14000) if dff else (2000,8000)):
        # Keep the portion before the input midpoint: a slow ramp can have
        # negative propagation delay at 50%, especially into a small load.
        window=[r for r in rows if center-800<=r[0]<=center+5000]
        rising,tin=transition([r for r in window if r[0]<center+700],1,vdd)
        if rising!=(dff or i==0) or abs(tin[2]-tin[0]-slew)>.01 or abs(tin[1]-center)>.01:
            raise ValueError("입력 전이 시간 오류")
        if dff and not all((r[3]>=.8*vdd if i==0 else r[3]<=.2*vdd)
                           for r in window if abs(r[0]-center)<500):
            raise ValueError("D 입력 준비 오류")
        up,tout=transition(window,2,vdd)
        key=EDGES[0 if up else 1]
        if key in edges or dff and (up!=(i==0) or tout[1]<tin[1]):
            raise ValueError("출력 방향 또는 캡처 오류")
        if not all((r[2]>=.8*vdd if up else r[2]<=.2*vdd)
                   for r in window if r[0]>=center+4700):
            raise ValueError("출력 안정화 실패")
        # Thin the plot only. All crossing measurements use the original rows.
        trace=[]
        for t,x,y,*_ in window:
            dt=t-tin[1]
            if (trace and dt-trace[-1][0]<80 and abs(x-trace[-1][1])<.012*vdd
                    and abs(y-trace[-1][2])<.012*vdd):
                continue
            trace.append([round(dt,4),round(x,5),round(y,5)])
        offsets=lambda ts:[round(t-tin[1],5) for t in ts]
        edges[key]=dict(trigger="rise" if rising else "fall",reference=round(tin[1],5),
                        delay=round(tout[1]-tin[1],5),transition=round(tout[2]-tout[0],5),
                        input=offsets(tin),output=offsets(tout),trace=trace)
    return edges


def table_rows(result):
    cfg=result["config"]
    for side in ("pre","post"):
        if side not in result:
            continue
        for i,slew in enumerate(cfg["slews"]):
            for j,load in enumerate(cfg["loads"]):
                point=result[side][f"r{i}c{j}"]
                values=[]
                for key in EDGES:
                    item=point.get(key,{})
                    values.extend([item.get("trigger"),item.get("delay"),item.get("transition")])
                yield [side,slew,load,*values,"ERROR" if "error" in point else "OK",
                       cfg["corner"],cfg["vdd"],cfg["temp"],result["source"],result["output"],
                       result["bench"],result.get("dataRamp"),result["bias"],point.get("file")]


def write_matrices(archive,result):
    """One rectangular CSV per metric. Keep failed measurements blank."""
    axes=result["config"]
    for side in (("pre","post","delta") if "post" in result else ("pre",)):
        for edge in EDGES:
            for field,metric in (("delay",f"cell_{edge}"),("transition",f"{edge}_transition")):
                content=io.StringIO(newline="")
                writer=csv.writer(content)
                writer.writerow(["slew_ps / load_ff",*axes["loads"]])
                for i,slew in enumerate(axes["slews"]):
                    row=[slew]
                    for j in range(len(axes["loads"])):
                        key=f"r{i}c{j}"
                        if side=="delta":
                            a,b=(result[s][key].get(edge,{}).get(field) for s in ("pre","post"))
                            value=None if a is None or b is None else round(b-a,5)
                        else:
                            value=result[side][key].get(edge,{}).get(field)
                        row.append(value)
                    writer.writerow(row)
                archive.writestr(f"tables/{side}/{metric}_ps.csv",content.getvalue())


def report_html(result,name):
    # The same renderer also works offline, without file access or a server.
    style=(UI/"characterize.css").read_text(encoding="utf-8")
    script=(UI/"characterize.js").read_text(encoding="utf-8")
    payload=json.dumps([result,name],ensure_ascii=False,separators=(",",":"),allow_nan=False).replace("<","\\u003c")
    return f"""<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline'">
<title>Hongik IC Lab · Slew × Load</title><style>{style}</style>
<body class="arc-offline"><div id="arcTable"></div>
<script type="module">{script}
mountTable(document.getElementById("arcTable"),...{payload});
</script></body></html>"""


def run(work,name,cell,cfg,decks,prepare,invoke,progress):
    t={**cell["test"],"vdd":cfg["vdd"],"corner":cfg["corner"],"temperature":cfg["temp"]}
    variant={**cell,"test":t}
    bench=t.get("bench","dc")
    dff=bench=="dff"
    levels={"high":1,"low":0}
    bias=", ".join(f"{p[0]}={levels[role]}" for p in cell["pins"] if (role:=pin_role(p,t)) in levels)
    result=dict(config=cfg,bench=bench,bias=bias)
    if dff:
        result["dataRamp"]=t["rise"]
    with zipfile.ZipFile(work/"timingtable.zip","w",zipfile.ZIP_DEFLATED,compresslevel=4) as archive:
        for file in ("schematic.spice","post.spice"):
            if (work/file).is_file():
                archive.write(work/file,file)
        n=len(cfg["slews"])
        for index,(side,net) in enumerate(decks.items()):
            header,signals=prepare(variant,net)
            if not index:
                result.update(source=signals["clock" if dff else "pulse"],output=signals["probe"])
            result[side]={}
            for i,slew in enumerate(cfg["slews"]):
                if progress:
                    progress(str(i),side,index*n+i,n*len(decks))
                with tempfile.TemporaryDirectory(dir=work) as tmp:
                    folder=Path(tmp)
                    prefix=f"{side}/r{i}/"
                    (folder/"test.cir").write_text(header+stimulus(t,signals,slew,cfg["loads"]))
                    try:
                        log=invoke(folder,["ngspice","-b","test.cir"],"ngspice.log")
                        caps=[float(line.split("=")[1]) for line in log.splitlines()
                              if line.strip().startswith("@cl[capacitance] =")]
                        if len(caps)!=len(cfg["loads"]):
                            raise ValueError("부하 적용 결과를 확인할 수 없습니다.")
                        error=None
                    except (ValueError,subprocess.SubprocessError) as e:
                        error=str(e)
                    for j,load in enumerate(cfg["loads"]):
                        path=folder/f"c{j}.dat"
                        try:
                            if error:
                                raise ValueError(error)
                            if not math.isclose(caps[j],load*1e-15,rel_tol=1e-8):
                                raise ValueError("지정한 부하와 실제 부하가 다릅니다.")
                            point=analyze(read_rows(path,dff),slew,t["vdd"],dff)
                        except ValueError as e:
                            point={"error":str(e)}
                        if path.is_file():
                            point["file"]=prefix+path.name
                        result[side][f"r{i}c{j}"]=point
                    for path in sorted(folder.iterdir()):
                        if path.is_file() and path.suffix in (".cir",".log",".dat"):
                            archive.write(path,prefix+path.name)
        with (work/"timingtable.csv").open("w",encoding="utf-8",newline="") as f:
            writer=csv.writer(f)
            writer.writerow(["source","input_slew_ps","load_ff","trigger_for_rise","cell_rise_ps",
                             "rise_transition_ps","trigger_for_fall","cell_fall_ps","fall_transition_ps",
                             "status","corner","vdd_v","temperature_c","input_pin","output_pin","bench",
                             "data_ramp_ps","fixed_inputs","file"])
            writer.writerows(table_rows(result))
        write_matrices(archive,result)
        (work/"timingtable.html").write_text(report_html(result,name),encoding="utf-8")
        for file in ("timingtable.csv","timingtable.html"):
            archive.write(work/file,file)
    return result
