"""Loopback-only UI for the Hongik IC lab."""
import hashlib
import io
import zipfile
import json
import mimetypes
import os
import re
import shutil
import secrets
import time
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import engine
import characterize
import hierarchy
import liberty
import pcell

ROOT=engine.BASE
DATA=Path(os.environ.get("LAB_DATA",ROOT)).resolve()
CELLS=DATA/"cells"
RUNS=DATA/"results"
BIND=os.environ.get("LAB_BIND","127.0.0.1")
PORT=int(os.environ.get("LAB_PORT","8766"))
HOST=f"127.0.0.1:{PORT}"
URL=f"http://{HOST}"
LOCK=threading.Lock()
SWEEP_PROGRESS={}
SWEEP_LOCK=threading.Lock()
ACTIVE_SWEEP=None
SWEEP_FILES={"corners.csv","corners.zip"}
TIMING_FILES={"timing.csv","timing.zip"}
GRID_FILES={"timinggrid.csv","timinggrid.zip"}
COMPARISONS={"sweep":SWEEP_FILES,"timing":TIMING_FILES,"timingGrid":GRID_FILES,
             "table":characterize.EXPORTS,"liberty":liberty.EXPORTS}
POST_FILES={"post.spice","post.test.cir","post.tran.raw","post.dc.dat","post.tran.dat","post.ngspice.log"}
EXPORTS={"magic.zip","design.sym","xschem.zip","design.sch","design.mag","design.gds","schematic.spice","extracted.spice",
         "test.cir","tran.raw","dc.dat","tran.dat","xschem.log","ngspice.log",
         "magic.log","netgen.log","compare.out","compare.json","layout.tcl"}|POST_FILES|set().union(*COMPARISONS.values())
NAME=hierarchy.CELL_NAME

def initialize():
    # A populated volume belongs to its student, including renamed or deleted examples.
    if DATA!=ROOT and not CELLS.exists():
        DATA.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(dir=DATA) as staging:
            target=Path(staging)/"cells"
            shutil.copytree(ROOT/"cells",target)
            target.rename(CELLS)


def project_archive():
    output=io.BytesIO()
    with zipfile.ZipFile(output,"w",zipfile.ZIP_DEFLATED) as archive:
        for name in catalog():
            archive.write(CELLS/(name+".json"),"cells/"+name+".json")
    return output.getvalue()


def encode(data):
    return json.dumps(data,ensure_ascii=False,allow_nan=False).encode()

def store(path,data):
    raw=json.dumps(data,indent=None if "results" in data else 2,ensure_ascii=False,allow_nan=False)+"\n"
    tmp=path.with_suffix(".json.tmp")
    tmp.write_text(raw)
    tmp.replace(path)

def revision(c):
    return hashlib.sha256(encode(c)).hexdigest()

def read(path):
    return json.loads(path.read_text())

def catalog():
    return engine.catalog(CELLS)

def version(name,cell,library):
    children=hierarchy.resolve(name,cell,library)
    children.update(hierarchy.resolve(name,cell,library,physical=True))
    data=[cell,children] if children else cell
    if any("params" in i for c in [cell,*children.values()]
           for field in ("placements","instances") for i in c.get(field,[])):
        data=[pcell.VERSION,data]
    return revision(data)

def layout_library(library):
    views={}
    def include(kind,p):
        key=pcell.key(kind,p)
        if key not in views:
            views[key]=pcell.layout(kind,p)
    for name,c in library.items():
        mos=c["devices"][0] if len(c["devices"])==1 and name in pcell.KINDS else None
        views[name]=dict(rects=list(engine.layout_rects(c)),labels=c["labels"],
                         placements=c.get("placements",[]),mos=mos)
        for d in c["devices"]:
            try:
                include(d["kind"],pcell.params(d))
            except ValueError:
                # Older schematic-only cells can have dimensions off the layout grid.
                continue
        for field in ("instances","placements"):
            for inst in c.get(field,[]):
                if "params" in inst:
                    include(inst["cell"],inst["params"])
    return views


def trash_items():
    entries=[]
    for path in sorted((CELLS/".trash").glob("*/*.json"),reverse=True):
        if re.fullmatch(r"[0-9]{20}-[a-f0-9]{8}",path.parent.name) and re.fullmatch(NAME,path.stem):
            entries.append(dict(name=path.stem,id=path.parent.name))
    return entries


def check_available(name):
    engine.require(isinstance(name,str) and re.fullmatch(NAME,name),"영문자로 시작하는 셀 이름을 입력하세요.")
    engine.require(not any(p.stem.lower()==name.lower() for p in CELLS.glob("*.json")),
                   "이미 사용 중인 셀 이름입니다. 다른 이름을 입력하세요.")


def references(cell,name):
    return any(i["cell"]==name for k in ("instances","placements") for i in cell.get(k,[]))


def retarget(cell,name,new):
    for key in ("instances","placements"):
        for item in cell.get(key,[]):
            if item["cell"]==name:
                item["cell"]=new


def manage(action,body,library):
    # Called under LOCK. Apply checks to the on-disk state, even for stale tabs.
    name=body["name"]
    src=CELLS/(name+".json")
    results=RUNS/name
    if action=="restore":
        token=body["id"]
        engine.require(any(i==dict(name=name,id=token) for i in trash_items()),"휴지통에 해당 셀이 없습니다.")
        check_available(name)
        saved=CELLS/".trash"/token/src.name
        cell=read(saved)
        engine.validate(cell)
        version(name,cell,library)
        old=RUNS/".trash"/token
        has_results=old.exists()
        if has_results:
            engine.require(not results.exists(),"같은 이름의 실행 결과가 이미 있습니다.")
            old.rename(results)
        try:
            saved.rename(src)
        except OSError:
            if has_results:
                results.rename(old)
            raise
        return name

    engine.require(name not in pcell.KINDS,"기본 NMOS·PMOS는 다른 셀의 소자 생성에 필요합니다.")
    engine.require(name in library and body.get("revision")==version(name,library[name],library),
                   "셀이 변경되었습니다. 다시 열어 주세요.")
    parents=[n for n,c in library.items() if references(c,name)]
    token=f"{time.time_ns():020d}-{secrets.token_hex(4)}"
    if action=="delete":
        engine.require(not parents,"상위 셀에서 사용 중입니다. "+", ".join(parents))
        remaining=[n for n in library if n!=name]
        engine.require(remaining,"마지막 셀은 삭제할 수 없습니다.")
        fallback="inv" if "inv" in remaining else remaining[0]
        version(fallback,library[fallback],library)
        folder=CELLS/".trash"/token
        folder.mkdir(parents=True)
        src.rename(folder/src.name)
        try:
            if results.exists():
                (RUNS/".trash").mkdir(exist_ok=True)
                results.rename(RUNS/".trash"/token)
        except OSError:
            (folder/src.name).rename(src)
            raise
        return fallback

    new=body["newName"]
    check_available(new)
    engine.require(new not in pcell.KINDS,"기본 MOS 셀 이름은 예약되어 있습니다.")
    dest=CELLS/(new+".json")
    # Freeze name-dependent symbol inference (e.g. inv) to preserve pin coordinates.
    cell=library.pop(name)
    kind=hierarchy.symbol(name,cell)["kind"]
    if kind!=hierarchy.symbol(new,cell)["kind"]:
        cell["symbol"]={**cell.get("symbol",{}),"kind":kind}
    library[new]=cell
    for parent in parents:
        retarget(library[parent],name,new)
    for n in [new,*parents]:
        version(n,library[n],library)
    files={CELLS/(p+".json"):library[p] for p in parents}
    # Parents in the trash must still be restorable after a child is renamed.
    for entry in trash_items():
        path=CELLS/".trash"/entry["id"]/(entry["name"]+".json")
        saved=read(path)
        if references(saved,name):
            retarget(saved,name,new)
            files[path]=saved
    backup={p:p.read_bytes() for p in files}
    target=RUNS/new
    engine.require(not target.exists(),"대상 이름의 실행 결과가 이미 있습니다.")
    moved=False
    written=[]
    try:
        store(dest,cell)
        for path,doc in files.items():
            store(path,doc)
            written.append(path)
        if results.exists():
            results.rename(target)
            moved=True
        src.unlink()
    except OSError:
        if moved:
            target.rename(results)
        for path in written:
            path.write_bytes(backup[path])
        dest.unlink(missing_ok=True)
        raise
    return new


def stop_sweep(body):
    # A comparison owns LOCK during ngspice. Only its initiating tab can stop it.
    with SWEEP_LOCK:
        if not ACTIVE_SWEEP or not ACTIVE_SWEEP[0] or body.get("job")!=ACTIVE_SWEEP[0]:
            return {"stopping":False}
        ACTIVE_SWEEP[1].set()
        return {"stopping":True}


def run_sweep(work,cell,body,name,library,rev):
    global ACTIVE_SWEEP,SWEEP_PROGRESS
    job=body.get("job")
    engine.require(job is None or isinstance(job,str) and 1<=len(job)<=80,"실행 ID 오류")
    stopped=threading.Event()
    with SWEEP_LOCK:
        ACTIVE_SWEEP=(job,stopped)
    def progress(key,source,done,total):
        global SWEEP_PROGRESS
        if stopped.is_set():
            raise ValueError("중지 요청")
        SWEEP_PROGRESS=dict(name=name,revision=rev,mode=body["mode"],corner=key,source=source,done=done,total=total)
    try:
        current=engine.run(work,cell,body["mode"],name,library,corners=body.get("corners"),
                           voltages=body.get("voltages"),temperatures=body.get("temperatures"),
                           options=body.get("options"),progress=progress)
    finally:
        with SWEEP_LOCK:
            ACTIVE_SWEEP=None
            SWEEP_PROGRESS={}
    # Leave the last completed result and its exports intact on cancellation.
    return None if stopped.is_set() else current


def model_files(name,result):
    info=result.get("liberty",{})
    if info.get("name")!=name or not result.get("table",{}).get("config"):
        return set()
    return {"opensta.zip"}|{side+".lib" for side in ("pre","post")
                            if info.get(side,{}).get("status") in ("verified","unverified")}


def model_download(name,file):
    # A renamed cell or a changed dependency can leave old files on disk.
    folder=RUNS/name
    if not (folder/"status.json").is_file() or not (folder/file).is_file():
        return None
    saved=read(folder/"status.json")
    library=catalog()
    if (name in library and file in model_files(name,saved["results"]) and
            saved["revision"]==version(name,library[name],library)):
        return (folder/file).read_bytes()


def process(action,body):
    name=body["name"]
    engine.require(re.fullmatch(NAME,name),"셀 이름은 영어로 시작하는 영문·숫자·밑줄 1~32자입니다.")
    if action=="pcell":
        return {"key":pcell.key(name,body["params"]),"layout":pcell.layout(name,body["params"])}
    path=CELLS/(name+".json")
    folder=RUNS/name
    if action=="symbol":
        engine.validate(body["cell"])
        return hierarchy.symbol(name,body["cell"])
    library=catalog()
    if action=="check_layout":
        # Check the unsaved candidate and its full hierarchy, without writing
        # the cell or invalidating the last simulation and verification run.
        engine.require(path.is_file() and body.get("revision")==version(name,read(path),library),
                       "다른 창에서 설계가 바뀌었습니다. 셀을 다시 열어 주세요.")
        candidate=body["cell"]
        engine.validate(candidate)
        version(name,candidate,library)
        return {"valid":True}
    if action in ("rename","delete","restore"):
        return process("open",dict(name=manage(action,body,library)))
    if action=="open" and body.get("fallback") and not path.exists() and library:
        return process("open",dict(name="inv" if "inv" in library else next(iter(library))))
    if action=="save":
        cell=body["cell"]
        engine.validate(cell)
        if path.exists():
            engine.require(body.get("revision")==version(name,read(path),library),
                           "같은 이름이 있거나 다른 창에서 변경한 셀입니다. 다른 이름으로 복제하세요.")
        else:
            engine.require(not body.get("revision"),"원본 셀이 없습니다.")
            check_available(name)
        engine.require(not any(n!=name and n.lower()==name.lower() for n in library),
                       "대소문자만 다른 셀 이름이 있습니다.")
        if not cell["pins"]:
            parents=[n for n,c in library.items() if any(i["cell"]==name for i in c.get("instances",[]))]
            engine.require(not parents, "이 셀을 참조하는 상위 셀이 있습니다. 마지막 핀을 삭제할 수 없습니다. " + ", ".join(parents))
        if not hierarchy.has_layout(cell):
            users=[n for n,c in library.items() if any(i["cell"]==name for i in c.get("placements",[]))]
            engine.require(not users,"상위 셀에서 사용하는 레이아웃을 비울 수 없습니다. " + ", ".join(users))
        library[name]=cell
        version(name,cell,library)
        store(path,cell)
    else:
        cell=read(path)
        engine.validate(cell)
    rev=version(name,cell,library)
    state=folder/"status.json"
    result={}
    if state.is_file():
        saved=read(state)
        if saved["revision"]==rev:
            result=saved["results"]
            if result.get("liberty",{}).get("name")!=name:
                result.pop("liberty",None)
            # Older builds could accept a disconnected root port because a
            # child matched. Keep the other stages and request a fresh LVS.
            if "match" in result.get("lvs",{}) and "debug" not in result["lvs"]:
                result.pop("lvs")
    if action=="timing_point":
        grid=result.get("timingGrid",{})
        key=body.get("key")
        engine.require(rev==body.get("revision") and grid.get("run")==body.get("run") and
                       isinstance(key,str) and key in grid.get("keys",[]),
                       "설계 또는 PVT 측정 결과가 바뀌었습니다. 셀을 다시 열어 주세요.")
        try:
            with zipfile.ZipFile(folder/"timinggrid.zip") as archive:
                return json.loads(archive.read(key+"/timing.json"))
        except (zipfile.BadZipFile,KeyError,OSError):
            raise ValueError("저장된 PVT 파형을 읽을 수 없습니다. 다시 측정하세요.") from None
    if action=="liberty":
        table=result.get("table",{})
        engine.require(rev==body.get("revision") and table.get("config") and body.get("tableId")==revision(table),
                       "설계 또는 타이밍 표가 변경되었습니다. 셀을 다시 열어 주세요.")
        # Reuse only server-side measurements. Keep the original waveforms and tables.
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            work=Path(tmp)
            info=liberty.publish(work,name,cell,table)
            for file in liberty.EXPORTS:
                if (work/file).is_file():
                    (work/file).replace(folder/file)
                else:
                    (folder/file).unlink(missing_ok=True)
            result["liberty"]=info
            store(state,{"revision":rev,"results":result})
    if action=="run":
        engine.require(rev==body["revision"],"파일이 변경되었습니다. 셀을 다시 여세요.")
        # A full 45-condition archive can approach the container's tmpfs limit.
        grid=body["mode"] in ("timing_grid","timing_grid_post")
        if grid:
            RUNS.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="hongik_ic_",dir=RUNS if grid else None) as temp:
            work=Path(temp)
            if grid or body["mode"] in ("sweep","sweep_post","timing","timing_post","table","table_post"):
                current=run_sweep(work,cell,body,name,library,rev)
                if current is None:
                    return {"stopped":True}
            else:
                current=engine.run(work,cell,body["mode"],name,library)
            if current.get("table",{}).get("config"):
                current["liberty"]=liberty.publish(work,name,cell,current["table"])
            folder.mkdir(parents=True,exist_ok=True)
            if not result:
                for file in EXPORTS:
                    (folder/file).unlink(missing_ok=True)
            elif "lvs" in current:
                for file in ("compare.out","compare.json","netgen.log"):
                    (folder/file).unlink(missing_ok=True)
            if ("post" in current or "error" in current.get("sim",{}) or
                    ("lvs" in current and not current["lvs"].get("match"))):
                result.pop("post",None)
                for file in POST_FILES:
                    (folder/file).unlink(missing_ok=True)
            for stage,exports in COMPARISONS.items():
                if (stage in current or "net" in current or (stage=="liberty" and "table" in current) or
                        ("lvs" in current and not current["lvs"].get("match") and "post" in result.get(stage,{}))):
                    result.pop(stage,None)
                    for file in exports:
                        (folder/file).unlink(missing_ok=True)
            if "net" not in current and body["mode"]!="drc":
                result.pop("net",None)
            result.update(current)
            state.unlink(missing_ok=True)
            for file in EXPORTS:
                if (work/file).is_file():
                    if grid:
                        (work/file).replace(folder/file)
                    else:
                        shutil.copyfile(work/file,folder/file)
            store(state,{"revision":rev,"results":result})
    available=(EXPORTS-liberty.EXPORTS)|model_files(name,result)
    files=sorted(file for file in available if result and (folder/file).is_file())
    return {"name":name,"cell":cell,"revision":rev,"results":result,"files":files,
            "tableId":revision(result["table"]) if result.get("table",{}).get("config") else None,
            "layouts":layout_library(library),"trash":trash_items(),
            "cells":sorted(library),"symbols":{n:hierarchy.symbol(n,c) for n,c in library.items()}}

class Handler(BaseHTTPRequestHandler):
    def reply(self,data,mime="application/json",status=200,file=None,size=None):
        self.send_response(status)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(data) if size is None else size))
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Cache-Control","no-store")
        self.send_header("Content-Security-Policy","default-src 'self'; frame-ancestors 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'; base-uri 'none'")
        if file:
            self.send_header("Content-Disposition",f'attachment; filename="{file}"')
        self.end_headers()
        if size is None:
            self.wfile.write(data)
        else:
            shutil.copyfileobj(data,self.wfile)
    def local_host(self):
        return self.headers.get("Host") in (HOST,f"localhost:{PORT}")
    def do_GET(self):
        if not self.local_host():
            return self.send_error(403)
        if self.path=="/project.zip":
            with LOCK:
                archive=project_archive()
            return self.reply(archive,"application/zip",file="hongik-cells.zip")
        if self.path=="/health":
            return self.reply(b"Hongik-IC","text/plain")
        if self.path=="/changelog":
            return self.reply((ROOT.parent/"CHANGELOG.md").read_bytes(),"text/plain; charset=utf-8")
        if self.path=="/sweep-progress":
            # The simulation owns LOCK. Publish a complete read-only snapshot.
            return self.reply(encode(SWEEP_PROGRESS))
        path="/index.html" if self.path=="/" else self.path
        if path in ("/index.html","/style.css","/app.js","/canvas.js","/edit.js","/symbols.js","/physical.js","/path.js","/via.js","/via.json","/spacing.js","/connectivity.js","/probe.js","/lvs.js","/wave.js","/waveView.js","/corners.js","/pvt.js","/timing.js","/timingGrid.js","/characterize.js","/characterize.css","/generate.js","/mos.js","/chip.svg"):
            return self.reply((ROOT/"ui"/path[1:]).read_bytes(),mimetypes.guess_type(path)[0])
        sym=re.fullmatch(rf"/symbol/({NAME})[.]sym",self.path)
        if sym:
            cell=catalog().get(sym[1])
            if cell:
                return self.reply(hierarchy.xschem_symbol(sym[1],cell).encode(),
                                  "application/octet-stream",file=sym[1]+".sym")
            return self.send_error(404)
        m=re.fullmatch(rf"/(download|view)/({NAME})/([a-z.]+[a-z0-9]*)",path)
        if m and m[3] in EXPORTS:
            file=RUNS/m[2]/m[3]
            if m[3] in liberty.EXPORTS:
                with LOCK:
                    content=model_download(m[2],m[3])
                if content is None:
                    return self.send_error(404)
                if m[1]=="download":
                    return self.reply(content,"application/octet-stream",file=m[2]+"."+m[3])
                if file.suffix==".lib":
                    return self.reply(content,"text/plain; charset=utf-8")
                return self.send_error(404)
            if file.is_file():
                if m[1]=="download":
                    with file.open("rb") as stream:
                        return self.reply(stream,"application/octet-stream",file=m[3],size=os.fstat(stream.fileno()).st_size)
                if file.suffix not in (".raw",".gds",".zip"):
                    return self.reply(file.read_bytes(),"text/plain; charset=utf-8")
        self.send_error(404)
    def do_POST(self):
        if not self.local_host() or self.headers.get("Origin")!="http://"+self.headers["Host"] or \
           self.headers.get_content_type()!="application/json":
            return self.send_error(403)
        try:
            action=self.path.removeprefix("/api/")
            engine.require(action in ("open","save","run","symbol","pcell","check_layout","rename","delete","restore","stop_sweep","timing_point","liberty"),"잘못된 요청")
            size=int(self.headers["Content-Length"])
            engine.require(0<size<=250000,"요청 크기 오류")
            body=json.loads(self.rfile.read(size))
            if action=="stop_sweep":
                engine.require(isinstance(body,dict),"실행 ID 오류")
                return self.reply(encode(stop_sweep(body)))
            with LOCK:
                data=encode(process(action,body))
            self.reply(data)
        except (ValueError,KeyError,TypeError,IndexError,OSError) as e:
            self.reply(encode({"error":str(e)}),status=400)

if __name__=="__main__":
    if "--open" in sys.argv:
        import subprocess
        import urllib.request
        try:
            with urllib.request.urlopen(URL+"/health",timeout=2) as r:
                if r.read(32)==b"Hongik-IC":
                    subprocess.run(["cmd.exe","/c","start","",URL],check=True)
                    sys.exit(0)
        except OSError:
            pass
    initialize()
    with ThreadingHTTPServer((BIND,PORT),Handler) as server:
        print(f"Hongik IC Lab   {URL}   |   Ctrl+C to stop",flush=True)
        if "--open" in sys.argv:
            import subprocess
            subprocess.Popen(["cmd.exe","/c","start","",URL])
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
