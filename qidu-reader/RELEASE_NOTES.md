众阅 v0.12.12 更新说明：
1. 修复 iOS 内置「网页手动验证」窗口中验证组件容易卡在「正在验证…」转圈的问题：
   - 排查 `react-native-webview` 底层源码发现，其默认 `originWhitelist` 仅放行 `http://`、`https://` 和 `about:blank`，会误将网页内部 `about:srcdoc`、`blob:`、`data:` 子框架直接拦截取消，导致内嵌验证框无法加载完成；
   - 现改为标准网页协议放行（`http:`/`https:`/`about:`/`blob:`/`data:`，仍拦截外部拉起 App 协议），并补齐 `cacheEnabled`、`useSharedProcessPool`、`javaScriptCanOpenWindowsAutomatically`、`contentMode="mobile"` 等标准 iOS `WKWebView` 浏览器配置；
   - 验证窗口右上角新增「↗」按钮，支持一键跳转系统浏览器查看当前网页。
