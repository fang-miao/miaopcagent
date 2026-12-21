param(
  [string]$Action,
  [int]$X = 0,
  [int]$Y = 0,
  [string]$Text = "",
  [string]$Keys = "",
  [int]$Width = 1280,
  [int]$RX = -1,
  [int]$RY = 0,
  [int]$RW = 0,
  [int]$RH = 0
)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class MiaoMouse {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, IntPtr extra);
}
"@
if ($Action -eq "batch") {
  $steps = $Text | ConvertFrom-Json
  $ws = New-Object -ComObject WScript.Shell
  foreach ($st in $steps) {
    switch ($st.action) {
      "click" {
        [MiaoMouse]::SetCursorPos([int]$st.x, [int]$st.y) | Out-Null
        Start-Sleep -Milliseconds 120
        [MiaoMouse]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
        Start-Sleep -Milliseconds 60
        [MiaoMouse]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
      }
      "type" { Set-Clipboard -Value $st.text; Start-Sleep -Milliseconds 150; $ws.SendKeys('^v') }
      "key" { $ws.SendKeys($st.keys) }
      "wait" { Start-Sleep -Milliseconds ([int]$st.ms) }
      "activate" { $ws.AppActivate($st.text) | Out-Null }
    }
    Start-Sleep -Milliseconds 200
  }
  "{`"ok`":true,`"steps`":$($steps.Count)}"
  return
}
switch ($Action) {
  "shot" {
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    if ($RX -ge 0 -and $RW -gt 0 -and $RH -gt 0) {
      $b = New-Object System.Drawing.Rectangle($RX, $RY, $RW, $RH)
    }
    $bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
    $h = [int]($b.Height * $Width / $b.Width)
    $small = New-Object System.Drawing.Bitmap($bmp, $Width, $h)
    $path = Join-Path $PSScriptRoot "shot.jpg"
    $small.Save($path, [System.Drawing.Imaging.ImageFormat]::Jpeg)
    $g.Dispose(); $bmp.Dispose(); $small.Dispose()
    $len = (Get-Item $path).Length
    "{`"ok`":true,`"path`":`"D:\\RJ\\MiaoPCAgent\\shot.jpg`",`"bytes`":$len,`"screenW`":$($b.Width),`"screenH`":$($b.Height),`"shotW`":$Width,`"shotH`":$h}"
  }
  "click" {
    [MiaoMouse]::SetCursorPos($X, $Y) | Out-Null
    Start-Sleep -Milliseconds 150
    [MiaoMouse]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
    Start-Sleep -Milliseconds 80
    [MiaoMouse]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
    "{`"ok`":true,`"clicked`":[$X,$Y]}"
  }
  "type" {
    Set-Clipboard -Value $Text
    Start-Sleep -Milliseconds 200
    $ws = New-Object -ComObject WScript.Shell
    $ws.SendKeys('^v')
    "{`"ok`":true,`"typed`":$($Text.Length)}"
  }
  "key" {
    $ws = New-Object -ComObject WScript.Shell
    $ws.SendKeys($Keys)
    "{`"ok`":true,`"keys`":`"$Keys`"}"
  }
  "activate" {
    $ws = New-Object -ComObject WScript.Shell
    $ok = $ws.AppActivate($Text)
    "{`"ok`":$($ok.ToString().ToLower()),`"window`":`"$Text`"}"
  }
}
