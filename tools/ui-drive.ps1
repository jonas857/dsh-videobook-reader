param(
  [string]$TitleLike = 'DeepSeek Harness',
  [int]$ClickX = -1,
  [int]$ClickY = -1,
  [int]$Click2X = -1,
  [int]$Click2Y = -1,
  [int]$DragToX = -1,
  [int]$DragToY = -1,
  [int]$Wheel = 0,
  [int]$Clicks = 3,
  [string]$OutPath,
  [int]$WaitMs = 900,
  [switch]$Reminimize
)
Add-Type -AssemblyName System.Drawing

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class UiDrive {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)]
  public struct WINDOWPLACEMENT { public int length; public int flags; public int showCmd; public POINT ptMin; public POINT ptMax; public RECT rcNormal; }

  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetWindowPlacement(IntPtr h, ref WINDOWPLACEMENT p);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int d, IntPtr e);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();

  public static string Title(IntPtr h) {
    int l = GetWindowTextLength(h);
    if (l <= 0) return "";
    StringBuilder sb = new StringBuilder(l + 2);
    GetWindowText(h, sb, sb.Capacity);
    return sb.ToString();
  }

  public static IntPtr Find(string like) {
    IntPtr best = IntPtr.Zero;
    int bestArea = 0;
    List<IntPtr> all = new List<IntPtr>();
    EnumWindows(delegate(IntPtr h, IntPtr l) { all.Add(h); return true; }, IntPtr.Zero);
    foreach (IntPtr h in all) {
      string title = Title(h);
      if (title.IndexOf(like, StringComparison.OrdinalIgnoreCase) < 0) continue;
      if (title.StartsWith("GDI+")) continue;
      WINDOWPLACEMENT wp = new WINDOWPLACEMENT();
      wp.length = Marshal.SizeOf(wp);
      if (!GetWindowPlacement(h, ref wp)) continue;
      int w = wp.rcNormal.Right - wp.rcNormal.Left;
      int ht = wp.rcNormal.Bottom - wp.rcNormal.Top;
      if (w < 500 || ht < 400) continue;
      if (w * ht > bestArea) { bestArea = w * ht; best = h; }
    }
    return best;
  }
}
"@

[void][UiDrive]::SetProcessDPIAware()

$target = [UiDrive]::Find($TitleLike)
if ($target -eq [IntPtr]::Zero) { Write-Output "NOT_FOUND"; exit 2 }

$wasIconic = [UiDrive]::IsIconic($target)
Write-Output ("TARGET '{0}' iconic={1}" -f [UiDrive]::Title($target), $wasIconic)

if ($wasIconic) {
  [void][UiDrive]::ShowWindow($target, 9)   # SW_RESTORE
  Start-Sleep -Milliseconds 700
}
[void][UiDrive]::SetForegroundWindow($target)
Start-Sleep -Milliseconds 300

$rect = New-Object UiDrive+RECT
[void][UiDrive]::GetWindowRect($target, [ref]$rect)
$ox = $rect.Left; $oy = $rect.Top
$w = $rect.Right - $rect.Left; $hgt = $rect.Bottom - $rect.Top
Write-Output ("GEOMETRY {0}x{1} origin {2},{3}" -f $w, $hgt, $ox, $oy)

$saved = New-Object UiDrive+POINT
[void][UiDrive]::GetCursorPos([ref]$saved)

if ($ClickX -ge 0 -and $ClickY -ge 0) {
  $tx = $ox + $ClickX; $ty = $oy + $ClickY
  Write-Output ("CLICK {0},{1}" -f $tx, $ty)
  $rounds = $Clicks
  for ($r = 0; $r -lt $rounds; $r++) {
    [void][UiDrive]::SetCursorPos($tx, $ty)
    Start-Sleep -Milliseconds 160
    [UiDrive]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
    Start-Sleep -Milliseconds 70
    [UiDrive]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
    Start-Sleep -Milliseconds 320
  }

  if ($DragToX -ge 0 -and $DragToY -ge 0) {
    $dx = $ox + $DragToX; $dy = $oy + $DragToY
    Write-Output ("DRAG {0},{1}" -f $dx, $dy)
    Start-Sleep -Milliseconds 150
    [UiDrive]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)   # down
    Start-Sleep -Milliseconds 120
    # move in small steps so the browser tracks the drag
    for ($s = 1; $s -le 8; $s++) {
      $mx = [int]($tx + ($dx - $tx) * $s / 8)
      $my = [int]($ty + ($dy - $ty) * $s / 8)
      [void][UiDrive]::SetCursorPos($mx, $my)
      Start-Sleep -Milliseconds 45
    }
    [UiDrive]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)   # up
  } elseif ($Click2X -ge 0 -and $Click2Y -ge 0) {
    $t2x = $ox + $Click2X; $t2y = $oy + $Click2Y
    Write-Output ("CLICK2 {0},{1}" -f $t2x, $t2y)
    Start-Sleep -Milliseconds 500
    for ($r = 0; $r -lt 2; $r++) {
      [void][UiDrive]::SetCursorPos($t2x, $t2y)
      Start-Sleep -Milliseconds 160
      [UiDrive]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
      Start-Sleep -Milliseconds 70
      [UiDrive]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
      Start-Sleep -Milliseconds 320
    }
  }
}

Start-Sleep -Milliseconds $WaitMs

if ($Wheel -ne 0) {
  $wx = $ox + [int]($w * 0.52)
  $wy = $oy + [int]($hgt * 0.6)
  [void][UiDrive]::SetCursorPos($wx, $wy)
  Start-Sleep -Milliseconds 200
  $steps = [Math]::Abs($Wheel)
  $delta = if ($Wheel -gt 0) { -120 } else { 120 }
  for ($s = 0; $s -lt $steps; $s++) {
    [UiDrive]::mouse_event(0x0800, 0, 0, $delta, [IntPtr]::Zero)
    Start-Sleep -Milliseconds 140
  }
  Start-Sleep -Milliseconds 1200
}

$bitmap = New-Object System.Drawing.Bitmap $w, $hgt
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$hdc = $graphics.GetHdc()
$ok = [UiDrive]::PrintWindow($target, $hdc, 2)
$graphics.ReleaseHdc($hdc)
$graphics.Dispose()

$dir = Split-Path -Parent $OutPath
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
$bitmap.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()

if ($ClickX -ge 0) { [void][UiDrive]::SetCursorPos($saved.X, $saved.Y) }
if ($Reminimize -and $wasIconic) { [void][UiDrive]::ShowWindow($target, 6) }

Write-Output ("SAVED {0} printwindow={1}" -f $OutPath, $ok)

