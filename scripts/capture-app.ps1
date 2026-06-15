Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public class WinCapture {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr extra);
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint cBtn, UIntPtr extra);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern IntPtr FindWindow(string cls, string title);
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }
    public static IntPtr FindElectronApp() {
        IntPtr found = IntPtr.Zero;
        EnumWindows((hWnd, lp) => {
            if (!IsWindowVisible(hWnd)) return true;
            var sb = new StringBuilder(256); GetWindowText(hWnd, sb, 256);
            if (sb.ToString() == "PrecisionCut Studio") { found = hWnd; return false; }
            return true;
        }, IntPtr.Zero);
        return found;
    }
}
'@
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

Start-Sleep -Seconds 2

$hWnd = [WinCapture]::FindElectronApp()
if ($hWnd -eq [IntPtr]::Zero) { Write-Host "NOT FOUND"; exit 1 }
Write-Host "Found window: $hWnd"

# Win+D to minimize all
[WinCapture]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero)
[WinCapture]::keybd_event(0x44, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 100
[WinCapture]::keybd_event(0x44, 0, 2, [UIntPtr]::Zero)
[WinCapture]::keybd_event(0x5B, 0, 2, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 1000

[WinCapture]::ShowWindow($hWnd, 9)
[WinCapture]::SetForegroundWindow($hWnd)
Start-Sleep -Milliseconds 1000

$rect = New-Object WinCapture+RECT
[WinCapture]::GetWindowRect($hWnd, [ref]$rect)
$w = $rect.Right - $rect.Left; $h = $rect.Bottom - $rect.Top
Write-Host "Window at ($($rect.Left),$($rect.Top)) size ${w}x${h}"

# Screenshot the window
$bitmap = New-Object System.Drawing.Bitmap($w, $h)
$g = [System.Drawing.Graphics]::FromImage($bitmap)
$g.CopyFromScreen($rect.Left, $rect.Top, 0, 0, [System.Drawing.Size]::new($w, $h))
$bitmap.Save("C:\Users\Pc\Desktop\PrecisionCut\test-screenshots\app-isolated.png")
$g.Dispose(); $bitmap.Dispose()
Write-Host "Screenshot saved: app-isolated.png"

# Now click the Open File button
$btnX = $rect.Left + 590; $btnY = $rect.Top + 597
[WinCapture]::SetCursorPos($btnX, $btnY)
Start-Sleep -Milliseconds 400
[WinCapture]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 100
[WinCapture]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Write-Host "Clicked Open File at ($btnX, $btnY)"
Start-Sleep -Seconds 2

# Screenshot after click (file dialog should be open)
$screen = [System.Windows.Forms.Screen]::PrimaryScreen
$bmp2 = New-Object System.Drawing.Bitmap($screen.Bounds.Width, $screen.Bounds.Height)
$g2 = [System.Drawing.Graphics]::FromImage($bmp2)
$g2.CopyFromScreen($screen.Bounds.Location, [System.Drawing.Point]::Empty, $screen.Bounds.Size)
$bmp2.Save("C:\Users\Pc\Desktop\PrecisionCut\test-screenshots\after-click.png")
$g2.Dispose(); $bmp2.Dispose()
Write-Host "Screenshot saved: after-click.png"

# Type the file path in the dialog (if dialog opened)
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait("C:\Users\Pc\Desktop\test-video.mp4")
Start-Sleep -Milliseconds 500
[System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
Write-Host "Typed file path and pressed Enter"
Start-Sleep -Seconds 4

# Final screenshot of the app
$bmp3 = New-Object System.Drawing.Bitmap($w, $h)
$g3 = [System.Drawing.Graphics]::FromImage($bmp3)
$g3.CopyFromScreen($rect.Left, $rect.Top, 0, 0, [System.Drawing.Size]::new($w, $h))
$bmp3.Save("C:\Users\Pc\Desktop\PrecisionCut\test-screenshots\editor-view.png")
$g3.Dispose(); $bmp3.Dispose()
Write-Host "Done — editor-view.png saved"
