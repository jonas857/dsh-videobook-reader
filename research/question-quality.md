# 出题质量调研：开源与教育学最佳实践

> 目的：为「生成式软件工程」阅读器的切片自测题建立可执行的质量规范。
> 调研时间：2026-11-10。来源见文末引用。

## 一句话结论

好题目的共同公式：**最小知识点 × 真实误解做干扰项 × 解析覆盖所有选项 × 机器可校验的格式约束**。
LLM 出题有已知缺陷（答案位置偏斜、最长选项即答案、解析只解释正确项），必须用**确定性校验器**兜底，不能靠提示词自觉。

---

## 1. LLM 出题技能包：panaversity/quiz-generator

来源：[quiz-generator SKILL.md](https://raw.githubusercontent.com/NeverSight/skills_feed/refs/heads/main/data/skills-md/panaversity/agentfactory/quiz-generator/SKILL.md)（Panaversity AgentFactory 项目的出题技能）

对我们直接有用的规则：

| 规则 | 我们的现状 |
|---|---|
| ≥75% 的题目在布鲁姆分类学的 Apply 及以上层级，禁止纯回忆题（"什么是 X？"） | 已执行（辨析+迁移+开放三层结构） |
| **四个选项长度差 ≤±3 词**，防止"找最长"蒙题 | 已有校验器检查（最长即答案告警） |
| **答案位置必须均匀分布**（~25% 每字母），无 3 连同一字母；LLM 自己做不到，要用脚本重排 | ✅ 本次已发现并在修复（ch04 曾 100% 全 A） |
| 解析必须覆盖：为什么对（2–3 句）+ **每个干扰项为什么错**（各 1–2 句）+ 现实联系 | 已执行（why 字段要求点出干扰项错因），校验器新增解析长度下限 |
| 每题标注出处（source 字段）便于回查 | 已执行（section 字段） |
| 不设及格线——测试是自诊工具不是考试 | 已执行（自评+完成打卡制） |

经验证的重要洞察：**"LLM 在答案分布上系统性偏斜，需要后置脚本 redistribute"**——我们在自己的 114 道选择题上复现了这个问题（五章偏斜、两章 3 连），说明这条不是理论担忧而是实测缺陷。

## 2. SuperMemo 知识表述 20 条规则

来源：[Twenty Rules of Formulating Knowledge](https://www.supermemo.com/en/blog/twenty-rules-of-formulating-knowledge)（Piotr Wozniak），
LLM 可执行版本：[ankimcp/anki-mcp-server 的 twenty-rules prompt](https://github.com/ankimcp/anki-mcp-server/blob/main/src/mcp/primitives/essential/prompts/twenty-rules.prompt/content.md)

对切片自测最相关的几条：

- **最小信息原则**：一题只测一个知识点。复合题（"X 的三个特征是什么"）拆成三题。
- **先理解再出题**：不从读者没读懂的材料出题——对应我们"先读透再切片再出题"的流程。
- **避免集合与枚举**："列出 7 个原则"类题目记忆效果差；改成"某情境下该用哪条原则"。
- **干扰项要互相区分**（抗干扰性）：相似概念出题时必须带区分性上下文。
- **个性化与例子**：联系读者的项目/经历——对应我们的"应用迁移题"和"对照自己工作场景"开放题。
- **标注来源**：对应我们的 section 出处字段。

## 3. 选择题命题指南：Haladyna 条目写作规范

来源：Haladyna & Downing 的选择题命题指南（[Observer 1993 综述 PDF](https://www.psychologicalscience.org/redesign/wp-content/uploads/2020/02/Observer-January-1993.pdf)），
测量学界沿用至今的事实标准。与我们相关的核心条款：

**题干**
- 题干应能独立成问——盖住选项也能回答（避免"以下哪个正确"式空题干）
- 用具体情境/案例做题干，测应用而非定义复述

**选项**
- 干扰项必须 plausible：用学生的**典型误解**做干扰项，而不是随手编的错答案
- 避免"以上都对/都不对"；避免否定式题干（"哪个不是…"），必须用就把"不"加粗
- 各选项语法结构一致、长度相近、按逻辑/数值顺序排列
- 正确项不因更长、更具体、更"学术腔"而可识别

**解析（我们在此基础上加强）**
- 每个干扰项注明它对应哪种误解——这让"答错"变成诊断信号

## 4. Peer Instruction / ConcepTest：以误解为中心的课堂测评

来源：Eric Mazur 的 Peer Instruction 方法（[UNB 教学指南 PDF](https://www.unb.ca/fredericton/cetl/_assets/documents/teaching-tips/instructional-methods/peerinstruction.pdf)）

- ConcepTest 的设计起点是**先收集学生的常见错误概念**（来自课堂、作业、论坛），每个干扰项对应一个真实误解
- 好的概念题标准：水平中等的学生答错率 30–70%——太简单没有诊断价值，太难打击信心
- 答完立即讨论/解析比分数本身更重要

我们的等价物：干扰项来自"粗读原文的人会推出的错误结论"（本次重写已采用）；未来若有真实答题数据，可用答错率回测题目区分度。

## 5. 开放题评分：Rubric 的最佳实践

来源：[GenRubric（arXiv）](https://browse-export.arxiv.org/abs/2608.29856) 等 LLM 评分研究 + 教育测量惯例

- Rubric 要点必须**具体、可观察、可核对**（"提到事件溯源需要 replay" ✓ vs "理解深刻" ✗）
- 每条要点独立成立、互不重叠；3–5 条为宜
- 参考答案给"参考思路"而非唯一答案，允许等效表述
- 自评 + AI 批改双轨：AI 批改时把要点清单和用户答案一起给模型（我们的「让助教批改」正是这个结构）

## 6. Exercism 的练习设计哲学

来源：[Exercism Syllabus 文档](https://exercism.org/docs/building/tracks/syllabus)

虽然它面向编程练习而非问答题，两条原则值得吸收：

- **理解来自做，不来自读**——开放大题应尽量是"做一次小设计/小诊断"而非"复述"
- **快速首胜（quick win）**：第一个练习 friction 最小——对应我们切片 1 的题不应是全片最难

---

## 落到本项目的规范（出题/审校清单）

每道题必须通过：

1. **遮卷测试**：没读本片但聪明有常识的人应显著做不对
2. **单一考点**：一题一个知识点；复合题拆开
3. **干扰项实名化**：每个干扰项写明它对应哪种误读（在 why 里体现）
4. **解析三段式**：为什么对 + 每个干扰项错在哪 + 现实联系；why ≥ 40 字
5. **出处可回查**：section 字段指向本片小节
6. **选项工程**：四项长度相近、结构一致、无"最长即答案"
7. **位置均衡**：章节内答案字母大体均匀、无 3 连（validate-slices.mjs 强制）
8. **开放题**：ref 是参考思路 + 3–5 条可核对要点；禁止"谈谈你的理解"式空泛题
9. **不考 trivia**：数字/年份/人名只在承载概念时可考

以上 6、7 由 `tools/validate-slices.mjs` 机器强制；1–5、8、9 由出题提示词与人工抽查把关。
