# 双语阅读 · Web Translator

在 Chrome 和 Edge 中对照阅读网页和 PDF。网页随滚动预译后两屏，PDF 预译后两页。支持 DeepSeek、OpenAI 和兼容接口，可对单个段落再次精翻。

## 下载安装

1. 前往 **[下载最新版插件](https://github.com/Matrix-Ke/web-translator-extension/releases/latest)**，在 Assets 中选择 `web-translator-extension-v版本号.zip`。GitHub 自动生成的两个 Source code 压缩包仅供源码开发使用。
2. 解压到一个准备长期保留的文件夹。打开 Chrome 的 `chrome://extensions/` 或 Edge 的 `edge://extensions/`，开启「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择解压后直接包含 `manifest.json` 的目录。安装后请保留这个目录。
4. 点击插件的齿轮，选择服务，填写自己的 API Key 和模型，点击 **Test connection**，成功后点击 **Save settings**。插件不提供 API 额度，翻译可能产生费用。
5. 在网页上点击「翻译当前页面」。阅读 PDF 时点击「打开 PDF 双语阅读」，进入阅读页后点击一次「开始翻译」。

更新时将新版解压并替换原安装目录中的文件，在扩展管理页点击「重新加载」，再重新打开阅读页。

![双语阅读插件弹窗，显示当前翻译进度和暂停按钮](docs/images/translator-popup.png)

![英文段落下的浅绿色译文和精翻按钮](docs/images/translation-tint.png)

## 从源码安装

建议使用 Node.js 22.23 或更新的 22.x 版本。本项目用 npm 锁定依赖。

```bash
git clone https://github.com/Matrix-Ke/web-translator-extension.git
cd web-translator-extension
npm ci
npm run build
```

1. 打开 Chrome 的 `chrome://extensions/` 或 Edge 的 `edge://extensions/`，开启开发者模式。
2. 点击「加载已解压的扩展程序」，选择项目下的 `dist/` 目录。
3. 在扩展弹窗点击齿轮，选择服务，填写密钥和模型。点击 **Test connection** 检查连接，再点击 **Save settings**。
4. 打开正文网页，点击「翻译当前页面」。关闭弹窗后仍可继续阅读。

更新源码后重新运行 `npm ci` 和 `npm run build`，在扩展管理页重新加载插件，再刷新正在阅读的网页。

## 服务配置

| 服务 | Base URL | 模型 |
| --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | 默认 `gpt-4o-mini`，可更换 |
| DeepSeek | `https://api.deepseek.com` | 默认 `deepseek-flash` |
| Company API | 填写自己的 OpenAI 兼容网关地址 | 获取公司模型列表或手动填写模型 ID |

三个服务独立保存密钥和模型。公司网关需要支持 Bearer 鉴权和 Chat Completions。模型列表依赖网关的 `/models` 接口。样文测速会发送固定的三段英文，显示首次输出和总耗时，可能产生费用。非流式接口只显示总耗时。

### 本机 HTTP 网关

扩展默认可向用户申请 HTTPS、HTTP localhost 和 HTTP 127.0.0.1 的主机权限。仅在需要额外 HTTP 主机时，在项目根目录新建 `manifest.local.json`，将示例主机换成自己的网关。

```json
{
  "optional_host_permissions": ["http://gateway.example.com/*"]
}
```

这里仅填写主机匹配模式。端口和 API 路径填在设置页的 Base URL 中。重新构建并加载扩展后生效。该文件已由 Git 忽略，本机构建的 `dist/manifest.json` 会包含额外主机，分发前请检查。

## 阅读与精翻

- **正文优先**。网页和 PDF 仅翻译较长的正文与说明性图注，英文标题、目录、短标签和快捷操作保留原样。网页也会跳过网格或横向排列中的段落，避免译文占用新的列。短正文可能被一并跳过。

- **按需翻译**。进度条统计当前阅读范围的片段。跳转章节时更新待译队列，回滚时复用已完成的译文。超长段落按片段字符占比估计位置。
- **暂停与恢复**。暂停保留译文，点击「原文」停止监听并清除译文。默认同时处理两批，遇到 HTTP 429 可在设置中调至一批。已发出的请求仍可能计费。
- **论文排版**。翻译解释实验结果的图注，图号保留在原文中。跳过整张表格（含表题、表头和单元格）、简短图题、子图标签、独立公式和可识别的伪代码。行内 MathML、KaTeX、MathJax 及常见 TeX 定界符中的公式使用占位符，译后在本地还原。模型改动标记时保留原文。
- **段落精翻**。点击译文后的「精翻」会再次发送这一段的原文，要求模型核对术语、条件、因果和数值。DeepSeek 在普通翻译时关闭思考模式，精翻时开启。其他服务沿用原有请求参数。
- **版本对照**。初译与精翻可在页面内切换，无需再次请求。精翻失败时保留初译。恢复原文或刷新页面会清除两版译文。

## PDF 双语阅读

在新版 Chrome 中打开 arXiv PDF 或以 `.pdf` 结尾的链接，点击插件的「打开 PDF 双语阅读」。也可以从普通网页的插件弹窗选择「打开本地 PDF」，进入阅读页后点击「打开文件」。链接需要登录或无法直接读取时，可下载后在本地打开。

- 左侧显示原版，右侧按段显示提取的文字。输入页码并按回车即可跳转。扩展读取链接中形如 `#page=18` 的页码，浏览器阅读器的实际滚动位置可能不同。
- 点击原版 PDF 中带链接的目录标题或图表、文献引用，可以跳到对应位置。点击顶部的「↶」返回。右侧识别出的英文目录标题也可以点击。HTTP 和 HTTPS 外部链接在新标签页中打开。
- PDF.js 在本机解析文件。点击一次「开始翻译」后，扩展优先翻译当前页，再预译后两页。停在第 18 页时，最多预译到第 20 页。滚到第 19 页后再预译第 21 页。可在原版或对照栏连续滚动，跨页时另一栏自动跟到同一页。
- 点击「暂停翻译」可以暂停，点击「继续翻译」从当前阅读位置恢复。跳页后取消范围外的翻译请求，已发出的请求仍可能计费。支持逐段精翻。返回已读页会复用译文，刷新、切换文件或修改设置会清空缓存。
- 适用于有文字层的 PDF，暂不支持 OCR 或需要密码的文件。按页面坐标、字号与间距推断段落，跨页句子、多栏、行内公式及复杂表格的识别可能有误，请对照原版阅读。

## 隐私与费用

API 密钥保存在本机浏览器的 `chrome.storage.local`。开启翻译后，当前范围及预读范围的文字会发送给所选服务。连接测试、样文测速、翻译和精翻均可能消耗 API 额度。请使用可信的 HTTPS 服务，确认文档可发送给相应提供方后再开始翻译。请勿把密钥写进源码或提交到 Git。

## 开发

| 路径 | 内容 |
| --- | --- |
| `src/content/` | 正文提取、公式保护、按需调度、译文渲染和精翻 |
| `src/pdf/` | PDF 阅读页、文本提取和逐页翻译 |
| `src/background/` | 后台消息处理、服务适配器、翻译提示词和重试 |
| `src/popup/`、`src/options/` | 阅读控制、服务配置和测速 |
| `src/shared/` | 类型、默认设置和存储 |
| `public/` | 扩展清单和图标 |

```bash
npm run lint
npm test
npm run build
```

工具栏图标的矢量源文件为 `public/icons/book.svg`。在 Linux 上可以使用以下命令更新 PNG 图标。

```bash
for size in 16 32 48 128; do
  gdk-pixbuf-thumbnailer -s "$size" public/icons/book.svg "public/icons/book-$size.png"
done
```
