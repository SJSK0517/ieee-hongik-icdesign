"""PVT timing regressions for signed constraints, independent trials and storage."""
import csv
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import engine
import server
import timing
import timing_grid


def example(value):
    return {"cases":{k:dict(safe=value,fail=value-2,nominal=200,maximum=220,status="bounded",trials=[])
                     for k in timing.CASES}}


class Grid(unittest.TestCase):
    def test_signed_worst_ties_and_incomplete_coverage(self):
        runs={"ss":example(-28),"tt":example(-4),"ff":example(-4),"fs":{"error":"transient"}}
        runs["tt"]["cases"]["setup_fall"]["status"]="invalid"
        for r in list(runs.values())[:3]:
            r["cases"]["hold_fall"]["status"]="nonmonotonic"
        results=timing_grid.worst(runs,list(runs))
        self.assertEqual(results["hold_rise"],dict(safe=-4,keys=["tt","ff"],valid=3,missing=1))
        self.assertEqual(results["setup_fall"],dict(safe=-4,keys=["ff"],valid=2,missing=2))
        self.assertEqual(results["hold_fall"],dict(safe=None,keys=[],valid=0,missing=4))

    def test_validate_all_axes_before_work(self):
        lib=server.catalog()
        opts=dict(corners=["tt"],voltages=[1.8],temperatures=[27],options={})
        with patch.object(engine,"netlist") as run:
            for change in (dict(corners=[]),dict(corners=["ff","ff"]),dict(corners=["unknown"]),
                           dict(temperatures=None),dict(voltages=[True]),dict(temperatures=[27,27]),
                           dict(voltages=[1.1]),dict(options={"vdd":1.8}),dict(options={"step":4}),
                           dict(corners=list(engine.CORNERS),voltages=[1.5,1.8],temperatures=list(range(5)))):
                with self.subTest(change=change),self.assertRaises(ValueError):
                    engine.run(Path("."),lib["hier_dff"],"timing_grid",**{**opts,**change})
            with self.assertRaises(ValueError):
                engine.run(Path("."),lib["inv"],"timing_grid",**opts)
            run.assert_not_called()

    def test_full_grid_single_preparation_errors_and_progress(self):
        lib=server.catalog()
        progress=[]
        def characterize(folder,cell,cfg,net,prepare,invoke,advance):
            advance(0)
            if cfg["corner"]=="tt" and folder.name=="post":
                raise ValueError("no waveform")
            advance(1)
            return example(cfg["temp"])
        with tempfile.TemporaryDirectory() as tmp,patch.object(engine,"netlist",return_value="pre") as build, \
                patch.object(timing,"characterize",side_effect=characterize), \
                patch.object(engine,"compare",return_value={"match":True}) as compare, \
                patch.object(engine,"extract",return_value={"count":0}) as extract, \
                patch.object(engine,"post_deck",return_value=("post",{})):
            work=Path(tmp)
            (work/"extracted.spice").write_text(".subckt design D Q CLK")
            grid=engine.run(work,lib["hier_dff"],"timing_grid_post","hier_dff",lib,
                            corners=list(engine.CORNERS),voltages=[1.62,1.8,1.98],temperatures=[-40,27,125],
                            options={},progress=lambda *args:progress.append(args))["timingGrid"]
            self.assertEqual([build.call_count,extract.call_count,compare.call_count],[1,1,1])
            self.assertEqual(len(grid["keys"]),45)
            self.assertEqual(grid["worst"]["pre"]["hold_rise"]["valid"],45)
            self.assertEqual(grid["worst"]["post"]["hold_rise"]["valid"],36)
            self.assertEqual(grid["post"]["tt_v0_t0"],{"error":"no waveform"})
            self.assertEqual(progress[-1][2:],(450,450))
            self.assertEqual([p[2] for p in progress],sorted(p[2] for p in progress))
            self.assertNotIn("trials",json.dumps(grid))
            with zipfile.ZipFile(work/"timinggrid.zip") as archive:
                self.assertIsNone(archive.testzip())
                rows=list(csv.DictReader(io.StringIO(archive.read("timinggrid.csv").decode())))
                self.assertEqual(len(rows),360)
                self.assertEqual(sum(int(r["worst_observed"]) for r in rows),4*(15+12))
                self.assertEqual(sum(r["boundary"]=="error" for r in rows),36)

    def test_preserve_exports_on_stop_and_reject_old_points(self):
        def cancel(*args):
            server.stop_sweep(dict(job="same"))
            args[-1](0)
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,"RUNS",Path(tmp)), \
                patch.object(engine,"netlist",return_value="net"):
            args=dict(name="hier_dff",mode="timing_grid",job="same",options={},corners=["tt","ss","ff"],
                      voltages=[1.8],temperatures=[27])
            args["revision"]=server.process("open",args)["revision"]
            with patch.object(timing,"characterize",return_value=example(10)):
                r=server.process("run",args)
            folder=server.RUNS/args["name"]
            before={f:(folder/f).read_bytes() for f in [*server.GRID_FILES,"status.json"]}
            point=dict(args,key="tt",run=r["results"]["timingGrid"]["run"])
            with patch.object(timing,"characterize",side_effect=cancel):
                self.assertEqual(server.process("run",args),{"stopped":True})
            self.assertTrue(all((folder/f).read_bytes()==data for f,data in before.items()))
            self.assertEqual(server.process("timing_point",point)["pre"],example(10))
            self.assertFalse(server.SWEEP_PROGRESS)
            for change in (dict(key="bad"),dict(run="old"),dict(revision="stale")):
                with self.assertRaises(ValueError):
                    server.process("timing_point",dict(point,**change))

    def test_native_grid_boundaries_and_files(self):
        lib=server.catalog()
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp)
            grid=engine.run(work,lib["hier_dff"],"timing_grid","hier_dff",lib,
                            corners=["ff","ss"],voltages=[1.8],temperatures=[27],
                            options={"step":8})["timingGrid"]
            self.assertEqual(grid["keys"],["ss","ff"])
            self.assertNotIn("post",grid)
            with zipfile.ZipFile(work/"timinggrid.zip") as z:
                records=list(csv.DictReader(io.StringIO(z.read("trials.csv").decode())))
                self.assertEqual(len(records),2*4*14)
                self.assertTrue(all(row["file"] in z.namelist() for row in records))
                self.assertEqual(z.read("timinggrid.csv"),(work/"timinggrid.csv").read_bytes())
                for k in grid["keys"]:
                    detail=json.loads(z.read(k+"/timing.json"))
                    self.assertEqual(detail["config"]["corner"],k)
                    for check,c in grid["pre"][k]["cases"].items():
                        self.assertEqual(c["safe"]-c["fail"],8)
                        self.assertEqual(c["safe"],detail["pre"]["cases"][check]["safe"])
            self.assertGreater(grid["pre"]["ss"]["cases"]["setup_rise"]["nominal"],
                               grid["pre"]["ff"]["cases"]["setup_rise"]["nominal"])
