import type {TourSample} from "./tourSample";
export type PreviewKind = "wizard"|"directory-actions";
export type TourStep = {target:string;title:string;description:string;optional?:boolean;group?:boolean;preview?:PreviewKind;fallback?:boolean;sample?:TourSample};
const step=(target:string,title:string,description:string):TourStep=>({target:'[data-tour="'+target+'"]',title,description});
const at=(target:string,title:string,description:string):TourStep=>({target,title,description,optional:target.startsWith(".")});
export const tours:Record<string,TourStep[]>={
 dashboard:[
  step("dashboard-intro","Welcome to your dashboard","The dashboard summarizes your sync workspace. Switch between Today and 7 days to see job totals, active runs, successes and failures for that period."),
  step("dashboard-activity","Activity and sync history","Sync activity and transfer speed show how work is progressing. Recent activity lists the latest runs, and Activity center opens detailed run history."),
  {target:'.workspace-header > button[aria-label="Global search"], .workspace-header > .notice-anchor, .workspace-header > #theme, .workspace-header > #profile-button, .workspace-header > #logout-button, .workspace-header > .cink-tour-help',group:true,title:"Workspace tools",description:"Use the header tools to search across the workspace, review notifications, open guided help, switch appearance, manage your profile or sign out."},
  at('[data-tour="navigation"]',"Workspace navigation","Use the menu button to collapse or expand navigation on desktop, or open the menu on mobile. Available areas depend on your role.")
 ],
 sync:[
  step("sync-overview","Welcome to sync operations","Create jobs that transfer changes between folders. Choose source and destination directories, select a sync mode, and configure a schedule for automatic runs."),
  step("sync-create","Create a sync job","Use New sync job to open the guided setup. Your saved jobs will appear in the list after you save."),
  {target:"",preview:"wizard",title:"Job creation wizard",description:"Name the job and choose Copy, Mirror or Two-way. Next, select folders and review the job. Advanced form at the bottom left opens scheduling and advanced settings."},
  step("sync-history","Sync history","History opens previous runs with their status and time. Open a run for details. The history can be empty until a job has run."),
  {target:'.jobs-row',sample:"sync-row",title:"Sync and manage actions",description:"This row shows the job, its folders and its actions. Sync runs or analyzes the job and opens its log. Manage provides edit, duplicate, reset, delete and details."}
 ],
 directories:[
  step("directories-overview","How directories work","A directory is a named folder path on local storage or a remote source. Sync jobs use directories as their source and destination."),
  at('[data-tour="directory-list"] > header',"Saved directories","This list contains the named paths available to sync jobs. Use Add directory to register a folder for reuse."),
  {target:'.directory-row:has(button)',sample:"directory-row",title:"Edit or remove a directory",description:"Edit changes the saved name or path. Remove deletes the reference and leaves files in place. A directory currently used by a sync job cannot be removed until the job no longer references it."},
  at('[data-tour="directory-mounts"] > h2',"Mounted storage","These host-provided mounts are available for local directories. Check availability here before choosing a path.")
 ],
 sources:[
  step("sources-overview","About sync sources","A sync source connects Cink to remote storage. Directories identify folders on that source for use in sync jobs."),
  step("source-create","Add a sync source","Choose Add source to configure a remote connection such as SFTP or WebDAV. Enter its host, credentials and root path, then save."),
  {target:'.source-row',sample:"source-row",title:"Test and manage a source",description:"Each row shows the connection and its details. Test connection verifies access. Edit updates the connection. Remove also deletes its saved credentials."},
  at('[data-tour="source-local"] > header',"Local storage","Local storage is built in. Manage its reusable paths under Directories.")
 ],
 files:[
  step("files-overview","About the file manager","Browse configured storage, open folders, inspect file properties and manage items according to your access permissions."),
  step("files-source","Choose storage","Choose a storage source and filter files in the current folder."),
  step("files-actions","Browse and manage files","Use the breadcrumbs to navigate. New folder and Upload are available when storage permits. Switch between list and grid views here."),
  {target:'#file-manager .fm-status, #file-manager .fm-table-head',sample:"file-columns",group:true,title:"File table and selection",description:"The item count appears above the table. Select the header checkbox to select all visible items. Name, Size and Modified describe each item, and Actions opens its menu."},
  {target:'#file-manager .fm-table-head, #file-manager .fm-row[data-tour-example]:has(.fm-menu-items), #file-manager .fm-menu-items',sample:"file-menu",group:true,title:"File actions and properties",description:"Open an item’s actions menu to view Properties, download, copy, cut, rename or delete where permitted. The example shows the menu in its table row."},
  {target:'#file-manager .fm-table-head, #file-manager .fm-row:has(input:checked), #file-manager .fm-selection',sample:"file-bulk",group:true,title:"Bulk operations",description:"Select the checkboxes beside files or folders to show the sticky selection toolbar at the bottom. Copy, Cut and Delete apply to the selected items. Clear selection with the close button."}
 ],
 settings:[
  {target:'[data-tour="settings-tabs"], [data-tour="settings-mobile-tabs"]',title:"Settings sections",description:"Use the tabs or section selector to switch between available settings. User Profile manages your account and Theme controls your appearance."},
  {target:'[data-tour="settings-search"]',optional:true,title:"Search settings",description:"Search for a setting by name or keyword. Matching sections appear in All Settings."},
  {target:'[data-tour="settings-all"], [data-tour="settings-all-mobile"]',optional:true,title:"All Settings",description:"Choose All Settings to browse the available sections together. Expand a section to see its controls."}
 ],
 users:[
  at('[data-tour="users-list"] > header',"User management","Administrators can manage accounts, roles and sign-in security here. Add user creates an account with the selected access level."),
  at('.users-actions',"Manage an account","Edit access to change a role or account status. Reset password or MFA when needed. Reset onboarding makes the user's guided tours available from the beginning.")
 ]
};
