# -*- coding: utf-8 -*-
"""把 core.js 组装成两种可直接使用的形态：
1) 厦大选课课表.user.js  —— Tampermonkey / 油猴脚本
2) 安装书签.html         —— 拖到书签栏即可用的零安装书签版
"""
import os
import html
import urllib.parse

BASE = os.path.dirname(os.path.abspath(__file__))
core = open(os.path.join(BASE, 'core.js'), encoding='utf-8').read()

USERSCRIPT_HEADER = """// ==UserScript==
// @name         厦大选课课表助手
// @namespace    workbuddy.xmu.timetable
// @version      1.5.0
// @description  在厦门大学选课页面一键读取当前批次课程并自动载入已选上/预选课程，直接在当前标签页盖上课表；点教学班「＋ 加入」进课表（冲突先弹窗、冲突格拉长标红）
// @author       WorkBuddy
// @match        https://xk.xmu.edu.cn/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

"""

userscript_path = os.path.join(BASE, '厦大选课课表.user.js')
open(userscript_path, 'w', encoding='utf-8').write(USERSCRIPT_HEADER + core)
print('written', userscript_path, os.path.getsize(userscript_path), 'bytes')

# ---------- 书签版 ----------
bm_code = core + "\n;try{if(window.__XK_TIMETABLE_TOOL__){window.__XK_TIMETABLE_TOOL__.run();}}catch(e){}\n;void 0;"
bm_url = "javascript:" + urllib.parse.quote(bm_code, safe="")
print('bookmarklet url length', len(bm_url))

bookmark_html = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>安装厦大选课课表书签</title>
<style>
  body{margin:0;background:#f1f5f9;color:#1f2937;font-family:"PingFang SC","Microsoft YaHei","Segoe UI",system-ui,sans-serif;font-size:14px;line-height:1.7;}
  .wrap{max-width:860px;margin:0 auto;padding:34px 22px 60px;}
  .hero{background:linear-gradient(120deg,#1e3a8a,#2563eb);color:#fff;border-radius:18px;padding:24px 28px;box-shadow:0 10px 30px rgba(29,78,216,.25);}
  .hero h1{margin:0 0 6px;font-size:22px;}
  .hero p{margin:0;opacity:.92;font-size:13.5px;}
  .card{background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:20px 24px;margin-top:16px;}
  .card h2{margin:0 0 10px;font-size:16px;}
  .step{display:flex;gap:12px;margin:12px 0;}
  .step .n{flex:none;width:26px;height:26px;border-radius:50%;background:#dbeafe;color:#1e40af;font-weight:700;display:flex;align-items:center;justify-content:center;font-size:13px;margin-top:2px;}
  .bm-row{display:flex;align-items:center;gap:16px;flex-wrap:wrap;background:#eff6ff;border:2px dashed #93c5fd;border-radius:14px;padding:16px 20px;margin:10px 0 4px;}
  .bm{display:inline-block;background:linear-gradient(135deg,#1d4ed8,#2563eb);color:#fff !important;text-decoration:none;font-weight:700;font-size:15px;padding:12px 22px;border-radius:999px;box-shadow:0 8px 20px rgba(29,78,216,.35);cursor:grab;user-select:none;}
  .bm:active{cursor:grabbing;}
  code{background:#f1f5f9;border-radius:5px;padding:1px 6px;font-family:Consolas,Menlo,monospace;font-size:12.5px;}
  .tip{background:#fffbeb;border:1px solid #fde68a;color:#92400e;border-radius:12px;padding:10px 14px;font-size:12.5px;margin-top:10px;}
  .muted{color:#6b7280;font-size:12.5px;}
  ol{padding-left:20px;margin:8px 0;}
  li{margin:6px 0;}
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <h1>📅 厦大选课课表 · 书签版 <span style="font-size:13px;font-weight:500;opacity:.85">v1.5.0</span></h1>
    <p>不用装扩展：把下面这个按钮拖到浏览器书签栏。以后在选课页面点一下，课表会直接盖在当前选课标签页上（不用等新窗口、不会再有旧窗口）：打开时会<b>自动读取并载入你已选上、已预选（志愿）的教学班</b>，左边按分类列出课程，点教学班右侧的「＋ 加入」也能直接进课表，时间冲突时会先弹窗提示；顶部随时可以「关闭课表，回到选课页面」。</p>
  </div>

  <div class="card">
    <h2>第一步：把按钮拖到书签栏</h2>
    <p class="muted" style="margin-top:0">如果没看到书签栏，在 Edge / Chrome 里按 <code>Ctrl + Shift + B</code> 让它显示出来。</p>
    <div class="bm-row">
      <a class="bm" id="bm" href="__BM_URL__" title="把拖我到书签栏">📅 生成厦大选课课表</a>
      <span class="muted">← 按住这个蓝色按钮，拖到浏览器顶部书签栏松手<br>（也可以右键复制链接，新建书签，把链接粘贴到“网址”里）</span>
    </div>
    <div class="tip">书签名建议改成「📅 生成选课课表」，以后好找。如果书签栏放不下，拖到「其他收藏夹 / 书签栏」文件夹里也行。</div>
  </div>

  <div class="card">
    <h2>第二步：打开选课链接，点书签</h2>
    <ol>
      <li>先正常登录厦大选课系统，打开选课页面（地址形如 <code>https://xk.xmu.edu.cn/xsxkxmu/elective/grablessons?batchId=…</code>），等课程列表加载出来。</li>
      <li>点一下书签栏里的「📅 生成厦大选课课表」。</li>
      <li>课表会<b>直接盖在当前选课标签页上</b>（整个页面变成本工具，不用等新窗口）；顶部黑色细条显示版本号 v1.5.0，右边有「✕ 关闭课表，回到选课页面」。</li>
      <li>打开时会<b>自动把系统里「已选上」和「预选（志愿 / 校选）」的教学班载入课表</b>，卡片上标「已选上 / 预选志愿 / 预选校选」；左侧最上面的「已选上 / 预选」分类也能看到它们。不想看某一门可以点卡片右上角 × 移出，之后点「↻ 重新载入已选 / 预选」可以加回。</li>
      <li>左边是<b>按类别分框的选课清单</b>，展开分类框 → 点教学班右侧的<b>「＋ 加入」</b>，课程就直接出现在课表上，不用再点其他按钮。</li>
      <li>「体育课」「校选课」这两个分类会自动把<b>与当前课表时间不冲突</b>的课程排到最上面（标「✓ 不冲突」），时间冲突的排在下面的红色分组里；同一门课里不冲突的教学班也排在前面。加课或移出后会实时重排。</li>
      <li>如果要加的课和课表里已有课程时间冲突，会先<b>弹窗列出冲突的课程</b>，点「仍然加入」才会加进去。</li>
      <li>冲突时那一格会自动<b>拉长</b>放下所有卡片，并把<b>格子外框标红</b>提示冲突；点「✓ 已加入」或卡片右上角 × 可移出课表。</li>
      <li>点左上角可以<b>下载 HTML 文件</b>永久保存（含当前课表），或者打印 / 存为 PDF。</li>
    </ol>
    <div class="tip">如果提示“当前标签页不是选课页面”：说明你现在停在旧的课表页/别的网页，切回选课系统的标签页再点书签即可。<br>如果一直停在“正在生成”：可能登录过期了，重新登录后刷新选课页面再点一次。</div>
  </div>

  <div class="card">
    <h2>其他说明</h2>
    <ul>
      <li>所有类别（本专业计划课程、体育、校选课等）都放在左侧分类框里，按需展开点「＋ 加入」；默认只展开「本专业计划课程」。「体育课」「校选课」会按「与课表时间不冲突优先」排序，方便直接挑不冲突的班。</li>
      <li>数据只读当前登录账号在选课系统里能看到的课程、已选上和预选（志愿）记录，不会替你选课，也不会修改任何选课数据。</li>
      <li>已加入课表的课程会保存在这台电脑的浏览器里（和选课页面同一个网站），下次打开还在。</li>
      <li>书签只是“读取当前选课页的课程、已选上和预选记录并画成课表”，所有请求都是只读查询，不会替你选课，也不会修改任何选课数据。</li>
      <li>如果你更习惯油猴脚本，同一个文件夹里的 <code>厦大选课课表.user.js</code> 是 Tampermonkey 版本，装好后选课页面右下角会常驻「📅 生成选课课表」按钮。</li>
    </ul>
  </div>
</div>
<script>
// 防止拖动时误触打开
document.getElementById('bm').addEventListener('click', function(e){ e.preventDefault(); });
</script>
</body>
</html>
"""
bookmark_html = bookmark_html.replace('__BM_URL__', html.escape(bm_url, quote=True))
bm_path = os.path.join(BASE, '安装书签.html')
open(bm_path, 'w', encoding='utf-8').write(bookmark_html)
print('written', bm_path, os.path.getsize(bm_path), 'bytes')
