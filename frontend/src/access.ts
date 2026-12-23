export function canOpenPage(role:string|undefined,page:string,hash:string) {
 if(role==="admin")return true;
 if(role!=="general"&&role!=="network")return false;
 if(page==="users")return false;
 if(role==="general"&&["directories","sources"].includes(page))return false;
 if(page==="settings"&&hash&&!["#profile","#security","#theme"].includes(hash.toLowerCase()))return false;
 return true;
}

export function settingsTabsForRole(role:string|undefined) {
 return role==="admin"
  ? ["All settings","General","Profile","Notifications","Backups","Logs","Theme","App details","Changelog"]
  : role==="general"||role==="network"?["Profile","Theme"]:["Profile"];
}
