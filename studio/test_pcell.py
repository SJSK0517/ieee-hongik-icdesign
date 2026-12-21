"""Parametric MOS geometry, independent instances and native tool regressions."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import engine
import hierarchy
import pcell
import server
from test_layout import gds_uses, readback


class MOS(unittest.TestCase):
    def setUp(self):
        self.lib=server.catalog()
        self.inv=self.lib["finger_inv"]

    def test_parameters(self):
        p=dict(w=1.2,l=.18,nf=4)
        self.assertEqual(pcell.key("nmos",p),"_nmos_w120_l18_f4")
        for bad in (dict(w=.41),dict(w=10.01),dict(w=float("nan")),dict(l=.155),
                    dict(l=.14),dict(l=8.1),dict(nf=0),dict(nf=True),dict(nf=1.5),
                    dict(nf=17),dict(bodyContact=0),dict(gateContact="off"),dict(extra=1)):
            with self.subTest(bad=bad),self.assertRaises(ValueError):
                server.process("pcell",dict(name="pmos",params=dict(p,**bad)))
        for name in ("inv","PMOS"):
            with self.assertRaises(ValueError):
                pcell.layout(name,p)
        for field in ("instances","placements"):
            cell=deepcopy(self.inv)
            cell[field][0]["params"]["nf"]=0
            with self.assertRaises(ValueError):
                engine.validate(cell)

    def test_contact_variants(self):
        for kind in pcell.KINDS:
            p=dict(w=1.2,l=.18,nf=4)
            base=pcell.layout(kind,p)
            explicit=dict(p,bodyContact=True,gateContact=True)
            self.assertEqual(pcell.key(kind,p),pcell.key(kind,explicit))
            self.assertEqual(base["rects"],pcell.layout(kind,explicit)["rects"])
            keys=set()
            for body in (True,False):
                for gate in (True,False):
                    q=dict(p,bodyContact=body,gateContact=gate)
                    view=pcell.layout(kind,q)
                    keys.add(pcell.key(kind,q))
                    masks=[r[0] for r in view["rects"]]
                    ports={a[0]:a[1:] for a in view["labels"]}
                    self.assertEqual("nwell" in masks,kind=="pmos")
                    self.assertEqual("B" in ports,body)
                    self.assertEqual("tapGuide" in view,not body)
                    tap="nsubdiff" if kind=="pmos" else "psubdiff"
                    self.assertEqual(masks.count(tap),5 if body else 0)
                    self.assertEqual(masks.count(tap+"cont"),5 if body else 0)
                    self.assertEqual(masks.count("polycont"),4 if gate else 0)
                    self.assertEqual(masks.count("poly"),8 if gate else 4)
                    self.assertEqual(ports["G"][0],"metal1" if gate else "poly")
                    self.assertEqual([k for k in ports if k.startswith("G")],
                                     ["G"] if gate else ["G","G2","G3","G4"])
                    for name,layer,x,y in view["labels"]:
                        self.assertTrue(any(k==layer and a<=x<=u and b<=y<=v
                                            for k,a,b,u,v in view["rects"]),name)
                        if name in ("D","S"):
                            self.assertIn([name,layer,x,y],base["labels"])
            self.assertEqual(len(keys),4)
        raw=deepcopy(self.lib["inv"])
        raw["devices"][0]["bodyContact"]="off"
        with self.assertRaises(ValueError):
            engine.validate(raw)

    def test_external_contacts(self):
        c=deepcopy(self.inv)
        for item in c["instances"]+c["placements"]:
            item["params"].update(bodyContact=False,gateContact=False)
        # The saved schematic and SPICE retain all four terminals. Use one
        # tap for each supply and one contact for each separately wired row.
        c["vias"]=[dict(type=cut,x=80,y=y,rows=1,cols=1)
                   for cut,y in (("psubdiffcont",50),("nsubdiffcont",870))]
        for y,nf in ((360,4),(520,3)):
            c["paths"].append(dict(layer="poly",width=15,points=[[151,y],[151+143*(nf-1),y]]))
            for cut in ("polycont","viali"):
                c["vias"].append(dict(type=cut,x=151,y=y,rows=1,cols=1))
        with tempfile.TemporaryDirectory() as tmp,tempfile.TemporaryDirectory() as fresh:
            folder=Path(tmp)
            result=engine.run(folder,c,"all","manual",self.lib)
            self.assertEqual(result["drc"]["count"],0)
            self.assertTrue(result["lvs"]["match"])
            self.assertGreater(result["sim"]["dc"][0][2],1.7)
            self.assertIn("hc__nmos_w120_l18_f4_nb_ng",gds_uses(folder/"design.gds")["design"])
            count,pins,lvs=readback(folder,Path(fresh))
            self.assertEqual(count,0)
            self.assertEqual(pins,{"IN","OUT","VDD","VSS"})
            self.assertTrue(lvs["match"],lvs)
        for missing in ("gate","tap"):
            broken=deepcopy(c)
            if missing=="gate":
                broken["paths"].pop()
            else:
                del broken["vias"][1]  # N-well tap
            with self.subTest(missing=missing),tempfile.TemporaryDirectory() as tmp:
                result=engine.run(Path(tmp),broken,"lvs","manual",self.lib)
                self.assertFalse(result["lvs"]["match"])
                self.assertEqual(result["drc"]["count"]>0,missing=="tap")

    def test_contact_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,"CELLS",Path(tmp)),patch.object(server,"RUNS",Path(tmp)/"runs"):
            for kind in pcell.KINDS:
                server.process("save",dict(name=kind,cell=self.lib[kind]))
            c=deepcopy(self.inv)
            for field in ("instances","placements"):
                c[field][0]["params"]["bodyContact"]=False
                c[field][1]["params"]["gateContact"]=False
            server.process("save",dict(name="mixed",cell=c))
            state=server.process("open",dict(name="mixed"))
            self.assertEqual(state["cell"],c)
            self.assertIn("_pmos_w160_l18_f3_nb",state["layouts"])
            self.assertIn("_nmos_w120_l18_f4_ng",state["layouts"])
            primitive=deepcopy(self.lib["inv"])
            primitive["devices"][1].update(bodyContact=False,gateContact=False,nf=3)
            state=server.process("save",dict(name="raw",cell=primitive))
            key=pcell.key("nmos",pcell.params(primitive["devices"][1]))
            self.assertTrue(key.endswith("_nb_ng"))
            self.assertIn(key,state["layouts"])

    def test_boundary_geometry(self):
        for kind in pcell.KINDS:
            for w,l,nf in ((.42,.15,1),(.43,.16,5),(10,8,16)):
                params=dict(w=w,l=l,nf=nf)
                doc=pcell.device_cell(kind,params,self.lib[kind])
                with self.subTest(kind=kind,**params),tempfile.TemporaryDirectory() as tmp:
                    folder=Path(tmp)
                    r=engine.run(folder,doc,"lvs",kind,self.lib)
                    self.assertEqual(r["drc"]["count"],0)
                    self.assertTrue(r["lvs"]["match"],r["lvs"])
                    net=(folder/"extracted.spice").read_text()
                    self.assertEqual(net.count(f"sky130_fd_pr__{kind[0]}fet_01v8"),nf)

    def test_independent_and_repeated_variants(self):
        a=dict(w=.42,l=.15,nf=2)
        b=dict(w=2.7,l=.5,nf=5)
        items=[dict(name=f"X{i}",cell="nmos",x=i*1200,y=0,params=p)
               for i,p in enumerate((a,b,a))]
        cell=dict(self.inv,placements=items,labels=[],paths=[])
        before=deepcopy(cell)
        parent=dict(cell,placements=[dict(name="Xtop",cell="leaf",x=10,y=20)])
        children=hierarchy.resolve("top",parent,dict(self.lib,leaf=cell),True)
        _,masks=pcell.expand(parent,children,True)
        self.assertEqual({*masks},{"leaf","_nmos_w42_l15_f2","_nmos_w270_l50_f5"})
        self.assertEqual(cell,before)
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            r=engine.run(folder,cell,"drc","multi",self.lib)
            self.assertEqual(r["drc"]["count"],0)
            self.assertCountEqual(gds_uses(folder/"design.gds")["design"],
                                  ["hc__nmos_w42_l15_f2","hc__nmos_w270_l50_f5","hc__nmos_w42_l15_f2"])

    def test_roundtrip_and_preview(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,"CELLS",Path(tmp)),patch.object(server,"RUNS",Path(tmp)/"runs"):
            for kind in pcell.KINDS:
                server.process("save",dict(name=kind,cell=self.lib[kind]))
            s=server.process("save",dict(name="test",cell=self.inv))
            s["cell"]["instances"][0]["params"]=s["cell"]["placements"][0]["params"]=dict(w=.47,l=.25,nf=7)
            saved=server.process("save",s)
            opened=server.process("open",dict(name="test"))
            self.assertNotEqual(saved["revision"],s["revision"])
            self.assertEqual(opened["cell"],s["cell"])
            for i in opened["cell"]["placements"]:
                data=server.process("pcell",dict(name=i["cell"],params=i["params"]))
                self.assertEqual(opened["layouts"][data["key"]],data["layout"])
                self.assertEqual([r[:2] for r in data["layout"]["labels"]],[[k,"metal1"] for k in "DGSB"])

    def test_routed_multifinger_inverter(self):
        with tempfile.TemporaryDirectory() as tmp,tempfile.TemporaryDirectory() as fresh,tempfile.TemporaryDirectory() as post:
            folder=Path(tmp)
            r=engine.run(folder,self.inv,"all","finger_inv",self.lib)
            self.assertEqual(r["drc"]["count"],0)
            self.assertTrue(r["lvs"]["match"],r["lvs"])
            net=(folder/"extracted.spice").read_text()
            self.assertEqual(net.count("w=1.2 l=0.18"),4)
            self.assertEqual(net.count("w=1.6 l=0.18"),3)
            self.assertEqual(r["post"]["parasitics"]["count"],6)
            self.assertGreater(r["post"]["tphl"],r["sim"]["tphl"])
            for sim in (r["sim"],r["post"],engine.simulate(Path(post),self.inv,net)):
                self.assertGreater(sim["dc"][0][2],1.7)
                self.assertLess(sim["dc"][-1][2],.1)
                self.assertGreater(sim["tphl"],0)
                self.assertGreater(sim["tplh"],0)
            count,pins,lvs=readback(folder,Path(fresh))
            self.assertEqual(count,0)
            self.assertEqual(pins,{"IN","OUT","VDD","VSS"})
            self.assertTrue(lvs["match"],lvs)

    def test_schematic_device_import(self):
        sch=self.lib["inv"]
        devices=[dict(d,**i["params"],layoutName=i["name"])
                 for d,i in zip(sch["devices"],self.inv["instances"])]
        cell=dict(self.inv,devices=devices,pins=sch["pins"],wires=sch["wires"],instances=[])
        with tempfile.TemporaryDirectory() as tmp:
            r=engine.run(Path(tmp),cell,"lvs","imported",self.lib)
            self.assertEqual(r["drc"]["count"],0)
            self.assertTrue(r["lvs"]["match"],r["lvs"])

    def test_mismatched_finger_count(self):
        wrong=deepcopy(self.inv)
        wrong["placements"][0]["params"]["nf"]=4
        with tempfile.TemporaryDirectory() as tmp:
            r=engine.run(Path(tmp),wrong,"lvs","mismatch",self.lib)
            self.assertEqual(r["drc"]["count"],0)
            self.assertFalse(r["lvs"]["match"],r["lvs"])
