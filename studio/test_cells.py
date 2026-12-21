"""Cell operations, named volume startup and design backup, in an isolated library."""
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import server


class CellManagement(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        data=Path(tmp.name)
        self.cells=data/"cells"
        paths=patch.multiple(server,DATA=data,CELLS=self.cells,RUNS=data/"results")
        paths.start()
        self.addCleanup(paths.stop)
        server.initialize()

    def fetch(self,name):
        return server.process("open",dict(name=name))

    def change(self,action,name,**options):
        return server.process(action,dict(name=name,revision=self.fetch(name)["revision"],**options))

    def test_generated_layout_check_does_not_save(self):
        state=self.fetch("hier_dff")
        candidate=state["cell"]
        candidate["placements"][0]["x"]+=100
        before=(self.cells/"hier_dff.json").read_bytes()
        request=dict(name="hier_dff",revision=state["revision"],cell=candidate)
        self.assertTrue(server.process("check_layout",request)["valid"])
        with self.assertRaises(ValueError):
            server.process("check_layout",{**request,"revision":"stale"})
        candidate["placements"][0]["cell"]="hier_dff"
        with self.assertRaises(ValueError):
            server.process("check_layout",request)
        candidate["placements"][0]["cell"]="hier_latch"
        candidate["placements"][0]["x"]=20001
        with self.assertRaises(ValueError):
            server.process("check_layout",request)
        self.assertEqual((self.cells/"hier_dff.json").read_bytes(),before)

    def test_hierarchical_rename(self):
        original=self.fetch("inv")
        parent=self.fetch("hier_dff")
        before=server.catalog()
        renamed=self.change("rename","inv",newName="inverter_lab")
        self.assertEqual(renamed["symbols"]["inverter_lab"],original["symbols"]["inv"])
        self.assertFalse((self.cells/"inv.json").exists())
        self.assertNotEqual(parent["revision"],self.fetch("hier_dff")["revision"])
        for name,cell in before.items():
            if server.references(cell,"inv"):
                current=self.fetch(name)["cell"]
                self.assertFalse(server.references(current,"inv"))
                self.assertTrue(server.references(current,"inverter_lab"))
        server.initialize()
        self.assertFalse((self.cells/"inv.json").exists())
        self.assertIn(server.process("open",dict(name="inv",fallback=True))["name"],renamed["cells"])

    def test_delete_restore_and_backup(self):
        original=self.fetch("finger_inv")
        folder=server.RUNS/"finger_inv"
        folder.mkdir(parents=True)
        (folder/"test.cir").write_text("sample")
        after=self.change("delete","finger_inv")
        self.assertNotIn("finger_inv",after["cells"])
        self.assertFalse(folder.exists())
        server.initialize()
        with zipfile.ZipFile(io.BytesIO(server.project_archive())) as backup:
            self.assertNotIn("cells/finger_inv.json",backup.namelist())
            self.assertEqual(json.loads(backup.read("cells/inv.json")),self.fetch("inv")["cell"])
            self.assertTrue(all(n.startswith("cells/") and ".trash" not in n for n in backup.namelist()))
        # A working library can already contain unrelated deleted cells.
        saved,=[item for item in after["trash"] if item not in original["trash"]]
        self.assertEqual(saved["name"],"finger_inv")
        with self.assertRaises(ValueError):
            server.process("restore",dict(saved,id="../invalid"))
        restored=server.process("restore",saved)
        self.assertEqual(original["cell"],restored["cell"])
        self.assertEqual((folder/"test.cir").read_text(),"sample")
        self.assertEqual(restored["trash"],original["trash"])

    def test_conflicts_and_referenced_cells(self):
        state=self.fetch("inv")
        for command in [dict(name="inv",action="delete"),dict(name="nmos",action="delete"),
                        dict(name="nand2",action="rename",newName="INV"),
                        dict(name="nand2",action="rename",newName="../outside")]:
            with self.subTest(command=command),self.assertRaises(ValueError):
                self.change(**command)
        with self.assertRaises(ValueError):
            server.process("delete",dict(name="nand2",revision="old"))
        self.assertEqual(state["revision"],self.fetch("inv")["revision"])
        # A reference in layout alone is still a parent.
        c=self.fetch("path_inv")["cell"]
        c["placements"]=[dict(name="XN1",cell="nand2",x=0,y=0)]
        server.process("save",dict(name="layout_parent",cell=c))
        with self.assertRaisesRegex(ValueError,"layout_parent"):
            self.change("delete","nand2")
        self.change("rename","nand2",newName="renamed")
        self.assertEqual(self.fetch("layout_parent")["cell"]["placements"][0]["cell"],"renamed")

    def test_renamed_child_of_trashed_parent(self):
        parent=self.fetch("hier_dff")["cell"]
        self.assertTrue(server.references(parent,"hier_latch"))
        item=self.change("delete","hier_dff")["trash"][0]
        self.change("rename","hier_latch",newName="latch_lab")
        restored=server.process("restore",item)
        for field in ("placements","instances"):
            names={i["cell"] for i in restored["cell"][field]}
            self.assertIn("latch_lab",names)
            self.assertNotIn("hier_latch",names)

    def test_rename_rolls_back_partial_write(self):
        before={p.name:p.read_bytes() for p in self.cells.glob("*.json")}
        real=server.store
        def partial(path,data):
            if path.name=="hier_latch.json":
                raise OSError("simulated write error")
            return real(path,data)
        with patch.object(server,"store",partial),self.assertRaises(OSError):
            self.change("rename","inv",newName="other")
        self.assertEqual(before,{p.name:p.read_bytes() for p in self.cells.glob("*.json")})
