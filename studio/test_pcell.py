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
                    dict(nf=17),dict(extra=1)):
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
            for sim in (r["sim"],engine.simulate(Path(post),self.inv,net)):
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
