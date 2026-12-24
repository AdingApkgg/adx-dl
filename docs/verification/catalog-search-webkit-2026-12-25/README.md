# 谱面搜索在水合前后的 WebKit 验收

修复结论：`/charts` 搜索框原先不在表单里，键盘「搜索」键在水合前按下没有任何动作，水合前输入的文字也在水合时被丢掉。现在搜索框是原生 GET 表单，挂载时保留已输入的文字并发起搜索；首页搜索框补了同样的保留逻辑。线上复现、修复后的本地构建通过，见 `evidence/`。

## 环境与方法

- 构建机 `localhost-1.tailac9c6f.ts.net`，Playwright 1.65.1 + WebKit 27.2（`webkit-2388`），移动 / 触摸上下文，820×1180、DPR 2、`zh-CN`。仍是 Linux WebKit 的事件顺序与表单行为，不是原生 iPad 键盘或输入法。
- 宿主是 Debian forky/sid，缺 WebKit 27.2 链接的 Debian 13 库（gtk-4、icu 76、xml2、gstreamer-gl / codecparsers、wayland-server、manette、enchant、hyphen、backtrace、evdev、hidapi），没有 sudo，也没有装系统包。做法是把 trixie 的 `.deb` 用 `apt-get download` + `dpkg -x` 解到用户目录 `/home/i/astrodx-verify/sysroot-trixie/`，再用 `/home/i/astrodx-verify/sysroot-trixie/wpe-minibrowser.sh` 顶替捆绑的 MiniBrowser 包装脚本（它会覆盖 `LD_LIBRARY_PATH`），通过 `ASTRODX_WEBKIT_EXECUTABLE` 传给 Playwright。
- 被测页面只放行同源 GET；应用脚本先扣住，等文字输入完再放行，模拟慢网或键盘先弹出的情况。

## 场景（`scripts/remote/check-catalog-search-webkit.mjs`）

1. `/charts?page=2` 脚本未加载时输入 `PANDORA`，水合后应变成 `/charts?q=PANDORA` 并丢掉 `page` 参数，出现 `PANDORA PARADOXXX`。
2. 水合后清空、输入 `潘多拉` → `AFTER PANDORA`；输入不存在的曲名回车 → 列表清空。
3. 合成输入法事件：`compositionstart` + `insertCompositionText` + `compositionend` 提交「东方」；只有 `compositionstart` 没有 `compositionend`（收起键盘）时缓冲不上结果，失焦后才提交；之后再输入不被卡住。
4. 点清除按钮回到全部谱面。
5. 首页搜索框在脚本未加载时输入 `PANDORA`，水合后回车进入 `/charts?q=PANDORA`。

## 结果

- 线上 `https://adxdls.saop.cc`（修复前）：第 1 步失败，`page.waitForURL` 20 秒超时，地址停在 `/charts?page=2`。见 `evidence/production-before-fix.txt`。
- 对照：同一线上页先等水合（262 ms），再输入 `PANDORA` 能搜到 2 条；水合后搜索框仍不在任何 `<form>` 里。说明问题只在「水合前输入」这一段。见 `evidence/production-control-after-hydration.txt`。
- 修复后的静态构建（`NEXT_PUBLIC_INOTE_LOCALE=zh bun run build:locale`，本机回环 3317）：全部场景通过，页面错误为空。见 `evidence/fixed-build-local.txt`。
- 单元测试 `catalog-browser.test.tsx` 断言服务端 HTML 是 `method="get"` 的 `role="search"` 表单、输入框 `name="q"` 且表单里没有其他 `name`。
- 发布后线上复验（2026-12-25 05:29–05:32 +08:00）：源仓 `main` 构建 run `51665299627`（`885fe34c`）经 `inote-zh` run `51669988724` 发布后，线上 `/charts` 的 HTML 已是 `method="get"` 的搜索表单，同一脚本全部场景通过。见 `evidence/production-after-release.txt`。其余八个语言站随后用同一个包依次发布（每站间隔 4 分钟，`deploy_wait_minutes=45`），`/charts` 同样带上了表单。真机 iPad 上的键盘与输入法仍待人工确认。

## 复用

```sh
ASTRODX_PLAYWRIGHT_PATH=<playwright>/index.mjs \
ASTRODX_WEBKIT_EXECUTABLE=/home/i/astrodx-verify/sysroot-trixie/wpe-minibrowser.sh \
ASTRODX_PREVIEW_ORIGIN=<被测源站，默认线上> \
node scripts/remote/check-catalog-search-webkit.mjs
```

`ASTRODX_PREVIEW_ORIGIN` 必须能直接路由到静态 HTML（`/charts` → `charts.html`），Next 的静态导出目录用 `/home/i/astrodx-fixes/serve-clean.py` 起一个回环服务即可。真机 iPad 上的键盘与输入法仍需人工确认一次。
