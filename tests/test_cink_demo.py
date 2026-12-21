import asyncio
import json
import unittest
from starlette.requests import Request
from scripts import cink_demo as demo

def call(route, method="GET"):
    query = b"kind=local&id=media" if route=="file-manager/list" else b""
    scope = {"type":"http","method":method,"path":"/api/"+route,"query_string":query,"headers":[]}
    result = asyncio.run(demo.api(route, Request(scope)))
    return result

class DemoTests(unittest.TestCase):
    def test_directory_contract(self):
        from unittest.mock import patch
        class DirectoryRequest:
            query_params={}
            def __init__(self,method,data=None): self.method,self.data=method,data
            async def json(self): return self.data
        with patch.object(demo,"directories",[]):
            data=dict(name="Demo folder",mount="media",connection_id=None,path="/Projects")
            create=lambda: asyncio.run(demo.api("directories",DirectoryRequest("POST",data)))
            did=create()["id"]
            self.assertEqual(create()["id"],did)
            data["name"]="Renamed folder"
            result=asyncio.run(demo.api("directories/"+did,DirectoryRequest("PUT",data)))
            self.assertEqual(result["id"],did)
            deleted=asyncio.run(demo.api("directories/"+did,DirectoryRequest("DELETE")))
            self.assertEqual(deleted["status"],"deleted")
            invalid=asyncio.run(demo.api("directories",DirectoryRequest("POST",dict(data,path="../outside"))))
            self.assertEqual(invalid.status_code,400)
        blocked=asyncio.run(demo.api("directories/dir-1",DirectoryRequest("DELETE")))
        self.assertEqual(blocked.status_code,409)

    def test_source_browse_and_test_contract(self):
        class DemoRequest:
            method="POST"
            query_params={}
            async def json(self): return dict(host="archive.example.test",protocol="sftp")
        browse=asyncio.run(demo.api("connections/browse",DemoRequest()))
        self.assertTrue(all(i["is_directory"] for i in browse["items"]))
        result=asyncio.run(demo.api("connections/demo-sftp/test",DemoRequest()))
        self.assertEqual(result["status"],"ok")
        self.assertIn("file_read",result)
        inspect=asyncio.run(demo.api("ssh/inspect",DemoRequest()))
        self.assertIn("fingerprint",inspect)

    def test_source_browse_nested_and_empty(self):
        class BrowseRequest:
            method="POST"
            def __init__(self,path): self.query_params={"path":path}
            async def json(self): return dict(protocol="webdav",path="/media/Projects")
        def browse(path):
            return asyncio.run(demo.api("connections/browse",BrowseRequest(path)))["items"]
        self.assertEqual([i["name"] for i in browse("/media/Projects")],["Scene 01","Scene 02"])
        self.assertEqual([i["name"] for i in browse("/media/Projects/Scene 01")],["Renders"])
        self.assertEqual(browse("/media/Projects/Scene 02"),[])

    def test_remote_directory_listing_contract(self):
        class ListingRequest:
            method="GET"
            def __init__(self,path): self.query_params={"path":path}
        def listing(path):
            return asyncio.run(demo.api("connections/demo-webdav/files",ListingRequest(path)))
        self.assertEqual([i["name"] for i in listing("/media/Projects")["items"]],["Scene 01","Scene 02"])
        self.assertEqual(listing("/media/Projects/Scene 02")["items"],[])
        self.assertEqual(listing("/../outside").status_code,400)

    def test_recursive_demo_transfer(self):
        from copy import deepcopy
        from unittest.mock import patch
        class TransferRequest:
            method="POST"
            query_params={}
            def __init__(self, action): self.action=action
            async def json(self):
                return dict(action=self.action,sources=[dict(kind="local",id="media",path="Source")],
                            destination=dict(kind="local",id="downloads",path=""))
        fixture={("local","media"):{"":[dict(name="Source",is_directory=True)],
                                    "Source":[dict(name="nested",is_directory=True)],
                                    "Source/nested":[dict(name="file.txt",is_directory=False)]},
                 ("local","downloads"):{"":[]}}
        with patch.object(demo,"filesystems",deepcopy(fixture)), patch.object(demo,"contents",{}):
            asyncio.run(demo.api("file-manager/transfers",TransferRequest("copy")))
            state=list(demo.transfer_states.values())[-1]
            self.assertEqual(state["status"],"success")
            self.assertEqual(state["files"],1)
            self.assertEqual(state["files_done"],1)
            self.assertEqual(state["percent"],100)
            self.assertEqual(state["source_names"],["Source"])
            self.assertEqual(len(state["speed_samples"]),60)
            self.assertTrue(demo.filesystems[("local","media")][""])
            self.assertEqual(demo.filesystems[("local","downloads")]["Source/nested"][0]["name"],"file.txt")
            demo.filesystems[("local","downloads")]={"":[]}
            asyncio.run(demo.api("file-manager/transfers",TransferRequest("move")))
            self.assertFalse(demo.filesystems[("local","media")][""])
            self.assertNotIn("Source/nested",demo.filesystems[("local","media")])

    def test_populated_read_endpoints(self):
        for route in ("connections","directories","jobs","runs","mounts"):
            self.assertTrue(call(route))
        dashboard = call("dashboard")
        self.assertGreater(dashboard["files"], 0)
        self.assertGreater(dashboard["skipped"], 0)
        self.assertTrue(call("file-manager/list")["items"])
        detail = call("runs/run-1")
        self.assertTrue(detail["summary"]["progress"]["items"])
        self.assertEqual(len(detail["summary"]["progress"]["samples"]), 60)
        self.assertTrue(detail["logs"])

    def test_ui_assets_and_isolation(self):
        response = call("settings/restore", "POST")
        self.assertEqual(response.status_code, 501)
        self.assertEqual(json.loads(response.body)["detail"], "This action is unavailable in the isolated demo.")

    def test_file_manager_source_contract(self):
        sources = call("file-manager/sources")
        self.assertIsInstance(sources, list)
        for source in sources:
            self.assertTrue({"kind","id","name","protocol","available"} <= source.keys())
            self.assertIsInstance(source["protocol"], str)
        self.assertEqual({s["id"] for s in sources if s["writable"]}, {"media","downloads"})

    @unittest.skipUnless((demo.STATIC / "index.html").exists(), "React build not present")
    def test_built_assets_exist(self):
        import re
        html = (demo.STATIC / "index.html").read_text(encoding="utf-8")
        asset = re.search(r'src="/ui-assets/([^"]+\.js)"', html).group(1)
        self.assertTrue((demo.STATIC / asset).is_file())

if __name__ == "__main__":
    unittest.main()
