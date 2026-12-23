"""Single measured NLDM timing arc and a reproducible OpenSTA comparison."""
import csv
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

import characterize
import engine
from hierarchy import CELL_NAME, pin_role

EXPORTS={"pre.lib","post.lib","opensta.zip"}
METRICS=(("cell_rise","rise","delay"),("cell_fall","fall","delay"),
         ("rise_transition","rise","transition"),("fall_transition","fall","transition"))
TOLERANCE_PS=.01


def number(value):
    if type(value) not in (int,float) or not math.isfinite(value):
        raise ValueError("측정값이 비어 있거나 유효하지 않습니다.")
    return format(value,".15g")


def describe(name,cell,table):
    test=cell["test"]
    cfg=table["config"]
    if (not re.fullmatch(CELL_NAME,name) or cfg!=characterize.settings(test,cfg,engine.CORNERS)
            or table["bench"]!=test.get("bench","dc")):
        raise ValueError("셀과 타이밍 표의 설정이 다릅니다.")
    dff=table["bench"]=="dff"
    pins={}
    fixed={}
    for row in cell["pins"]:
        pin,role=row[0],pin_role(row,test)
        if not engine.PIN_NAME.fullmatch(pin):
            raise ValueError("핀 이름 오류")
        if role in ("power","ground"):
            continue
        if role in ("low","high") or not dff and role in ("clock","clock_b"):
            fixed[pin]=int(role in ("high","clock"))
        elif role in ("pulse","probe","clock") and role not in pins:
            pins[role]=pin
        else:
            raise ValueError("측정 경로 밖의 핀 역할을 확인하세요. "+pin)
    source=pins["clock" if dff else "pulse"]
    output=pins["probe"]
    if source.upper()!=table["source"].upper() or output.upper()!=table["output"].upper():
        raise ValueError("측정 경로의 핀과 셀이 다릅니다.")
    return dict(name=name,source=source,output=output,data=pins["pulse"] if dff else None,fixed=fixed)


def matrices(cfg,points,dff):
    tables={metric:[] for metric,_,_ in METRICS}
    polarity=set()
    for i,slew in enumerate(cfg["slews"]):
        for rows in tables.values():
            rows.append([])
        for j,load in enumerate(cfg["loads"]):
            p=points.get(f"r{i}c{j}")
            if not p or "error" in p:
                raise ValueError(f"{slew} ps · {load} fF 측정 실패로 표가 완성되지 않았습니다.")
            polarity.add((p["rise"]["trigger"],p["fall"]["trigger"]))
            for metric,edge,key in METRICS:
                v=p[edge][key]
                number(v)
                if key=="transition" and v<=0:
                    raise ValueError("출력 전이 시간이 0 이하입니다.")
                tables[metric][-1].append(v)
    senses={("rise","rise"):"non_unate"} if dff else {
        ("rise","fall"):"positive_unate",("fall","rise"):"negative_unate"}
    if len(polarity)!=1 or not polarity<=senses.keys():
        raise ValueError("입력과 출력의 전이 방향이 일관되지 않습니다.")
    return tables,senses[polarity.pop()]


def quoted(values):
    return '"'+", ".join(map(number,values))+'"'


def model(arc,cfg,points,side):
    name,x,y=arc["name"],arc["source"],arc["output"]
    data,fixed=arc["data"],arc["fixed"]
    tables,sense=matrices(cfg,points,bool(data))
    lines=[f"/* Hongik IC Lab | {side} | {cfg['corner']} | {x} -> {y} | ps, fF",
           " * Single measured arc. No setup/hold, input capacitance or power data. */",
           f"library (hic_{name}_{cfg['corner']}_{side}) {{",
           "  delay_model : table_lookup;",'  time_unit : "1ps";','  voltage_unit : "1V";',
           '  current_unit : "1mA";',"  capacitive_load_unit (1,ff);",
           "  nom_process : 1;",f"  nom_voltage : {number(cfg['vdd'])};",
           f"  nom_temperature : {number(cfg['temp'])};","  slew_derate_from_library : 1.0;"]
    for edge in ("rise","fall"):
        for key,pct in (("input",50),("output",50),("slew_lower",20),("slew_upper",80)):
            lines.append(f"  {key}_threshold_pct_{edge} : {pct};")
    lines.extend(["  lu_table_template (slew_load) {","    variable_1 : input_net_transition;",
                  "    variable_2 : total_output_net_capacitance;",
                  f"    index_1 ({quoted(cfg['slews'])});",f"    index_2 ({quoted(cfg['loads'])});",
                  "  }",f"  cell ({name}) {{"])
    function=None
    if data:
        state="IQ"
        while {state,state+"N"}.intersection((x,y,data,*fixed)):
            state+="_"
        lines.extend([f"    ff ({state}, {state}N) {{",f'      clocked_on : "{x}";',
                      f'      next_state : "{data}";',"    }",
                      f"    pin ({data}) {{ direction : input; }}"])
        function=state
    elif not fixed:
        function=("!" if sense=="negative_unate" else "")+x
    clock=" clock : true;" if data else ""
    lines.append(f"    pin ({x}) {{ direction : input;{clock} }}")
    lines.extend(f"    pin ({pin}) {{ direction : input; }}" for pin in fixed)
    lines.extend([f"    pin ({y}) {{","      direction : output;"])
    if function:
        lines.append(f'      function : "{function}";')
    lines.extend(["      timing () {",f'        related_pin : "{x}";',
                  "        timing_type : "+("rising_edge" if data else "combinational")+";",
                  f"        timing_sense : {sense};"])
    if fixed:
        condition=" & ".join(("" if level else "!")+pin for pin,level in fixed.items())
        lines.append(f'        when : "{condition}";')
    for metric,rows in tables.items():
        values=", \\\n                ".join(map(quoted,rows))
        lines.extend([f"        {metric} (slew_load) {{",f"          values ({values});","        }"])
    return "\n".join([*lines,"      }","    }","  }","}",""])


def samples(cfg,points):
    # Verify exact grid points and the center of every interval/rectangle.
    # For singleton axes only the other dimension is interpolated.
    def indices(axis,mid):
        if not mid or len(axis)==1:
            return [(v,[i]) for i,v in enumerate(axis)]
        return [((a+b)/2,[i,i+1]) for i,(a,b) in enumerate(zip(axis,axis[1:]))]
    for mid in (False,True):
        if mid and len(cfg["slews"])==len(cfg["loads"])==1:
            return
        for slew,rows in indices(cfg["slews"],mid):
            for load,cols in indices(cfg["loads"],mid):
                group=[points[f"r{i}c{j}"] for i in rows for j in cols]
                expected=[sum(p[edge][key] for p in group)/len(group) for _,edge,key in METRICS]
                yield ("mid" if mid else "grid"),slew,load,expected


def circuit(arc,side,checks):
    x,y=arc["source"],arc["output"]
    top="hic_top" if arc["name"]!="hic_top" else "hic_test"
    inputs={x:"x"}
    if arc["data"]:
        inputs[arc["data"]]="d"
    cases=[]
    for i,(pin,level) in enumerate(arc["fixed"].items()):
        inputs[pin]=f"b{i}"
        cases.append(f"set_case_analysis {level} [get_ports b{i}]")
    names=", ".join(inputs.values())
    ports=", ".join(f".{k}({v})" for k,v in inputs.items())
    verilog=(f"module {top} ({names}, y);\n  input {names};\n  output y;\n"
             f"  {arc['name']} u ({ports}, .{y}(y));\nendmodule\n")
    clock="create_clock -name ck -period 10000"
    if arc["data"]:
        clock+=" [get_ports x]"
        transition="set_clock_transition $slew [get_clocks ck]"
    else:
        clock+="\nset_input_delay -clock ck 0 [get_ports x]"
        transition="set_input_transition $slew [get_ports x]"
    pairs=[f"  {number(slew)} {number(load)}" for _,slew,load,_ in checks]
    # report_checks forces a fresh timing update before reading pin properties.
    tcl="\n".join([f"read_liberty {side}.lib","read_verilog top.v",f"link_design -no_black_boxes {top}",
                   clock,*cases,"set_output_delay -clock ck 0 [get_ports y]",f"set p [get_pins u/{y}]",
                   "foreach {slew load} {",*pairs,"} {","  "+transition,"  set_load $load [get_ports y]",
                   "  report_checks -format end",
                   '  puts "HIC $slew $load [get_property $p arrival_max_rise] [get_property $p arrival_max_fall] [get_property $p slew_max_rise] [get_property $p slew_max_fall]"',
                   "}","report_checks -fields {slew capacitance} -digits 5","exit",""])
    return verilog,tcl


def compare(folder,checks,log):
    lines=[line.split()[1:] for line in log.splitlines() if line.startswith("HIC ")]
    if len(lines)!=len(checks):
        raise ValueError("OpenSTA 결과 개수가 다릅니다. opensta.log를 확인하세요.")
    worst=0
    with (folder/"comparison.csv").open("w",newline="") as stream:
        out=csv.writer(stream)
        out.writerow(["point","slew_ps","load_ff","metric","expected_ps","opensta_ps","abs_error_ps"])
        for (kind,slew,load,values),tokens in zip(checks,lines):
            if len(tokens)!=6 or tokens[:2]!=[number(slew),number(load)]:
                raise ValueError("OpenSTA 측정 조건이 다릅니다.")
            for (metric,_,_),expected,token in zip(METRICS,values,tokens[2:]):
                actual=float(token)
                number(actual)
                diff=abs(actual-expected)
                out.writerow([kind,slew,load,metric,number(expected),token,round(diff,9)])
                worst=max(worst,diff)
    return worst


def verify(folder,checks):
    if not shutil.which("sta"):
        return dict(status="unverified",message="OpenSTA 미설치 · 검증 전")
    proc=subprocess.run(["sta","-no_init","-exit","check.tcl"],cwd=folder,stdin=subprocess.DEVNULL,
                        stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=20)
    (folder/"opensta.log").write_text(proc.stdout)
    if proc.returncode or re.search(r"^(Error|Warning):",proc.stdout,re.M):
        raise ValueError("OpenSTA 실행 중 오류 또는 경고가 발생했습니다. opensta.log를 확인하세요.")
    worst=compare(folder,checks,proc.stdout)
    grid=sum(row[0]=="grid" for row in checks)
    info=dict(grid=grid,midpoints=len(checks)-grid,maxError=round(worst,9))
    if worst>TOLERANCE_PS:
        return dict(status="failed",message=f"최대 오차 {worst:.6g} ps · 허용 오차 초과",**info)
    return dict(status="verified",**info)


def publish(work,name,cell,table):
    """A failed check never publishes that model as a standalone download."""
    info=dict(name=name,tolerance=TOLERANCE_PS)
    with tempfile.TemporaryDirectory(dir=work) as tmp, \
            zipfile.ZipFile(work/"opensta.zip","w",zipfile.ZIP_DEFLATED) as archive:
        for side in ("pre","post"):
            if side not in table:
                continue
            folder=Path(tmp)/side
            folder.mkdir()
            path=folder/(side+".lib")
            try:
                arc=describe(name,cell,table)
                cfg=table["config"]
                text=model(arc,cfg,table[side],side)
                checks=list(samples(cfg,table[side]))
                verilog,tcl=circuit(arc,side,checks)
                path.write_text(text)
                (folder/"top.v").write_text(verilog)
                (folder/"check.tcl").write_text(tcl)
                info[side]=verify(folder,checks)
                if info[side]["status"] in ("verified","unverified"):
                    shutil.copyfile(path,work/path.name)
            except (KeyError,TypeError,ValueError,OverflowError,subprocess.SubprocessError,OSError) as e:
                info[side]=dict(status="failed",message=str(e))
            for file in sorted(folder.iterdir()):
                if file.is_file():
                    archive.write(file,side+"/"+file.name)
        archive.writestr("summary.json",json.dumps(info,indent=2,ensure_ascii=False))
        archive.writestr("README.txt",
            f"{name} - measured {table['source']} -> {table['output']}, ps / fF, slew 20-80%, delay 50%.\n"
            "Check summary.json first. Failed models, if present, are for diagnosis only.\n"
            "In each complete pre/ or post/ directory run: sta -no_init -exit check.tcl\n"
            "comparison.csv compares HIC lines to grid measurements or interpolated midpoints.\n"
            f"Tolerance {TOLERANCE_PS} ps. Single arc only. No setup/hold, input capacitance or power.\n")
    return info
