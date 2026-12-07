众阅 v0.12.6 更新说明：
1. 升级 XPath 规则引擎，全面兼容「美阅书屋」等书源写法：
   - 支持 XPath 末尾直拼 Legado 属性后缀（如 //h3/a@href、//article/p@text、//img@src）；
   - 支持 XPath following:: 轴（如 //h2[contains(text(),'全部章节')]/following::a[...]）；
   - 当站点触发 Cloudflare 人机验证（HTTP 403/503）时给出清晰中文提示并建议切换免验证书源。
2. 完整包含 v0.12.5 大灰狼段评自动换线兼容、书架防重复书与子源平台徽章。
