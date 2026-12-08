param(
  [string]$TitleLike = 'DeepSeek Harness',
  [int]$ClickX = -1,
  [int]$ClickY = -1,
  [int]$Clicks = 1,
  [int]$Wheel = 0,
  [string]$OutPath = 'artifacts/ui-shot.png',
  [int]$WaitMs = 900
)
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public class UiShot {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct WINDOWPLACEMENT { public int length, flags, showCmd; public POINT a, b; public RECT rcNormal; }
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetWindowPlacement(IntPtr h, ref WINDOWPLACEMENT p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int d, IntPtr e);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static IntPtr Find(string like) {
    IntPtr best = IntPtr.Zero; int bestArea = 0;
    List<IntPtr> all = new List<IntPtr>();
    EnumWindows((h, l) => { all.Add(h); return true; }, IntPtr.Zero);
    foreach (IntPtr h in all) {
      int l2 = GetWindowTextLength(h); if (l2 <= 0) continue;
      StringBuilder sb = new StringBuilder(l2 + 2); GetWindowText(h, sb, sb.Capacity);
      string title = sb.ToString();
      if (title.IndexOf(like, StringComparison.OrdinalIgnoreCase) < 0) continue;
      if (title.StartsWith("GDI+")) continue;
      WINDOWPLACEMENT wp = new WINDOWPLACEMENT(); wp.length = Marshal.SizeOf(wp);
      if (!GetWindowPlacement(h, ref wp)) continue;
      int w = wp.rcNormal.Right - wp.rcNormal.Left, ht = wp.rcNormal.Bottom - wp.rcNormal.Top;
      if (w < 500 || ht < 400) continue;
      if (w * ht > bestArea) { bestArea = w * ht; best = h; }
    }
    return best;
  }
}
"@
[void][UiShot]::SetProcessDPIAware()
$target = [UiShot]::Find($TitleLike)
if ($target -eq [IntPtr]::Zero) { Write-Output "NOT_FOUND"; exit 2 }
if ([UiShot]::IsIconic($target)) { [void][UiShot]::ShowWindow($target, 9); Start-Sleep -Milliseconds 700 }
[void][UiShot]::SetForegroundWindow($target)
Start-Sleep -Milliseconds 400
$rect = New-Object UiShot+RECT
[void][UiShot]::GetWindowRect($target, [ref]$rect)
$ox = $rect.Left; $oy = $rect.Top; $w = $rect.Right - $rect.Left; $hgt = $rect.Bottom - $rect.Top
Write-Output ("GEOMETRY {0}x{1} origin {2},{3}" -f $w, $hgt, $ox, $oy)
$saved = New-Object UiShot+POINT
[void][UiShot]::GetCursorPos([ref]$saved)
if ($ClickX -ge 0 -and $ClickY -ge 0) {
  $tx = $ox + $ClickX; $ty = $oy + $ClickY
  Write-Output ("CLICK {0},{1}" -f $tx, $ty)
  for ($r = 0; $r -lt $Clicks; $r++) {
    [void][UiShot]::SetCursorPos($tx, $ty); Start-Sleep -Milliseconds 160
    [UiShot]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 70
    [UiShot]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 320
  }
}
if ($Wheel -ne 0) {
  $wx = $ox + [int]($w * 0.52); $wy = $oy + [int]($hgt * 0.6)
  [void][UiShot]::SetCursorPos($wx, $wy); Start-Sleep -Milliseconds 200
  $delta = if ($Wheel -gt 0) { -120 } else { 120 }
  for ($s = 0; $s -lt [Math]::Abs($Wheel); $s++) { [UiShot]::mouse_event(0x0800, 0, 0, $delta, [IntPtr]::Zero); Start-Sleep -Milliseconds 140 }
  Start-Sleep -Milliseconds 1000
}
Start-Sleep -Milliseconds $WaitMs
$bmp = New-Object System.Drawing.Bitmap $w, $hgt
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($ox, $oy, 0, 0, (New-Object System.Drawing.Size $w, $hgt))
$g.Dispose()
$dir = Split-Path -Parent $OutPath
if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
$bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
if ($ClickX -ge 0) { [void][UiShot]::SetCursorPos($saved.X, $saved.Y) }
Write-Output ("SAVED {0}" -f $OutPath)
