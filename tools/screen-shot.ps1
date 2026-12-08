param(
  [int]$ClickX = -1,
  [int]$ClickY = -1,
  [int]$Clicks = 1,
  [string]$OutPath = 'artifacts/screen.png',
  [int]$WaitMs = 900,
  [switch]$NoClick
)
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public class ScUi {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
  public delegate bool E(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(E cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int d, IntPtr e);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static string T(IntPtr h) { int l = GetWindowTextLength(h); if (l<=0) return ""; var sb = new StringBuilder(l+2); GetWindowText(h, sb, sb.Capacity); return sb.ToString(); }
  public static IntPtr Find(string like) {
    IntPtr best = IntPtr.Zero;
    List<IntPtr> all = new List<IntPtr>();
    EnumWindows(delegate(IntPtr h, IntPtr l) { all.Add(h); return true; }, IntPtr.Zero);
    foreach (IntPtr h in all) {
      if (!IsWindowVisible(h)) continue;
      string t = T(h);
      if (t.IndexOf(like, StringComparison.OrdinalIgnoreCase) < 0) continue;
      RECT r; if (!GetWindowRect(h, out r)) continue;
      if (r.R - r.L < 600) continue;
      best = h;
    }
    return best;
  }
}
"@

[void][ScUi]::SetProcessDPIAware()
$h = [ScUi]::Find('DeepSeek Harness')
if ($h -eq [IntPtr]::Zero) { Write-Output 'NOT_FOUND'; exit 2 }
$rect = New-Object ScUi+RECT
[void][ScUi]::GetWindowRect($h, [ref]$rect)
$w = $rect.R - $rect.L
$ht = $rect.B - $rect.T
Write-Output ("WINDOW {0}x{1} at {2},{3}" -f $w, $ht, $rect.L, $rect.T)

[void][ScUi]::SetForegroundWindow($h)
Start-Sleep -Milliseconds 400

if (-not $NoClick -and $ClickX -ge 0) {
  for ($i = 0; $i -lt $Clicks; $i++) {
    [void][ScUi]::SetCursorPos($rect.L + $ClickX, $rect.T + $ClickY)
    Start-Sleep -Milliseconds 180
    [ScUi]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
    Start-Sleep -Milliseconds 70
    [ScUi]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
    Start-Sleep -Milliseconds 380
  }
  Write-Output ("CLICK {0},{1} x{2}" -f ($rect.L + $ClickX), ($rect.T + $ClickY), $Clicks)
}

Start-Sleep -Milliseconds $WaitMs

# screen capture (keeps native menus that PrintWindow drops)
$bmp = New-Object System.Drawing.Bitmap $w, $ht
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($rect.L, $rect.T, 0, 0, (New-Object System.Drawing.Size $w, $ht))
$g.Dispose()
$bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
Write-Output ('SHOT ' + $OutPath)
