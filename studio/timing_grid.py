"""DFF timing across PVT, sharing a single netlist and layout extraction."""
from concurrent.futures import ThreadPoolExecutor
import csv
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import threading
import zipfile

import sweep
import timing


def worst(runs,keys):
    # Both coordinates increase in the safe direction. The largest required
    # signed margin is the strictest constraint, even if every hold is negative.
    summary={}
    for check in timing.CASES:
        bounds={}
        for key in keys:
            case=runs[key].get("cases",{}).get(check)
            if case and case["status"]=="bounded" and case["safe"] is not None:
                bounds[key]=case["safe"]
        value=max(bounds.values(),default=None)
        summary[check]=dict(safe=value,keys=[k for k in bounds if bounds[k]==value],
                            valid=len(bounds),missing=len(keys)-len(bounds))
    return summary


def write_summary(path,result,test):
    with path.open("w",encoding="utf-8",newline="") as f:
        writer=csv.writer(f)
        writer.writerow(["source","check","data_edge","corner","vdd_v","temperature_c",
                         "boundary","fail_ps","safe_ps","worst_observed","valid","total",
                         "nominal_ps","max_ps","load_ff","slew_ps","limit_percent","step_ps","folder"])
        for side,limits in result["worst"].items():
            for key,point in result["conditions"].items():
                data=result[side][key]
                for check,limit in limits.items():
                    case=data.get("cases",{}).get(check,{})
                    writer.writerow([side,*check.split("_"),point["corner"],point["vdd"],point["temp"],
                                     case.get("status","error"),case.get("fail"),case.get("safe"),
                                     int(key in limit["keys"]),limit["valid"],len(result["keys"]),
                                     case.get("nominal"),case.get("maximum"),test["load"],test["rise"],
                                     result["config"]["limit"],result["config"]["step"],key+"/"+side])


def run(work,cell,axes,cfg,decks,prepare,invoke,progress):
    points=sweep.conditions(axes)
    options={k:cfg[k] for k in ("limit","step")}
    result=dict(keys=list(points),axes=axes,conditions=points,config=options,run=secrets.token_hex(12))
    for side in decks:
        result[side]={}
    count=timing.rounds(cfg["step"])
    total=count*len(points)*len(decks)
    completed=0
    progress_lock=threading.Lock()
    archive_lock=threading.Lock()
    cancelled=threading.Event()

    def capture(key):
        nonlocal completed
        settings={**points[key],**options}
        detail={"config":settings}
        rows=[]
        # Bound raw data to the in-flight conditions. Only small summaries go
        # into status.json. Fetch a single set of traces when a point is opened.
        with tempfile.TemporaryDirectory(dir=work) as tmp:
            folder=Path(tmp)
            for side,net in decks.items():
                previous=0
                def advance(i):
                    nonlocal completed,previous
                    with progress_lock:
                        if cancelled.is_set():
                            raise ValueError("중지 요청")
                        completed+=i-previous
                        previous=i
                        if progress:
                            try:
                                progress(key,side,completed,total)
                            except ValueError:
                                cancelled.set()
                                raise
                try:
                    data=timing.characterize(folder/side,cell,settings,net,prepare,invoke,advance)
                except (ValueError,OSError,subprocess.SubprocessError) as e:
                    if cancelled.is_set():
                        raise
                    data={"error":str(e)}
                advance(count)
                detail[side]=data
                if "cases" in data:
                    rows.extend(timing.trial_rows(side,data["cases"],settings,cell["test"],key+"/"))
            with archive_lock:
                archive.writestr(key+"/timing.json",json.dumps(detail,separators=(",",":"),allow_nan=False))
                for side in decks:
                    for f in sorted((folder/side).glob("*")):
                        if f.is_file() and f.suffix in (".dat",".cir",".log"):
                            archive.write(f,f"{key}/{side}/{f.name}")
            summary={}
            for side in decks:
                data=detail[side]
                if "cases" in data:
                    data={"cases":{check:{k:v for k,v in case.items() if k!="trials"}
                                   for check,case in data["cases"].items()}}
                summary[side]=data
            return summary,rows

    with zipfile.ZipFile(work/"timinggrid.zip","w",zipfile.ZIP_DEFLATED,compresslevel=4) as archive:
        with (work/"trials.csv").open("w",encoding="utf-8",newline="") as f:
            writer=csv.writer(f)
            writer.writerow(timing.TRIAL_FIELDS)
            workers=min(3,len(points),os.cpu_count() or 1)
            with ThreadPoolExecutor(max_workers=workers) as pool:
                for key,(summary,rows) in zip(points,pool.map(capture,points)):
                    for side in decks:
                        result[side][key]=summary[side]
                    writer.writerows(rows)
        result["worst"]={side:worst(result[side],result["keys"]) for side in decks}
        write_summary(work/"timinggrid.csv",result,cell["test"])
        for name in ("timinggrid.csv","trials.csv","schematic.spice","post.spice"):
            if (work/name).is_file():
                archive.write(work/name,name)
    return result
