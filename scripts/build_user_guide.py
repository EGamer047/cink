"""Build the editable Cink Stor user guide from documented UI behavior."""
from pathlib import Path
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.style import WD_STYLE_TYPE
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from copy import deepcopy
from io import BytesIO
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
DOC = Document()
sec = DOC.sections[0]
sec.top_margin = sec.bottom_margin = Inches(.8)
sec.left_margin = sec.right_margin = Inches(.95)
sec.header_distance = sec.footer_distance = Inches(.4)
styles = DOC.styles
normal = styles['Normal']
normal.font.name = 'Calibri'
normal.font.size = Pt(11)
normal.font.color.rgb = RGBColor.from_string('263445')
normal.paragraph_format.space_after = Pt(6)
normal.paragraph_format.line_spacing = 1.12
for border in styles['Title'].element.xpath('./w:pPr/w:pBdr'):
    border.getparent().remove(border)
for name, size, color in [('Title', 38, '123A4A'), ('Heading 1', 25, '123A4A'),
                          ('Heading 2', 15, '14776E'), ('Heading 3', 12, '123A4A')]:
    st = styles[name]
    st.font.name = 'Calibri'
    st.font.size = Pt(size)
    st.font.color.rgb = RGBColor.from_string(color)
    st.font.bold = True
    st.paragraph_format.space_before = Pt(10)
    st.paragraph_format.space_after = Pt(5)
    st.paragraph_format.keep_with_next = True
for name in ['Caption', 'Guide Note']:
    if name not in styles:
        styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
    st = styles[name]
    st.font.name = 'Calibri'
    st.font.size = Pt(10)
    st.font.color.rgb = RGBColor.from_string('476171' if name == 'Caption' else '14776E')
    st.font.italic = name == 'Caption'
    st.paragraph_format.space_after = Pt(8)
path_style = styles.add_style('Guide Path', WD_STYLE_TYPE.PARAGRAPH)
path_style.font.name = 'Calibri'
path_style.font.size = Pt(10)
path_style.font.bold = True
path_style.font.color.rgb = RGBColor.from_string('14776E')
path_style.paragraph_format.space_after = Pt(8)
header = sec.header.paragraphs[0]
header.alignment = WD_ALIGN_PARAGRAPH.RIGHT
header.add_run('CINK STOR  /  USER GUIDE').font.color.rgb = RGBColor.from_string('14776E')
header.runs[0].font.size = Pt(9)
foot = sec.footer.paragraphs[0]
foot.alignment = WD_ALIGN_PARAGRAPH.RIGHT
foot.add_run('Cink Stor User Guide  •  ')
field = OxmlElement('w:fldSimple')
field.set(qn('w:instr'), 'PAGE')
foot._p.append(field)

def p(s, style=None):
    return DOC.add_paragraph(s, style)

def h(s):
    DOC.add_heading(s, 2)

def page(s, intro=None):
    DOC.add_page_break()
    DOC.add_heading(s, 1)
    if intro:
        p(intro)

def steps(*items):
    numbering = DOC.part.numbering_part.element
    original = numbering.xpath('./w:num[@w:numId="5"]')
    if original:
        new_id = max(int(n.get(qn('w:numId'))) for n in numbering.xpath('./w:num')) + 1
        num = deepcopy(original[0])
        num.set(qn('w:numId'), str(new_id))
        override = OxmlElement('w:lvlOverride')
        override.set(qn('w:ilvl'), '0')
        start = OxmlElement('w:startOverride')
        start.set(qn('w:val'), '1')
        override.append(start)
        num.append(override)
        numbering.append(num)
    for item in items:
        para = p(item, 'List Number')
        if original:
            props = para._p.get_or_add_pPr().get_or_add_numPr()
            props.get_or_add_ilvl().val = 0
            props.get_or_add_numId().val = new_id

def note(s):
    p('NOTE  ' + s, 'Guide Note')

def shot(name, caption, width=6.45):
    path = ROOT / 'docs' / 'screenshots' / (name + '.png')
    if path.exists():
        para = DOC.add_paragraph()
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        para.paragraph_format.keep_with_next = True
        para.add_run().add_picture(str(path), width=Inches(width))
        p(caption, 'Caption')

def detail(name, bounds, caption, width=6.1):
    image = Image.open(ROOT / 'docs' / 'screenshots' / (name + '.png'))
    stream = BytesIO()
    image.crop(bounds).save(stream, format='PNG')
    stream.seek(0)
    para = DOC.add_paragraph()
    para.alignment = WD_ALIGN_PARAGRAPH.CENTER
    para.paragraph_format.keep_with_next = True
    para.add_run().add_picture(stream, width=Inches(width))
    p(caption, 'Caption')

def illustration(name, caption, max_height=4.35):
    path = ROOT / 'docs' / 'screenshots' / 'guide' / (name + '.png')
    with Image.open(path) as im:
        ratio = im.width / im.height
    width = min(6.4, max_height * ratio)
    para = DOC.add_paragraph()
    para.alignment = WD_ALIGN_PARAGRAPH.CENTER
    para.paragraph_format.keep_with_next = True
    para.add_run().add_picture(str(path), width=Inches(width))
    p(caption, 'Caption')

def pathbar(path):
    para = p(path, 'Guide Path')
    shd = OxmlElement('w:shd')
    shd.set(qn('w:fill'), 'E8F3F1')
    para._p.get_or_add_pPr().append(shd)

def table(rows):
    t = DOC.add_table(rows=0, cols=len(rows[0]))
    t.style = 'Light Shading Accent 1'
    for row in rows:
        cells = t.add_row().cells
        for cell, value in zip(cells, row):
            cell.text = value
    t.rows[0]._tr.get_or_add_trPr().append(OxmlElement('w:tblHeader'))

DOC.add_paragraph('CINK STOR', 'Guide Note')
DOC.add_heading('Cink Stor User Guide', 0)
p('File synchronization, storage management and recovery')
p('A practical guide for general users, network users and administrators.')
p('Edition 1  •  December 2026', 'Guide Note')
shot('react-dashboard', 'Figure 1. Dashboard overview in the example workspace.')

page('Using this guide', 'Start with the shared workflows. Then use the role section for the controls available to your account.')
h('Contents')
table([
    ('Section', 'Topics'),
    ('1  Getting started', 'Sign in, navigation, dashboard and search'),
    ('2  Storage and files', 'Directories, remote sources and file manager'),
    ('3  Synchronization', 'Modes, create a job, advanced settings, analysis and conflicts'),
    ('4  Operations', 'Runs, recovery, dependencies, templates and notifications'),
    ('5  Settings', 'Profile, security, theme and administrator settings'),
    ('6  Roles', 'General, network and administrator responsibilities'),
    ('7  Reference', 'Troubleshooting and safe practices'),
])
h('Before you begin')
p('Cink Stor runs in your browser. Obtain the workspace address and sign-in details from your administrator. The screens in this guide use example data. Your available actions depend on your role, configured storage and application version.')
note('Screenshots show the desktop workspace. On smaller screens, open the navigation menu and scroll within dialogs as needed.')

page('Administrator first-use setup', 'Use this checklist after the Cink Stor instance has been deployed and the initial administrator credentials have been provided.')
note('Fresh installation only: the documented initial username is admin and the initial password is admin. Change the password immediately. Existing installations use their configured credentials.')
steps('Open the workspace address and sign in with the initial administrator account. Complete the required password change. Choose a unique password.',
      'Open Settings → User Profile → Account security. Set up MFA with an authenticator, enter the verification code and securely store the one-time recovery codes.',
      'Open Settings → General. Select the application time zone, clock formats and automatic sign-out period. Save and check the displayed time.',
      'Open Settings → Backups. Configure a dedicated backup password of at least 12 characters, different from the login password. Store it securely outside Cink Stor.',
      'Set an automatic backup schedule and retention if required. Create a recovery archive and retain a protected copy with its original password.')
note('The backup password cannot be recovered or reset without the old password. Changing your login password does not change backup passwords. Restores replace account settings and require the original archive password.')

page('Change the administrator password')
pathbar('First sign-in → Required password change  |  Later: Settings → User Profile → Account security → Change password')
p('On a fresh installation, sign in with admin / admin. The initial account must change its password before normal use. The dialog below shows the later Change password action.')
illustration('change-password', 'Account credentials. Password fields are blank in this example.', 3.6)
steps('Enter the desired username and current password. For a fresh account, the current password is the initial password.',
      'Enter and confirm a new unique password of at least 12 characters. The username must contain 3–64 letters, numbers, dots, underscores or hyphens.',
      'Save. Sign in again if prompted, and store the new credentials securely.')
note('The initial credentials do not apply after the account has been changed. Contact your administrator if you cannot sign in.')

page('Set up account security')
pathbar('Settings → User Profile → Account security → Set up MFA')
illustration('profile', 'User Profile and Account security. Enabled and disabled controls vary with your account.', 4.3)
steps('Choose Set up MFA. Confirm your Cink Stor password and follow the authenticator setup instructions.',
      'Enter the current six-digit code. Save the recovery codes securely and acknowledge that you have backed them up.',
      'Use Change password for future credential changes. Use Forget trusted devices when those devices should verify again.')

page('Administrator setup checklist')
steps('Confirm the host storage mounts appear in Directories. For remote storage, open Sync sources, add the connection details and select Test connection.',
      'Create named directories for the source and destination. Verify paths and read/write access for the planned sync mode.',
      'Create a disposable sync job, choose its mode and directories, then Analyze. Review planned changes before running it.',
      'In Advanced form, configure automatic scheduling, the server time zone, filters and transfer safety. Confirm the schedule in job details.',
      'Open Settings → Notifications. Configure Telegram or Gotify, save the integration, send a test and choose event types.',
      'Open User management to add accounts. Assign General, Network or Admin access according to the responsibilities in this guide.',
      'Open Settings → App details. Run System diagnostics and review database, scheduler, storage and backup status. Review logs for failures.')
note('Test with disposable directories before enabling production schedules. A successful connection test does not prove that every file is writable.')

page('1  Sign in and navigate')
h('Sign in')
steps('Open the Cink Stor address supplied by your administrator.',
      'Enter your username and password. If prompted, change your initial password.',
      'If authenticator MFA is enabled, enter the current code or an unused recovery code.',
      'Use the sign-out control in the header when finished, especially on a shared device.')
h('Find your way around')
p('The navigation menu opens Dashboard, Sync operations and File manager for all roles. Network users and administrators also see Directories and Sync sources. Administrators can open User management and all Settings sections.')
p('The header contains workspace search, notification history, theme controls, your profile and sign out. On narrow screens, use the menu button to reveal navigation.')
h('Search the workspace')
steps('Select the search button or press Ctrl+K.',
      'Enter a job, directory, source or run term. Results are grouped by type and reflect your access.',
      'Expand or collapse groups and scroll within a long group. Select a result to open its details.')
note('Search uses saved workspace metadata. It does not browse remote server contents.')

page('Dashboard', 'Use the dashboard to see recent activity and identify jobs that need attention.')
shot('react-dashboard', 'Figure 2. Overview cards, transfer speed, activity and run outcomes.')
h('Read the overview')
p('The summary shows sync jobs and run status. Transfer speed reflects active payloads. Sync activity groups runs over the selected period; Run outcomes summarizes finished runs. Review Recent activity or open Activity center for individual runs.')
steps('Choose Today or 7 days to change the reporting period.',
      'Inspect failed or interrupted runs through Activity center.',
      'Open a job from the sync list to review its configuration or available actions.')

page('2  Directories', 'A saved directory identifies a reusable location on a mounted filesystem or a configured remote source.')
shot('react-directories', 'Figure 3. Saved directories and mounted storage.')
h('Add a directory')
steps('Open Directories and select Add directory.',
      'Enter a recognizable name and select the local mount or remote source.',
      'Enter the path within that source. Check that the location is available and save.',
      'Use Edit to update the saved definition. Review jobs that reference a directory before removing it.')
note('A saved directory is a reference. Removing the reference can affect jobs using it. Check the confirmation before proceeding.')

page('Sync sources', 'Remote sources hold connection settings used by directories and sync jobs.')
shot('react-sources', 'Figure 4. Example SFTP and WebDAV source definitions.')
h('Configure and test')
steps('Open Sync sources and select Add source.',
      'Choose the supported protocol, such as SFTP, SMB or WebDAV, and enter the server details requested by the form.',
      'Enter the required credentials and save. Use Test connection to check access.',
      'Add a directory referencing the source. Confirm the account has the read or write access required by the intended sync mode.')
p('Local storage is built in. Its mounts are supplied by the host or container configuration and appear under Directories.')
note('Use trusted servers and protected connections. Ask an administrator to correct mount or network access problems.')

page('File manager', 'Browse the storage you can access and perform file operations within it.')
shot('react-files', 'Figure 5. Storage selector, folder navigation and file list.')
h('Browse and inspect')
steps('Choose a storage source. Open a folder by selecting its name.',
      'Use the breadcrumb or Up control to move back. Search this folder to filter the current listing.',
      'Open an item’s action menu and select Properties to view its location, size, timestamps and available permissions.',
      'Select one or more items for bulk actions. Use Copy or Cut, navigate to the target, then choose Paste here.')
h('Create and transfer')
p('Use New folder to create a directory or Upload to choose files. Where supported, the action menu offers Download, Rename and Delete. Confirm the target path before changing or deleting items.')
note('File operations can affect actual storage. Use a disposable folder for practice and check permissions when an action is unavailable.')

page('3  Sync modes')
table([
    ('Mode', 'Behavior and when to use it'),
    ('Copy', 'Copies changes from source to destination. Destination-only files are kept. Use for one-direction delivery without cleanup.'),
    ('Mirror', 'Copies changes and can move destination-only files to Cink Stor Trash. Use when the destination should reflect the source. The guided flow requires a local destination.'),
    ('Two-way', 'Shares changes between both writable directories. Missing files are restored from the other side; deletions are not propagated.'),
])
h('Understand safety')
p('Analyze a job before running it. Review planned transfers, skips, warnings and potential removals. Mirror blocks removals if the source has no eligible files, and a removal limit protects against large deletion plans. Verify mounts and filters before requesting an exception from an administrator.')
h('Comparison and conflicts')
p('Cink Stor compares file metadata to determine changes. Content verification can read back staged transfers and compare checksums. Two-way conflict detection compares existing files. When both sides change, the source version wins and the previous destination version is preserved as a conflict copy. Review Preserved versions in run details.')
note('A metadata match may hide changes that preserve both size and modification time. Review transfer safety options and use content checking where available.')

page('How comparison works')
p('For one-way jobs, Cink Stor uses file size and modification time and can retain synchronization state for remote destinations. Enable Compare local file contents to read equal-size local files when timestamps alone are insufficient. This adds disk activity.')
p('For two-way jobs, Cink Stor compares file content and the last shared baseline. If only one side changed, the changed version is copied to the other side. If both changed differently, or different versions exist without a baseline, the source wins and the destination version is preserved. A missing file is copied from the other side.')
h('Review an example')
table([
    ('Situation', 'Expected result'),
    ('Only source changed', 'Copy the source version to the destination.'),
    ('Only destination changed in two-way mode', 'Copy the destination version to the source.'),
    ('Both versions changed differently', 'Preserve the destination version and publish the source version.'),
    ('A file is missing on one side in two-way mode', 'Restore it from the other side. Deletions are not propagated.'),
])
note('The first two-way run can produce conflicts when existing versions differ. Analyze and review the planned direction before running it.')

page('Reading the sync list')
detail('react-sync', (266, 115, 1377, 340), 'Figure 6a. A job row shows the source and destination, followed by sync and management actions.')
p('Read the direction between the directory cards. A one-way job transfers toward the destination; a two-way job shares changes. The protocol appears alongside each directory label.')
detail('react-sync', (1018, 240, 1345, 310), 'Figure 6b. The action area includes run, analysis and management controls.', 5.8)
p('Use the action tooltips or open job details to identify each control. Analyze before Sync now. Open the information action for configuration history, dependencies and notification preferences.')

page('Create a sync job')
pathbar('Sync operations → New sync job → Job details')
illustration('sync-wizard', 'Step 1. Name the job and choose its sync mode.', 4.8)
steps('Open Sync operations and select New sync job.',
      'Enter a job name and choose Copy, Mirror or Two-way. Optionally select a saved template.',
      'Select Next and choose the source and destination directories. For two-way, select two separate writable locations.',
      'Review the mode and directories. For Mirror, acknowledge the destination-only file warning.',
      'Choose Save job for a manual job, or open Advanced form to configure additional settings.')
note('Use separate directories that do not contain one another. If a template references an unavailable directory, choose a replacement.')

page('Choose sync directories')
pathbar('Sync operations → New sync job → Destinations')
illustration('directory-picker', 'Search the rich directory selector. Private paths have been redacted.', 4.4)
steps('Open Source directory and search by name. Select the directory card.',
      'Open Destination directory and select the target. Check the protocol and full path in the application.',
      'Network users and administrators can use Add directory if the location is missing. Select Next after choosing both locations.')

page('Review the sync job')
pathbar('Sync operations → New sync job → Review')
illustration('sync-review', 'Step 3. Review the mode and selected directories. Private paths have been redacted.', 4.6)
steps('Check the name, mode and both directories. Use Back to correct a selection.',
      'For Mirror, acknowledge the warning about destination-only files.',
      'Choose Save job for a manual job or Advanced form for scheduling and transfer options. Analyze before the first real run.')

page('Advanced job settings')
pathbar('Sync operations → New sync job → Advanced form')
illustration('transfer-settings', 'Sync settings in the advanced form. Queue priority and simultaneous transfers are shown.', 3.0)
h('Transfer settings')
p('Open Advanced form during creation, or Edit an existing job. Queue priority affects which waiting job starts first. Configure simultaneous transfers where supported, verification and minimum free space. Verification adds disk or network reads.')
h('Schedule')
steps('Enable automatic runs when the job should run without a manual request.',
      'Choose a daily, weekly, monthly or interval schedule. For advanced schedules, enter a valid cron expression.',
      'Check the displayed server time zone and save. Review the next scheduled time in the job details.')
h('Bandwidth and filters')
p('Expand Bandwidth limits to set a normal rate and an optional scheduled rate and time window. Expand File filters to include or exclude patterns and constrain extensions, size or age. Use Test file filters with a relative path and optional size or age to see the inclusion decision.')
note('Filters affect what is eligible for copying or mirroring. Test representative paths, then Analyze before running a changed Mirror job.')

page('Transfer safety and filter details')
pathbar('Sync operations → Edit job → File filters')
illustration('filter-settings', 'File filter fields for patterns, extensions and size limits.', 3.35)
h('Choose limits')
p('Simultaneous file transfers use additional connections and bandwidth. Maximum attempts and Retry delay control retry behavior for supported modes. Minimum free space reserves capacity at the destination. A transfer stops if the file and reserve cannot fit.')
p('Verify transferred files reads staged data back and compares checksums before publishing. Cink Stor Trash retention controls how long recovered run folders remain. Zero keeps them indefinitely. A positive value permits permanent cleanup after expiry, including files added inside those folders.')
h('Filter a job')
steps('Expand File filters. Enter one include or exclude name or directory pattern per line.',
      'Optionally enter extensions and minimum or maximum size and age. Leave unused limits blank.',
      'Open Test file filters. Enter a relative path and any required size or age, then select Test filters.',
      'Review the inclusion or exclusion reason. Analyze the job to inspect actual decisions.')
note('Unknown metadata can cause a file to be skipped when a rule requires it. Mirror applies filters to destination-only files as well.')

page('Test a file filter')
pathbar('Sync operations → Edit job → File filters → Test file filters')
illustration('filter-test-control', 'The lower filter controls include the relative-path test.', 3.2)
steps('Enter the relative file path used by the job.',
      'Provide size or age if the filter requires those values.',
      'Select Test filters and review the decision. Analyze the job to verify real files.')
note('A test evaluates the supplied path and metadata. It does not transfer a file.')

page('Analyze and run')
pathbar('Sync operations → Analyze → Run log')
illustration('analysis-log', 'An analysis log lists planned actions and the reason for each decision.', 3.2)
steps('In Sync operations, select the Analyze action for a job. Analysis previews the plan without transferring files.',
      'Open the run details. Review progress, summary and scanned, skipped or failed items.',
      'Filter retained analysis actions to inspect individual decisions. Open Run log for detailed messages.',
      'When satisfied, select Sync now. Monitor progress in the dashboard or Activity center.',
      'Open the completed run to verify its outcome. Review failures and retry only after resolving the cause.')
h('Job details')
p('Open the information action for a job to see its mode, schedule, directories and recent runs. Available actions include Edit, Duplicate, Reset state, Failed files and Run log. Read confirmation prompts before resetting or deleting a job.')
note('Analysis records are retained with limits. A preview can differ from a later run if files change in between.')

page('4  Dependencies and templates')
pathbar('Sync operations → Job details → Run after another job')
illustration('dependency', 'Choose a preceding job and save the dependency.', 2.5)
h('Run after another job')
steps('Open job details and expand Run after another job.',
      'Select the preceding job and save the dependency.',
      'Ensure the dependent job is enabled for automatic runs. A successful full sync of the preceding job can trigger it.',
      'Check run history to confirm the sequence. Analyses and individual file retries do not trigger dependencies.')
p('Cink Stor rejects circular dependencies. A job’s own schedule continues to apply independently.')
h('Reuse a template')
steps('Open the advanced job form and choose Save as template. Give the template a meaningful name.',
      'Start a new job and select the template. Review the mode, options and directory selections.',
      'Replace missing or unavailable directories and review before saving.',
      'Network users and administrators can delete a selected template after confirming the action.')
p('Templates retain settings and available directory references. They exclude credentials and raw paths. Older templates may contain settings only.')

page('Conflicts and recovery')
pathbar('Sync operations → Conflict browser')
illustration('conflict-browser', 'Select a local destination and scan for preserved versions.', 2.6)
h('Review a preserved version')
p('When a conflict is detected, run details can show Preserved versions with the original file and the backup path. In two-way sync, the source wins when both sides changed. A preserved copy lets you recover the previous destination version.')
h('Browse conflicts')
steps('Open the conflict browser from Sync operations.',
      'Select a local destination and scan on request.',
      'Review the original and preserved paths. If restoring a version, confirm the target. The current file is retained as another conflict copy.')
h('Recover Mirror removals')
steps('Open the recovery browser and locate the qualifying local Mirror run.',
      'Review the available Trash items and choose the intended item.',
      'Confirm restoration. Resolve any name collision before retrying.')
note('These browsers cover supported local destinations. Scans and retained results have limits; read any truncation warning. Do not assume remote files are recoverable through these views.')

page('Confirm a recovery')
pathbar('Sync operations → Recovery browser → Restore')
illustration('recovery-confirm', 'Recovery confirmation identifies the item to restore and explains the overwrite protection.', 2.4)
steps('Select an item in the Recovery browser and review its original path.',
      'Choose Restore only when the destination is correct. Cancel if an existing file must be investigated first.',
      'Check the result and verify the restored file in File manager.')
note('The recovery browser does not overwrite an existing file. Conflict restoration has a separate preservation workflow.')

page('Activity and notifications')
h('Review activity')
p('Open Activity center from the dashboard or use History in Sync operations. Filter run history by status and open a run for its timeline, transfer details or log. Failed and interrupted runs require review before retrying.')
h('Notification history')
steps('Open the bell in the header to review recent messages.',
      'Distinguish unread messages from previously read ones. Use Mark all read when appropriate.',
      'Dismiss individual messages or clear history when it is no longer needed.')
h('Per-job notifications')
p('In job details, expand Job notifications. Enable the override to choose events for that job, or leave it off to inherit global preferences. Delivery requires a configured integration.')

page('5  Settings and profile')
pathbar('Navigation → Settings')
h('Find a setting')
p('Open Settings. Administrators can use All Settings or individual tabs and search visible settings. General and network users have access to their own profile and theme controls.')
h('Manage your profile')
steps('Open User Profile to generate, upload or reset your profile image.',
      'Use Account security to change your credentials or sign out.',
      'To set up MFA, follow the authenticator instructions, enter a code and securely retain the recovery codes.',
      'Use the available security controls to disable MFA or forget trusted devices after verification.')
note('Recovery codes are intended for one-time use. Keep them somewhere secure outside Cink Stor.')

page('Administrator settings')
h('General and appearance')
p('General controls the application time zone, automatic sign-out, clock format and whether manual jobs appear on the dashboard. Save changes and verify the displayed time. Theme controls select dark or light appearance and an accent palette. Appearance preferences apply to the current user or browser as supported by the installation.')
h('Notifications')
steps('Open Notifications and choose Telegram or Gotify.',
      'Enter the required destination or server URL and token. Save the integration.',
      'Send a test, select the event types to deliver and review Delivery history for outcomes.')
h('Logs and application details')
p('Logs can be searched and filtered by activity type. Choose records per page and navigate through results. App details shows version, resources and update information. Run System diagnostics or export a redacted report. Changelog describes available release notes.')

page('Settings reference')
h('Theme')
p('Choose Dark or Light and select an accent palette for each appearance. Use Custom accent to choose a color. If the platform selector is available, choose Modern or Windows 95. Your profile and theme controls are available to all roles.')
h('Notification settings')
p('Telegram requires a bot token and chat ID. Gotify requires a server URL and application token. Save each integration before sending a test. Leaving an existing token blank preserves it. Select the events to send, including sync, analysis and backup outcomes. Delivery history shows provider, event, time, attempts and status.')
h('Logs')
steps('Select Logs and choose a type such as All activity, Application, Sync runs or Errors.',
      'Search by job or event text. Choose 20, 50 or 100 records per page.',
      'Use Previous and Next to navigate. Open Details on a run to inspect its outcome.')
h('App details and changelog')
p('App details shows the version, schema, resource use and disk information. Check for updates to see the available release status. System diagnostics checks local database, scheduler, storage and backup availability. Export redacted report after running diagnostics. Open Changelog for release notes.')

page('Find Settings visually')
pathbar('Navigation → Settings → Select a tab')
illustration('settings-navigation', 'Full Settings screen. The tab row opens each section directly. All Settings expands the sections together.', 4.3)
steps('Open Settings from the side navigation. On mobile, open the menu first.',
      'Select the named tab below the search field. Administrators can also search All Settings.',
      'Use the following illustrated sections to locate the controls. General and network users see their own profile and theme tabs.')

def settings_figure(title, path, image, caption, instructions, caution=None, height=4.15):
    page(title)
    pathbar(path)
    illustration(image, caption, height)
    steps(*instructions)
    if caution:
        note(caution)

settings_figure('General settings', 'Settings → General',
    'general', 'General controls for time, sign-out, dashboard visibility and critical-action verification.',
    ['Select the application time zone and automatic sign-out period.',
     'Choose 12-hour or 24-hour time and the date format. Set dashboard visibility for manual jobs.',
     'Select Save general settings. Review Critical-action verification separately; changing it requires identity verification.'],
    'Background syncs continue after sign-out. Critical-action verification protects backup actions.')

settings_figure('Profile and account security', 'Settings → User Profile → Account security',
    'profile', 'Profile image, username and account security. This example shows MFA enabled.',
    ['Use Generate icon, Upload image or Reset to manage the profile image.',
     'To rename the account, enter the new username and confirm the password, then save.',
     'Choose Change password, Set up MFA, or the available MFA controls. Keep recovery codes secure.'],
    'General and network users can access their own profile.')

settings_figure('Notification integrations', 'Settings → Notifications → Integration configuration',
    'integrations', 'Telegram and Gotify configuration. The chat ID is redacted.',
    ['For Telegram, create a bot with BotFather and enter its token and destination chat ID.',
     'For Gotify, enter the server URL and application token. Enable the integration and save.',
     'Select Send test after saving. Leave an existing token blank to keep it.'],
    'Keep tokens private. Test messages are delivered to the configured destination.')

settings_figure('Notification events and delivery', 'Settings → Notifications → Notification types / Delivery history',
    'notification-types', 'Event switches and delivery history.',
    ['Choose the events to send and select Save notification types.',
     'Review delivery status, event time and attempts in Delivery history.',
     'Refresh the history to check recent outcomes. For a job-specific override, open the job details instead.'])

settings_figure('Appearance and accent', 'Settings → Theme',
    'theme', 'Appearance, separate dark and light palettes, and the platform selector.',
    ['Choose Dark or Light under Appearance.',
     'Select a palette for the desired appearance. Choose Custom to use the color picker.',
     'If Platform is available, select Modern or Windows 95. Changes apply to the current appearance.'])

settings_figure('Application logs', 'Settings → Logs',
    'logs', 'Search and type filters in the Logs tab. The example has no matching entries.',
    ['Enter a job or event term in Search.',
     'Choose All activity, Application, Sync runs or Errors from Type.',
     'Review matching entries. Use Details for a run and the page controls when results span multiple pages.'])

settings_figure('Application information', 'Settings → App details → Cink Stor / System resources / Updates',
    'app-details', 'Version, install guidance, resource usage and update controls.',
    ['Review the version and schema, record counts, and resource metrics.',
     'Use the browser install option on a trusted HTTPS address when available.',
     'Select Check for updates to review release status, or View changelog for release notes.'])

settings_figure('System diagnostics', 'Settings → App details → System diagnostics',
    'diagnostics', 'Local diagnostic checks for database, scheduler, storage and backups.',
    ['Select Run diagnostics to check the local services.',
     'Review the status of each check and any reported issues.',
     'Export the redacted report if you need to share findings.'])

settings_figure('Automation tokens', 'Settings → App details → Automation tokens',
    'tokens', 'Token name, scopes, expiry and verification fields.',
    ['Enter a name and select only the scopes required by the client.',
     'For jobs:trigger, select the jobs the token may trigger. Set its expiry.',
     'Verify your identity and create the token. Copy it immediately to secure storage; revoke it when no longer needed.'])

settings_figure('Backup password', 'Settings → Backups → Backup password',
    'backup-password-settings', 'Backup encryption status and password control. The backup location is redacted.',
    ['Select Set up backup password if encryption is not configured.',
     'Enter and confirm a dedicated password of at least 12 characters. Complete identity verification when required.',
     'Save it securely outside Cink Stor. When changing it later, enter the current backup password too.'],
    'The password used to create each archive is required to restore that archive.')

settings_figure('Changing a backup password', 'Settings → Backups → Backup password → Change backup password',
    'backup-password', 'Change dialog for an already configured backup password.',
    ['Enter the current backup password.',
     'Enter and confirm the new password. Supply the Cink Stor login password and MFA code if requested.',
     'Save the new password and retain the old one for existing archives.'])

settings_figure('Automatic backup schedule', 'Settings → Backups → Automatic schedule',
    'backup-schedule', 'Schedule frequency, time and archive retention.',
    ['Enable automated backups if required.',
     'Choose the frequency, time and number of archives to keep. For weekly or monthly schedules, choose the applicable day.',
     'Check the time zone and select Save backup settings. Review Recovery archives after a successful run.'])

settings_figure('Database recovery controls', 'Settings → Backups → Database recovery',
    'restore', 'Download and restore controls with the restored-login warning.',
    ['Download a recovery archive when needed and store it securely.',
     'For a restore, select Restore backup and choose the archive. Enter its original backup password.',
     'Confirm with the current administrator credentials and MFA if enabled. After restore, use the restored account to sign in.'],
    'Restore replaces the current database and account configuration. Test in a separate installation when possible.')

page('Backups and recovery')
p('Recovery archives contain the database and credential key. Configure a dedicated backup password before creating or downloading an encrypted archive. Keep that password securely; each archive requires the password used when it was created.')
steps('Open Settings → Backups and set the backup password. Complete login and MFA verification when required.',
      'Enable an automatic schedule if needed. Choose frequency, time and retention, then save.',
      'Use Back up now for an immediate archive. Download an archive and store it securely.',
      'For a restore, use a separate installation where possible. Select the archive, enter its original backup password and confirm with the current administrator credentials.',
      'After restore, sign in using the account and MFA from the restored database. Review schedules and access.')
note('Restoring replaces the database and account configuration. Sync files, host mounts and deployment configuration must be protected separately. Never discard historical backup passwords.')

page('6  Role responsibilities')
h('General user')
p('Use Dashboard, Sync operations and File manager within the permissions granted by the installation. Create and operate jobs using available directories. Manage your own profile, security and appearance. Ask a network user to add a missing directory or source.')
h('Network user')
p('Includes general-user workflows. Manage saved directories and remote sources, test connections and ensure paths and access rights are correct. Use these controls to prepare reusable locations for jobs. Global Settings and user management remain restricted.')
h('Administrator')
p('Has access to all application areas. Configure global settings, backups, notification integrations and automation tokens. Manage users and review access. Use User management to add accounts, change roles or enabled status, reset passwords or MFA, and remove accounts when appropriate.')
shot('react-users', 'Figure 8. Example user management cards and available account actions.', 5.8)

page('Administrator tools')
pathbar('User management → Add user')
illustration('role-permissions', 'The Add user dialog previews the permissions for the selected role.', 4.35)
h('Manage users')
steps('Open User management and select Add user.',
      'Enter the username and initial password, choose the role and set MFA requirements.',
      'Review the permissions before saving. Use Edit access to change an existing account.',
      'Use Reset password or Reset MFA only after verifying the user’s identity. Review confirmation prompts for destructive actions.')
h('Automation tokens')
p('Open Settings → App details and locate Automation tokens. Enter a name, select only the necessary scopes and, for job triggers, explicitly select allowed jobs. Set an expiry and verify your identity. Copy the token when shown; it is displayed once. Revoke tokens that are no longer needed.')
p('Integration clients send the token as a bearer credential over HTTPS. Available scopes cover status, runs and selected job triggers. Review token creator and creation time where available.')

page('7  Troubleshooting')
table([
    ('Symptom', 'What to check'),
    ('Directory unavailable', 'Confirm the host mount exists or test the remote source. Check the saved path and account permissions.'),
    ('No files copied', 'Review Analyze results, filters, timestamps and destination state. Check whether the source contains eligible files.'),
    ('Mirror removals blocked', 'Verify source availability and removal count. Review safeguards before changing configuration.'),
    ('Dependency did not run', 'Check that the preceding full sync succeeded and the dependent job is enabled.'),
    ('Notification failed', 'Check integration configuration, connectivity and Delivery history. Send a test after correction.'),
    ('Cannot sign in', 'Check credentials and MFA time. Use an unused recovery code or contact an administrator.'),
])
h('Safe working checklist')
p('Before a sync, confirm both paths, mode and available space. Analyze after changing filters or schedules. Before restoring or deleting, check the target and retain a verified backup. Use disposable test directories when learning unfamiliar controls.')
note('If an issue persists, record the job name, run time, status and relevant log message. Remove passwords, tokens and private paths before sharing diagnostics.')

DOC.core_properties.title = 'Cink Stor User Guide'
DOC.core_properties.subject = 'Role-based application and synchronization guide'
DOC.core_properties.author = 'Cink Stor'
out = ROOT / 'docs' / 'Cink-User-Guide.docx'
DOC.save(out)
print(out)
