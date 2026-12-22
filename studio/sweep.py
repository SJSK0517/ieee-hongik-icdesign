"""Run the selected SKY130 model sections against one prepared design."""
import csv
import subprocess
import zipfile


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


def run(work,cell,corners,net,physical,simulate,progress=None):
    test=cell["test"]
    bench=test.get("bench","dc")
    headings={"dc":["tphl_ps","tplh_ps"],"dff":["clk_q_rise_ps","clk_q_fall_ps"]}
    result={"keys":list(corners),"bench":bench,"pre":{}}
    decks={"pre":net}
    if physical is not None:
        result["post"]={}
        decks["post"]=physical
    total=len(corners)*len(decks)
    done=0
    with (work/"corners.csv").open("w",encoding="utf-8",newline="") as f:
        writer=csv.writer(f)
        writer.writerow(["corner","source","bench","status","vdd_v","load_ff","rise_ps",
                         *headings.get(bench,["min_high_v","max_low_v"])])
        for key in corners:
            folder=work/key
            folder.mkdir()
            # Only the model section changes. Never mutate the cell or its testbench.
            variant={**cell,"test":{**test,"corner":key}}
            for source,deck in decks.items():
                if progress:
                    progress(key,source,done,total)
                try:
                    data=simulate(folder,variant,deck,post=source=="post")
                except (ValueError,OSError,subprocess.SubprocessError) as e:
                    data={"error":str(e)}
                info=metrics(data,bench)
                writer.writerow([key.upper(),source,bench,info["status"],test["vdd"],test["load"],
                                 test["rise"],*info["values"]])
                result[source][key]={**data,**info}
                done+=1
    with zipfile.ZipFile(work/"corners.zip","w",zipfile.ZIP_DEFLATED) as archive:
        for name in ("corners.csv","schematic.spice","post.spice"):
            if (work/name).is_file():
                archive.write(work/name,name)
        for key in corners:
            for file in sorted((work/key).iterdir()):
                if file.is_file() and file.suffix in (".cir",".raw",".dat",".log"):
                    archive.write(file,key+"/"+file.name)
    return result
