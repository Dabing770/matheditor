<#
  检查 GitHub Pages 上的网站是否完整。

  GitHub Pages 偶尔会把个别文件发布成 0 字节的空文件，而发布状态照样显示"成功"。
  这个脚本把网站上的每个文件和 GitHub 上 main 分支里的逐个比较大小，
  发现不一样的就列出来；加上 -Fix 会让 GitHub Pages 重新发布，再检查一遍。

  用法（在项目文件夹里运行）：
    powershell -ExecutionPolicy Bypass -File tools\check-site.ps1
    powershell -ExecutionPolicy Bypass -File tools\check-site.ps1 -Fix

  需要 git；等待发布和 -Fix 需要已登录的 GitHub CLI（gh）。
#>
param(
  [switch]$Fix,              # 发现坏文件时自动重新发布，再检查
  [int]$Tries = 3,           # -Fix 最多重新发布几次
  [string]$Branch = 'main'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Windows PowerShell 的下载进度条会让请求慢很多
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
Set-Location (Split-Path $PSScriptRoot -Parent)

# ---- 网站地址、仓库、要检查的版本 ----
$site = 'https://' + (Get-Content CNAME -Raw).Trim()
$remote = (git remote get-url origin).Trim()
if ($remote -notmatch 'github\.com[:/](.+?)(\.git)?$') { throw "不认识的远程仓库地址：$remote" }
$repo = $Matches[1]

git fetch --quiet origin $Branch
$sha = (git rev-parse "origin/$Branch").Trim()
if ((git rev-parse HEAD).Trim() -ne $sha -or (git status --porcelain)) {
  Write-Host "注意：本地有还没推送的改动。检查的是 GitHub 上 $Branch 分支的版本（$($sha.Substring(0,7))）。" -ForegroundColor Yellow
}

$hasGh = [bool](Get-Command gh -ErrorAction SilentlyContinue)
if (-not $hasGh) { Write-Host '没有找到 gh（GitHub CLI），不等发布完成，也不能 -Fix。' -ForegroundColor Yellow }

# 仓库里的文件和大小（不含 .gitignore、.nojekyll 这类以点开头的文件和空文件）
$files = @(git -c core.quotepath=off ls-tree -r -l --full-tree "origin/$Branch" | ForEach-Object {
  $meta, $path = $_ -split "`t", 2
  $size = [int64](($meta -split '\s+')[3])
  if ($size -gt 0 -and -not ($path -split '/' | Where-Object { $_.StartsWith('.') })) {
    [pscustomobject]@{ Path = $path; Size = $size }
  }
})

# index.html 里 ?v= 的版本号：用户的浏览器就是用这个地址加载的
$index = git show "origin/${Branch}:index.html" | Out-String
$version = if ($index -match '\?v=([\w.-]+)') { $Matches[1] } else { $null }

# ---- 等 GitHub Pages 发布完成 ----
function Get-Json($apiArgs) {
  $out = & gh @apiArgs 2>$null
  if ($LASTEXITCODE -ne 0) { throw "gh $($apiArgs -join ' ') 失败" }
  return ($out | Out-String | ConvertFrom-Json)
}

function Wait-Build {
  if (-not $script:hasGh) { return }
  $deadline = (Get-Date).AddMinutes(10)
  while ((Get-Date) -lt $deadline) {
    try {
      $build = Get-Json @('api', "repos/$repo/pages/builds/latest")
      $runs = Get-Json @('run', 'list', '-R', $repo, '-L', '10', '--json', 'status,name')
    } catch {
      Write-Host "读不到发布状态（gh 登录了吗？）：$_" -ForegroundColor Yellow
      $script:hasGh = $false
      return
    }
    $run = $runs | Where-Object { $_.name -eq 'pages build and deployment' } | Select-Object -First 1
    if ($build.status -eq 'errored') { throw "GitHub Pages 发布出错：$($build.error.message)" }
    if ($build.status -eq 'built' -and $build.commit -eq $sha -and (-not $run -or $run.status -eq 'completed')) { return }
    Write-Host "  等 GitHub Pages 发布完成（现在：$($build.status)）……"
    Start-Sleep -Seconds 15
  }
  Write-Host '等了 10 分钟还没发布完，先检查现在的网站。' -ForegroundColor Yellow
}

# ---- 检查 ----
function Get-RemoteSize($url) {
  try {
    $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 30 -Headers @{ 'Cache-Control' = 'no-cache' }
    return [int64]$r.RawContentStream.Length
  } catch {
    return -1
  }
}

function Test-Site {
  $bad = @()
  $n = 0
  foreach ($f in $files) {
    $n++
    Write-Host ("`r  检查 {0}/{1}" -f $n, $files.Count) -NoNewline
    $base = $site + '/' + (($f.Path -split '/' | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/')
    $urls = @($base + '?check=' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    if ($version -and $index.Contains("$($f.Path)?v=$version")) { $urls = @("$base`?v=$version") + $urls }
    foreach ($u in $urls) {
      $got = Get-RemoteSize $u
      if ($got -ne $f.Size) {
        $bad += [pscustomobject]@{ Path = $f.Path; Size = $f.Size; Got = $got }
        break
      }
    }
  }
  Write-Host ''
  return $bad
}

Write-Host "网站：$site   仓库：$repo   版本：$($sha.Substring(0,7))"
Wait-Build

for ($i = 0; ; $i++) {
  $bad = @(Test-Site)
  if ($bad.Count -eq 0) {
    Write-Host "全部 $($files.Count) 个文件完整。" -ForegroundColor Green
    exit 0
  }
  foreach ($b in $bad) {
    $what = if ($b.Got -lt 0) { '下载失败' } elseif ($b.Got -eq 0) { '是空文件' } else { "只有 $($b.Got) 字节" }
    Write-Host ("  坏：{0}  应为 {1} 字节，网站上{2}" -f $b.Path, $b.Size, $what) -ForegroundColor Red
  }
  if (-not $Fix -or -not $hasGh -or $i -ge $Tries) { break }
  Write-Host "让 GitHub Pages 重新发布（第 $($i + 1) 次）……"
  & gh api -X POST "repos/$repo/pages/builds" | Out-Null
  Start-Sleep -Seconds 20
  Wait-Build
  Start-Sleep -Seconds 30   # 让各地的缓存服务器换上新文件
}

if ($Fix) {
  Write-Host '重新发布后还是有坏文件。稍后再运行一次 -Fix，或者推送一个新提交。' -ForegroundColor Red
} else {
  Write-Host '加上 -Fix 运行，会自动让 GitHub Pages 重新发布再检查。' -ForegroundColor Yellow
}
exit 1
