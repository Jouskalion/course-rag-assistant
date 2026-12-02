# 课程资料智能问答系统

单机运行的课程资料智能问答系统。A 负责前端，B 负责资料和持久化，C 负责向量与检索，D 负责问答和生成模型。

在「资料管理」上传 PDF、PPT 或 PPTX，解析与索引完成后即可勾选资料提问。点击回答旁的页码，直接核对原 PDF 页或原幻灯片。首次启动会创建本机 SQLite 数据库。

### 用课件制作思维导图

1. 在「资料管理 → 课程资料」勾选一份或多份 PowerPoint，点击「生成导图」。也可打开同页的「思维导图」标签选择课件。
2. 选择「生成新导图」按幻灯片标题、要点和层级生成分支。点击主题查看笔记与出处，点击课件名称和张数打开原幻灯片。展开按钮可查看主题下的知识点。
3. 选择「补充已有导图」，上传一个 XMind 文件或 UTF-8 Markdown 大纲，也可选择课程中的已存版本。核对新增分支、笔记和出处，勾选需要的内容，再保存为新版本。原底稿可继续使用。

导图使用课件中可提取的文字，直接在本机生成。图片中的文字需要先在 PowerPoint 中转成文本。XMind 导入保留主题层级和纯文本笔记，画布按工作台的分支样式重新排版。

### 学习工作台

在桌面侧栏选择「学习工作台」。作业定位可导入带文字的 PDF、DOCX、TXT 或 Markdown，核对题目后按题查找课程原页。知识对照表按自定义主题和维度寻找原文。大纲覆盖按目标显示出处、已学标记和关联的已存作业、导图。检索使用已启用、已就绪的课程资料，结果可逐项核对。

计算题推演支持按步检查事务调度、读写冲突、优先图和等价串行顺序，也可逐趟计算外部归并排序的有序段数与读写页数。PDF 和 PowerPoint 的「查看原文」中可框选公式或表格，校正文字、保存原图与页码，并通过已有课程问答发起追问。文字 PDF 优先读取选区文字层。图片使用本机 OCR。Windows 使用系统识别语言，Linux 和 macOS 使用已安装的 Tesseract（可通过 `RAG_OCR_LANGUAGES` 指定语言包）。未读出文字时可对照原图输入。

「保存到课程」将学习记录写入 SQLite。当前标签页会暂存编辑草稿，已打开的旧修订在发生写入冲突时可另存为副本。

B 的资料接口、导入生命周期、数据库迁移及单机打包启动见 [成员 B 资料与持久化模块](docs/B_DOCUMENTS.md)。

C 的检索参数、导入取消与重试规则、课程快照缓存上限、已存向量错误处理及 B/D 联调条件见 [C 向量与检索模块](docs/C_RETRIEVAL.md)。

D 的问答处理、执行期限、引用和 A/B/C 对接方式见 [成员 D 问答与模型设计](docs/D_QA.md)。

## 先看这些文件

主方案见 `docs/开发定稿方案.docx`，共八页，按“总方案＋四人设计＋目录分工＋开工约定”组织；详细字段不重复塞入主文档。

1. `docs/START.md`：环境、启动与第一批任务。
2. `docs/OWNERSHIP.md`：每个人应修改的目录和文件。
3. `docs/HTTP_API.md`：39 项 HTTP 操作与 46 个数据结构。
4. `docs/INTERNAL_API.md`：B、C、D 的内部方法和交换类型。
5. `docs/DATABASE.md`：13 张表、约束、状态和删除规则。
6. `docs/AI_REVIEW.md`：每次合并前的 AI 审查规则。
7. `docs/BUILD_STATUS.md`：本启动包实际完成的构建与启动检查。

## 设计依据与修改入口

- HTTP 字段和响应结构以 `contracts/openapi.json` 为准。修改后在仓库根运行 `node scripts/generate-contracts.mjs`；Java DTO 和 TypeScript 类型由它生成，不手改生成文件。
- 内部方法以 `backend/src/main/java/com/courseqa/contracts/` 下 port 接口与 internal record 为准。
- 数据库以 `backend/src/main/resources/db/migration/` 为准。已有真实数据后不改旧迁移；新增结构使用后续版本并由 B 扩展迁移器。
- `contracts/database.json` 和 `contracts/internal-ports.json` 是当前设计的结构化索引；修改对应定义时同步更新，由 AI 审查一致性。
- 方案的技术边界为单机、单后端进程、SQLite、Vue、Java。没有用户登录和公开云部署。资料模块 B 使用 MyBatis-Plus，实体类使用 Lombok @Data。详见 docs/DECISIONS.md。

## 快速启动

安装 JDK 21 与 Node.js 24.22.3。Maven 由仓库 Wrapper 固定为 3.9.16；不要用本机 JDK 17 编译。

在两个 PowerShell 窗口中分别从仓库根执行：

```powershell
.\scripts\start-backend.ps1
```

```powershell
.\scripts\start-frontend.ps1
```

打开 `http://127.0.0.1:5173`。后端健康接口为 `http://127.0.0.1:8000/api/v1/health`。如本机限制运行脚本，按 `docs/START.md` 的逐条命令启动，不需要更改系统策略。

第一次安装依赖需要网络。模型配置留空可启动后端和查看健康状态。按 `docs/START.md` 配置 DeepSeek 问答和百炼向量服务，以使用向量检索和课程问答。

如已生成 `backend/target/course-rag-backend.jar`，在仓库根运行 `.\scripts\start-packaged.ps1`，用浏览器打开 `http://127.0.0.1:8000` 即可使用打包的前后端。脚本优先使用 `JAVA_HOME` 指定的 JDK。

## 交付状态

打包后运行 `node scripts/test-integration.mjs --browser`，可用临时数据库验证课程、上传、三种检索、问答、引用原页、反馈、重启恢复、PowerPoint 与导图版本。真实模型验收命令见 [启动与联调说明](docs/START.md)。

学习功能的独立算法校验为 `node scripts/test-study-algorithms.mjs`。打包后运行 `node scripts/test-integration.mjs --study-browser` 可在临时课程和数据库中执行桌面交互测试。此命令使用 Chrome、Playwright 和本机 OCR，`CHROME_BIN` 与 `PLAYWRIGHT_MODULE` 可指定各自位置。测试模型沿用项目的协议测试配置。
