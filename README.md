# 课程资料智能问答系统

单机运行的课程资料智能问答系统。A 负责前端，B 负责资料和持久化，C 负责向量与检索，D 负责问答和生成模型。

从课程页面上传 PDF 后，可查看后台解析和向量化进度。资料就绪后，可在选定范围内使用 BM25、向量或混合检索，也可在问答页面提问、查看历史和反馈，并从回答中的引用打开 PDF 对应页。首次启动会创建本机 SQLite 数据库。

B 的资料接口、导入生命周期、数据库迁移及单机打包启动见 [成员 B 资料与持久化模块](docs/B_DOCUMENTS.md)。

C 的检索参数、导入取消与重试规则、课程快照缓存上限、已存向量错误处理及 B/D 联调条件见 [C 向量与检索模块](docs/C_RETRIEVAL.md)。

D 的问答处理、执行期限、引用和 A/B/C 对接方式见 [成员 D 问答与模型设计](docs/D_QA.md)。

## 先看这些文件

主方案见 `docs/开发定稿方案.docx`，共八页，按“总方案＋四人设计＋目录分工＋开工约定”组织；详细字段不重复塞入主文档。

1. `docs/START.md`：环境、启动与第一批任务。
2. `docs/OWNERSHIP.md`：每个人应修改的目录和文件。
3. `docs/HTTP_API.md`：27 项 HTTP 操作与 35 个数据结构。
4. `docs/INTERNAL_API.md`：B、C、D 的内部方法和交换类型。
5. `docs/DATABASE.md`：11 张表、约束、状态和删除规则。
6. `docs/AI_REVIEW.md`：每次合并前的 AI 审查规则。
7. `docs/BUILD_STATUS.md`：本启动包实际完成的构建与启动检查。

## 设计依据与修改入口

- HTTP 字段和响应结构以 `contracts/openapi.json` 为准。修改后在仓库根运行 `node scripts/generate-contracts.mjs`；Java DTO 和 TypeScript 类型由它生成，不手改生成文件。
- 内部方法以 `backend/src/main/java/com/courseqa/contracts/` 下 port 接口与 internal record 为准。
- 数据库以 `backend/src/main/resources/db/migration/V001__init.sql` 为准。已有真实数据后不改旧迁移；新增结构使用后续版本并由 B 扩展迁移器。
- `contracts/database.json` 和 `contracts/internal-ports.json` 是当前设计的结构化索引；修改对应定义时同步更新，由 AI 审查一致性。
- 方案的技术边界为单机、单后端进程、SQLite、Vue、Java。所有访问者共用同一套课程资料和模型额度。资料模块 B 使用 MyBatis-Plus，实体类使用 Lombok @Data。详见 docs/DECISIONS.md。

## 容器部署

在支持 Docker 的托管平台连接本仓库，选择根目录的 `Dockerfile`，运行一个实例，应用端口填 `8080`。前端和 Java 后端在同一个网址提供服务。使用 Spaceship Hyperlift 时，在应用设置中选择目标分支，开启 **Automatic builds**，之后推送到该分支就会发布新版。

在平台的环境变量中设置 `MODEL_BASE_URL`（百炼完整兼容基址）、`DASHSCOPE_API_KEY`、`GENERATION_MODEL=deepseek-flash` 和 `DEEPSEEK_API_KEY`。用 `/api/v1/health` 检查服务启动情况，再从首页上传 PDF，核对导入状态、问答和引用。

课程、PDF 和问答记录写入容器的 `/var/lib/course-rag/data`。使用临时存储时，替换容器后会从空库启动。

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

第一次安装依赖需要网络。模型配置留空可启动后端和查看健康状态。按 `docs/START.md` 配置 DeepSeek 问答和百炼向量服务，再上传课程 PDF。

如已生成 `backend/target/course-rag-backend.jar`，在仓库根运行 `.\scripts\start-packaged.ps1`，用浏览器打开 `http://127.0.0.1:8000` 即可使用打包的前后端。脚本优先使用 `JAVA_HOME` 指定的 JDK。

## 交付状态

打包后运行 `node scripts/test-integration.mjs --browser`，可用临时数据库验证课程、上传、三种检索、问答、引用原页、反馈及重启恢复。真实模型验收命令见 [启动与联调说明](docs/START.md)。
