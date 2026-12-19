## 前端发布准备记录
仅 https://quantlab.wang 前端，候选 e74372120a09647cd9f9060c058be6b9e9865869。远端 dev 拉取前后均为 3f122881cb8f8ba7be491e2f6ef3e5cee32e840c。线上首页 SHA256 ce3936811577aaafd8eee1e686954e7f8b873f690059602ccbf57faed51e30e6 与 screen-date-32b2676-3f12288-01 的前端基线一致。
构建 2 app.tar.gz SHA256 d3580e3b171cd07c3b592be70ede2e9a3d5cf466a8040b23346c6fc0611f4af1，首页 9721bde2f6a31bfab799cd60c1169cfc9e1546cc367913aba62b5aa9d1937b8c。完整 lint 和部署脚本语法检查通过。
未执行上线。授权后需核对服务器及端口、旧 current 实际路径、资源清单、发布互斥和基线，复验准入。保留旧资源并原子切换，核验首页、深层路由、健康和选股往返。失败时若仍指向本次版本，在授权内回切原链接并复验。验证完成后归档同步 dev。

已获用户授权，原文见 review.md。目标 quantlab.wang，VM-0-11-ubuntu，依据同日生产记录确认 SSH 22，服务器本地 TLS 与公网入口哈希一致。旧版 /var/www/quantlab/releases/screen-date-32b2676-3f12288-01，nginx -t 正常，22G 可用。主仓与隔离树同步 dev 前后均为 3f12288。采用构建 2 原包，清单 21f9b6f671b5c5bb745eeb454914677ff41366d5f120f2a931a25e0c3275e6e8。按 sync-web 同样方式保留旧资源并切换，避免脚本重建改变受审制品。

2026-12-19T20:46:18+08:00 DEPLOYED QuantLab-FE screener-e743721-01
锁内复核 dev 3f12288 与 production 准入，持有 install 和 release 两锁至验证完成。原包哈希正确，110 项文件逐一校验，保留前版 391 项资源，current 原子切换到 /var/www/quantlab/releases/screener-e743721-01/dist。线上入口及 5 个资源响应 200、MIME 与字节正确。verify-web 和健康检查通过。旧标签页切至 600693，新标签刷新 600519 正常，匿名选股转登录，无页面异常。
生产 API 12 月 18 日返回 600519、600000、000001。未使用用户账号，受保护流程用本机同一构建及测试会话回放线上结果，切股及返回同序、选股请求 1 次、市场分页 0 次。无需回切。计划快进 e743721 后单独提交本次归档。
