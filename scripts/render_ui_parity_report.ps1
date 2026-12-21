Add-Type -AssemblyName System.Drawing
$bitmap = [System.Drawing.Bitmap]::new(1440, 1040)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit
$graphics.Clear([System.Drawing.ColorTranslator]::FromHtml("#101722"))
function Draw-ReportText($value, $x, $y, $size, $color, $bold = $false) {
    $style = if ($bold) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }
    $font = [System.Drawing.Font]::new("Segoe UI", $size, $style, [System.Drawing.GraphicsUnit]::Pixel)
    $brush = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml($color))
    $graphics.DrawString($value, $font, $brush, [float]$x, [float]$y)
    $brush.Dispose()
    $font.Dispose()
}
function Draw-ReportRect($x, $y, $width, $height, $color) {
    $brush = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml($color))
    $graphics.FillRectangle($brush, $x, $y, $width, $height)
    $brush.Dispose()
}
Draw-ReportText "CINK  /  MIGRATION REVIEW" 48 30 19 "#75B2FF" $true
Draw-ReportText "UI parity evaluation" 46 62 45 "#F0F4FC" $true
Draw-ReportText "Legacy 8080 vs React 8081  |  Independent preliminary review" 48 124 23 "#A2AEC4"
Draw-ReportRect 48 176 1344 124 "#1C293B"
Draw-ReportText "85.7%" 64 192 52 "#54DCBA" $true
Draw-ReportText "Overall observed content score" 260 190 28 "#F0F4FC" $true
Draw-ReportText "6 of 7 points  /  Full visual and interaction parity remains unverified" 260 235 20 "#A2AEC4"
Draw-ReportText "AREA" 48 322 17 "#A2AEC4" $true
Draw-ReportText "CONTENT" 360 322 17 "#A2AEC4" $true
Draw-ReportText "EVIDENCE AND GAPS" 555 322 17 "#A2AEC4" $true
$rows = @(
    @("Dashboard", "100%", "Counts, chart categories and recent activity align.", $true),
    @("Sync operations", "100%", "Protocol labels, relative paths and Manual run now align.", $true),
    @("Directories", "100%", "Saved entries and add-dialog fields align.", $true),
    @("Sync sources", "100%", "Four sources and primary actions appear in both.", $true),
    @("File manager", "100%", "Binary size units and app-clock timestamps verified.", $true),
    @("Settings", "50%", "All Settings reviewed; individual tabs remain incomplete.", $false),
    @("Shared shell", "50%", "Notification counts differ; cause unconfirmed.", $false)
)
$y = 355
foreach ($row in $rows) {
    Draw-ReportRect 48 $y 1344 67 "#182231"
    Draw-ReportText $row[0] 62 ($y + 16) 23 "#F0F4FC" $true
    $tone = if ($row[3]) { "#54DCBA" } else { "#F7BD67" }
    Draw-ReportText $row[1] 360 ($y + 15) 24 $tone $true
    Draw-ReportText $row[2] 555 ($y + 18) 21 "#D6DFEF"
    $y += 73
}
Draw-ReportText "Scoring" 48 875 22 "#F0F4FC" $true
Draw-ReportText "Content matches = 100%; partial match = 50%; seven areas weighted equally. (5 x 100 + 2 x 50) / 7 = 85.7%." 48 906 19 "#A2AEC4"
Draw-ReportText "Updated using tester and parent observations. History is intentionally retained. No live syncs or backups performed." 48 935 19 "#A2AEC4"
Draw-ReportText "Visual, responsive and interaction checks remain incomplete. This score cannot certify release readiness." 48 964 19 "#A2AEC4"
$destination = Join-Path (Split-Path $PSScriptRoot -Parent) "ui-parity-comparable.png"
$bitmap.Save($destination, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bitmap.Dispose()
Write-Output $destination
