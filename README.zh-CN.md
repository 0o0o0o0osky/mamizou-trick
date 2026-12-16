[English](README.md) | [简体中文](README.zh-CN.md)

# Mamizou Trick

**Mamizou Trick** 是 Steam 游戏 **《酒鬼女神的酒诡》**（PUKEY GODDESS SHOT TRICK）的 Windows 桌面助手。选杯或出牌前，你可以先看看每种打法的胜算，也可以让助手接手对局。

## 开始第一局

1. 解压下载的压缩包，运行 `MamizouTrick.exe`。
2. 保持游戏关闭，打开「设置」，点击「一键安装 / 更新桥接」。
3. 从 Steam 启动游戏。进入对局后，在右侧查看推荐操作，与其他打法对比。
4. 想让助手接手时，点击顶部的「▶ 自动通关」。想自己继续玩，点击「■ 停止托管」。

> 使用 UE4SS 时，为避免 UE5.8 异步加载卡死，可在助手「设置」中点击 **「防卡死启动游戏」**。
> 也可在 Steam → 属性 → 启动选项中添加一次 `-NoAsyncLoadingThread`。

## 对局与养成

- 实时读取游戏状态：自动同步酒杯、手牌与对局信息，在设置中点击一次即可完成接入。
- 对比不同打法的预计胜率、过量饮酒风险和预期金币收益。默认只根据你能看到的信息提供建议。
- 开启自动通关后，助手可以在后台探索酒吧、收集兔子、购买魂并推进结局。
- 在「设置」中可以备份或还原存档，选择读档模式（`noSL`、`0.5noSL` 或 `SL`），也可以切换简体中文和英语。

## 主题预览

点击顶部的主题名称即可切换外观。下图展示了同一回合在两款主题下的画面。

| 🍸 极简粉黑（默认） | 🍂 鲵呑亭（东方） |
| --- | --- |
| ![极简粉黑主题下的粉色酒杯与手牌](docs/assets/preview-default.png) | ![鲵呑亭主题下的朱漆酒杯与灯笼](docs/assets/preview-geidontei.png) |

## 从源码构建（可选）

需要 Windows x64、Node.js 26、Edge 和 .NET Framework 4.8。

将 [WebView2 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2) 的 Core、WPF 和 x64 加载器 DLL 放入 `./webview2-runtime/`；如需打包桥接安装器，将 [UE4SS 官方发行包](https://github.com/UE4SS-RE/RE-UE4SS/releases) 解压至 `./ue4ss-runtime/`。

```sh
npm ci
npm test
npm run build:release
```

## 许可证

项目代码采用 [MIT 许可证](LICENSE)。鲵呑亭同人皮肤及展示该皮肤的截图适用单独的[个人非商业使用条款](web/astra/skins/geidontei/LICENSE-SKIN.md)。
