[English](README.md) | [简体中文](README.zh-CN.md)

# Mamizou Trick

A Windows companion for **PUKEY GODDESS SHOT TRICK** on Steam. Compare your odds before choosing a cup or playing a card, or let the assistant play for you.

## Start your first match

1. Extract the release ZIP and run `MamizouTrick.exe`.
2. With the game closed, open **Settings** and click **Install / Update Bridge**.
3. Launch the game from Steam and enter a match. The right panel shows the recommended move alongside your other options.
4. Click **▶ Auto Play** in the top bar to let the assistant play. Click **■ Stop** to take back control.

> To prevent UE5.8 async-loading freezes with UE4SS, click **Launch Game (Anti-Freeze)** in the app’s **Settings**.
> Or add `-NoAsyncLoadingThread` once in Steam → Properties → Launch Options.

## During and between matches

- Live game sync: automatically reads cups, hand, and match state; enable it in one click inside Settings.
- Compare each move’s estimated win rate, risk of drinking too much, and expected coin reward. By default, suggestions use only information visible to you.
- Auto-Clear can explore the bar, collect rabbits, buy souls, and progress toward endings in the background.
- In **Settings**, back up or restore saves, choose a reload mode (`noSL`, `0.5noSL`, or `SL`), and switch between English and Simplified Chinese.

## Themes

Click the theme name in the top bar to switch looks. Here’s the same turn in both themes.

| 🍸 Minimal (default) | 🍂 Geidontei (Touhou) |
| --- | --- |
| ![Pink cups on a black background](docs/assets/preview-default.png) | ![Red lacquer cups in a lantern-lit bar](docs/assets/preview-geidontei.png) |

## Build from source (optional)

Use Windows x64, Node.js 26, Edge, and .NET Framework 4.8.

Place the [WebView2 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2) Core, WPF, and x64 loader DLLs in `./webview2-runtime/`. To bundle the bridge installer, extract an [official UE4SS release](https://github.com/UE4SS-RE/RE-UE4SS/releases) into `./ue4ss-runtime/`.

```sh
npm ci
npm test
npm run build:release
```

## License

The project code is under the [MIT License](LICENSE). The Geidontei fan skin and screenshots featuring it have separate [personal, non-commercial use terms](web/astra/skins/geidontei/LICENSE-SKIN.md).
