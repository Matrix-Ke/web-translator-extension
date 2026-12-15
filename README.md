# 双语阅读 · Web Translator

面向 Chrome 和 Edge 的双语阅读扩展，使用 React、TypeScript 和 Manifest V3 构建。点击翻译后，扩展先处理当前视口和下方两屏，随滚动继续翻译。译文显示在原文下方，适合对照阅读英文网页和 arXiv HTML 论文。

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

- **按需翻译**。进度条统计当前阅读范围的片段。跳转章节时更新待译队列，回滚时复用已完成的译文。超长段落按片段字符占比估计位置。
- **暂停与恢复**。暂停保留译文，点击「原文」停止监听并清除译文。默认同时处理两批，遇到 HTTP 429 可在设置中调至一批。已发出的请求仍可能计费。
- **论文排版**。跳过图注、表题、子图标签、独立公式和可识别的伪代码。行内 MathML、KaTeX、MathJax 及常见 TeX 定界符中的公式使用占位符，译后在本地还原。模型改动标记时保留原文。
- **段落精翻**。点击译文后的「精翻」会再次发送这一段的原文，要求模型核对术语、条件、因果和数值。DeepSeek 在普通翻译时关闭思考模式，精翻时开启。其他服务沿用原有请求参数。
- **版本对照**。初译与精翻可在页面内切换，无需再次请求。精翻失败时保留初译。恢复原文或刷新页面会清除两版译文。

## 隐私与费用

API 密钥保存在本机浏览器的 `chrome.storage.local`。开启翻译后，当前范围及预读范围的文字会发送给所选服务。连接测试、样文测速、翻译和精翻均可能消耗 API 额度。请使用可信的 HTTPS 服务，确认文档可发送给相应提供方后再开始翻译。请勿把密钥写进源码或提交到 Git。

## 开发

| 路径 | 内容 |
| --- | --- |
| `src/content/` | 正文提取、公式保护、按需调度、译文渲染和精翻 |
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
