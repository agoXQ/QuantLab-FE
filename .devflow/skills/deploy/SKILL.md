---
name: deploy
description: 在 QuantLab-FE 准备或执行已授权的 Vite 静态站点发布，验证 Nginx 资源、页面路由、旧标签页和网关健康，并处理版本回切。
---

# QuantLab-FE 前端发布

## 选择发布方式

先读 AGENTS.md、FLOW.md、deploy/sync-web.sh 和 deploy/verify-web.sh。运行 python3 scripts/devflow.py inspect --json 确认 deploy 只选中本文件。核对变更的 review.md、gates.json、test-report.md 和用户验收版本。

- 独立前端更新使用 sync-web.sh，仅适用于已经存在 /var/www/quantlab/current 软链接及 Nginx 站点的环境。首次建站交由后端全量流程协调。
- 若后端全量或行情专项已包含前端，核对本仓授权及构建版本，配合一次发布，执行本仓基线核对、前端验收及归档推送。禁止再次切换链接。
- 如果新页面依赖尚未上线的 API，核对契约、兼容窗口和功能开关。旧版页面仍需支持时先确认后端向后兼容。

## 发布前同步最新基线（必做）

1. 每次准备发布、重试和生产执行前，在规格主仓和所有涉及的代码仓逐仓核对 origin 与工作区，保留拉取前的 origin/dev 提交号（如有），执行 `git fetch origin refs/heads/dev:refs/remotes/origin/dev`，用 `git rev-parse refs/remotes/origin/dev` 记录最新完整提交号。若有旧值，用 `git merge-base --is-ancestor "$OLD_DEV" origin/dev` 确认旧提交仍在历史中。联合发布包括脚本隐式重建的仓库。远端缺失、拉取失败或历史被改写时停止，禁止沿用缓存或直接在有其他改动的目录中 pull。
2. 发布候选必须包含最新 dev。逐仓用 `git merge-base --is-ancestor origin/dev "$CANDIDATE"` 验证代码候选（CANDIDATE 为已复核的完整提交号）。同时比对目标环境实测版本和已上线但尚未合入 dev 的改动。将远端、生产基线及候选分别记入 release.md。无法映射生产版本或发现候选遗漏已上线内容时停止，禁止覆盖。
3. 若需更新候选，在隔离工作区基于最新 dev 整合已核实的线上差异和本次改动，复核差异，重新测试、构建和验收，按新范围核实生产授权。生产执行前若基线已变化，返回准备阶段。按 FLOW.md 对隔离发布的 prepare-release 和 production 检查均追加 `--observed-base` 及实测生产提交，并在执行端加锁重读或按预期版本条件更新。纯文档交付仍需同步 dev，免生产检查。

### 合入并行改动后再部署

- 每次发布、重试都先执行上述拉取，固定本轮 DEV_SHA。对每个仓在候选导出前、取得联合发布锁后首次写入生产前，均从仓库根目录运行 `sh .devflow/skills/deploy/scripts/check-baseline.sh "$CANDIDATE" "$DEV_SHA"`。使用同一组完整提交号。脚本再次拉取远端，记录新旧值到 release.md。非零一律停止发布。任何仓变化都作废整组旧制品。退出 4 或其他异常先查明远端、历史或网络问题。
- 退出 3 时回到准备阶段，按 FLOW.md 在 review.md 记录迁移决定，执行 `workspace --action replace` 以最新 dev 建立新一代工作树。逐条核实旧基线至旧候选的本任务提交，按顺序用 `git cherry-pick -x` 合入，跳过已验证等价的提交。保留旧树和无关改动，不直接合并其他任务分支。冲突逐项核实两侧语义，生成文件合并源文件后重建。无法判定时暂停。
- 用 `git range-diff`、完整差异和回归测试核对本次功能与并行上线功能。重新复核候选、导出、测试、构建和核实对应验收与授权。重新获取联合锁后再次检查所有仓与生产实测版本，锁持续到切换验证结束。若线上领先 dev，先核实并纳入线上差异，禁止用旧基线覆盖。禁止强推、覆盖工作区或复用旧制品。

## 发布前

在本仓根运行下列检查。ID 为变更名，SPEC_ROOT 指向实际规格主仓，单仓时为本仓。主仓执行 openspec validate "$ID" --strict。前端的验收和生产授权必须绑定本仓、目标环境和制品。

```sh
python3 scripts/devflow.py check --root . --change-root "$SPEC_ROOT" --change "$ID" --action prepare-release --json
git status --short
git rev-parse HEAD
bash -n deploy/sync-web.sh
bash -n deploy/verify-web.sh
```

1. 确认受验收的提交与构建输入，保护现有 tsconfig.tsbuildinfo、dist 和本地依赖。在隔离的同版本检出中用兼容 Vite 的 Node/npm 执行 npm ci、npm run lint、npm run build。涉及公式可用性时执行 npm run test:formula。任一必要检查失败先解决或返回测试阶段。
2. npm run build 执行 tsc -b 与 vite build。检查 dist/index.html 非空、引用的 JS/CSS 存在、API 地址正确，无开发地址或凭据。生成按相对路径排序的静态文件哈希清单，记录制品摘要。发布脚本在 node_modules 已存在时跳过 npm ci，且每次重建。若限定精确制品，先确认能在上传前核验同一份内容，否则停止。
3. 在主仓 release.md 记录版本、目标站点、制品、旧版本路径、回切条件与验收清单。显式核实 QUANTLAB_SERVER、QUANTLAB_SSH_PORT 和 QUANTLAB_URL 对应同一授权环境。两个脚本的默认地址不会随另一脚本的覆盖参数自动同步。禁止凭默认值选择服务器。

## 授权执行

将 prepare-release 检查的动作改为 production 并重跑。非零退出、授权缺失或目标发生变化时停止。获授权后核实远端 nginx -t、空间和 readlink -f /var/www/quantlab/current，保存旧链接的真实路径。避免与其他发布并行操作。

仅独立发布时执行 bash deploy/sync-web.sh。脚本将 dist 上传至新的 releases/web-* 目录，保留上一版 assets 中新目录缺少的文件，原子替换 current。记录 Published 和 Previous release。因保留旧资源，按新构建清单逐项核对，不能以远端目录多出旧文件判定失败。

## 验收与恢复

1. 使用已核实的 QUANTLAB_URL 执行 bash deploy/verify-web.sh。确认 /、/trainings、/strategies、/backtests 和 /healthz 均可访问。检查健康响应内容，防止 SPA 回退页面掩盖网关错误。
2. 通过浏览器直接访问并刷新深层路由。核对实际页面、入口 JS/CSS 的状态与 MIME 类型、懒加载资源、控制台和关键 API。验证本次改动的用户路径，并在发布前已打开的标签页切换页面检查旧分包可用性。未验证的场景明确标记。
3. sync-web.sh 仅在切换后的本机首页或 /trainings 请求失败时尝试自动回切。SSH 中断、后续验证失败或页面白屏时先查 current 的真实目标。若已恢复则复验。若仍指向本次失败版本，确认旧目录和 index.html 完整，在回滚授权内用同目录临时软链接和 mv -Tf 原子切回。若已指向第三个版本，停止并协调，不能覆盖其他发布。
4. 回切后重跑路由、资源与页面检查。保留失败版本及脱敏证据，不删除现有发布目录。失败不得归档。成功后按下节完成归档和远端验证。

## 归档并发布到 dev（必做）

1. 生产验证通过或纯文档交付验证完成后，逐仓重新拉取 origin/dev。在制作归档提交及每次推送前也按上述方式拉取并检查历史。只纳入本次交付和已核实的依赖，检查提交范围、文件差异及敏感信息。若 dev 已前进，在隔离目录保留双方历史并验证整合结果。冲突、包含无关改动或无法证明已发布功能完整时暂停，禁止覆盖他人提交。
2. 补齐交接记录、实际交付提交和推送计划，逐仓通过 archive 检查。隔离流程按 FLOW.md 追加回执并逐仓执行 `check --action archive --seal`，确认 allSealed 为 true。封存后不改证据。
3. 逐仓将已验证的代码提交发布到远端 dev。PUBLISH_SHA 为已审查的待推完整提交号。先确认它包含交付提交和最新 origin/dev，再执行 `git push origin "${PUBLISH_SHA}:refs/heads/dev"`。若远端已包含目标提交，跳过重复推送。每次都重新 fetch 并用 `git merge-base --is-ancestor "$PUBLISH_SHA" origin/dev` 验证。禁止强推或仅推功能分支。
4. 所有代码仓远端验证通过后，仅在规格主仓执行 `openspec archive "$ID"`，复核正式规格并运行 `openspec validate --all --strict`。从最新 dev 单独提交本次归档目录、对应活动目录的移除和正式规格差异，按上一步推送并验证规格主仓 dev。纯文档变更同样提交并推送交付内容和归档结果。
5. 在交付报告中逐仓列出推送提交和远端核验结果。推送被拒、校验失败或仅部分成功时保留工作区和绑定，注明已上线和待同步的范围，从未完成处恢复，避免重复部署或重复归档。全部验证通过后才按 FLOW.md 释放本变更的隔离占用，保留分支和工作区。
