"""Loopback-only UI for the Hongik IC lab."""
import hashlib
import json
import mimetypes
import os
import re
import shutil
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import engine
import hierarchy
import pcell

ROOT=engine.BASE
CELLS=ROOT/"cells"
RUNS=ROOT/"results"
PORT=8766
HOST=f"127.0.0.1:{PORT}"
URL=f"http://{HOST}"
LOCK=threading.Lock()
EXPORTS={"magic.zip","design.sym","xschem.zip","design.sch","design.mag","design.gds","schematic.spice","extracted.spice",
         "test.cir","tran.raw","dc.dat","tran.dat","xschem.log","ngspice.log",
         "magic.log","netgen.log","compare.out","layout.tcl"}
NAME=hierarchy.CELL_NAME

def encode(data):
    return json.dumps(data,ensure_ascii=False,allow_nan=False).encode()

def store(path,data):
    raw=json.dumps(data,indent=2,ensure_ascii=False,allow_nan=False)+"\n"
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
                include(d["kind"],dict(w=d["w"],l=d["l"],nf=d.get("nf",1)))
            except ValueError:
                # Older schematic-only cells can have dimensions off the layout grid.
                continue
        for field in ("instances","placements"):
            for inst in c.get(field,[]):
                if "params" in inst:
                    include(inst["cell"],inst["params"])
    return views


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
    if action=="save":
        cell=body["cell"]
        engine.validate(cell)
        if path.exists():
            engine.require(body.get("revision")==version(name,read(path),library),
                           "같은 이름이 있거나 다른 창에서 변경한 셀입니다. 다른 이름으로 복제하세요.")
        else:
            engine.require(not body.get("revision"),"원본 셀이 없습니다.")
        engine.require(not any(n!=name and n.lower()==name.lower() for n in library),
                       "대소문자만 다른 셀 이름이 있습니다.")
        if not cell["pins"]:
            parents=[n for n,c in library.items() if any(i["cell"]==name for i in c.get("instances",[]))]
            engine.require(not parents, "이 셀을 참조하는 상위 셀이 있습니다. 마지막 핀을 삭제할 수 없습니다. " + ", ".join(parents))
        if not cell["rects"] and not cell.get("paths") and not cell.get("placements"):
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
    if action=="run":
        engine.require(rev==body["revision"],"파일이 변경되었습니다. 셀을 다시 여세요.")
        with tempfile.TemporaryDirectory(prefix="hongik_ic_") as temp:
            work=Path(temp)
            current=engine.run(work,cell,body["mode"],name,library)
            folder.mkdir(parents=True,exist_ok=True)
            if not result:
                for file in EXPORTS:
                    (folder/file).unlink(missing_ok=True)
            if "net" not in current and body["mode"]!="drc":
                result.pop("net",None)
            result.update(current)
            state.unlink(missing_ok=True)
            for file in EXPORTS:
                if (work/file).is_file():
                    shutil.copyfile(work/file,folder/file)
            store(state,{"revision":rev,"results":result})
    files=sorted(file for file in EXPORTS if result and (folder/file).is_file())
    return {"name":name,"cell":cell,"revision":rev,"results":result,"files":files,
            "layouts":layout_library(library),
            "cells":sorted(library),"symbols":{n:hierarchy.symbol(n,c) for n,c in library.items()}}

class Handler(BaseHTTPRequestHandler):
    def reply(self,data,mime="application/json",status=200,file=None):
        self.send_response(status)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Cache-Control","no-store")
        self.send_header("Content-Security-Policy","default-src 'self'; frame-ancestors 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'; base-uri 'none'")
        if file:
            self.send_header("Content-Disposition",f'attachment; filename="{file}"')
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        if self.headers.get("Host")!=HOST:
            return self.send_error(403)
        if self.path=="/health":
            return self.reply(b"Hongik-IC","text/plain")
        path="/index.html" if self.path=="/" else self.path
        if path in ("/index.html","/style.css","/app.js","/canvas.js","/edit.js","/symbols.js","/physical.js","/path.js","/mos.js","/chip.svg"):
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
            if file.is_file():
                if m[1]=="download":
                    return self.reply(file.read_bytes(),"application/octet-stream",file=m[3])
                if file.suffix not in (".raw",".gds",".zip"):
                    return self.reply(file.read_bytes(),"text/plain; charset=utf-8")
        self.send_error(404)
    def do_POST(self):
        if self.headers.get("Host")!=HOST or self.headers.get("Origin")!=URL or \
           self.headers.get_content_type()!="application/json":
            return self.send_error(403)
        try:
            action=self.path.removeprefix("/api/")
            engine.require(action in ("open","save","run","symbol","pcell"),"잘못된 요청")
            size=int(self.headers["Content-Length"])
            engine.require(0<size<=250000,"요청 크기 오류")
            body=json.loads(self.rfile.read(size))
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
    with ThreadingHTTPServer(("127.0.0.1",PORT),Handler) as server:
        print(f"Hongik IC Lab   {URL}   |   Ctrl+C to stop",flush=True)
        if "--open" in sys.argv:
            import subprocess
            subprocess.Popen(["cmd.exe","/c","start","",URL])
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
