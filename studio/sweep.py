"""Run a bounded process, supply and temperature grid on one prepared design."""
import csv
from itertools import product
import subprocess
import zipfile


def axes(corners,nominal,voltages,temperatures):
    def values(items,default,lo,hi,name):
        if items is None:
            return [default]
        if not isinstance(items,list) or not 1<=len(items)<=5:
            raise ValueError(f"{name} 값을 1~5개 입력하세요.")
        if not all(type(x) in (float,int) and lo<=x<=hi for x in items):
            raise ValueError(f"{name} 허용 범위 {lo} ~ {hi}")
        if len(items)!=len(set(items)):
            raise ValueError(f"{name} 값이 중복됩니다.")
        return sorted(items)
    vs=values(voltages,nominal,1.2,1.98,"VDD")
    ts=values(temperatures,27,-40,125,"온도")
    if len(corners)*len(vs)*len(ts)>45:
        raise ValueError("한 번에 PVT 조건을 45개까지 비교할 수 있습니다.")
    return dict(corner=corners,vdd=vs,temp=ts)


def conditions(axes):
    # Preserve the original archive paths and keys for a process-only comparison.
    grid=len(axes["vdd"])*len(axes["temp"])>1
    points={}
    for corner,(i,v),(j,t) in product(axes["corner"],enumerate(axes["vdd"]),enumerate(axes["temp"])):
        key=f"{corner}_v{i}_t{j}" if grid else corner
        points[key]=dict(corner=corner,vdd=v,temp=t)
    return points


def metrics(data,bench):
    """Match the editor's definition of the first valid 50% crossing."""
    check=data.get("check")
    if "error" in data:
        status="ERROR"
    elif check:
        status="PASS" if check["passed"] else "FAIL"
    else:
        status="DONE"
    if bench=="dc":
        values=[data.get("tphl"),data.get("tplh")]
    elif status!="PASS":
        values=[None,None]
    elif bench=="dff":
        values=[next(iter(check[key]),None) for key in ("risePs","fallPs")]
    else:
        samples=check["samples"]
        values=[min((s["value"] for s in samples if s["expected"]==1),default=None),
                max((s["value"] for s in samples if s["expected"]==0),default=None)]
    return {"status":status,"values":values}


def run(work,cell,axes,net,physical,simulate,progress=None):
    test=cell["test"]
    bench=test.get("bench","dc")
    headings={"dc":["tphl_ps","tplh_ps"],"dff":["clk_q_rise_ps","clk_q_fall_ps"]}
    points=conditions(axes)
    result={"keys":list(points),"axes":axes,"conditions":points,"bench":bench,"pre":{}}
    decks={"pre":net}
    if physical is not None:
        result["post"]={}
        decks["post"]=physical
    total=len(points)*len(decks)
    done=0
    with (work/"corners.csv").open("w",encoding="utf-8",newline="") as f:
        writer=csv.writer(f)
        writer.writerow(["corner","source","bench","status","vdd_v","load_ff","rise_ps",
                         *headings.get(bench,["min_high_v","max_low_v"]),"temperature_c","folder"])
        for key,point in points.items():
            folder=work/key
            folder.mkdir()
            variant={**cell,"test":{**test,"corner":point["corner"],"vdd":point["vdd"],
                                    "temperature":point["temp"]}}
            for source,deck in decks.items():
                if progress:
                    progress(key,source,done,total)
                try:
                    data=simulate(folder,variant,deck,post=source=="post")
                except (ValueError,OSError,subprocess.SubprocessError) as e:
                    data={"error":str(e)}
                info=metrics(data,bench)
                writer.writerow([point["corner"].upper(),source,bench,info["status"],point["vdd"],
                                 test["load"],test["rise"],*info["values"],point["temp"],key])
                result[source][key]={**data,**info}
                done+=1
    with zipfile.ZipFile(work/"corners.zip","w",zipfile.ZIP_DEFLATED) as archive:
        for name in ("corners.csv","schematic.spice","post.spice"):
            if (work/name).is_file():
                archive.write(work/name,name)
        for key in points:
            for file in sorted((work/key).iterdir()):
                if file.is_file() and file.suffix in (".cir",".raw",".dat",".log"):
                    archive.write(file,key+"/"+file.name)
    return result
