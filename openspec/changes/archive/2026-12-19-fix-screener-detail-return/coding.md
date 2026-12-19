## 实现版本与范围
QuantLab-FE 3f12288 到 e743721，单批内存、路由及表单恢复、本地分页。无接口变更。
## 任务、AC、测试路径与 Red / Green / Refactor 证据
1.1 AC-03 node --test scripts/screen-navigation.test.mjs 在空实现下读取当前批次得到 undefined，加入身份、来源、批次及路由校验后通过。screen-return.browser.mjs 的重跑、失败、延迟响应均通过。
1.2 AC-01 node --test scripts/screen-return.browser.mjs 首次桌面、移动、新批次均等不到结果行。本地分页后新增用例共 9/9 通过。node --test scripts/stock-sidebar.browser.mjs 原有 12 个夹具用例通过。
1.3 AC-02 同一浏览器脚本首次返回链接和后退均得到 2025-01-03，预期 2025-01-02。恢复表单与已执行结果后两种返回、第二页及草稿通过，检查无额外选股请求。复用 uniqueKey，tsc --noEmit 和改动源码 ESLint 通过。research、stock-sidebar、screen-navigation、formula-availability 单测共 10 项通过。
