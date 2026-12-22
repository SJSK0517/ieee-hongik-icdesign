"""Corner sweeps use real models and independent simulation files."""
import csv
import tempfile
import unittest
import zipfile
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

import engine
import server
import sweep


class Sweep(unittest.TestCase):
    def test_grid_uses_actual_supply_and_temperature(self):
        cell=server.catalog()["finger_inv"]
        original=deepcopy(cell)
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)
            steps=[]
            data=engine.run(work,cell,"sweep","finger_inv",server.catalog(),corners=["tt"],
                            voltages=[1.98,1.62],temperatures=[125,-40],
                            progress=lambda *args:steps.append(args))["sweep"]
            self.assertEqual(cell,original)
            self.assertEqual(data["axes"],dict(corner=["tt"],vdd=[1.62,1.98],temp=[-40,125]))
            self.assertEqual(steps,[(k,"pre",i,4) for i,k in enumerate(data["keys"])])
            with zipfile.ZipFile(work/"corners.zip") as z:
                rows=list(csv.DictReader(z.read("corners.csv").decode().splitlines()))
                self.assertEqual(len(rows),4)
                for row in rows:
                    key=row["folder"]
                    v=float(row["vdd_v"])
                    temp=int(row["temperature_c"])
                    self.assertEqual(data["conditions"][key],dict(corner="tt",vdd=v,temp=temp))
                    deck=z.read(key+"/test.cir").decode()
                    self.assertIn(f".temp {temp}\n",deck)
                    self.assertIn(f"VAL={v/2} RISE=1",deck)
                    log=z.read(key+"/ngspice.log").decode()
                    self.assertRegex(log,rf"TEMP\s*=\s*{temp}[.]")
                    self.assertAlmostEqual(data["pre"][key]["dc"][-1][0],v)
                    self.assertEqual(data["pre"][key]["status"],"DONE")
                self.assertNotEqual(rows[0]["tphl_ps"],rows[1]["tphl_ps"])
                self.assertNotEqual(rows[0]["tphl_ps"],rows[2]["tphl_ps"])

    def test_invalid_grids_do_not_start_netlisting(self):
        cell=server.catalog()["inv"]
        with patch.object(engine,"netlist") as run:
            for vs,ts in [([],None),(None,[]),("1.8",None),([True],None),(None,[False]),
                          ([1.199],None),([1.99],None),([1.8,1.80],None),(None,[-41]),
                          (None,[126]),(None,[27,27]),(None,[float("nan")]),(None,["27\n.end"]),
                          (None,[1,2,3,4,5,6]),([1.5,1.8],[1,2,3,4,5])]:
                with self.subTest(vs=vs,ts=ts),self.assertRaises(ValueError):
                    engine.run(Path("."),cell,"sweep",voltages=vs,temperatures=ts)
            run.assert_not_called()
        self.assertEqual(len(sweep.conditions(sweep.axes(list(engine.CORNERS),1.8,
                                                       [1.62,1.8,1.98],[-40,27,125]))),45)

    def test_cancel_is_scoped_and_preserves_previous_result(self):
        cell=server.catalog()["inv"]
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,"CELLS",Path(tmp)), \
                patch.object(server,"RUNS",Path(tmp)/"runs"):
            item=server.process("save",dict(name="lab",cell=cell))
            args=dict(name="lab",revision=item["revision"],mode="sweep",corners=["tt"],job="here")
            def simulate(*args,**kwargs):
                return {"tphl":35,"tplh":45}
            with patch.object(engine,"simulate",simulate):
                old=server.process("run",args)
            folder=server.RUNS/"lab"
            saved={f:(folder/f).read_bytes() for f in server.SWEEP_FILES}
            def cancel(*args,**kwargs):
                self.assertFalse(server.stop_sweep({"job":"another"})["stopping"])
                self.assertTrue(server.stop_sweep({"job":"here"})["stopping"])
                return {"tphl":10,"tplh":9}
            with patch.object(engine,"simulate",side_effect=cancel) as mock:
                self.assertEqual(server.process("run",dict(args,temperatures=[-40,125])),{"stopped":True})
            self.assertEqual(mock.call_count,1)
            self.assertEqual(server.process("open",args)["results"],old["results"])
            self.assertFalse(server.SWEEP_PROGRESS)
            self.assertIsNone(server.ACTIVE_SWEEP)
            self.assertEqual({f:(folder/f).read_bytes() for f in saved},saved)

    def test_native_models_and_order(self):
        lib=server.catalog()
        cell=lib["finger_inv"]
        original=deepcopy(cell)
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)
            steps=[]
            result=engine.run(work,cell,"sweep_post","finger_inv",lib,corners=["ff","ss"],
                              progress=lambda *args:steps.append(args))
            self.assertEqual(cell,original)
            self.assertTrue(result["lvs"]["match"])
            self.assertEqual(steps,[("ss","pre",0,4),("ss","post",1,4),
                                    ("ff","pre",2,4),("ff","post",3,4)])
            data=result["sweep"]
            self.assertEqual(data["keys"],["ss","ff"])
            for side in ("pre","post"):
                self.assertGreater(data[side]["ss"]["tphl"],data[side]["ff"]["tphl"])
                self.assertAlmostEqual(data[side]["ss"]["tran"][-1][0],9)
                self.assertGreater(data[side]["ff"]["dc"][0][2],1.7)
            self.assertNotIn("sim",result)
            self.assertFalse((work/"test.cir").exists())
            with zipfile.ZipFile(work/"corners.zip") as z:
                self.assertIsNone(z.testzip())
                self.assertIn(b"sky130.lib.spice ss",z.read("ss/post.test.cir"))
                self.assertIn(b"sky130.lib.spice ff",z.read("ff/test.cir"))
                self.assertIn("ss/post.tran.raw",z.namelist())
                rows=list(csv.DictReader(z.read("corners.csv").decode().splitlines()))
                self.assertEqual(len(rows),4)
                self.assertEqual(float(rows[1]["tphl_ps"]),data["post"]["ss"]["tphl"])

    def test_pre_only_no_layout_and_partial_failure(self):
        cell=server.catalog()["inv"]
        cell.update(labels=[],rects=[])
        def simulate(folder,variant,net,post):
            key=variant["test"]["corner"]
            self.assertFalse(post)
            if key=="ss":
                raise ValueError("simulation failed")
            return {"tphl":None,"tplh":2.5,"tran":[[0,0,1],[1,1,0]]}
        with tempfile.TemporaryDirectory() as tmp,patch.object(engine,"simulate",simulate):
            work=Path(tmp)
            result=engine.run(work,cell,"sweep")
            self.assertNotIn("drc",result)
            data=result["sweep"]
            self.assertEqual(data["keys"],list(engine.CORNERS))
            self.assertNotIn("post",data)
            self.assertEqual(data["pre"]["ss"]["status"],"ERROR")
            self.assertEqual(data["pre"]["fs"]["values"],[None,2.5])
            self.assertEqual(cell["test"]["corner"],"tt")

    def test_unsafe_or_duplicate_corner_rejected_before_execution(self):
        cell=server.catalog()["inv"]
        with patch.object(engine,"netlist") as run:
            for keys in ([],["tt","tt"],"ss",["TT"],["../tmp"],[{}],["ss\n.end"]):
                with self.assertRaises(ValueError):
                    engine.run(Path("."),cell,"sweep",corners=keys)
            run.assert_not_called()

    def test_sequential_checks_exclude_failed_timing(self):
        check={"passed":True,"fallPs":[128,133],"risePs":[145],"samples":[
            {"value":1.73,"expected":1},{"value":1.69,"expected":1},{"value":.1,"expected":0}]}
        self.assertEqual(sweep.metrics({"check":check},"dff")["values"],[145,128])
        self.assertEqual(sweep.metrics({"check":check},"tg")["values"],[1.69,.1])
        check["passed"]=False
        self.assertEqual(sweep.metrics({"check":check},"dff"),{"status":"FAIL","values":[None,None]})

    def test_ordinary_results_survive_and_failed_retry_removes_old_csv(self):
        cell=server.catalog()["inv"]
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,"CELLS",Path(tmp)), \
                patch.object(server,"RUNS",Path(tmp)/"runs"):
            item=server.process("save",dict(name="lab",cell=cell))
            args=dict(name="lab",revision=item["revision"])
            with patch.object(engine,"run",return_value={"sim":{"tphl":5}}):
                server.process("run",dict(args,mode="sim"))
            def simulate(work,*args,**kwargs):
                for name in server.SWEEP_FILES:
                    (work/name).write_text("previous")
                return {"sweep":{"keys":["ss","ff"],"pre":{}}}
            with patch.object(engine,"run",simulate):
                saved=server.process("run",dict(args,mode="sweep"))
            self.assertEqual(saved["results"]["sim"]["tphl"],5)
            self.assertTrue(server.SWEEP_FILES.issubset(saved["files"]))
            with patch.object(engine,"run",return_value={"sweep":{"skipped":"LVS"},"lvs":{"match":False}}):
                retry=server.process("run",dict(args,mode="sweep_post"))
            self.assertNotIn("keys",retry["results"]["sweep"])
            self.assertFalse(server.SWEEP_FILES.intersection(retry["files"]))
            self.assertFalse(server.SWEEP_PROGRESS)
