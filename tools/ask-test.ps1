param(
  [string]$TitleLike = 'DeepSeek Harness',
  [string]$Question = 'explain includePath',
  [int]$OpenX = 92, [int]$OpenY = 240,
  [int]$TabX = 2474, [int]$TabY = 138,
  [int]$NewThreadX = 2526, [int]$NewThreadY = 165,
  [int]$TextX = 2400, [int]$TextY = 1280,
  [int]$SendX = 2350, [int]$SendY = 1340,
  [int]$MidWait = 8000,
  [int]$FinalWait = 80000
)
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public class AskUi2 {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int d, IntPtr e);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static string Title(IntPtr h) { int l = GetWindowTextLength(h); if (l <= 0) return ""; StringBuilder sb = new StringBuilder(l + 2); GetWindowText(h, sb, sb.Capacity); return sb.ToString(); }
  public static IntPtr FindLike(string like) {
    IntPtr best = IntPtr.Zero;
    List<IntPtr> all = new List<IntPtr>();
    EnumWindows(delegate(IntPtr h, IntPtr l) { all.Add(h); return true; }, IntPtr.Zero);
    foreach (IntPtr h in all) {
      string t = Title(h);
      if (t.IndexOf(like, StringComparison.OrdinalIgnoreCase) < 0) continue;
      if (t.StartsWith("GDI+")) continue;
      RECT r; if (!GetWindowRect(h, out r)) continue;
      if (r.Right - r.Left < 600) continue;
      best = h;
    }
    return best;
  }
}
"@

[void][AskUi2]::SetProcessDPIAware()
$h = [AskUi2]::FindLike($TitleLike)
if ($h -eq [IntPtr]::Zero) { Write-Output 'NOT_FOUND'; exit 2 }
if ([AskUi2]::IsIconic($h)) { [void][AskUi2]::ShowWindow($h, 9); Start-Sleep -Milliseconds 800 }
[void][AskUi2]::SetForegroundWindow($h)
Start-Sleep -Milliseconds 600

$rect = New-Object AskUi2+RECT
[void][AskUi2]::GetWindowRect($h, [ref]$rect)
$ox = $rect.Left; $oy = $rect.Top; $w = $rect.Right - $rect.Left; $ht = $rect.Bottom - $rect.Top
Write-Output ("WINDOW {0}x{1} at {2},{3}" -f $w, $ht, $ox, $oy)

$saved = New-Object AskUi2+POINT
[void][AskUi2]::GetCursorPos([ref]$saved)

function ClickAt([int]$x, [int]$y, [int]$times = 1) {
  for ($i = 0; $i -lt $times; $i++) {
    [void][AskUi2]::SetCursorPos($x, $y)
    Start-Sleep -Milliseconds 200
    [AskUi2]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
    Start-Sleep -Milliseconds 80
    [AskUi2]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
    Start-Sleep -Milliseconds 330
  }
}

function Capture([string]$name) {
  $bmp = New-Object System.Drawing.Bitmap $w, $ht
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $dc = $g.GetHdc()
  [void][AskUi2]::PrintWindow($h, $dc, 2)
  $g.ReleaseHdc($dc)
  $g.Dispose()
  $path = Join-Path 'artifacts' $name
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  Write-Output ('SHOT ' + $path)
}

# 1) open the reader panel (a reload may need the first click to focus)
ClickAt ($ox + $OpenX) ($oy + $OpenY) 3
Start-Sleep -Milliseconds 1500
# 2) ask tab
ClickAt ($ox + $TabX) ($oy + $TabY) 1
Start-Sleep -Milliseconds 800
# 3) fresh thread
ClickAt ($ox + $NewThreadX) ($oy + $NewThreadY) 1
Start-Sleep -Milliseconds 700
Capture 'ask-panel.png'

# 4) focus the box and type
ClickAt ($ox + $TextX) ($oy + $TextY) 1
[System.Windows.Forms.SendKeys]::SendWait($Question)
Start-Sleep -Milliseconds 700
Capture 'ask-typed.png'

# 5) send, sample once mid-flight, once after it should be done
ClickAt ($ox + $SendX) ($oy + $SendY) 1
Start-Sleep -Milliseconds $MidWait
Capture 'ask-pending.png'
Start-Sleep -Milliseconds $FinalWait
Capture 'ask-answer.png'

[void][AskUi2]::SetCursorPos($saved.X, $saved.Y)
Write-Output 'DONE'
