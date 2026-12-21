"""Check via arrays and multilayer connections through native SKY130A extraction."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import engine
import server
from test_layout import readback


class Vias(unittest.TestCase):
    def setUp(self):
        self.lib=server.catalog()
        self.inv=self.lib["path_inv"]
        self.via=dict(type="via1",x=120,y=-60,cols=2,rows=1)

    def test_geometry_and_limits(self):
        self.assertEqual(list(engine.via_rects(self.via)),[
            ["metal1",73,-82,167,-38],["metal2",73,-82,167,-38],
            ["via1",81,-74,109,-46],["via1",131,-74,159,-46]])
        for bad in (dict(type="unknown"),dict(x=2.5),dict(rows=True),dict(cols=9),
                    dict(y=20000),dict(rows=0),dict(extra=1)):
            with self.subTest(bad=bad),self.assertRaises(ValueError):
                engine.validate(dict(self.inv,vias=[dict(self.via,**bad)]))
        for vias in ("via1",[{}],[self.via]*601,[dict(self.via,rows=8,cols=8)]*38):
            with self.assertRaises(ValueError):
                engine.validate(dict(self.inv,vias=vias))

    def test_body_tap_geometry(self):
        via=dict(self.via,type="psubdiffcont",x=0,y=0)
        self.assertEqual(list(engine.via_rects(via)),[
            ["locali",-48,-23,48,23],["metal1",-47,-22,47,22],["psubdiff",-54,-29,54,29],
            ["psubdiffcont",-35,-10,-15,10],["viali",-35,-10,-15,10],
            ["psubdiffcont",15,-10,35,10],["viali",15,-10,35,10]])
        with self.assertRaises(ValueError):
            engine.validate(dict(self.inv,vias=[dict(via,rows=8,cols=8)]*19))
        taps=[dict(via,type="nsubdiffcont",rows=8,cols=8),dict(via,x=800)]
        cell=dict(self.inv,placements=[],paths=[],labels=[],vias=taps,rects=[["nwell",-260,-260,260,260]])
        with tempfile.TemporaryDirectory() as tmp:
            r=engine.run(Path(tmp),cell,"drc","taps",self.lib)
            self.assertEqual(r["drc"]["count"],0,r["drc"])

    def test_via_only_child_save_reopen_and_move(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,"CELLS",Path(tmp)),patch.object(server,"RUNS",Path(tmp)/"runs"):
            child=dict(self.inv,devices=[],instances=[],paths=[],rects=[],placements=[],
                       pins=[],wires=[],labels=[],vias=[self.via])
            server.process("save",dict(name="cut",cell=child))
            parent=dict(child,vias=[],placements=[dict(name="X1",cell="cut",x=0,y=0)])
            saved=server.process("save",dict(name="parent",cell=parent))
            opened=server.process("open",dict(name="cut"))
            self.assertEqual(opened["cell"]["vias"],[self.via])
            self.assertEqual(saved["layouts"]["cut"]["rects"],list(engine.via_rects(self.via)))
            opened["cell"]["vias"][0]["x"]+=100
            server.process("save",opened)
            self.assertNotEqual(saved["revision"],server.process("open",dict(name="parent"))["revision"])

    def test_array_drc(self):
        vias=[dict(self.via,x=2000*i,y=y,type=kind,rows=n,cols=n)
              for i,kind in enumerate(engine.VIA["cuts"]) for y,n in ((0,1),(2000,8))]
        cell=dict(self.inv,placements=[],paths=[],labels=[],vias=vias)
        with tempfile.TemporaryDirectory() as tmp:
            result=engine.run(Path(tmp),cell,"drc","array",self.lib)
            self.assertEqual(result["drc"]["count"],0,result["drc"])

    def routed(self,layer,cuts):
        cell=deepcopy(self.inv)
        # Move the crossover outside the devices so even a poly bridge has clearance.
        cell["paths"][4:]=[
            dict(layer="metal1",width=40,points=[[220,200],[220,300],[350,300]]),
            dict(layer=layer,width=engine.VIA["widths"][layer],points=[[350,300],[350,510]]),
            dict(layer="metal1",width=40,points=[[350,510],[220,510],[220,650]])]
        cell["labels"][1]=["OUT","metal1",290,510]
        cell["vias"]=[dict(type=k,x=350,y=y,rows=1,cols=1) for y in (300,510) for k in cuts]
        return cell

    def test_via_lvs_and_gds(self):
        for layer,cuts in (("locali",["viali"]),("poly",["viali","polycont"]),
                           ("metal2",["via1"]),("metal3",["via1","via2"]),
                           ("metal4",["via1","via2","via3"]),("metal5",["via1","via2","via3","via4"])):
            cell=self.routed(layer,cuts)
            with self.subTest(layer=layer),tempfile.TemporaryDirectory() as tmp,tempfile.TemporaryDirectory() as fresh:
                result=engine.run(Path(tmp),cell,"lvs","bridge",self.lib)
                self.assertEqual(result["drc"]["count"],0,result["drc"])
                self.assertTrue(result["lvs"]["match"],result["lvs"])
                count,pins,lvs=readback(Path(tmp),Path(fresh))
                self.assertEqual(count,0)
                self.assertEqual(pins,{"IN","OUT","VDD","VSS"})
                self.assertTrue(lvs["match"],lvs)

    def test_missing_via_is_open(self):
        cuts=["via1","via2","via3","via4"]
        for i,cut in enumerate(cuts):
            with self.subTest(missing=cut),tempfile.TemporaryDirectory() as tmp:
                cell=self.routed("metal5",cuts)
                del cell["vias"][i]
                result=engine.run(Path(tmp),cell,"lvs","bridge",self.lib)
                self.assertEqual(result["drc"]["count"],0,result["drc"])
                self.assertFalse(result["lvs"]["match"])

    def test_upper_metal_widths(self):
        for layer in ("metal3","metal4","metal5"):
            for delta in (0,-1):
                with self.subTest(layer=layer,delta=delta),tempfile.TemporaryDirectory() as tmp:
                    path=dict(layer=layer,width=engine.VIA["minWidths"][layer]+delta,points=[[0,0],[500,0]])
                    cell=dict(self.inv,placements=[],paths=[path],labels=[])
                    result=engine.run(Path(tmp),cell,"drc","width",self.lib)
                    self.assertEqual(result["drc"]["count"]==0,delta==0,result["drc"])

    def test_live_spacing_thresholds_match_magic(self):
        # In each row place a pair exactly at the UI limit, then one grid unit closer.
        rules=engine.VIA
        for delta in (0,-1):
            paths,vias,rects=[],[],[]
            for i,(layer,gap) in enumerate(rules["spacing"].items()):
                w=max(60,rules["widths"][layer])
                for y in (i*1000,i*1000+w+gap+delta):
                    paths.append(dict(layer=layer,width=w,points=[[0,y],[500,y]]))
            for i,(kind,cut) in enumerate(rules["geometry"].items()):
                # A complete tap has both a licon and an mcon at each site.
                gap=cut["spacing"]
                if "tap" in cut:
                    gap=max(gap,rules["geometry"]["viali"]["spacing"])
                if cut.get("tap")=="nsubdiff":
                    rects.append(["nwell",1400,i*1000-100,1700,i*1000+100])
                for x in (1500,1500+cut["paint"]+gap+delta):
                    vias.append(dict(type=kind,x=x,y=i*1000,cols=1,rows=1))
            cell=dict(self.inv,placements=[],labels=[],paths=paths,vias=vias,rects=rects)
            with self.subTest(delta=delta),tempfile.TemporaryDirectory() as tmp:
                drc=engine.run(Path(tmp),cell,"drc","spacing",self.lib)["drc"]
                if not delta:
                    self.assertEqual(drc["count"],0,drc)
                else:
                    rows={(x>1000,round(y/1000)) for issue in drc["issues"]
                          for x,y,_,_ in [issue["box"]] if "spacing" in issue["reason"].lower()}
                    self.assertEqual(rows,{(False,i) for i in range(len(rules["spacing"]))}|
                                          {(True,i) for i in range(len(rules["geometry"]))},drc)

    def test_tap_diffusion_spacing(self):
        for delta in (0,-1):
            vias=[]
            for i,(tap,gap) in enumerate(engine.VIA["tapSpacing"].items()):
                kind=tap+"cont"
                size=engine.VIA["geometry"][kind]["pads"][2]
                for x in (0,size+gap+delta):
                    vias.append(dict(type=kind,x=x,y=500 if tap=="nsubdiff" else 0,rows=1,cols=1))
            cell=dict(self.inv,placements=[],paths=[],labels=[],vias=vias,rects=[["nwell",-100,400,200,600]])
            with self.subTest(delta=delta),tempfile.TemporaryDirectory() as tmp:
                drc=engine.run(Path(tmp),cell,"drc","spacing",self.lib)["drc"]
                if not delta:
                    self.assertEqual(drc["count"],0,drc)
                else:
                    rows={round(e["box"][1]/500) for e in drc["issues"] if "diff/tap.3" in e["reason"]}
                    self.assertEqual(rows,{0,1},drc)
