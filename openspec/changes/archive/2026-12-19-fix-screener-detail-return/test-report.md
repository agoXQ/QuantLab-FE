## 环境与版本
2026-12-19 QuantLab-FE，Node 26.9.0，Playwright Chromium，模拟 API。独立导出测试 1 和构建 2 均为 e74372120a09647cd9f9060c058be6b9e9865869，树 93f899a291f29bc3e0021b771cc55d11920a601c，npm ci --offline --no-audit --no-fund。package-lock.json SHA256 173bcd11e021d50047453bcd367aaa139318c7e7010df8119b99bb2a1066f1f6。
## AC、场景、命令、预期、实测、结论与证据
- node --test scripts/*.test.mjs 48/48。node --test --test-concurrency=1 scripts/screen-return.browser.mjs scripts/screen-date.browser.mjs scripts/stock-sidebar.browser.mjs 首轮 21/23。交易日两项在 Vite 启动时 5418 连接被拒。等待 server.listen 完成后 QUANTLAB_BROWSER_URL=http://127.0.0.1:5421 node --test scripts/screen-date.browser.mjs 复验 2/2。
- AC-01 同批切股通过。桌面与移动抽屉保持 600002、600001、600003 顺序及高亮，切股保持日期，无市场分页请求。23 条结果第二页定位正确。
- AC-02 返回恢复通过。链接和后退均保留 2025-01-02、有序行、分页，选股请求仅一次。修改草稿后依旧提示条件变化。
- AC-03 隔离通过。重跑仅余 600004，失败及晚到响应不替换原结果，单测覆盖账户、来源、清空和过期 ID，原有侧栏 12 项通过。
- npm run build 成功。构建目录 app.tar.gz SHA256 d3580e3b171cd07c3b592be70ede2e9a3d5cf466a8040b23346c6fc0611f4af1。
## 遗留风险及复验
仅同一标签页内存恢复。未执行实时网关联调、生产部署或用户验收。
