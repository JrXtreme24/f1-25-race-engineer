# Launches a frameless Always-On-Top mini window for the F1 25 AI Team Radio Overlay
# Works over EA Sports F1 25 when F1 25 is set to "Ventana sin bordes" (Borderless Windowed)
param(
  [string]$Url = "http://localhost:3000/overlay.html?always=1&compact=1",
  [int]$Width = 468,
  [int]$Height = 195,
  [int]$MarginRight = 24,
  [int]$MarginTop = 24
)

Add-Type -AssemblyName System.Windows.Forms
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$posX = [Math]::Max(0, $screen.Width - $Width - $MarginRight)
$posY = $MarginTop

$edgePaths = @(
  "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles(x86)\Google\Chrome\Application\chrome.exe"
)
$browser = $edgePaths | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) {
  Start-Process $Url
  exit 0
}

$profileDir = Join-Path $env:TEMP "f1-25-overlay-profile"
$args = @(
  "--app=$Url",
  "--user-data-dir=$profileDir",
  "--window-size=$Width,$Height",
  "--window-position=$posX,$posY",
  "--disable-extensions"
)

Start-Process -FilePath $browser -ArgumentList $args

# Pin the newly opened overlay window Always-On-Top (HWND_TOPMOST) over the game
$win32 = @"
using System;
using System.Runtime.InteropServices;
public class OverlayWin32 {
  [DllImport("user32.dll")]
  public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
  public const uint SWP_NOSIZE = 0x0001;
  public const uint SWP_NOMOVE = 0x0002;
  public const uint SWP_SHOWWINDOW = 0x0040;
}
"@
Add-Type -TypeDefinition $win32 -ErrorAction SilentlyContinue

for ($attempt = 0; $attempt -lt 25; $attempt++) {
  Start-Sleep -Milliseconds 300
  $proc = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like "*Team Radio Overlay*" } | Select-Object -First 1
  if ($proc) {
    [OverlayWin32]::SetWindowPos($proc.MainWindowHandle, [OverlayWin32]::HWND_TOPMOST, $posX, $posY, $Width, $Height, [OverlayWin32]::SWP_SHOWWINDOW) | Out-Null
    Write-Output "Overlay fijado siempre encima (TopMost) en ($posX, $posY)."
    break
  }
}
