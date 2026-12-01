# 成员 B 资料与持久化模块

B 负责 START.md 中的 B01 至 B04，实现课程、原文件、逐页解析、切分、导入发布、启停、删除、重试和启动恢复。HTTP 字段以 `contracts/openapi.json` 为准，内部交换类型以 `backend/src/main/java/com/courseqa/contracts/` 为准，表结构以 `backend/src/main/resources/db/migration/` 为准。B01–B04 已随 PR #11、#12、#14、#16 合入 main。

## 任务与实现文件

以下 Java 路径省略前缀 `backend/src/main/java/com/courseqa/`。

| 任务 | 实现文件 | 交付内容 |
| --- | --- | --- |
| B01 | `documents/controller/KnowledgeBaseController.java`、`documents/service/KnowledgeBaseService.java`、`documents/service/DefaultScopeService.java`、`documents/entity/`、`documents/repository/` | 课程增删改查与分页统计；`ScopePort.resolve/validateFixed/sourceAvailability` 的范围与原文件可用性查询 |
| B02 | `documents/service/PdfPageExtractor.java`、`documents/service/PageChunker.java`、`documents/service/DocumentService.java`、`documents/controller/DocumentController.java` | PDF 逐页提取、码点切分、原文件存储、页与片段查询 |
| B03 | `documents/service/ImportWorker.java`、`documents/repository/JdbcCatalogReader.java`、`documents/controller/ImportJobController.java` | 调 `IndexPort` 分批保存向量、发布 ready、任务状态查询、课程目录快照 |
| B04 | `documents/service/DocumentService.java`、`documents/service/ImportWorker.java`、`documents/controller/DocumentController.java` | 启停、删除与清理、重试、启动恢复、缓存失效 |
| 持久化 | `db/DatabaseConfig.java`、`db/MigrationRunner.java`、`db/WriteTransactions.java`、`common/CourseLocks.java` | 数据源与版本化迁移、统一写事务、课程互斥锁 |

## PowerPoint 和导图

`PresentationSlides` 通过 Apache POI 的 HSLF / XSLF 读取原文件，逐张提取标题、文本框、组和表格。原页序保留在逐页记录、切片、问答引用与幻灯片预览中。预览按需渲染为 PNG，原件接口返回上传的原始字节。只有图片的页面仍占用原序号。整份文件缺少可提取文字时，导入任务返回具体错误。PPT/PPTX 共用已有资料容量、重试、启停及删除逻辑。

`MindMapImport` 读取 XMind 的 content.json / content.xml 或 Markdown 标题与列表。`MindMapService` 核对课件归属与页码，按课程保存不可变版本。每版最多 2500 个主题、32 层子主题、12000 个出处。导图可使用已解析但仍在建立向量索引的课件。问答沿用启用且就绪的资料范围。

## 业务规则

- 课程创建固定 `text-embedding-v4`、1024 维；删除课程要求无未删除资料、导图、会话和活动任务，先清理墓碑再删课程。名称与说明按 Unicode 码点校验，PATCH 使用完整字段更新。
- 上传先保存原文件和任务再返回 202；同课程同请求编号重传，内容相同返回原记录，不同返回 409。单文件不超过 20 MiB、200 页、100 份资料和 5000 个就绪加预留片段。
- 解析在写事务外执行，页与片段在短事务内落库；页内 `char_start/char_end` 是码点偏移，片段不跨页，`search_text` 折叠空白供检索。
- 导入由单线程执行器处理。C 每批返回向量后，B 在短事务内写 1024 个小端 float32 并更新进度；回调前复核任务仍有效。全部齐备且任务编号仍有效、资料未删除时，在课程锁与短事务内发布 ready，提交后使缓存失效。取消不覆盖资料状态，由删除流程处理。
- 启停仅对 ready 资料生效；删除先禁用并进入 deleting，取消导入、失效缓存后异步清理文件与衍生数据，失败保持 deleting 可重试；重试仅对 failed/interrupted 且 `error.retryable=true` 的资料重新投递，deleting 继续清理，deleted 幂等返回 200。
- 启动时把遗留的在途任务与资料标为 interrupted，按中断前状态回推 stage，deleting 资料重新排队清理。
- `ScopePort.resolve` 的 `all` 展开当前 ready 且 enabled 的未删除资料；`selected` 校验跨课程与失效状态。`sourceAvailability` 只判断资料存在、非删除中且原文件实际存在，停用不影响查看。
- 所有写操作走 `WriteTransactions`；发布 ready、启停、删除、创建固定范围和取得一致检索快照共用 `CourseLocks`。网络、PDF 解析和向量计算不在写事务内。

## 数据库迁移

数据库位置为 `RAG_APP_HOME/data/courseqa.db`。`DatabaseConfig` 建立数据源后调用 `MigrationRunner.migrate`：

- `MigrationRunner` 扫描类路径 `db/migration/V*.sql`，按文件名中的版本号升序执行，已在 `user_version` 中的旧版本不重放，版本号不允许重复。
- 迁移前在事务外开启 WAL；每个迁移在自己的短事务中执行，成功后写入相同版本号并提交；失败回滚并停止启动，不删除已有数据库。
- `user_version=0` 时先检查是否已有业务表，有则拒绝覆盖；版本超过最大迁移文件时同样拒绝启动。
- `V002__course_mind_maps.sql` 为课程导图增加版本表与时间索引。MyBatis-Plus 只用于 `documents` 和 `db` 下 B 自有仓储与实体，实体用 Lombok `@Data`，`Instant` 字段使用 `InstantUtcHandler` 写 UTC ISO-8601。

## 单机打包与启动

按 `docs/START.md` 准备 JDK 21、Node.js 24.22.3 和 Maven Wrapper 3.9.16。脚本均从仓库根运行，并统一把 `RAG_APP_HOME` 设为仓库根，保证数据库和原文件落在同一 `data/` 目录。

开发调试：

```powershell
.\scripts\start-backend.ps1
```

```powershell
.\scripts\start-frontend.ps1
```

前端 5173 代理 `/api` 到后端 8000。打包后只访问 8000：

```powershell
.\scripts\build.ps1
.\scripts\start-packaged.ps1
```

`scripts/build.ps1` 先校验契约，再构建前端、复制静态资源到后端、用 Maven Wrapper 打可执行 JAR；原始 PDF 和 SQLite 留在外部 `data/`，不进入 JAR。模型基址与密钥只放本机 `backend/config/application-local.yml` 或 `DASHSCOPE_API_KEY`，前端没有密钥。

## 当前接入状态

B01–B04 已合并，B 负责的 HTTP 入口没有 501 占位。B 通过 `IndexPort`、`CourseLocks`、`WriteTransactions` 与 C、D 协作，链路上仍保留的 `FEATURE_NOT_IMPLEMENTED` 是依赖缺失时的防御分支，正常情况下不触发。真实 PDF 上传、向量化、删除、重试与问答的端到端验收需要小组提供可提取文字的课件并配置百炼模型；项目约定不添加样例数据或模拟回答，构建与契约检查不代表业务效果已经验证。
