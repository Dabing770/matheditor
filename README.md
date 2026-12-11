# 数学编辑器 · Math Editor

一个在浏览器里写数学的网页编辑器：文字与公式混排，公式的输入方式与芬兰高考（YO）使用的
[Abitti 数学编辑器](https://math-demo.abitti.fi/)（[digabi/rich-text-editor](https://github.com/digabi/rich-text-editor)）相同，
可以保存为 **LaTeX（.tex）** 或 **PDF**。纯静态网页，无需服务器，可直接部署到 GitHub Pages。

## 功能

- **公式输入**：按 `Ctrl + E` 在光标处插入公式。公式框上方是可视化编辑器（MathQuill），下方是 LaTeX 源码，两边实时同步。
  - 公式内：`/` 分数，`*` 乘号，`^` 上标，`_` 下标，`\` 输入 LaTeX 命令（如 `\alpha`、`\sqrt`）
  - `Esc` 关闭公式，`Enter` 在下一行插入新公式，点击已有公式可重新编辑
  - 可视编辑器不支持的写法（如 `\begin{cases}`、矩阵）会自动切换为 LaTeX 编辑 + 实时预览
- **工具栏**：常用特殊字符（与 Abitti 的分组相同：基本符号与希腊字母、代数、几何与向量、逻辑与集合）和公式模板（分数、根号、积分、求和、极限、向量、矩阵等）
- **保存 LaTeX**：查看、复制或保存完整的 `.tex` 文档；含中文时自动使用 `ctexart`（请用 XeLaTeX 编译）；含图片时保存为 `.zip`
- **打开 .tex**：重新载入之前保存的 `.tex` 文件继续编辑
- **导出 PDF**：生成 A4 PDF；也可点「打印」通过系统打印对话框另存为矢量 PDF
- **保存位置**：在「设置」里可以选一个默认文件夹，之后导出的 PDF 和 `.tex` 直接存进去，也可以改成每次询问位置。这需要电脑上的 Chrome 或 Edge；Firefox、Safari 和手机浏览器不允许网页选择文件夹，文件会存到浏览器的下载文件夹
- **其他**：粘贴截图（`Ctrl + V`）、粘贴含 `$…$` 的文本自动转为公式、撤销/重做、自动保存到浏览器、中文 / 芬兰语 / 英语界面、手机可用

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
js/app.js         编辑器逻辑：公式框、工具栏、撤销、自动保存、导出
js/latex.js       编辑器内容 ⇄ LaTeX 的转换
js/symbols.js     工具栏的特殊字符和公式命令
js/i18n.js        界面文字（中文 / 芬兰语 / 英语）
```

## 使用的开源库

- [MathQuill](http://mathquill.com/) 0.10.1 —— 可视化公式编辑（需要 jQuery）
- [MathJax](https://www.mathjax.org/) 3.2.2 —— 把公式渲染成 SVG
- [html2pdf.js](https://github.com/eKoopmans/html2pdf.js) 0.10.1 —— 导出 PDF（点击时才加载）
- [JSZip](https://stuk.github.io/jszip/) 3.10.1 —— 含图片的 LaTeX 打包下载（需要时才加载）

本项目是独立实现，仅参考了 Abitti 编辑器的输入方式，与 Digabi / YTL 无关。
