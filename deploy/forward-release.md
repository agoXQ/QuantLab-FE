# 模拟盘发布检查

构建机执行 `npm ci` 和 `npx playwright install chromium`。运行 `npm run build`，它会对 dist 启动本地隔离浏览器测试，失败时禁止上传。生产默认开关来自 .env.production，外部覆盖为非 true 会报错。不要直接发布 vite build 的结果。构建后保留 dist 清单和摘要。

切换前保存原 current 链接。切换后从项目根运行 `QUANTLAB_URL=http://目标站点 bash deploy/verify-web.sh`，验证私密跳转和公开赛场。失败时在发布锁内核对 current 仍指向此次目录，再原子回切原链接，复核旧清单、首页和网关。旧版本若本身缺少模拟盘，单独报告。

## 2026-12-25 一次性核对

在切换前后分别对 quantlab_backtest 用 `psql -XqAt -v ON_ERROR_STOP=1` 执行 forward-history.sql。限制输出文件权限。先把前值输入两次核实基线，再按前后各一行输入 `node deploy/forward-history.mjs`，任何不符停止发布。查询仅汇总已停止账户，新增已停止账户单列。此基线仅适用于本次事件。
