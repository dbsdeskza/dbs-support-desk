# Moves the chosen remote support app window back onto a visible screen when it
# opened off-screen (for example a saved position on a monitor that is no longer attached).
param([string]$Provider = 'teamviewer')
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class DbsRemoteWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int hgt, bool repaint);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int n);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
}
"@
$wanted = if ($Provider -eq 'anydesk') { @('AnyDesk') } else { @('TeamViewer', 'TeamViewerQS', 'TeamViewer_Desktop') }
$vx = [DbsRemoteWin]::GetSystemMetrics(76); $vy = [DbsRemoteWin]::GetSystemMetrics(77)
$vw = [DbsRemoteWin]::GetSystemMetrics(78); $vh = [DbsRemoteWin]::GetSystemMetrics(79)
if ($vw -le 0 -or $vh -le 0) { exit 0 }
foreach ($p in (Get-Process -ErrorAction SilentlyContinue | Where-Object { $wanted -contains $_.ProcessName })) {
  $h = $p.MainWindowHandle
  if ($h -eq [IntPtr]::Zero) { continue }
  if (-not [DbsRemoteWin]::IsWindowVisible($h)) { continue }
  $r = New-Object DbsRemoteWin+RECT
  if (-not [DbsRemoteWin]::GetWindowRect($h, [ref]$r)) { continue }
  $w = $r.Right - $r.Left; $ht = $r.Bottom - $r.Top
  if ($w -lt 120 -or $ht -lt 80) { continue }
  # Visible enough when at least 120x60 px of the window lies inside the virtual screen.
  $ix = [Math]::Min($r.Right, $vx + $vw) - [Math]::Max($r.Left, $vx)
  $iy = [Math]::Min($r.Bottom, $vy + $vh) - [Math]::Max($r.Top, $vy)
  if ($ix -ge 120 -and $iy -ge 60 -and -not [DbsRemoteWin]::IsIconic($h)) { continue }
  if ([DbsRemoteWin]::IsIconic($h)) { [void][DbsRemoteWin]::ShowWindow($h, 9); continue }
  $nw = [Math]::Min($w, $vw - 80); $nh = [Math]::Min($ht, $vh - 80)
  [void][DbsRemoteWin]::MoveWindow($h, $vx + 60, $vy + 40, $nw, $nh, $true)
  [void][DbsRemoteWin]::SetForegroundWindow($h)
  Write-Output ("moved " + $p.ProcessName)
}
