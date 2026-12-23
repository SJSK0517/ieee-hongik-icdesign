"""Measured arcs, OpenSTA replay, and validity of derived downloads."""
import csv
import io
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import engine
import liberty
import server


def example(name="inv",slews=(10,100),loads=(5,20,80)):
    cell=engine.catalog(engine.BASE/"cells")[name]
    t=cell["test"]
    bench=t.get("bench","dc")
    dff=bench=="dff"
    pins={engine.pin_role(p,t):p[0] for p in cell["pins"]}
    cfg=dict(corner="ss",vdd=1.62,temp=-40,slews=list(slews),loads=list(loads))
    table=dict(config=cfg,source=pins["clock" if dff else "pulse"].lower(),
               output=pins["probe"].lower(),bench=bench,pre={})
    for i in range(len(slews)):
        for j in range(len(loads)):
            v=i*13+j*17+i*j
            table["pre"][f"r{i}c{j}"]=dict(
                rise=dict(trigger="rise" if dff else "fall",delay=v+32,transition=v+10),
                fall=dict(trigger="rise",delay=v+17,transition=v+6))
    return cell,table


class Liberty(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.work=Path(tmp.name)

    def test_negative_delays_and_measured_polarity(self):
        cell,t=example()
        t["pre"]["r0c0"]["rise"]["delay"]=-.125
        arc=liberty.describe("inv",cell,t)
        text=liberty.model(arc,t["config"],t["pre"],"pre")
        for item in ('function : "!IN"','negative_unate','-0.125, 49, 66','nom_temperature : -40',
                     'nom_voltage : 1.62','time_unit : "1ps"','capacitive_load_unit (1,ff)',
                     'slew_lower_threshold_pct_fall : 20','slew_upper_threshold_pct_rise : 80'):
            self.assertIn(item,text)
        self.assertNotIn("capacitance :",text)
        for p in t["pre"].values():
            p["rise"]["trigger"],p["fall"]["trigger"]="rise","fall"
        self.assertIn("positive_unate",liberty.model(arc,t["config"],t["pre"],"pre"))

    def test_bad_values_do_not_poison_the_other_view(self):
        cell,t=example()
        for bad in ({"error":"missing"},None,float("nan"),float("inf"),"bad polarity",0):
            with self.subTest(bad=bad),patch("shutil.which",return_value=None):
                t["post"]={**t["pre"]}
                if bad is None:
                    del t["post"]["r0c0"]
                elif isinstance(bad,dict):
                    t["post"]["r0c0"]=bad
                else:
                    p=t["post"]["r0c0"]
                    field="trigger" if isinstance(bad,str) else "transition"
                    t["post"]["r0c0"]={**p,"rise":{**p["rise"],field:bad}}
                info=liberty.publish(self.work,"inv",cell,t)
                self.assertEqual(info["pre"]["status"],"unverified")
                self.assertEqual(info["post"]["status"],"failed")
                self.assertTrue((self.work/"pre.lib").is_file())
                self.assertFalse((self.work/"post.lib").exists())

    def test_no_arbitrary_commands_or_fake_success(self):
        cell,t=example()
        with self.assertRaises(ValueError):
            liberty.describe("inv;exit",cell,t)
        t["output"]="OUT[exit]"
        with self.assertRaises(ValueError):
            liberty.describe("inv",cell,t)
        cell,t=example(slews=[10],loads=[5])
        with patch("shutil.which",return_value="sta"),patch("subprocess.run") as run:
            run.return_value.returncode=0
            for log in ("","HIC 10 5 32 17 10 5","HIC 10 5 32 17 NaN 6",
                        "Error: invalid\nHIC 10 5 32 17 10 6","HIC 10 6 32 17 10 6"):
                run.return_value.stdout=log
                info=liberty.publish(self.work,"inv",cell,t)
                self.assertEqual(info["pre"]["status"],"failed")
                self.assertFalse((self.work/"pre.lib").exists())

    @unittest.skipUnless(shutil.which("sta"),"OpenSTA required")
    def test_native_opensta_interpolation_and_conditional_arcs(self):
        cases=(("inv",[10,100],[5,20,80],'function : "!IN"'),
               ("hier_dff",[10,100],[5,80],"timing_type : rising_edge"),
               ("hier_latch",[20,50],[3],'when : "CLK & !CLKB"'),
               ("tg",[25],[5,80],'when : "EN & !ENB"'),("nand2",[30],[5],'when : "B"'))
        for name,slews,loads,expected in cases:
            with self.subTest(name=name):
                cell,t=example(name,slews,loads)
                if name in ("tg","hier_latch"):
                    for p in t["pre"].values():
                        p["rise"]["trigger"],p["fall"]["trigger"]="rise","fall"
                info=liberty.publish(self.work,name,cell,t)["pre"]
                self.assertEqual(info["status"],"verified",info)
                self.assertLessEqual(info["maxError"],.01)
                self.assertEqual(info["grid"],len(slews)*len(loads))
                with zipfile.ZipFile(self.work/"opensta.zip") as z:
                    self.assertIn(expected,z.read("pre/pre.lib").decode())
                    rows=list(csv.reader(io.StringIO(z.read("pre/comparison.csv").decode())))
                    self.assertEqual(len(rows),1+4*(info["grid"]+info["midpoints"]))
                    self.assertIn(b"HIC ",z.read("pre/opensta.log"))
                    if name=="hier_dff":
                        self.assertEqual(info["midpoints"],1)
                        self.assertNotIn(b"setup_rising",z.read("pre/pre.lib"))

    def test_reuse_saved_table_rename_and_invalidation(self):
        data=self.work
        with patch.multiple(server,DATA=data,CELLS=data/"cells",RUNS=data/"results"), \
                patch("shutil.which",return_value=None),patch.object(engine,"run") as run:
            server.initialize()
            cell,t=example("finger_inv")
            name="finger_inv"
            rev=server.process("open",dict(name=name))["revision"]
            folder=server.RUNS/name
            folder.mkdir(parents=True)
            server.store(folder/"status.json",dict(revision=rev,results={"table":t}))
            request=dict(name=name,revision=rev,tableId=server.revision(t))
            with self.assertRaises(ValueError):
                server.process("liberty",{**request,"tableId":"stale"})
            out=server.process("liberty",request)
            self.assertIn("pre.lib",out["files"])
            self.assertEqual(out["results"]["table"],t)
            self.assertIn(b"cell (finger_inv)",server.model_download(name,"pre.lib"))
            new=server.process("rename",{**request,"newName":"my_inv"})
            self.assertNotIn("pre.lib",new["files"])
            self.assertIsNone(server.model_download("my_inv","pre.lib"))
            request.update(name="my_inv",revision=new["revision"])
            server.process("liberty",request)
            run.assert_not_called()
            self.assertIn(b"cell (my_inv)",server.model_download("my_inv","pre.lib"))
            run.return_value={"table":{"skipped":"LVS"}}
            latest=server.process("run",{**request,"mode":"table_post"})
            self.assertFalse(liberty.EXPORTS.intersection(latest["files"]))
            self.assertNotIn("liberty",latest["results"])
            self.assertIsNone(server.model_download("my_inv","pre.lib"))
