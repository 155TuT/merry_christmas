# 圣诞夜的海湾

一个用 TypeScript 和 Three.js 构建的极光海湾。场景、天气与环境声实时生成，背景音乐使用麗美的《SMALL HAPPINESS》。浏览器需支持 WebGL 2。

## 开发与构建

使用 Node.js 24，在项目根目录执行。

```sh
npm ci
npm run dev
```

打开 [本地预览](http://127.0.0.1:5173/)。修改源码后浏览器自动刷新。按 Ctrl+C 停止。

```sh
npm test
npm run build
```

`build` 先做严格类型检查，再由 [esbuild](tools/build.ts) 写入 `dist/`。可直接打开 `dist/index.html`，复制时保留同级的 `assets/`。路径均为相对路径，可从域名根目录或仓库子路径访问。

### GitHub Pages

以 `merry_christmas/` 为仓库根目录，提交源码和 `package-lock.json`。[部署工作流](.github/workflows/pages.yml)已配置好。

1. 在仓库 **Settings → Pages → Build and deployment** 中将 **Source** 设为 [GitHub Actions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。
2. 推送到 `main`，或在 **Actions → Deploy Pages** 手动运行。如果使用其他发布分支，修改工作流中的 `branches`。
3. 工作流执行 `npm ci`、测试和构建，仅上传 `dist/`。部署后的链接显示在工作流的 `github-pages` 环境中。

成品包含完整的 [FLAC](assets/albums/麗美%20-%20SMALL%20HAPPINESS.flac)。公开发布前请确认音源的使用授权。

## 操作

按 **Esc** 或轻点画面打开菜单。画面、巡游和两路声音停在当前位置。再按 Esc、点击菜单外或选择「继续」返回。原有 `H` 快捷键仍可用。

| 位置 | 操作 |
| --- | --- |
| 常规 | 背景音乐与环境音可分别开关和调节。初始值为 40% 和 80%。可选自动、流畅、均衡或精细画质 |
| 场景 | 动态画面、飘雪、极光、星空、窗灯、彩灯、篝火与冰晶 |
| 镜头 | 全景、木屋、圣诞树、礼物、篝火、雪人、围巾、栈桥与海礁 |
| 画布 | 拖动环视，滚轮或双指缩放，双击或 `R` 复位 |
| 快捷键 | 空格暂停画面与环境音，`M` 切换环境音，`O` 巡游，`P` 保存画面，`F` 全屏 |

同一浏览器、同一站点通过 `localStorage` 记住两路声音的四项偏好。音量调到 0% 时仍保留开关选择。浏览器限制自动播放时，操作镜头或关闭菜单可启用声音。限制本地存储时，设置仅在当前页面有效。

## 实现

- [播放器](src/player.ts)将场景时间和菜单暂停分开处理。[混音器](src/sound/mixer.ts)控制 FLAC 和 Web Audio 两条通道，风、浪、船和木柴爆裂声跟随镜头位置变化。
- [天空](src/sky/index.ts)分层绘制星空与极光。[海面](src/sea/index.ts)混合波谱、反射和折射，[雪岸](src/coast/index.ts)利用天空辐照、窗光遮挡和冰晶高光回应光照。飘雪、水面、火焰和织物共享[风场](src/weather/wind.ts)。
- [山体](src/mountains/terrain.ts)先计算完整地形，按[帧预算](src/load.ts)切换网格索引、像素预算和镜像更新频率。冷杉、篝火和围巾的制作思路见[素材说明](assets/README.md)。
- [菜单](src/ui/menu.ts)采用原生对话框和 [Lucide](https://lucide.dev/guide/lucide) 图标，按需打包。Three.js、Lucide 和 Lucide Lab 的许可文本随脚本分发。
