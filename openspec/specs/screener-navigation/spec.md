# screener-navigation Specification

## Purpose
让用户在同一标签页内逐只查看本次公式选股命中的股票，返回时保留筛选条件、顺序及结果，避免重复执行和跨账户串用。

## Requirements

### Requirement: AC-01 同批切股
系统 SHALL 在选股详情保留本批股票顺序及日期。
#### Scenario: 同批切股
- **WHEN** 结果为 B、A、C，用户打开 A 再切至 C
- **THEN** 左栏始终仅按 B、A、C 排列，选中项随详情变化，日期保持一致

### Requirement: AC-02 返回恢复
系统 SHALL 在返回时恢复原选股状态。
#### Scenario: 返回恢复
- **WHEN** 通过返回链接或浏览器后退回到选股页
- **THEN** 公式、条件、日期和有序结果与离开前一致，无需再次执行

### Requirement: AC-03 隔离
系统 SHALL 隔离批次、用户与入口。
#### Scenario: 隔离
- **WHEN** 新批次仅命中 D 后打开详情
- **THEN** 左栏仅显示 D，其他账户不可见该批结果，市场和自选入口沿用各自列表
