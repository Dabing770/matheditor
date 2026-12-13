# 数学编辑器 · Matikkaeditori · Math Editor

**[简体中文](#简体中文) · [Suomi](#suomi) · [English](#english)**

---

## 简体中文

一个在浏览器里写数学的网页编辑器：文字与公式混排，公式的输入方式与芬兰高考（YO）使用的
[Abitti 数学编辑器](https://math-demo.abitti.fi/)（[digabi/rich-text-editor](https://github.com/digabi/rich-text-editor)）相同，
可以保存为 **LaTeX（.tex）** 或 **PDF**。纯静态网页，无需服务器，可直接部署到 GitHub Pages。

### 功能

- **界面**：和 Google Docs 一样，文档名在左上角（点一下就能改名，也显示在浏览器标签上），下面是文件菜单；正文写在灰色背景上的一张 A4 白纸上，纸张大小、页边距和字号与导出的 PDF 相同，所以屏幕上在哪里换行，打印出来也在哪里换行。文档名是文件名，不印在页面上
- **分页显示和页码**：正文像 Google Docs 一样分成一页一页的 A4 纸，分页的位置和导出的 PDF 完全相同（一行不会被切成两半），每页底部有「1 / 3」这样的页码，底栏显示总页数。`Ctrl + Enter` 或工具栏的分页按钮插入分页符，光标后面的内容从下一页开始；页码可以在「设置 → 页面」里关掉。窗口太窄放不下整张 A4 纸时（如手机上），正文按窗口宽度排，不分页
- **标题、列表和大纲**：工具栏的样式菜单可以把一行设成正文、标题 1、标题 2 或标题 3；项目符号列表（`Ctrl + Shift + 8`）和编号列表（`Ctrl + Shift + 7`），在列表里按 `Tab` 缩进一级、`Shift + Tab` 退回。大纲按钮在页面左边列出所有标题，点一下就跳过去。标题、列表和分页符在 `.tex`（`\section*`、`itemize` / `enumerate`、`\newpage`）、Markdown、PDF 和分享链接里都会保留
- **字号和缩放**：选中文字后用工具栏的「− 12 +」改字号（单位是磅，也可以直接输入数字），`Ctrl + Shift + .` / `Ctrl + Shift + ,` 每次大或小 1 磅；没选文字时，改的是接下来要打的字。缩放菜单（50%–200%）只改屏幕上的显示大小，不影响 PDF。保存 `.tex` 时字号换成最接近的 LaTeX 字号（`\large` 等）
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
- **打开 .tex / .md**：把 `.tex` 或 Markdown 文件打开成一篇新文档继续编辑。Markdown 开头的 `#` 标题是文档名，其余标题和列表照样变成标题和列表，提示框变成粗体行，`$…$` / `$$…$$` 变成公式，网络图片照常显示；本地图片（如 Obsidian 的 `![[图.png]]`）只留一个占位
- **多篇文档**：「文档」里列出浏览器中保存的所有文档，可以搜索、切换、复制和删除；「新建」开一篇新文档，原来的那篇不会被清空。没写任何内容的空文档离开时自动删除
- **版本历史**：写作时每 5 分钟自动保留一个版本，离开页面、切换文档和恢复旧版本之前也会保留，每篇保留最近 60 个。时钟按钮里可以预览任意旧版本并一键恢复（恢复后 `Ctrl + Z` 也能撤回）
- **分享链接**：链接按钮把整篇文档（文字、公式、函数图像、画图）压缩进链接本身，不经过任何服务器；别人打开链接会得到一份自己的副本。粘贴的截图太大，不放进链接
- **函数图像**：工具栏的「函数图像」按钮，用公式编辑器输入函数（如 `x^2-2x`、`\sin x`、`\sqrt{x}`、`e^x`、`|x|`），最多 6 个，可设坐标范围（y 轴可自动）、网格和函数式图例，插入为图片；点击图片可再次修改。Abitti 里没有这个工具，所以可以在「设置 → 工具」里关掉（模拟考试时）
- **测量数据与拟合**：工具栏的「数据」按钮，输入或从表格软件粘贴测量值（第一行可以是「V (ml)　p (kPa)」这样的标题），画成散点图，并按直线、正比例、二次、反比例、幂函数或指数拟合，图上显示方程和 R²，方程可以复制后粘贴成公式。也可以直接导入测量文件：YO 考试附带的 Logger Pro `.cmbl` 和 Vernier Graphical Analysis `.gambl`，以及 LibreOffice Calc 的 `.ods` 和 `.csv`；文件可以用按钮选，也可以直接拖进数据窗口，拖到文档上会自动打开数据窗口并导入。有多次测量（多张工作表）或多于两列数字时，可以选用哪一组、哪一列；Vernier 文件里的短符号（如 t、p）和单位会自动填好。和 Vernier 一样可以加「计算列」（laskettu sarake，最多 3 列）：写上名称、单位和公式，例如 `1/V`、`p*V`、`s/t^2`、`sqrt(l)`、`ln(p)`，公式里用各列的名称，可以用 + − * / ^ ² ³ √、括号、sqrt ln lg exp abs sin cos tan（角度制）和 π；算出的值显示在表格里，可以选到横轴或纵轴上去拟合（比如 p 对 1/V 画成直线）。「分析」里可以插值（interpoloi，给定横轴的值读出纵轴的值）、画切线求导数（derivaatta）和求积分即曲线下的面积（integraali，从 a 到 b）：有拟合时按拟合曲线算，不拟合时按测量点之间的连线算（只能在测量范围内）；图上画出虚线、切线和阴影面积，结果带单位（如 m/s²）显示在方程旁边，随图一起插入。也可以在「设置 → 工具」里关掉
- **画图**：移动（点一下选中图形或文字并拖动，在空白处拖出方框可以一次选多个；选中后 Delete 删除、方向键微调，换颜色、线宽或虚线会改到选中的图形上）、画笔、直线、箭头（向量、力）、矩形、圆 / 椭圆、三角形（工具栏下方选任意、直角、等腰或等边：拖出一条边，再点第三个顶点；直角三角形的直角在离第三个顶点近的一端，并画上直角符号；等腰三角形的顶点总在底边的垂直平分线上；等边三角形拖出一条边松开就画好。按住 Shift 边按 15° 取角，Esc 放弃）、坐标轴、文字（可以写下标 `F_1`、`F_{max}`，上标 `x^2`，向量箭头 `\vec{F}`；按「Σ」按钮或在画布上按 Ctrl+E 写公式，用的是和正文 Ctrl+E 一样的公式编辑器：上面直接写（`/` 变分数、`^` 上标、`_` 下标，上方只有向量和根号两个按钮），下面同步显示 LaTeX，也可以直接改 LaTeX；Enter、Esc 或再按 Ctrl+E 结束。公式用 MathJax 排版，颜色和大小跟着所选的颜色和线宽；用文字工具点已有的文字可以修改）、橡皮（只擦掉碰到的那一部分，网格不受影响，插入后再打开还能撤销）和删除图形（点一下删掉整笔），8 种预设颜色加一个可任意调的自选颜色（记住上次选的）、3 种线宽和虚线（直线、箭头、画笔、矩形和椭圆都可以画成虚线），可开网格并吸附到格点，按住 Shift 画 15° 角、正方形和圆；插入时自动裁掉空白，点击图片可再次修改。「电路元件」工具有芬兰课本里的 18 种电路符号（电池、电阻、灯泡、电流表、电压表、电容器、线圈、变压器、开关、二极管等）和导线：从一个接线点拖到另一个接线点，元件画在中间，端点自动接到已有的导线和元件上
- **MAFY 数表分屏**：工具栏的「MAFY」按钮在右侧打开 [mafytaulukot.fi](https://mafytaulukot.fi/)，左边写文档、右边查公式和数据。拖分屏左边的把手可以调宽度（双击恢复，往右一甩就关掉），宽到放不下整张 A4 纸时可以把缩放调到 90% 或 75%；关掉再打开时停在原来查到的地方，刷新页面后也会记住分屏是开着的。手机上分屏是从下面升起的半屏面板，按住顶部往下拉就收起。需要联网；网站在框里打不开时，点分屏顶部的按钮在新标签页中打开。模拟考试时可以在「设置 → 工具」里关掉
- **导出 PDF**：生成 A4 PDF，分页和屏幕上一样，带页码；也可点「打印」通过系统打印对话框另存为矢量 PDF
- **保存位置**：在「设置」里可以选一个默认文件夹，之后导出的 PDF 和 `.tex` 直接存进去，也可以改成每次询问位置。这需要电脑上的 Chrome 或 Edge；Firefox、Safari 和手机浏览器不允许网页选择文件夹，文件会存到浏览器的下载文件夹
- **图片大小**：鼠标移到图片（截图、函数图像、画图、数据图）上，拖右下角的蓝色方块即可放大缩小，双击方块恢复原大小；改过大小的图再编辑时保持这个大小
- **字数**：底栏显示不含空格的字符数；选中一段文字时显示这段的字符数（比如只数一道题的答案）。公式不计入
- **其他**：粘贴截图（`Ctrl + V`）、粘贴含 `$…$` 的文本自动转为公式、撤销/重做、自动保存到浏览器、英语 / 芬兰语 / 中文界面（默认英语，可在「设置」里切换，选择会被记住）、手机可用

### 本地运行

所有文件都是静态的，用任意静态服务器打开即可，例如：

```powershell
py -m http.server 8765
```

然后访问 <http://localhost:8765>。（需要联网加载 MathJax、MathQuill 等 CDN 资源。）

### 部署到 GitHub Pages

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

#### 推送后检查网站

GitHub Pages 偶尔会把个别文件发布成 0 字节的空文件，发布状态却照样显示成功，网页就会打不开（没有样式、按钮乱排）。每次推送后，在项目文件夹里运行：

```powershell
powershell -ExecutionPolicy Bypass -File tools\check-site.ps1
```

脚本会等 GitHub Pages 发布完，再把网站上的每个文件和 GitHub 上 `main` 分支里的逐个比较大小，列出不一样的文件。加上 `-Fix` 会自动让 GitHub Pages 重新发布再检查（最多 3 次）：

```powershell
powershell -ExecutionPolicy Bypass -File tools\check-site.ps1 -Fix
```

需要 git；等待发布和 `-Fix` 需要已登录的 [GitHub CLI](https://cli.github.com/)（`gh auth login`）。已经打不开的用户，修好后按 Ctrl+F5 强制刷新即可。

### 文件结构

```
index.html        页面结构
css/style.css     样式（含打印样式）
js/app.js         编辑器逻辑：公式框、工具栏、分页显示、标题列表与大纲、字号与缩放、MAFY 分屏、撤销、自动保存、文档管理、版本历史、分享链接、导出
js/latex.js       编辑器内容 ⇄ LaTeX 的转换
js/db.js          IndexedDB：文档、版本历史、保存文件夹
js/plot.js        函数图像：公式解析、绘制、对话框
js/draw.js        画图板（含电路元件）
js/fit.js         测量数据表格、拟合与数据图
js/markdown.js    Markdown 导出和导入
js/symbols.js     工具栏的特殊字符和公式命令
js/i18n.js        界面文字（中文 / 芬兰语 / 英语）
tools/check-site.ps1  推送后检查网站上的文件是否完整
```

### 使用的开源库

- [@digabi/mathquill](https://github.com/digabi/mathquill) 0.10.12 —— Abitti 使用的 MathQuill 分支，可视化公式编辑（需要 jQuery；MPL-2.0）
- [MathJax](https://www.mathjax.org/) 3.2.2 —— 把公式渲染成 SVG
- [html2pdf.js](https://github.com/eKoopmans/html2pdf.js) 0.10.1 —— 导出 PDF（点击时才加载）
- [JSZip](https://stuk.github.io/jszip/) 3.10.1 —— 含图片的 LaTeX 打包下载（需要时才加载）

工具栏的字符与公式按钮列表取自 [digabi/rich-text-editor](https://github.com/digabi/rich-text-editor)
（© 2017 Matriculation Examination Board, Finland，MIT 许可，许可声明见 `js/symbols.js`）。
其余部分是独立实现，与 Digabi / YTL 无关。

---

## Suomi

Selaimessa toimiva editori matematiikan kirjoittamiseen: tekstiä ja kaavoja sekaisin. Kaavat kirjoitetaan samalla tavalla kuin ylioppilaskokeissa käytettävässä
[Abitin matikkaeditorissa](https://math-demo.abitti.fi/) ([digabi/rich-text-editor](https://github.com/digabi/rich-text-editor)),
ja työn voi tallentaa **LaTeX-tiedostona (.tex)** tai **PDF:nä**. Pelkkä staattinen verkkosivu: palvelinta ei tarvita, ja sen voi julkaista suoraan GitHub Pagesissa.

### Ominaisuudet

- **Näkymä**: kuten Google Docsissa, asiakirjan nimi on vasemmassa yläkulmassa (nimeä voi muuttaa klikkaamalla, ja se näkyy myös selaimen välilehdessä) ja sen alla on tiedostovalikko. Teksti kirjoitetaan harmaalla taustalla olevalle valkoiselle A4-arkille, jonka koko, marginaalit ja fonttikoko ovat samat kuin viedyssä PDF:ssä, joten rivit vaihtuvat näytöllä samoissa kohdissa kuin tulosteessa. Asiakirjan nimi on tiedostonimi, eikä sitä tulosteta sivulle
- **Sivut ja sivunumerot**: teksti jakautuu Google Docsin tapaan A4-sivuiksi täsmälleen samoista kohdista kuin viedyssä PDF:ssä (riviä ei koskaan katkaista kahtia). Jokaisen sivun alareunassa on sivunumero, esim. ”1 / 3”, ja alapalkki näyttää sivumäärän. `Ctrl + Enter` tai työkalurivin sivunvaihtopainike lisää sivunvaihdon, jolloin kohdistimen jälkeinen sisältö alkaa seuraavalta sivulta; sivunumerot voi poistaa kohdasta **Asetukset → Sivu**. Jos ikkuna on liian kapea koko A4-arkille (esim. puhelimessa), teksti asettuu ikkunan levyiseksi ilman sivujakoa
- **Otsikot, luettelot ja jäsennys**: työkalurivin tyylivalikosta rivin voi muuttaa normaaliksi tekstiksi tai otsikoksi 1, 2 tai 3. Luettelomerkit (`Ctrl + Shift + 8`) ja numeroitu luettelo (`Ctrl + Shift + 7`); luettelossa `Tab` sisentää yhden tason ja `Shift + Tab` palauttaa. **Jäsennys**-painike näyttää kaikki otsikot sivun vasemmalla puolella, ja otsikkoa klikkaamalla pääsee sen kohdalle. Otsikot, luettelot ja sivunvaihdot säilyvät `.tex`-tiedostossa (`\section*`, `itemize` / `enumerate`, `\newpage`), Markdownissa, PDF:ssä ja jakolinkeissä
- **Fonttikoko ja zoomaus**: valitse teksti ja muuta sen kokoa työkalurivin ”− 12 +” -säätimellä (pisteinä; luvun voi myös kirjoittaa), `Ctrl + Shift + .` / `Ctrl + Shift + ,` suurentaa tai pienentää 1 pisteen kerrallaan. Jos tekstiä ei ole valittu, muutos koskee seuraavaksi kirjoitettavaa tekstiä. Zoomausvalikko (50–200 %) muuttaa vain kokoa näytöllä eikä vaikuta PDF:ään. `.tex`-tallennuksessa koko muutetaan lähimmäksi LaTeX-kooksi (`\large` jne.)
- **Kaavojen kirjoittaminen**: `Ctrl + E` lisää kaavan kohdistimen kohdalle. Kaavaruudun yläosassa on visuaalinen editori ja alaosassa LaTeX-lähdekoodi, jotka päivittyvät reaaliajassa.
  Visuaalinen editori on sama [@digabi/mathquill](https://www.npmjs.com/package/@digabi/mathquill) 0.10.12 kuin Abitissa ja samoilla (oletus)asetuksilla, joten samat näppäimet ja painikkeet tuottavat saman LaTeXin.
  - Kaavassa: `/` murtoluku, `*` kertomerkki, `^` yläindeksi, `_` alaindeksi, `\` aloittaa LaTeX-komennon (esim. `\alpha`, `\sqrt`)
  - Kuten Abitissa: eksponentissa, alaindeksissä, murtoluvussa yms. kirjoitettu `+ − =` ei vie ulos ruudusta, vaan ulos pääsee `→`-näppäimellä (`x^2+1` antaa `x^{2+1}`);
    `pi`, `alpha` ja `sqrt` eivät muutu automaattisesti symboleiksi, vaan kirjoitetaan `\pi`, `\alpha`; desimaalipilkku kirjoitetaan `3{,}14`
  - Nuolinäppäimet eivät vie ulos kaavasta; `Esc` sulkee kaavan, LaTeX-kentässä `Tab` sulkee kaavan, ja visuaalisessa editorissa `Shift + Tab` sulkee sen ja palaa kaavan eteen; `Enter` lisää uuden kaavan seuraavalle riville (juuri kirjoitettu `\komento` vahvistetaan ensin, esim. `\intsub` muuttuu muotoon `\bigg/…`; LaTeX-kentässä `Enter` vaihtaa riviä). Olemassa olevaa kaavaa voi muokata klikkaamalla sitä
  - Jos visuaalinen editori ei tue jotakin merkintää, kaava siirtyy automaattisesti LaTeX-muokkaukseen reaaliaikaisella esikatselulla
- **Työkalurivi**: erikoismerkki- ja kaavapainikkeet ovat täsmälleen samat kuin Abitissa (samat ryhmät, järjestys ja tuotettu LaTeX),
  mukaan lukien suomalaiset välimerkinnät `]x]`, sijoitusviiva `\bigg/`, yksikkövektorit ī j̄ k̄, isotooppien vasemmat ylä- ja alaindeksit, laventamis- ja supistamismerkinnät, `array`-taulukot jne.
- **Tallenna .tex / .md**: koko LaTeX-asiakirjan voi katsoa, kopioida tai tallentaa (kiinankielistä tekstiä sisältävä asiakirja käyttää automaattisesti `ctexart`-luokkaa, joten käännä se XeLaTeXilla), samoin Markdown-asiakirjan (kaavat muodossa `$…$`, sopii suoraan Obsidianiin). Kuvia sisältävä asiakirja tallennetaan `.zip`-tiedostona (mukana images-kansio)
- **Avaa .tex / .md**: `.tex`- tai Markdown-tiedoston voi avata uudeksi asiakirjaksi ja jatkaa sen muokkaamista. Markdownin alussa oleva `#`-otsikko tulee asiakirjan nimeksi, muut otsikot ja luettelot säilyvät otsikkoina ja luetteloina, huomautuslaatikot (callout) muuttuvat lihavoiduiksi riveiksi, `$…$` / `$$…$$` muuttuvat kaavoiksi ja verkkokuvat näkyvät normaalisti; paikallisista kuvista (kuten Obsidianin `![[kuva.png]]`) jää vain paikkamerkki
- **Useita asiakirjoja**: **Asiakirjat** listaa kaikki selaimeen tallennetut asiakirjat; niitä voi hakea, vaihtaa, kopioida ja poistaa. **Uusi** avaa uuden asiakirjan tyhjentämättä nykyistä. Tyhjä asiakirja poistetaan automaattisesti, kun siitä poistutaan
- **Versiohistoria**: kirjoittaessa versio tallentuu automaattisesti 5 minuutin välein sekä ennen sivulta poistumista, asiakirjan vaihtamista ja vanhan version palauttamista; kustakin asiakirjasta säilytetään 60 viimeisintä versiota. Kellopainikkeesta voi esikatsella minkä tahansa vanhan version ja palauttaa sen yhdellä klikkauksella (palautuksen voi perua `Ctrl + Z`:lla)
- **Jakolinkki**: linkkipainike pakkaa koko asiakirjan (tekstin, kaavat, kuvaajat ja piirrokset) itse linkkiin, eikä mitään lähetetä palvelimelle; linkin avaaja saa oman kopionsa. Liitetyt kuvakaappaukset ovat liian suuria, joten niitä ei laiteta linkkiin
- **Kuvaaja**: työkalurivin **Kuvaaja**-painikkeella funktiot kirjoitetaan kaavaeditorilla (esim. `x^2-2x`, `\sin x`, `\sqrt{x}`, `e^x`, `|x|`), enintään 6 kerrallaan. Akselien välit voi asettaa (y-akselin myös automaattisesti), samoin ruudukon ja funktiolausekkeet selitteeksi. Kuvaaja lisätään kuvana, ja sitä voi muokata uudelleen klikkaamalla. Abitissa ei ole tätä työkalua, joten sen voi poistaa käytöstä kohdassa **Asetukset → Työkalut** (harjoituskokeita varten)
- **Mittausdata ja sovitus**: työkalurivin **Data**-painikkeella mittaustulokset kirjoitetaan tai liitetään taulukkolaskentaohjelmasta (ensimmäinen rivi voi olla otsikkorivi, kuten ”V (ml)　p (kPa)”), piirretään pistekaavioksi ja niihin sovitetaan suora, suoraan verrannollinen, toisen asteen, kääntäen verrannollinen, potenssi- tai eksponenttifunktio. Kuvaajassa näkyvät yhtälö ja R², ja yhtälön voi kopioida ja liittää kaavaksi. Mittaustiedostoja voi myös tuoda suoraan: YO-kokeiden aineistoissa olevat Logger Pron `.cmbl`- ja Vernier Graphical Analysisin `.gambl`-tiedostot sekä LibreOffice Calcin `.ods`- ja `.csv`-tiedostot. Tiedoston voi valita painikkeella tai vetää data-ikkunaan, ja asiakirjan päälle vedetty tiedosto avaa data-ikkunan ja tuodaan automaattisesti. Jos mittauksia on useita (useita taulukoita) tai numerosarakkeita on enemmän kuin kaksi, voi valita, mitä mittausta ja mitä sarakkeita käytetään; Vernier-tiedostojen lyhyet tunnukset (esim. t, p) ja yksiköt täytetään automaattisesti. Kuten Vernierissä, voi lisätä **laskettuja sarakkeita** (enintään 3): nimi, yksikkö ja kaava, esimerkiksi `1/V`, `p*V`, `s/t^2`, `sqrt(l)`, `ln(p)`. Kaavoissa käytetään sarakkeiden nimiä, ja käytettävissä ovat + − * / ^ ² ³ √, sulkeet, sqrt ln lg exp abs sin cos tan (asteina) ja π. Lasketut arvot näkyvät taulukossa, ja ne voi valita vaaka- tai pystyakselille sovitusta varten (esim. p:n kuvaaja 1/V:n funktiona suorana). **Analyysi**-kohdassa voi interpoloida (lukea pystyakselin arvon annetulla vaaka-akselin arvolla), piirtää tangentin ja määrittää derivaatan sekä laskea integraalin eli kuvaajan alle jäävän pinta-alan (a:sta b:hen). Sovituksen kanssa laskenta tehdään sovituskäyrästä, ilman sovitusta mittauspisteitä yhdistävästä murtoviivasta (vain mittausalueella). Kuvaajaan piirretään katkoviivat, tangentti ja varjostettu ala, ja tulos yksikköineen (esim. m/s²) näkyy yhtälön vieressä ja lisätään kuvaajan mukana. Tämänkin työkalun voi poistaa käytöstä kohdassa **Asetukset → Työkalut**
- **Piirrä**: siirto (klikkaa kuviota tai tekstiä valitaksesi sen ja vedä; vetämällä tyhjästä kohdasta voi valita monta kerralla; valitun voi poistaa Deletellä ja siirtää vähän nuolinäppäimillä, ja värin, viivan paksuuden tai katkoviivan vaihto koskee valittuja kuvioita), kynä, jana, nuoli (vektorit, voimat), suorakulmio, ympyrä / ellipsi, kolmio (työkalurivin alta valitaan mielivaltainen, suorakulmainen, tasakylkinen tai tasasivuinen: vedä yksi sivu ja klikkaa kolmas kärki; suorakulmaisen kolmion suora kulma on siinä päässä, joka on lähempänä kolmatta kärkeä, ja siihen piirretään suoran kulman merkki; tasakylkisen kolmion huippu on aina kannan keskinormaalilla; tasasivuinen kolmio on valmis heti, kun sivun vetämisen jälkeen päästää irti. Shift pohjassa sivut asettuvat 15° välein, Esc peruu), koordinaatisto, teksti (alaindeksit `F_1`, `F_{max}`, yläindeksi `x^2`, vektorinuoli `\vec{F}`; Σ-painikkeella tai piirtoalueella Ctrl+E:llä kirjoitetaan kaava samalla kaavaeditorilla kuin tekstissä Ctrl+E:llä: yläosaan kirjoitetaan suoraan (`/` murtoluku, `^` yläindeksi, `_` alaindeksi, yläpuolella vain vektori- ja juuripainike) ja alaosassa näkyy LaTeX, jota voi myös muokata suoraan; Enter, Esc tai uusi Ctrl+E lopettaa. Kaavat ladotaan MathJaxilla, ja niiden väri ja koko seuraavat valittua väriä ja viivan paksuutta; olemassa olevaa tekstiä voi muokata klikkaamalla sitä tekstityökalulla), pyyhekumi (pyyhkii vain sen osan, jota koskee; ruudukkoon se ei vaikuta, ja pyyhkimisen voi perua vielä, kun lisätyn kuvan avaa uudelleen) ja kuvion poisto (klikkaus poistaa koko vedon). Valittavana on 8 valmista väriä ja vapaasti säädettävä oma väri (viimeksi valittu muistetaan), 3 viivan paksuutta ja katkoviiva (jana, nuoli, kynä, suorakulmio ja ellipsi voivat olla katkoviivoja). Ruudukon voi ottaa käyttöön, jolloin pisteet kohdistuvat ruudukkoon, ja Shift pohjassa piirtyvät 15° kulmat, neliöt ja ympyrät. Lisättäessä ylimääräinen tyhjä tila rajataan automaattisesti pois, ja kuvaa voi muokata uudelleen klikkaamalla. **Virtapiirin komponentit** -työkalussa on 18 suomalaisista oppikirjoista tuttua piirrosmerkkiä (paristo, vastus, lamppu, virtamittari, jännitemittari, kondensaattori, kela, muuntaja, kytkin, diodi jne.) sekä johdin: vedä liitäntäpisteestä toiseen, niin komponentti piirtyy väliin ja päät liittyvät automaattisesti olemassa oleviin johtimiin ja komponentteihin
- **MAFY-taulukot jaetussa näkymässä**: työkalurivin **MAFY**-painike avaa [mafytaulukot.fi](https://mafytaulukot.fi/)-sivuston oikealle puolelle: vasemmalla kirjoitat, oikealla katsot kaavoja ja arvoja. Leveyttä säädetään vetämällä jaetun näkymän vasemman reunan kahvasta (kaksoisklikkaus palauttaa, nopea heitto oikealle sulkee); jos koko A4-arkki ei enää mahdu, zoomauksen voi laskea 90 %:iin tai 75 %:iin. Suljettu ja uudelleen avattu näkymä palaa samaan kohtaan, ja sivun päivityksen jälkeenkin muistetaan, että näkymä oli auki. Puhelimessa näkymä on alhaalta nouseva puolen näytön paneeli, joka sulkeutuu vetämällä yläreunasta alas. Vaatii verkkoyhteyden; jos sivusto ei aukea kehyksessä, näkymän yläreunan painike avaa sen uuteen välilehteen. Harjoituskokeita varten sen voi poistaa käytöstä kohdassa **Asetukset → Työkalut**
- **PDF-vienti**: luo A4-PDF:n, jossa sivujako on sama kuin näytöllä ja sivut on numeroitu; **Tulosta**-painikkeella järjestelmän tulostusikkunasta voi myös tallentaa vektori-PDF:n
- **Tallennuspaikka**: **Asetuksissa** voi valita oletuskansion, johon viedyt PDF- ja `.tex`-tiedostot tallentuvat suoraan, tai valita, että paikka kysytään joka kerta. Tämä vaatii tietokoneella Chromen tai Edgen; Firefox, Safari ja mobiiliselaimet eivät anna verkkosivun valita kansiota, joten tiedostot tallentuvat selaimen latauskansioon
- **Kuvien koko**: vie hiiri kuvan (kuvakaappaus, kuvaaja, piirros, datakuvaaja) päälle ja vedä oikean alakulman sinisestä neliöstä suurentaaksesi tai pienentääksesi; neliön kaksoisklikkaus palauttaa alkuperäisen koon. Muutettu koko säilyy, kun kuvaa muokataan uudelleen
- **Merkkimäärä**: alapalkissa näkyy merkkien määrä ilman välilyöntejä; kun tekstiä on valittu, näkyy valinnan merkkimäärä (esim. vain yhden tehtävän vastauksen). Kaavoja ei lasketa
- **Muuta**: kuvakaappausten liittäminen (`Ctrl + V`), liitetyn tekstin `$…$`-kaavat muuttuvat automaattisesti kaavoiksi, kumoa/tee uudelleen, automaattinen tallennus selaimeen, englannin-, suomen- ja kiinankielinen käyttöliittymä (oletuksena englanti, vaihdettavissa **Asetuksissa**, valinta muistetaan), toimii myös puhelimessa

### Käyttö omalla koneella

Kaikki tiedostot ovat staattisia, joten mikä tahansa staattinen palvelin käy, esimerkiksi:

```powershell
py -m http.server 8765
```

Avaa sitten <http://localhost:8765>. (MathJax, MathQuill ym. ladataan CDN:stä, joten verkkoyhteys tarvitaan.)

### Julkaisu GitHub Pagesissa

1. Luo GitHubiin uusi repositorio (esim. `matheditor`) äläkä valitse README-tiedoston lisäämistä.
2. Suorita tässä kansiossa (vaihda `<käyttäjänimi>` omaksi GitHub-käyttäjänimeksesi):

   ```powershell
   git init
   git add .
   git commit -m "Matikkaeditori"
   git branch -M main
   git remote add origin https://github.com/<käyttäjänimi>/matheditor.git
   git push -u origin main
   ```

3. Avaa repositorion **Settings → Pages**, valitse kohdassa **Build and deployment**
   **Source: Deploy from a branch**, haaraksi `main` ja kansioksi `/ (root)`, ja klikkaa **Save**.
4. Minuutin tai kahden kuluttua sivu on osoitteessa `https://<käyttäjänimi>.github.io/matheditor/`

Jokaisen `git push` -komennon jälkeen sivu päivittyy automaattisesti.

#### Sivuston tarkistus pushin jälkeen

GitHub Pages julkaisee joskus yksittäisen tiedoston 0 tavun tyhjänä tiedostona, vaikka julkaisu näyttää onnistuneen, jolloin sivu ei toimi (tyylit puuttuvat, painikkeet ovat sekaisin). Aja jokaisen pushin jälkeen projektikansiossa:

```powershell
powershell -ExecutionPolicy Bypass -File tools\check-site.ps1
```

Skripti odottaa, että GitHub Pages on valmis, vertaa sitten sivuston jokaisen tiedoston kokoa GitHubin `main`-haarassa olevaan ja listaa tiedostot, jotka eroavat. `-Fix` pyytää GitHub Pagesia julkaisemaan sivuston uudelleen ja tarkistaa sen uudestaan (enintään 3 kertaa):

```powershell
powershell -ExecutionPolicy Bypass -File tools\check-site.ps1 -Fix
```

Tarvitsee gitin; julkaisun odottaminen ja `-Fix` vaativat kirjautuneen [GitHub CLI](https://cli.github.com/):n (`gh auth login`). Käyttäjät, joilla sivu ei jo toiminut, saavat korjatun version pakotetulla päivityksellä Ctrl+F5.

### Tiedostorakenne

```
index.html        sivun rakenne
css/style.css     tyylit (myös tulostustyylit)
js/app.js         editorin logiikka: kaavaruudut, työkalurivi, sivunäkymä, otsikot, luettelot ja jäsennys, fonttikoko ja zoomaus, MAFY-näkymä, kumoaminen, automaattinen tallennus, asiakirjat, versiohistoria, jakolinkit, vienti
js/latex.js       editorin sisällön ⇄ LaTeXin muunnos
js/db.js          IndexedDB: asiakirjat, versiohistoria, tallennuskansio
js/plot.js        kuvaajat: lausekkeiden jäsennys, piirto, ikkuna
js/draw.js        piirtoalusta (myös virtapiirin komponentit)
js/fit.js         mittausdatataulukko, sovitus ja datakuvaaja
js/markdown.js    Markdown-vienti ja -tuonti
js/symbols.js     työkalurivin erikoismerkit ja kaavakomennot
js/i18n.js        käyttöliittymän tekstit (kiina / suomi / englanti)
tools/check-site.ps1  tarkistaa pushin jälkeen, ovatko sivuston tiedostot ehjiä
```

### Käytetyt avoimen lähdekoodin kirjastot

- [@digabi/mathquill](https://github.com/digabi/mathquill) 0.10.12 — Abitin käyttämä MathQuill-haara, visuaalinen kaavaeditori (vaatii jQueryn; MPL-2.0)
- [MathJax](https://www.mathjax.org/) 3.2.2 — kaavojen piirtäminen SVG:ksi
- [html2pdf.js](https://github.com/eKoopmans/html2pdf.js) 0.10.1 — PDF-vienti (ladataan vasta klikattaessa)
- [JSZip](https://stuk.github.io/jszip/) 3.10.1 — kuvia sisältävän LaTeXin pakkaaminen ladattavaksi (ladataan tarvittaessa)

Työkalurivin merkki- ja kaavapainikkeiden luettelo on peräisin [digabi/rich-text-editor](https://github.com/digabi/rich-text-editor)-projektista
(© 2017 Matriculation Examination Board, Finland, MIT-lisenssi, lisenssiteksti tiedostossa `js/symbols.js`).
Muu osa on itsenäinen toteutus, eikä sillä ole yhteyttä Digabiin tai YTL:ään.

---

## English

A web editor for writing math in the browser: text and formulas side by side. Formulas are entered the same way as in the
[Abitti math editor](https://math-demo.abitti.fi/) ([digabi/rich-text-editor](https://github.com/digabi/rich-text-editor)) used in the Finnish matriculation examination (YO),
and documents can be saved as **LaTeX (.tex)** or **PDF**. It is a purely static site: no server needed, and it can be deployed straight to GitHub Pages.

### Features

- **Layout**: like Google Docs, the document name sits in the top-left corner (click it to rename; it also shows in the browser tab), with the file menu below it. You write on a white A4 sheet on a grey background whose paper size, margins and font size match the exported PDF, so lines break on screen exactly where they break on paper. The document name is the file name and is not printed on the page
- **Pages and page numbers**: as in Google Docs, the text is laid out as A4 pages, broken at exactly the same places as in the exported PDF (a line is never cut in half). Each page has a page number such as "1 / 3" at the bottom, and the status bar shows the page count. `Ctrl + Enter` or the page-break button in the toolbar inserts a page break, so whatever follows the cursor starts on the next page; page numbers can be turned off in **Settings → Page**. When the window is too narrow for a full A4 sheet (e.g. on a phone), the text follows the window width without pages
- **Headings, lists and outline**: the style menu in the toolbar turns a line into normal text, Heading 1, Heading 2 or Heading 3. There are bulleted lists (`Ctrl + Shift + 8`) and numbered lists (`Ctrl + Shift + 7`); inside a list, `Tab` indents one level and `Shift + Tab` outdents. The **Outline** button lists all headings to the left of the page; click one to jump to it. Headings, lists and page breaks are kept in `.tex` (`\section*`, `itemize` / `enumerate`, `\newpage`), Markdown, PDF and share links
- **Font size and zoom**: select text and change its size with "− 12 +" in the toolbar (in points; you can also type a number); `Ctrl + Shift + .` / `Ctrl + Shift + ,` make it 1 pt larger or smaller. With nothing selected, the change applies to what you type next. The zoom menu (50%–200%) only changes the size on screen and does not affect the PDF. When saving `.tex`, sizes become the nearest LaTeX size (`\large` etc.)
- **Formula input**: press `Ctrl + E` to insert a formula at the cursor. The formula box has a visual editor on top and the LaTeX source below, kept in sync as you type.
  The visual editor is [@digabi/mathquill](https://www.npmjs.com/package/@digabi/mathquill) 0.10.12, the same one Abitti uses, with the same (all default) settings, so the same keys and buttons give the same LaTeX.
  - Inside a formula: `/` fraction, `*` multiplication dot, `^` superscript, `_` subscript, `\` starts a LaTeX command (e.g. `\alpha`, `\sqrt`)
  - As in Abitti: typing `+ − =` inside an exponent, subscript, fraction etc. does not jump out of the box; press `→` to leave it (`x^2+1` gives `x^{2+1}`);
    `pi`, `alpha` and `sqrt` are not turned into symbols automatically, so type `\pi`, `\alpha`; a decimal comma is written `3{,}14`
  - Arrow keys never leave the formula; `Esc` closes it, `Tab` in the LaTeX field closes it, and `Shift + Tab` in the visual editor closes it and puts the cursor before the formula; `Enter` inserts a new formula on the next line (a `\command` you just typed is confirmed first, e.g. `\intsub` becomes `\bigg/…`; in the LaTeX field `Enter` is a line break). Click an existing formula to edit it again
  - Notation the visual editor does not support switches automatically to LaTeX editing with a live preview
- **Toolbar**: the special-character and formula buttons are exactly the same as in Abitti (same groups, order and generated LaTeX),
  including Finnish-style intervals `]x]`, the substitution bar `\bigg/`, unit vectors ī j̄ k̄, left super- and subscripts for isotopes, the notation for expanding and reducing fractions, `array` tables and more
- **Save .tex / .md**: view, copy or save the complete LaTeX document (with Chinese text it uses `ctexart` automatically; compile with XeLaTeX), or a Markdown document (formulas as `$…$`, ready to drop into Obsidian). Documents with images are saved as a `.zip` (with an images folder)
- **Open .tex / .md**: open a `.tex` or Markdown file as a new document and keep editing. A `#` heading at the top of the Markdown becomes the document name; other headings and lists stay headings and lists, callouts become bold lines, `$…$` / `$$…$$` become formulas, and web images display as usual; local images (such as Obsidian's `![[image.png]]`) leave only a placeholder
- **Multiple documents**: **Documents** lists every document saved in the browser, where you can search, switch, duplicate and delete them. **New** starts a new document without clearing the current one. An empty document is deleted automatically when you leave it
- **Version history**: while you write, a version is kept every 5 minutes, and also before leaving the page, switching documents or restoring an old version; the latest 60 versions of each document are kept. The clock button lets you preview any old version and restore it with one click (`Ctrl + Z` undoes the restore)
- **Share link**: the link button packs the whole document (text, formulas, graphs, drawings) into the link itself, with no server involved; whoever opens the link gets their own copy. Pasted screenshots are too large and are left out of the link
- **Graph**: the **Graph** button in the toolbar lets you enter functions with the formula editor (e.g. `x^2-2x`, `\sin x`, `\sqrt{x}`, `e^x`, `|x|`), up to 6 at a time, and set the axis ranges (the y range can be automatic), a grid and a legend showing the function expressions. The graph is inserted as an image; click it to edit again. Abitti has no such tool, so it can be turned off in **Settings → Tools** (for practice exams)
- **Measurement data and fitting**: the **Data** button in the toolbar lets you type measurements or paste them from a spreadsheet (the first row may be a header such as "V (ml)　p (kPa)"), plot them as a scatter plot and fit a line, direct proportion, quadratic, inverse proportion, power or exponential function; the equation and R² are shown on the plot, and the equation can be copied and pasted in as a formula. Measurement files can also be imported directly: Logger Pro `.cmbl` and Vernier Graphical Analysis `.gambl` files that come with YO exams, as well as LibreOffice Calc `.ods` and `.csv` files. Pick a file with the button or drag it into the data window; dropping a file onto the document opens the data window and imports it automatically. When there are several runs (several sheets) or more than two numeric columns, you can choose which run and which columns to use; the short symbols (such as t, p) and units in Vernier files are filled in automatically. As in Vernier, you can add **calculated columns** (laskettu sarake, up to 3): give a name, a unit and a formula such as `1/V`, `p*V`, `s/t^2`, `sqrt(l)`, `ln(p)`. Formulas use the column names and may contain + − * / ^ ² ³ √, parentheses, sqrt ln lg exp abs sin cos tan (in degrees) and π. The computed values appear in the table and can be put on either axis for fitting (for example, p against 1/V as a straight line). Under **Analysis** you can interpolate (read the y value at a given x value), draw a tangent to find the derivative, and integrate to find the area under the curve (from a to b). With a fit, these use the fitted curve; without one, they use straight segments between the measured points (only within the measured range). Dashed guide lines, the tangent and the shaded area are drawn on the plot, and the result with its unit (e.g. m/s²) is shown next to the equation and inserted with the plot. This tool can also be turned off in **Settings → Tools**
- **Draw**: move (click a shape or text to select and drag it, or drag a box from an empty spot to select several; Delete removes the selection, arrow keys nudge it, and changing the colour, line width or dashing applies to the selected shapes), pen, line, arrow (vectors, forces), rectangle, circle / ellipse, triangle (below the toolbar pick any, right-angled, isosceles or equilateral: drag out one side, then click the third vertex; a right triangle has its right angle at the end nearer the third vertex, drawn with a right-angle mark; an isosceles triangle always has its apex on the perpendicular bisector of the base; an equilateral triangle is done as soon as you release after dragging one side. Hold Shift to snap sides to 15° steps, Esc cancels), axes, text (subscripts `F_1`, `F_{max}`, superscript `x^2`, vector arrow `\vec{F}`; the **Σ** button or Ctrl+E on the canvas writes a formula with the same formula editor as Ctrl+E in the text: type directly in the top part (`/` gives a fraction, `^` superscript, `_` subscript; only a vector and a square-root button above it), with the LaTeX shown live below, where it can also be edited directly; Enter, Esc or Ctrl+E again finishes. Formulas are typeset with MathJax, and their colour and size follow the chosen colour and line width; click existing text with the text tool to edit it), eraser (rubs out only the part it touches, leaves the grid alone, and can still be undone after reopening an inserted drawing) and delete shape (one click removes a whole stroke). There are 8 preset colours plus a freely adjustable custom colour (the last choice is remembered), 3 line widths and dashed lines (lines, arrows, pen strokes, rectangles and ellipses can all be dashed). A grid can be switched on with snapping to grid points, and holding Shift draws 15° angles, squares and circles. Blank space is cropped automatically on insert, and clicking the image lets you edit it again. The **Circuit parts** tool has 18 circuit symbols from Finnish textbooks (battery, resistor, lamp, ammeter, voltmeter, capacitor, coil, transformer, switch, diode and more) plus wires: drag from one terminal point to another and the part is drawn in between, with its ends connecting automatically to existing wires and parts
- **MAFY tables in split view**: the **MAFY** button in the toolbar opens [mafytaulukot.fi](https://mafytaulukot.fi/) on the right, so you write on the left and look up formulas and data on the right. Drag the handle on the left edge of the split view to change its width (double-click to reset, flick it to the right to close it); when it gets too wide for a full A4 sheet, set the zoom to 90% or 75%. Closing and reopening it returns to where you were, and it is remembered across page reloads whether the split view was open. On phones it is a half-screen panel that slides up from the bottom; pull its top edge down to put it away. An internet connection is needed; if the site will not load inside the frame, the button at the top of the split view opens it in a new tab. It can be turned off in **Settings → Tools** for practice exams
- **Export PDF**: creates an A4 PDF with the same page breaks as on screen and with page numbers; **Print** opens the system print dialog, where you can also save a vector PDF
- **Save location**: in **Settings** you can choose a default folder that exported PDF and `.tex` files are saved straight into, or have it ask for a location each time. This needs Chrome or Edge on a computer; Firefox, Safari and mobile browsers do not let web pages pick a folder, so files go to the browser's downloads folder
- **Image size**: hover over an image (screenshot, graph, drawing, data plot) and drag the blue square in the bottom-right corner to make it larger or smaller; double-click the square to restore the original size. A resized image keeps its size when you edit it again
- **Character count**: the status bar shows the number of characters excluding spaces; when text is selected, it shows the count for the selection (for example, just the answer to one question). Formulas are not counted
- **Other**: paste screenshots (`Ctrl + V`), pasted text containing `$…$` is turned into formulas automatically, undo/redo, autosave in the browser, English / Finnish / Chinese interface (English by default, switchable in **Settings**, and the choice is remembered), works on phones

### Running locally

All files are static, so any static server will do, for example:

```powershell
py -m http.server 8765
```

Then open <http://localhost:8765>. (An internet connection is needed to load MathJax, MathQuill and other CDN resources.)

### Deploying to GitHub Pages

1. Create a new repository on GitHub (e.g. `matheditor`) without adding a README.
2. Run the following in this folder (replace `<your-username>` with your GitHub username):

   ```powershell
   git init
   git add .
   git commit -m "Math Editor"
   git branch -M main
   git remote add origin https://github.com/<your-username>/matheditor.git
   git push -u origin main
   ```

3. Open the repository's **Settings → Pages**, and under **Build and deployment** choose
   **Source: Deploy from a branch**, branch `main`, folder `/ (root)`, then click **Save**.
4. After a minute or two the site is at `https://<your-username>.github.io/matheditor/`

From then on, every `git push` updates the site automatically.

#### Checking the site after a push

GitHub Pages occasionally publishes a file as an empty 0-byte file while still reporting the deployment as successful, and the page then breaks (no styles, buttons scattered). After every push, run this in the project folder:

```powershell
powershell -ExecutionPolicy Bypass -File tools\check-site.ps1
```

The script waits for GitHub Pages to finish deploying, then compares the size of every file on the site with the same file in the `main` branch on GitHub and lists any that differ. Adding `-Fix` makes GitHub Pages redeploy and checks again (up to 3 times):

```powershell
powershell -ExecutionPolicy Bypass -File tools\check-site.ps1 -Fix
```

Requires git; waiting for the deployment and `-Fix` need a signed-in [GitHub CLI](https://cli.github.com/) (`gh auth login`). Users who already got a broken page just need a hard refresh with Ctrl+F5 once it is fixed.

### File structure

```
index.html        page structure
css/style.css     styles (including print styles)
js/app.js         editor logic: formula boxes, toolbar, page view, headings, lists and outline, font size and zoom, MAFY split view, undo, autosave, documents, version history, share links, export
js/latex.js       conversion between editor content and LaTeX
js/db.js          IndexedDB: documents, version history, save folder
js/plot.js        graphs: expression parsing, plotting, dialog
js/draw.js        drawing board (including circuit parts)
js/fit.js         measurement data table, fitting and data plot
js/markdown.js    Markdown export and import
js/symbols.js     toolbar special characters and formula commands
js/i18n.js        interface texts (Chinese / Finnish / English)
tools/check-site.ps1  checks after a push that the files on the site are complete
```

### Open-source libraries used

- [@digabi/mathquill](https://github.com/digabi/mathquill) 0.10.12 — the MathQuill fork used by Abitti, for visual formula editing (requires jQuery; MPL-2.0)
- [MathJax](https://www.mathjax.org/) 3.2.2 — renders formulas as SVG
- [html2pdf.js](https://github.com/eKoopmans/html2pdf.js) 0.10.1 — PDF export (loaded only when clicked)
- [JSZip](https://stuk.github.io/jszip/) 3.10.1 — packages LaTeX with images for download (loaded only when needed)

The list of toolbar character and formula buttons comes from [digabi/rich-text-editor](https://github.com/digabi/rich-text-editor)
(© 2017 Matriculation Examination Board, Finland, MIT license; see the license notice in `js/symbols.js`).
Everything else is an independent implementation, unaffiliated with Digabi / YTL.
