"""Isolated synthetic Cink UI demo. No production imports or network connections."""
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pathlib import Path
import time
import uuid
from copy import deepcopy

app = FastAPI()
ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "app" / "react-static"
app.mount("/static", StaticFiles(directory=ROOT / "app" / "static"), name="static")
app.mount("/ui-assets", StaticFiles(directory=STATIC, check_dir=False), name="ui-assets")
sources = [
    dict(id="demo-sftp", name="Studio archive", protocol="sftp", host="archive.example.test", port=22, username="studio", path="/projects"),
    dict(id="demo-webdav", name="Review workspace", protocol="webdav", host="review.example.test", port=443, username="review", path="/media"),
]
mounts = [dict(id="media", path="/media", available=True), dict(id="downloads", path="/downloads", available=True), dict(id="archive", path="/archive", available=True)]
directories = [
    dict(id="dir-1", name="Working projects", mount="media", path="/Projects"),
    dict(id="dir-2", name="Archive projects", connection_id="demo-sftp", path="/projects"),
    dict(id="dir-3", name="Review uploads", connection_id="demo-webdav", path="/media"),
]
jobs = [
    dict(id="job-1", name="Project archive", source_directory="dir-1", dest_directory="dir-2", source_mount="media", source_path="Projects", dest_connection="demo-sftp", dest_path="projects", enabled=True, sync_mode="one_way", interval=3600),
    dict(id="job-2", name="Review delivery", source_directory="dir-1", dest_directory="dir-3", source_mount="media", source_path="Projects", dest_connection="demo-webdav", dest_path="media", enabled=False, sync_mode="two_way"),
    dict(id="job-3", name="Daily renders", source_directory="dir-1", dest_directory="dir-2", source_mount="media", source_path="Renders", dest_connection="demo-sftp", dest_path="renders", enabled=True, sync_mode="one_way", interval=86400),
    dict(id="job-4", name="Delivery mirror", source_directory="dir-3", dest_directory="dir-1", source_connection="demo-webdav", source_path="media", dest_mount="media", dest_path="Deliveries", enabled=False, sync_mode="one_way"),
    dict(id="job-5", name="Project review sync", source_directory="dir-2", dest_directory="dir-3", source_connection="demo-sftp", source_path="projects", dest_connection="demo-webdav", dest_path="media", enabled=True, sync_mode="two_way", interval=7200),
]
now = time.time()
runs = [dict(id=f"run-{i}", job_id=jobs[i % 2]["id"], status=s, start=now-i*1800, end=now-i*1800+75,
             files=18+i*3, skipped=9+i) for i,s in enumerate(["success","success","error","analyzed","cancelled","success","interrupted"],1)]
def enrich_run(run):
    count=run.get("files",24)
    skipped=run.get("skipped",10)
    size=384*1024*1024
    start=run["start"]
    samples=[int(4*1024*1024*(0.8+0.2*__import__("math").sin(i*.4))) for i in range(60)]
    entries=[dict(path=f"Projects/Scene {i+1:02}/render.exr",directory=False,size=12*1024*1024,status="Transferred") for i in range(min(count,5))]
    entries += [dict(path=f"Projects/Scene {i+1:02}/notes.txt",directory=False,size=2048,status="Skipped") for i in range(min(skipped,3))]
    progress=dict(start=start,elapsed=75,speed=0,average_speed=size/75,overall_speed=size/75,
        transfer_seconds=75,samples=samples,completed=count+skipped,files=count+skipped,
        bytes_done=size,bytes_planned=size,bytes_total=size*2,folders=4,
        transferred_files=count,skipped_files=skipped,failed_files=int(run["status"]=="error"),
        phase="Completed",items=entries,storage=dict(volumes=[dict(path="/archive",
        required_bytes=size,available_bytes=500*1024**3,reserve_bytes=1024**3,sufficient=True)]))
    summary=dict(downloaded=count,skipped=skipped,errors=int(run["status"]=="error"),conflicts=0)
    logs="Demo run started.\nSource scan completed.\nTransfer finished.\nDemo run status: "+run["status"]
    return {**run,"summary":{**summary,"progress":progress},"logs":logs}
runs=[enrich_run(run) for run in runs]
items = {
    "": [dict(name="Projects",is_directory=True),dict(name="Deliveries",is_directory=True),dict(name="README.txt",is_directory=False,size=348)],
    "Projects": [dict(name="Scene 01",is_directory=True),dict(name="shot-list.csv",is_directory=False,size=2048)],
}
filesystems = {("local","media"):items,
    ("local","downloads"):{"":[dict(name="Incoming",is_directory=True),dict(name="notes.txt",is_directory=False,size=42)]},
    ("local","archive"):{"":[dict(name="Archive",is_directory=True)]}}
for source in sources:
    filesystems[("remote",source["id"]) ]={"":[dict(name="Projects",is_directory=True),dict(name="manifest.txt",is_directory=False,size=1240)]}
transfer_states = {}
approved_hosts = set()
contents = {}
def demo_location(loc):
    key=(loc.get("kind"),loc.get("id"))
    path=str(loc.get("path","")).strip("/")
    if key not in filesystems or any(p in (".","..") for p in path.split("/")):
        raise ValueError("Unknown demo location")
    return key,path
def demo_writable(key):
    return key in (("local","media"),("local","downloads"))
def directory_values(data):
    name=str(data.get("name","")).strip()
    mount=data.get("mount") or None
    connection=data.get("connection_id") or None
    if not name or len(name)>100 or bool(mount)==bool(connection):
        raise ValueError("Enter a name and choose one storage source.")
    key=("local",mount) if mount else ("remote",connection)
    if key not in filesystems: raise ValueError("Storage source not found.")
    path=str(data.get("path","")).strip("/")
    if "\\" in path or any(part in (".","..") for part in path.split("/")):
        raise ValueError("Choose a path inside the source root.")
    if mount and path:
        parent,_,base=path.rpartition("/")
        if not any(i["name"]==base and i["is_directory"] for i in filesystems[key].get(parent,[])):
            raise ValueError("Choose a local folder.")
    return dict(name=name,mount=mount,connection_id=connection,path=path)
settings = dict(timezone="UTC",idle_minutes=30,clock_hours="24",clock_date="short",dashboard_show_manual=True,
                critical_verification=True, version="1.0.7.01-demo", avatar=None,
                profile=dict(display_name="Demo Operator",email="demo@example.test"),
                notifications={"telegram":dict(enabled=True,configured=True,target="Demo channel",url=""),
                               "gotify":dict(enabled=False,configured=False,target="",url="https://notify.example.test")},
                notification_types=["success","error","analyzed","backup_success"])
backup_config = dict(enabled=True,frequency="daily",time="03:00",weekday=0,month_day=1,retention=7)

@app.get("/health")
def health():
    return {"status":"ok","version":"1.0.7.01-demo"}

@app.get("/ui-config.json")
def config():
    return {"pages":["dashboard","sync","directories","sources","files","settings"]}

@app.get("/ui/{page}")
def ui(page:str):
    return FileResponse(STATIC / "index.html")

@app.get("/")
def home():
    return FileResponse(STATIC / "index.html")

@app.api_route("/api/{route:path}", methods=["GET","POST","PUT","DELETE"])
async def api(route:str, request:Request):
    method=request.method
    q=request.query_params
    if route=="auth/session": return dict(authenticated=True,mfa_required=False,mfa_enabled=True,username="demo")
    if route=="status":
        return dict(active=[],progress={},timezone="UTC",traffic=[int(18000+12000*abs(__import__("math").sin(i*.42))) for i in range(60)])
    if route=="dashboard":
        keys=["success","error","analyzed","cancelled","interrupted"]
        totals={k:sum(r["status"]==k for r in runs) for k in keys}
        buckets=[dict(label=f"{i*3:02}:00",success=(i+1)%4,error=int(i==3),analyzed=int(i==2),cancelled=int(i==5),interrupted=int(i==6)) for i in range(8)]
        return dict(totals=totals,buckets=buckets,files=sum(r.get("files",0) for r in runs),skipped=sum(r.get("skipped",0) for r in runs),recent=runs)
    if route=="mounts": return mounts
    if route=="settings": return settings
    if route=="settings/resources": return dict(cpu_percent=12.4,memory_bytes=245000000,network_received_per_second=180000,network_sent_per_second=60000)
    if route=="settings/usage":
        return dict(runs=248,bytes=182536110080,files=12486)
    if route=="file-manager/sources":
        return ([dict(kind="local",id=m["id"],name=m["id"],protocol="local",available=m["available"],
                      writable=m["id"] in ("media","downloads")) for m in mounts] +
                [dict(id=s["id"],name=s["name"],protocol=s["protocol"],path=s["path"],
                      kind="remote",available=True,writable=False) for s in sources])
    if route=="file-manager/list":
        try:
            key,path=demo_location(q)
            return dict(items=filesystems[key].get(path,[]))
        except ValueError as exc: return JSONResponse({"detail":str(exc)},status_code=400)
    if route.startswith("file-manager/"):
        try:
            action=route.split("/")[1]
            if action in ("properties","text","download","preview") and method=="GET":
                key,path=demo_location(q)
                item=next((i for i in filesystems[key].get(path.rpartition("/")[0],[]) if i["name"]==path.rpartition("/")[2]),None)
                if not item: raise ValueError("Demo item not found")
                if action=="text": return dict(content=contents.get((key,path),"Synthetic demo document.\n"),revision="demo")
                if action in ("download","preview"):
                    return Response(contents.get((key,path),"Synthetic demo document.\n"),media_type="text/plain")
                return dict(item,path=path,modified=now)
            if action=="action" and method=="POST":
                data=await request.json()
                key,path=demo_location(data["source"])
                if not demo_writable(key): return JSONResponse({"detail":"Demo storage is read only."},status_code=403)
                operation=data["action"]
                name=data.get("name","")
                if operation=="mkdir" and name and "/" not in name and "\\" not in name and name not in (".",".."):
                    filesystems[key].setdefault(path,[]).append(dict(name=name,is_directory=True))
                    return {"ok":True}
                parent,_,basename=path.rpartition("/")
                listing=filesystems[key].get(parent,[])
                item=next((i for i in listing if i["name"]==basename),None)
                if operation=="delete" and data.get("confirm") and item:
                    listing.remove(item)
                    return {"ok":True}
                if operation=="rename" and item and name and "/" not in name and "\\" not in name and name not in (".",".."):
                    item["name"]=name
                    if path in filesystems[key]: filesystems[key][(parent+"/" if parent else "")+name]=filesystems[key].pop(path)
                    return {"ok":True}
                raise ValueError("This demo action is unavailable")
            if action=="transfers" and method=="POST":
                data=await request.json()
                dst,dest=demo_location(data["destination"])
                origins=[demo_location(loc) for loc in data["sources"]]
                if not demo_writable(dst) or (data["action"]=="move" and any(not demo_writable(k) for k,_ in origins)):
                    return JSONResponse({"detail":"Demo storage is read only."},status_code=403)
                entries=[]
                for key,path in origins:
                    parent,_,name=path.rpartition("/")
                    listing=filesystems[key].get(parent,[])
                    item=next((i for i in listing if i["name"]==name),None)
                    if not item: raise ValueError("Demo item not found")
                    target="/".join(filter(None,[dest,name]))
                    if key==dst and (target==path or dest==path or dest.startswith(path+"/")):
                        raise ValueError("Cannot transfer an item into itself")
                    if any(i["name"]==name for i in filesystems[dst].get(dest,[])):
                        raise ValueError("Destination already exists")
                    subtree={p:deepcopy(rows) for p,rows in filesystems[key].items()
                             if item["is_directory"] and (p==path or p.startswith(path+"/"))}
                    entries.append((key,path,target,listing,item,subtree))
                for key,path,target,listing,item,subtree in entries:
                    filesystems[dst].setdefault(dest,[]).append(deepcopy(item))
                    for p,rows in subtree.items(): filesystems[dst][target+p[len(path):]]=rows
                    for (content_key,content_path),value in list(contents.items()):
                        if content_key==key and (content_path==path or content_path.startswith(path+"/")):
                            contents[(dst,target+content_path[len(path):])]=value
                            if data["action"]=="move": del contents[(content_key,content_path)]
                    if data["action"]=="move":
                        listing.remove(item)
                        for p in subtree: filesystems[key].pop(p,None)
                tid=uuid.uuid4().hex
                total_files=sum((sum(not child["is_directory"] for rows in subtree.values() for child in rows)
                                 if item["is_directory"] else 1)
                                for _,_,_,_,item,subtree in entries)
                total_bytes=sum((sum(child.get("size",0) or 0 for rows in subtree.values() for child in rows if not child["is_directory"])
                                 if item["is_directory"] else item.get("size",0) or 0)
                                for _,_,_,_,item,subtree in entries)
                stamp=time.time()
                transfer_states[tid]=dict(id=tid,action=data["action"],status="success",phase="Completed",
                    current="",started=stamp,finished=stamp,files=total_files,files_done=total_files,
                    bytes_total=total_bytes,copied_bytes=total_bytes,work_bytes=total_bytes*3,
                    unknown_sizes=False,error=None,source_names=[loc["path"] for loc in data["sources"]],
                    destination=dest,speed_samples=[0]*60,elapsed=0,work_rate=0,percent=100,remaining=0)
                return {"id":tid}
            if action=="transfers" and method=="GET":
                tid=route.split("/")[2] if len(route.split("/"))>2 else None
                return transfer_states.get(tid,{}) if tid else list(transfer_states.values())
            if action=="text" and method=="PUT":
                data=await request.json()
                key,path=demo_location(data["location"])
                if not demo_writable(key): return JSONResponse({"detail":"Demo storage is read only."},status_code=403)
                contents[(key,path)]=str(data.get("content",""))
                return {"ok":True}
            if action=="upload" and method=="POST":
                key,path=demo_location(q)
                if not demo_writable(key): return JSONResponse({"detail":"Demo storage is read only."},status_code=403)
                name=q.get("name","")
                if not name or "/" in name or "\\" in name: raise ValueError("Invalid name")
                size=0
                async for chunk in request.stream():
                    size+=len(chunk)
                    if size>1048576: return JSONResponse({"detail":"Demo upload exceeds 1 MiB."},status_code=413)
                filesystems[key].setdefault(path,[]).append(dict(name=name,is_directory=False,size=size))
                return {"ok":True}
        except (ValueError,KeyError) as exc: return JSONResponse({"detail":str(exc)},status_code=400)
    if route=="runs": return runs
    if route.startswith("runs/"):
        return next((r for r in runs if r["id"]==route.split("/")[1]),{})
    if route=="providers":
        return {p:dict(list=True,read=True,destination=p=="local",compare_mtime=p in ("local","sftp","smb"),default_port=port)
                for p,port in dict(local=None,sftp=22,ftp=21,ftps=21,webdav=443,smb=445).items()}
    if route in ("ssh/inspect","ssh/approve") and method=="POST":
        data=await request.json()
        host=str(data.get("host","")).lower()
        port=data.get("port",22)
        if not host.endswith(".example.test"):
            return JSONResponse({"detail":"Only synthetic demo hosts are available."},status_code=400)
        fingerprint="SHA256:DEMO-ONLY-SSH-FINGERPRINT"
        if route=="ssh/approve":
            approved_hosts.add((host,port))
            return {"status":"approved"}
        approved=(host,port) in approved_hosts
        return dict(approved=approved,fingerprint=fingerprint,previous=fingerprint if approved else None)
    if route=="connections/browse" and method=="POST":
        data=await request.json()
        path=q.get("path","").strip("/")
        if path=="media" or path.startswith("media/"):
            path=path[len("media"):].strip("/")
        if any(part in (".","..") for part in path.split("/")):
            return JSONResponse({"detail":"Invalid demo path."},status_code=400)
        folders={"":["Projects","Deliveries"],"Projects":["Scene 01","Scene 02"],
                 "Projects/Scene 01":["Renders"],"Projects/Scene 02":[],
                 "Projects/Scene 01/Renders":[],"Deliveries":["Review"],"Deliveries/Review":[]}
        return dict(items=[dict(name=name,is_directory=True) for name in folders.get(path,[])])
    if route=="connections/test" and method=="POST":
        return dict(status="ok",entries=3,file_read=True)
    if route.startswith("connections/") and route.endswith("/files") and method=="GET":
        cid=route.split("/")[1]
        source=next((s for s in sources if s["id"]==cid),None)
        if not source: return JSONResponse({"detail":"Connection not found"},status_code=404)
        path=q.get("path","").strip("/")
        if any(part in (".","..") for part in path.split("/")):
            return JSONResponse({"detail":"Invalid demo path."},status_code=400)
        folders={"":["Projects","Deliveries"],"Projects":["Scene 01","Scene 02"],
                 "Projects/Scene 01":["Renders"],"Projects/Scene 02":[],
                 "Projects/Scene 01/Renders":[],"Deliveries":["Review"],"Deliveries/Review":[]}
        if path=="media" or path.startswith("media/"): path=path[len("media"):].strip("/")
        if path=="projects" and source["id"]=="demo-sftp": path=""
        return dict(items=[dict(name=name,is_directory=True,size=None,modified=now) for name in folders.get(path,[])])
    if route=="directories" or route.startswith("directories/"):
        if route=="directories" and method=="GET": return sorted(directories,key=lambda d:d["name"].casefold())
        parts=route.split("/")
        row=next((d for d in directories if len(parts)>1 and d["id"]==parts[1]),None)
        if len(parts)>1 and row is None: return JSONResponse({"detail":"Directory not found"},status_code=404)
        used=row and any(row["id"] in (j.get("source_directory"),j.get("dest_directory")) for j in jobs)
        if method=="DELETE" and row:
            if used: return JSONResponse({"detail":"Directory is used by a job"},status_code=409)
            directories.remove(row)
            return {"status":"deleted"}
        if method in ("POST","PUT"):
            try: values=directory_values(await request.json())
            except ValueError as exc: return JSONResponse({"detail":str(exc)},status_code=400)
            if method=="PUT" and row:
                if used and any(row.get(k)!=values[k] for k in ("mount","connection_id","path")):
                    return JSONResponse({"detail":"A job uses this directory. Change the job first."},status_code=409)
                row.update(values)
                return {"id":row["id"]}
            existing=next((d for d in directories if all((d.get(k) or None)==(v or None) for k,v in values.items())),None)
            if existing: return {"id":existing["id"]}
            did=uuid.uuid4().hex[:12]
            directories.append(dict(id=did,**values))
            return {"id":did}
        return JSONResponse({"detail":"Directory action unavailable"},status_code=405)
    if route in ("connections","directories","jobs"):
        collection={"connections":sources,"directories":directories,"jobs":jobs}[route]
        if method=="GET": return collection
        body=await request.json()
        body.pop("password",None)
        body["id"]=uuid.uuid4().hex[:12]
        collection.append(body)
        if route=="connections":
            filesystems[("remote",body["id"])]={"":[dict(name="Projects",is_directory=True)]}
        return dict(id=body["id"],status="saved")
    if route.split("/")[0] in ("connections","directories","jobs"):
        parts=route.split("/")
        collection={"connections":sources,"directories":directories,"jobs":jobs}[parts[0]]
        row=next((r for r in collection if r["id"]==parts[1]),None) if len(parts)>1 else None
        if not row: return JSONResponse({"detail":"Demo item not found"},status_code=404)
        if method=="DELETE":
            if parts[0]=="connections" and any(row["id"] in (j.get("source_connection"),j.get("dest_connection")) for j in jobs):
                return JSONResponse({"detail":"Connection is used by a job"},status_code=409)
            if parts[0]=="connections" and any(d.get("connection_id")==row["id"] for d in directories):
                return JSONResponse({"detail":"Connection is used by a directory"},status_code=409)
            collection.remove(row); return {"ok":True}
        if method=="PUT":
            data=await request.json()
            data.pop("password",None)
            row.update(data)
            return dict(id=row["id"],status="saved")
        if parts[0]=="connections" and len(parts)>2 and parts[2] in ("test","preview"):
            return dict(status="ok",entries=3,file_read=True)
        if len(parts)>2 and parts[2]=="run":
            runs.insert(0,enrich_run(dict(id=uuid.uuid4().hex[:12],job_id=row["id"],status="success",start=time.time(),end=time.time(),files=4,skipped=2)))
        return {"ok":True}
    if route=="logs": return [dict(ts=now-300,level="INFO",message="Project archive completed"),dict(ts=now-900,level="INFO",message="Workspace started")]
    if route=="logs/runs": return runs
    if route=="changelog": return dict(releases=[dict(version="1.0.7.01",summary="Synthetic demo")])
    if route=="settings/details":
        return dict(name="Cink",version="1.0.7.01-demo",schema_version=1,update_check_available=False,
                    update_install_available=False,records=dict(jobs=len(jobs),runs=len(runs),
                    connections=len(sources),directories=len(directories)),
                    disk=dict(total=500000000000,used=240000000000,free=260000000000))
    if route=="settings/backups" and method=="GET":
        return dict(settings=backup_config,directory="/demo/backups",
                    archives=[dict(name="cink-auto-demo.zip",size=32768,time=now-3600)])
    if route=="settings/backups" and method=="PUT":
        data=await request.json()
        backup_config.update({k:v for k,v in data.items() if k in backup_config})
        return dict(settings=backup_config)
    if route=="settings/notification-types" and method=="PUT":
        settings["notification_types"]=(await request.json()).get("types",[])
        return {"status":"saved"}
    if route=="settings/general" and method=="PUT":
        data=await request.json()
        settings.update({k:v for k,v in data.items() if k in ("timezone","idle_minutes","clock_hours","clock_date","dashboard_show_manual")})
        return {"status":"saved"}
    if route=="settings/profile" and method=="PUT":
        data=await request.json()
        settings["profile"].update({k:v for k,v in data.items() if k in ("display_name","email")})
        return {"status":"saved"}
    if route=="settings/avatar" and method=="PUT":
        data=await request.json()
        if data.get("action")=="reset": settings["avatar"]=None
        elif data.get("action")=="generate": settings["avatar"]={"seed":uuid.uuid4().hex}
        else: return JSONResponse({"detail":"Image upload unavailable in demo."},status_code=501)
        return {"avatar":settings["avatar"]}
    if route in ("settings/notifications/telegram","settings/notifications/gotify") and method=="PUT":
        data=await request.json()
        settings["notifications"][route.split("/")[-1]].update({k:v for k,v in data.items() if k in ("enabled","target","url")})
        return {"status":"saved"}
    return JSONResponse({"detail":"This action is unavailable in the isolated demo."},status_code=501)
