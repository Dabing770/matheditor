# 数学编辑器 · Math Editor

一个在浏览器里写数学的网页编辑器：文字与公式混排，公式的输入方式与芬兰高考（YO）使用的
[Abitti 数学编辑器](https://math-demo.abitti.fi/)（[digabi/rich-text-editor](https://github.com/digabi/rich-text-editor)）相同，
可以保存为 **LaTeX（.tex）** 或 **PDF**。纯静态网页，无需服务器，可直接部署到 GitHub Pages。

## 功能

- **界面**：和 Google Docs 一样，文档名在左上角（点一下就能改名，也显示在浏览器标签上），下面是文件菜单；正文写在灰色背景上的一张 A4 白纸上，纸张大小、页边距和字号与导出的 PDF 相同，所以屏幕上在哪里换行，打印出来也在哪里换行。文档名是文件名，不印在页面上
- **公式输入**：按 `Ctrl + E` 在光标处插入公式。公式框上方是可视化编辑器，下方是 LaTeX 源码，两边实时同步。
  可视化编辑器用的是 Abitti 同款的 [@digabi/mathquill](https://www.npmjs.com/package/@digabi/mathquill) 0.10.12，设置也和 Abitti 一样（全部默认），所以同样的按键和按钮得到同样的 LaTeX。
  - 公式内：`/` 分数，`*` 乘号，`^` 上标，`_` 下标，`\` 输入 LaTeX 命令（如 `\alpha`、`\sqrt`）
  - 和 Abitti 一样：在指数、下标、分数等方框里输入 `+ − =` 不会自动跳出，要按 `→` 移出（`x^2+1` 会得到 `x^{2+1}`）；
    `pi`、`alpha`、`sqrt` 不会自动变成符号，要输入 `\pi`、`\alpha`；小数逗号写成 `3{,}14`
  - 方向键不会离开公式；`Esc` 关闭公式，LaTeX 栏里按 `Tab` 关闭公式，可视编辑器里按 `Shift + Tab` 关闭并回到公式前；`Enter` 在下一行插入新公式（刚输入的 `\命令` 会先被确认，如 `\intsub` 变成 `\bigg/…`；在 LaTeX 栏里 `Enter` 是换行），点击已有公式可重新编辑
  - 可视编辑器不支持的写法会自动切换为 LaTeX 编辑 + 实时预览
- **工具栏**：特殊字符和公式按钮与 Abitti 完全相同（同样的分组、顺序和生成的 LaTeX），
  包括芬兰式区间 `]x]`、代入线 `\bigg/`、单位向量 ī j̄ k̄、同位素左上下标、扩分/约分写法、`array` 表格等
- **保存 .tex / .md**：查看、复制或保存完整的 LaTeX 文档（含中文时自动使用 `ctexart`，请用 XeLaTeX 编译），或 Markdown 文档（公式写成 `$…$`，可直接放进 Obsidian）；含图片时保存为 `.zip`（附 images 文件夹）
- **打开 .tex / .md**：把 `.tex` 或 Markdown 文件打开成一篇新文档继续编辑。Markdown 的标题和提示框变成粗体行，`$…$` / `$$…$$` 变成公式，网络图片照常显示；本地图片（如 Obsidian 的 `![[图.png]]`）只留一个占位
- **多篇文档**：「文档」里列出浏览器中保存的所有文档，可以搜索、切换、复制和删除；「新建」开一篇新文档，原来的那篇不会被清空。没写任何内容的空文档离开时自动删除
- **版本历史**：写作时每 5 分钟自动保留一个版本，离开页面、切换文档和恢复旧版本之前也会保留，每篇保留最近 60 个。时钟按钮里可以预览任意旧版本并一键恢复（恢复后 `Ctrl + Z` 也能撤回）
- **分享链接**：链接按钮把整篇文档（文字、公式、函数图像、画图）压缩进链接本身，不经过任何服务器；别人打开链接会得到一份自己的副本。粘贴的截图太大，不放进链接
- **函数图像**：工具栏的「函数图像」按钮，用公式编辑器输入函数（如 `x^2-2x`、`\sin x`、`\sqrt{x}`、`e^x`、`|x|`），最多 6 个，可设坐标范围（y 轴可自动）、网格和函数式图例，插入为图片；点击图片可再次修改。Abitti 里没有这个工具，所以可以在「设置 → 工具」里关掉（模拟考试时）
- **测量数据与拟合**：工具栏的「数据」按钮，输入或从表格软件粘贴测量值（第一行可以是「V (ml)　p (kPa)」这样的标题），画成散点图，并按直线、正比例、二次、反比例、幂函数或指数拟合，图上显示方程和 R²，方程可以复制后粘贴成公式。也可以直接导入测量文件：YO 考试附带的 Logger Pro `.cmbl` 和 Vernier Graphical Analysis `.gambl`，以及 LibreOffice Calc 的 `.ods` 和 `.csv`。有多次测量（多张工作表）或多于两列数字时，可以选用哪一组、哪一列；Vernier 文件里的短符号（如 t、p）和单位会自动填好。也可以在「设置 → 工具」里关掉
- **画图**：画笔、直线、箭头（向量、力）、矩形、圆 / 椭圆、坐标轴、文字和橡皮擦，8 种预设颜色加一个可任意调的自选颜色（记住上次选的）、3 种线宽，可开网格并吸附到格点，按住 Shift 画 15° 角、正方形和圆；插入时自动裁掉空白，点击图片可再次修改。「电路元件」工具有芬兰课本里的 18 种电路符号（电池、电阻、灯泡、电流表、电压表、电容器、线圈、变压器、开关、二极管等）和导线：从一个接线点拖到另一个接线点，元件画在中间，端点自动接到已有的导线和元件上
- **导出 PDF**：生成 A4 PDF；也可点「打印」通过系统打印对话框另存为矢量 PDF
- **保存位置**：在「设置」里可以选一个默认文件夹，之后导出的 PDF 和 `.tex` 直接存进去，也可以改成每次询问位置。这需要电脑上的 Chrome 或 Edge；Firefox、Safari 和手机浏览器不允许网页选择文件夹，文件会存到浏览器的下载文件夹
- **图片大小**：鼠标移到图片（截图、函数图像、画图、数据图）上，拖右下角的蓝色方块即可放大缩小，双击方块恢复原大小；改过大小的图再编辑时保持这个大小
- **字数**：底栏显示不含空格的字符数；选中一段文字时显示这段的字符数（比如只数一道题的答案）。公式不计入
- **其他**：粘贴截图（`Ctrl + V`）、粘贴含 `$…$` 的文本自动转为公式、撤销/重做、自动保存到浏览器、英语 / 芬兰语 / 中文界面（默认英语，可在「设置」里切换，选择会被记住）、手机可用

## 本地运行

所有文件都是静态的，用任意静态服务器打开即可，例如：

```powershell
py -m http.server 8765
```

然后访问 <http://localhost:8765>。（需要联网加载 MathJax、MathQuill 等 CDN 资源。）

## 部署到 GitHub Pages

1. 在 GitHub 新建一个仓库（例如 `matheditor`），不要勾选添加 README。
2. 在本文件夹中执行（把 `<你的用户名>` 换成自己的 GitHub 用户名）：

   ```powershell
   git init
   git add .
   git commit -m "数学编辑器"
   git branch -M main
   git remote add origin https://github.com/<你的用户名>/matheditor.git
   git push -u origin main
   ```

3. 打开仓库的 **Settings → Pages**，在 **Build and deployment** 下选择
   **Source: Deploy from a branch**，分支选 `main`，目录选 `/ (root)`，点 **Save**。
4. 一两分钟后即可访问：`https://<你的用户名>.github.io/matheditor/`

之后每次 `git push`，网页会自动更新。

## 文件结构

```
index.html        页面结构
css/style.css     样式（含打印样式）
js/app.js         编辑器逻辑：公式框、工具栏、撤销、自动保存、文档管理、版本历史、分享链接、导出
js/latex.js       编辑器内容 ⇄ LaTeX 的转换
js/db.js          IndexedDB：文档、版本历史、保存文件夹
js/plot.js        函数图像：公式解析、绘制、对话框
js/draw.js        画图板（含电路元件）
js/fit.js         测量数据表格、拟合与数据图
js/markdown.js    Markdown 导出和导入
js/symbols.js     工具栏的特殊字符和公式命令
js/i18n.js        界面文字（中文 / 芬兰语 / 英语）
```

## 使用的开源库

- [@digabi/mathquill](https://github.com/digabi/mathquill) 0.10.12 —— Abitti 使用的 MathQuill 分支，可视化公式编辑（需要 jQuery；MPL-2.0）
- [MathJax](https://www.mathjax.org/) 3.2.2 —— 把公式渲染成 SVG
- [html2pdf.js](https://github.com/eKoopmans/html2pdf.js) 0.10.1 —— 导出 PDF（点击时才加载）
- [JSZip](https://stuk.github.io/jszip/) 3.10.1 —— 含图片的 LaTeX 打包下载（需要时才加载）

工具栏的字符与公式按钮列表取自 [digabi/rich-text-editor](https://github.com/digabi/rich-text-editor)
（© 2017 Matriculation Examination Board, Finland，MIT 许可，许可声明见 `js/symbols.js`）。
其余部分是独立实现，与 Digabi / YTL 无关。
