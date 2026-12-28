# Attention Director 竞品调研

**结论：有类似产品，而且找到了一个与你描述几乎一致的学术研究原型。但通用、多模态、双向关联、以人工快速验证为核心的独立产品，仍然存在明显的探索空间。**

目前相关能力分散在 AI 阅读器、文档智能处理、学术研究工具、会议助手和人机交互研究中。

其中最值得关注的是 **Traceable Text、Cite、NotebookLM 和 Summary Verification Space**。

---

## 一、我对 Attention Director 的理解

你的核心需求可以概括为：

> AI 不仅负责生成内容，还负责引导人类的注意力，让人以尽可能低的认知成本验证生成内容。

假设 AI 总结了一份财报，界面可以是这样的：

| 左侧 · AI 生成文档 | 右侧 · 原始文档 |
|---|---|
| **① 公司营收增长了 23%** 🟢 | 第 12 页，自动定位并框选财务表格中的对应单元格 |
| **② 海外业务是主要增长动力** 🟡 | 第 15、19 页，分别框选两处相关描述 |
| **③ 公司预计明年实现盈利** 🔴 | 未找到充分支持该结论的原文 |
| **④ 研发投入有所下降** 🟢 | 第 26 页，框选柱状图中的对应数据 |

左右两边双向联动：

- 鼠标经过左侧句子，右侧自动定位、缩放、高亮原文。
- 鼠标经过右侧原文，左侧高亮使用了这段原文的所有结论。
- 一条结论可以对应多个证据。
- 可以检查原文哪些内容被 AI 忽略了。
- 人类可以快速确认、质疑、修改或驳回 AI 生成的内容。

我认为这里最重要的产品指标是 **Human Verification Cost（人工验证成本）**。

---

# 二、最接近的研究和产品

## 1. Traceable Text ⭐⭐⭐⭐⭐

**目前找到与你的构想最接近的项目，强烈建议首先阅读。**

[论文 · Traceable Text: Deepening Reading of AI-Generated Summaries with Phrase-Level Provenance Links](https://arxiv.org/search/?query=Traceable+Text&searchtype=title)

2024 年的人机交互研究，作者为 Hita Kambhamettu、Jamie Flores、Andrew Head。

它的界面和交互几乎就是你描述的设计：

- 左侧展示 AI 生成的摘要。
- 右侧展示原始文档。
- 鼠标悬停在左侧短语，右侧同步高亮对应原文。
- 鼠标悬停在右侧原文，左侧反向高亮对应摘要。
- 可以查看原始材料中哪些内容被摘要覆盖。
- 关联粒度达到短语级别。[arxiv.org](https://arxiv.org/abs/2409.13099?utm_source=chatgpt.com)

### 更重要的是，它做了用户实验

| 实验指标 | 普通阅读 | Traceable Text |
|---|---:|---:|
| 平均回答问题耗时 | 2.5 分钟 | **1.4 分钟** |
| 涉及 AI 幻觉的问题回答正确率 | 12.5% | **70%** |

在该研究的实验条件下，平均耗时减少了约 **44%**。研究主要基于医疗文本，结果不能直接推广到所有文档场景。[arxiv.org](https://arxiv.org/abs/2409.13099?utm_source=chatgpt.com)

**对 Attention Director 的意义**

你的核心假设已经获得了一定的实验支持。双向关联确实有可能提高人工核验效率，并帮助人发现 AI 错误。

局限是该研究主要关注文本，目前未确认存在可直接使用的开源完整产品。

---

## 2. Summary Verification Space（SVS）⭐⭐⭐⭐⭐

[论文 · Spatial Visual Analytics for Multi-Document Summary Verification](https://arxiv.org/abs/2607.28853)

2026 年 7 月的研究，进一步解决多文档场景中的 AI 摘要验证问题。

它甚至包含你所说的「框框指向原文」的视觉设计。

核心能力：

- 将 AI 摘要拆解为句子和独立事实声明。
- 在二维画布中排列多个原始文档。
- 使用可视化连接线关联摘要与证据。
- 高亮支持结论的原文。
- 高亮与结论矛盾的原文。
- 压缩无关内容，减少视觉干扰。
- 展示缺失证据。[arxiv.org](https://arxiv.org/abs/2607.28853?utm_source=chatgpt.com)

**值得借鉴的地方**

Traceable Text 更接近你的双栏阅读界面，SVS 更接近 Attention Director 未来的多文档验证工作台。

特别推荐查看论文的 Figure 1。

---

## 3. Cite ⭐⭐⭐⭐⭐

**目前找到最值得直接研究代码的开源项目。**

[GitHub · feRpicoral/cite](https://github.com/feRpicoral/cite)

许可证为 MIT。

它已经实现：

- PDF、DOCX、HTML、Markdown 文档导入。
- 基于文档的 AI 问答。
- AI 回答中的行内引用。
- 点击引用后打开侧边原文阅读器。
- 自动滚动到对应区域。
- 高亮原始文档中的证据。
- PDF 和 HTML 使用不同的阅读器进行统一展示。[GitHub](https://github.com/feRpicoral/cite?utm_source=chatgpt.com)

| 能力 | 支持情况 |
|---|---|
| 双栏展示 | ✅ |
| AI 内容指向原文 | ✅ |
| 精确区域高亮 | ✅ |
| 多种文档格式 | ✅ |
| 原文反向指向 AI | 未确认 |
| 通篇 AI 文档审核 | 未确认 |
| 音视频 | 未确认 |

**建议优先研究这个仓库。** 它可能直接节省第一版原型的大量开发工作。

---

## 4. Google NotebookLM ⭐⭐⭐⭐

[NotebookLM](https://notebooklm.google.com/)

商业产品中最值得对标的通用型产品之一。

它支持：

- 多来源资料整合。
- 基于来源生成回答。
- 点击引用直接跳转到原文对应段落。
- 网页、PDF、演示文稿等来源。
- 理解图像、图表，并将图片作为证据引用。[blog.google](https://blog.google/innovation-and-ai/products/notebooklm-goes-global-support-for-websites-slides-fact-check/?utm_source=chatgpt.com)

NotebookLM 已经解决了相当一部分来源追踪问题。

但从公开材料来看，没有确认它能完整实现以下体验：

- 原文任意区域反向关联 AI 结论。
- 整篇生成文档逐条审核。
- 所有结论持续可见的视觉连接。
- 对未被 AI 使用的原文进行覆盖度检查。

这些可以成为 Attention Director 的差异化方向。

---

## 5. Elicit ⭐⭐⭐⭐

[Elicit](https://elicit.com/)

面向学术研究和系统性文献综述的商业产品。

Elicit 有一个非常值得参考的交互：AI 从论文中提取信息形成表格，用户点击表格中的任意单元格，就可以查看支持该结果的论文原文，核查生成结果是否准确。[Elicit Help Center](https://support.elicit.com/en/articles/14759154-systematic-reviews-in-elicit?utm_source=chatgpt.com)

它尤其适用于：

- 大量论文快速审核。
- 结构化信息提取。
- 多篇文档横向比较。
- AI 输出逐项核验。

**值得借鉴的是它将验证操作放在用户实际工作的界面里。**

未来 Attention Director 也可以支持表格、报告、思维导图等不同的 AI 输出形式。

---

## 6. WPS AI ⭐⭐⭐

[WPS AI PDF 阅读案例](https://bbs.wps.cn/topic/37346)

国内已经存在类似功能。

WPS 社区公开案例显示，AI 根据 PDF 回答问题时，可以标记引用页码。用户点击页码后，会跳转到对应页面并高亮相关内容。[bbs.wps.cn](https://bbs.wps.cn/topic/37346?utm_source=chatgpt.com)

这是比较典型的单向溯源体验。上述信息来自社区案例，具体版本和当前功能覆盖范围有待实测。

---

# 三、值得复用的开源项目

除完整产品以外，还有几个项目在特定技术环节非常接近你的需求。

| 项目 | 许可证 | 主要能力 | 借鉴价值 |
|---|---|---|---|
| [Cite](https://github.com/feRpicoral/cite) | MIT | 多格式文档、AI 引用、侧栏定位 | ⭐⭐⭐⭐⭐ |
| [Mirador OCR Helper](https://github.com/mcoonen/mirador-ocr-helper) | MIT | 图像与 OCR 文本双向高亮、自动缩放 | ⭐⭐⭐⭐⭐ |
| [DocuMind](https://github.com/charangajjala/DocuMind) | Apache 2.0 | AI 字段提取、原图框选、反向定位 | ⭐⭐⭐⭐ |
| [PDF RAG Chat](https://github.com/Himesh-Sarkar/pdf-rag-chat) | 未核实 | PDF 逐句引用、坐标高亮 | ⭐⭐⭐⭐ |

### Mirador OCR Helper

这个项目的双向交互非常值得关注。

其现有功能包括：

- 点击 OCR 文字，原图自动放大并高亮对应行。
- 点击原图中的文字区域，侧边栏自动滚动到对应文字。
- 在图像上覆盖可交互的矩形框。
- 支持文字覆盖层。[mcoonen/mirador-ocr-helper · GitHub](https://github.com/mcoonen/mirador-ocr-helper?utm_source=chatgpt.com)

它已经实现了你需要的核心视觉交互，只是关联对象目前是 OCR 文字。

### DocuMind

支持 AI 提取结构化字段，并在原始文档中使用 Bounding Box 展示字段来源。悬停框选区域可以预览文字和置信度，点击后反向高亮结果面板中的文本。[GitHub](https://github.com/charangajjala/DocuMind?utm_source=chatgpt.com)

适合研究图片、扫描件、合同、票据等场景。

### PDF RAG Chat

这个项目展示了一种比较直接的实现方法：

1. 提取 PDF 中每个单词的坐标。
2. AI 回答附带引用编号。
3. 后端返回对应证据的矩形坐标。
4. 前端点击引用后在原始页面绘制高亮框。
5. 保存引用信息，使历史回答仍然可以定位原文。[GitHub](https://github.com/Himesh-Sarkar/pdf-rag-chat?utm_source=chatgpt.com)

---

# 四、音频、视频方向已有的产品

## Fireflies.ai

[Fireflies.ai](https://fireflies.ai/)

它的 AI 会议摘要包含时间戳，点击对应时间戳，可以直接跳转到录音和转录文本中的相应位置。[fireflies.ai](https://fireflies.ai/blog/fireflies-launches-ai-super-summaries?utm_source=chatgpt.com)

这一点对 Attention Director 的架构设计很重要。

对于不同的媒体，你实际上都在解决同一个问题：**如何为生成内容找到可以直接展示的原始证据。**

| 原始媒体 | 定位方式 | 展示形式 |
|---|---|---|
| 文本文档 | 字符区间、段落 ID | 文本高亮 |
| PDF | 页码、矩形坐标 | 页面框选 |
| 图片 | 二维坐标、多边形 | 局部放大、框选 |
| 网页 | DOM 节点、文本区间 | 自动滚动、高亮 |
| Excel | 工作表、单元格范围 | 单元格框选 |
| PPT | 幻灯片编号、元素 ID | 元素高亮 |
| 音频 | 起止时间 | 自动播放证据片段 |
| 视频 | 起止时间、画面坐标 | 跳转播放、画面框选 |

因此，音视频完全可以从第一版架构设计时就考虑进去，后续再实现具体的播放器。

---

# 五、竞品能力矩阵

✅ 有公开材料明确支持，△ 部分支持，— 暂未确认。

| 产品 | AI→原文 | 原文→AI | 精确框选或高亮 | 多格式 | 人工核验导向 | 开源 |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Traceable Text | ✅ | ✅ | ✅ | — | ✅ | 未确认 |
| SVS | ✅ | △ | ✅ | — | ✅ | 未确认 |
| Cite | ✅ | — | ✅ | ✅ | △ | ✅ |
| NotebookLM | ✅ | — | △ | ✅ | △ | 商业 |
| Elicit | ✅ | — | △ | △ | ✅ | 商业 |
| WPS AI | ✅ | — | ✅ | △ | △ | 商业 |
| Mirador OCR Helper | △ | △ | ✅ | △ | △ | ✅ |
| DocuMind | ✅ | ✅ | ✅ | △ | ✅ | ✅ |
| PDF RAG Chat | ✅ | — | ✅ | — | △ | ✅ |
| Fireflies | ✅ | — | 时间定位 | △ | △ | 商业 |
| **Attention Director（目标）** | **✅** | **✅** | **✅** | **✅** | **✅** | 待定 |

Mirador 的双向联动是 OCR 文本与图像之间的联动，DocuMind 的双向能力主要针对提取字段。这与自由生成的长篇 AI 文档仍有差距。

以上基于公开文档、论文及仓库说明调研，未逐一登录商业产品或部署仓库进行实测。

---

# 六、我认为真正有机会的产品方向

目前大部分 AI 产品的交互流程是：

```mermaid
flowchart LR
    A[用户提问] --> B[AI 回答]
    B --> C[用户产生怀疑]
    C --> D[点击引用]
    D --> E[查阅原文]
```

Attention Director 可以把验证过程变成默认的阅读体验。

```mermaid
flowchart TD
    A[原始资料] --> B[AI 生成文档]
    B --> C[拆分为独立结论]
    C --> D[建立双向证据关联]
    D --> E[人类快速核验]
    E --> F[确认]
    E --> G[修改]
    E --> H[证据不足]
    G --> D
    H --> A
```

我认为有五个值得重点做的差异化功能。

### 1. 零点击验证

视线停留、鼠标悬停、键盘上下移动，都可以直接驱动原文定位。

尽量减少每一次验证所需要的操作。

### 2. 双向覆盖检查

正向检查：

> AI 说的这句话，原文真的这么说了吗？

反向检查：

> 原文中的这段重要内容，AI 为什么没有提到？

后者尤其有价值，因为 AI 的遗漏往往比错误更难被发现。

### 3. 区分证据关系

| 标记 | 含义 |
|---|---|
| 🟢 直接支持 | 原文明示该事实 |
| 🔵 综合推断 | 需要结合多处证据 |
| 🟡 部分支持 | 原文只能支持部分结论 |
| 🔴 存在矛盾 | 原文与生成内容冲突 |
| ⚪ 缺少证据 | 未找到充分依据 |

这些状态应当是辅助判断，并允许人类纠正。

**找到相关原文，不代表 AI 说得正确。** Traceable Text 研究中人工检查的 159 条关联里，只有 129 条被判定为完全正确。这正说明证据关联本身也需要接受检查。[arxiv.org](https://arxiv.org/abs/2409.13099?utm_source=chatgpt.com)

### 4. 通用 AI 输出接入

我会建议把 Attention Director 做成一个独立的验证层。

允许接入各种模型生成的内容，例如：

- ChatGPT 生成的研究报告。
- Claude 生成的合同分析。
- 本地模型生成的文档摘要。
- Agent 自动完成的调研报告。
- 企业自己的 OCR 和信息提取结果。

这样它就可以成为不同 AI 工作流里的通用组件。

### 5. 专门为快速过目设计的审核模式

例如：

- `J / K` 切换上一条、下一条结论。
- `Space` 确认通过。
- `X` 标记错误。
- `E` 编辑。
- `Tab` 切换同一结论的多处证据。
- 一键只查看缺少证据或者存在矛盾的内容。

最终用户可以像审阅代码变更一样审阅 AI 输出。

---

# 七、建议的 MVP

我建议第一版直接围绕最核心的体验进行开发。

| 优先级 | 功能 |
|---|---|
| P0 | 左侧 AI Markdown 文档，右侧 PDF、图片、网页 |
| P0 | 句子或短语级证据关联 |
| P0 | 鼠标悬停双向高亮 |
| P0 | 原文自动滚动、缩放、矩形框选 |
| P0 | 一条结论对应多个原文区域 |
| P0 | 人工确认、质疑、修改 |
| P1 | 原文覆盖度和遗漏检查 |
| P1 | 证据支持、矛盾、缺失判断 |
| P1 | Word、Excel、PPT |
| P2 | 音频、视频时间轴联动 |
| P2 | 多文档证据画布 |

技术上优先拆解 **Cite + Mirador OCR Helper + Traceable Text**，分别研究多格式引用、双向视觉交互和人类核验体验。

---

# 八、最终判断

我认为 Attention Director 值得继续做。

本次调研得到三个重要判断：

1. **需求有研究证据支持。** Traceable Text 已经展示了双向关联在提高阅读核验效率方面的潜力。
2. **技术实现具备基础。** 多个开源项目已经分别实现精确引用、视觉框选、反向关联和多格式阅读。
3. **产品仍有整合空间。** 本轮没有找到同时完整覆盖自由生成文档、双向关联、多模态原文、证据关系判断和人工审核流程的成熟通用产品。

如果要给它定义一个产品类别，我会选择：

**AI Verification Workspace — AI 内容验证工作台**

而 Attention Director 这个名字很好地描述了它最核心的交互理念。

> **AI 负责生成，Attention Director 负责告诉人类应该看哪里，人类负责最终判断。**
