// 负责人 B。
package com.courseqa.documents.service;
import com.courseqa.common.CourseLocks;
import com.courseqa.common.FeatureNotImplementedException;
import com.courseqa.common.ModelJson;
import com.courseqa.common.ServiceException;
import com.courseqa.contracts.dto.ApiError;
import com.courseqa.contracts.internal.ChunkDraft;
import com.courseqa.contracts.internal.EmbeddedBatch;
import com.courseqa.contracts.internal.EmbeddedChunk;
import com.courseqa.contracts.internal.EmbeddingBuildSummary;
import com.courseqa.contracts.port.IndexPort;
import com.courseqa.db.WriteTransactions;
import com.courseqa.documents.entity.ChunkEmbeddingEntity;
import com.courseqa.documents.entity.ChunkEntity;
import com.courseqa.documents.entity.DocumentEntity;
import com.courseqa.documents.entity.DocumentPageEntity;
import com.courseqa.documents.entity.ImportJobEntity;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
@Service
public class ImportWorker {
    private static final Logger LOG = LoggerFactory.getLogger(ImportWorker.class);
    private static final int DIMENSIONS = 1024;
    private static final long ACTIVE_CHECK_INTERVAL = TimeUnit.MILLISECONDS.toNanos(200);
    private final ExecutorService workers = Executors.newSingleThreadExecutor(
            Thread.ofPlatform().name("import-worker", 1).factory());
    private final Set<UUID> cleanupPending = ConcurrentHashMap.newKeySet();
    private final IndexPort index;
    private final DocumentQueryService documents;
    private final ChunkService chunks;
    private final ChunkEmbeddingService embeddings;
    private final ImportJobService jobs;
    private final DocumentPageService pages;
    private final CourseLocks locks;
    private final WriteTransactions transactions;
    private final Path dataRoot;

    public ImportWorker(IndexPort index, DocumentQueryService documents, ChunkService chunks,
                        ChunkEmbeddingService embeddings, ImportJobService jobs,
                        DocumentPageService pages, CourseLocks locks, WriteTransactions transactions,
                        @Value("${app.home}") String appHome, @Value("${app.data-dir}") String dataDir) {
        this.index = index;
        this.documents = documents;
        this.chunks = chunks;
        this.embeddings = embeddings;
        this.jobs = jobs;
        this.pages = pages;
        this.locks = locks;
        this.transactions = transactions;
        this.dataRoot = Path.of(appHome).toAbsolutePath().normalize().resolve(dataDir).normalize();
    }

    /** 上传或重试落库后投递；重放与活动任务不重复投递。 */
    public void enqueue(UUID documentId, Consumer<UUID> parse) {
        try {
            workers.execute(() -> {
                parse.accept(documentId);
                run(documentId);
            });
        } catch (RejectedExecutionException ignored) {
            // 应用关闭时不再接收新任务；重启由 recover 处理。
        }
    }

    /** 删除或重试清理时投递；同一资料同时只保留一个清理任务。 */
    public void enqueueCleanup(UUID documentId) {
        if (!cleanupPending.add(documentId)) return;
        try {
            workers.execute(() -> {
                try {
                    cleanup(documentId);
                } finally {
                    cleanupPending.remove(documentId);
                }
            });
        } catch (RejectedExecutionException ex) {
            cleanupPending.remove(documentId);
        }
    }

    /** 进程重启：在途导入标为 interrupted，deleting 资料继续清理。 */
    @PostConstruct
    void recover() {
        List<UUID> deleted = transactions.execute(() -> {
            Instant now = Instant.now();
            String interrupted = ModelJson.MAPPER.writeValueAsString(
                    new ServiceException("TASK_INTERRUPTED", 500, "进程重启造成导入中断", true).asError());
            List<DocumentEntity> active = documents.lambdaQuery()
                    .in(DocumentEntity::getStatus, List.of("queued", "parsing", "indexing"))
                    .list();
            for (DocumentEntity document : active) {
                // 先留住中断前状态：它是"页与片段是否已落库"的权威来源，用来回推任务阶段。
                String previousStatus = document.getStatus();
                document.setStatus("interrupted");
                document.setErrorJson(interrupted);
                document.setReservedChunkCount(0);
                document.setUpdatedAt(now);
                documents.updateById(document);
                if (document.getActiveJobId() != null) {
                    ImportJobEntity job = jobs.getById(document.getActiveJobId());
                    if (job != null && ("queued".equals(job.getStatus()) || "running".equals(job.getStatus()))) {
                        job.setStatus("interrupted");
                        job.setStage(recoveredStage(previousStatus, job.getStage()));
                        job.setErrorJson(interrupted);
                        job.setFinishedAt(now);
                        jobs.updateById(job);
                    }
                }
            }
            // 资料已终态但任务仍在 queued/running 的孤儿任务同样中断。
            List<ImportJobEntity> orphanJobs = jobs.lambdaQuery()
                    .in(ImportJobEntity::getStatus, List.of("queued", "running"))
                    .list();
            for (ImportJobEntity job : orphanJobs) {
                job.setStatus("interrupted");
                job.setErrorJson(interrupted);
                job.setFinishedAt(now);
                jobs.updateById(job);
            }
            return documents.lambdaQuery()
                    .eq(DocumentEntity::getStatus, "deleting")
                    .select(DocumentEntity::getId)
                    .list()
                    .stream().map(row -> UUID.fromString(row.getId())).toList();
        });
        deleted.forEach(this::enqueueCleanup);
    }

    @PreDestroy
    public void shutdown() {
        workers.shutdownNow();
    }

    /** 文件在事务外删除；失败保持 deleting 并可重试，成功后清衍生数据并落墓碑。 */
    private void cleanup(UUID documentId) {
        DocumentEntity document = documents.getById(key(documentId));
        if (document == null || !"deleting".equals(document.getStatus())) return;
        UUID courseId = UUID.fromString(document.getKnowledgeBaseId());
        try {
            Path file = resolved(document.getStorageRelpath());
            Files.deleteIfExists(file);
        } catch (IOException | RuntimeException ex) {
            LOG.error("资料 {} 原文件清理失败", documentId, ex);
            markCleanupFailed(documentId);
            return;
        }
        // 原文件已删除，衍生数据的数据库清理同样可能失败；必须落 DELETE_FAILED 并保持 deleting 可重试，
        // 否则异常逃逸执行器后资料会无声地卡在 deleting，调用方无法区分活跃清理与已放弃清理。
        try {
            locks.withLock(courseId, () -> {
                transactions.execute(() -> {
                    DocumentEntity current = documents.getById(key(documentId));
                    if (current == null || !"deleting".equals(current.getStatus())) return null;
                    List<String> ids = chunkIds(documentId);
                    if (!ids.isEmpty()) {
                        embeddings.lambdaUpdate().in(ChunkEmbeddingEntity::getChunkId, ids).remove();
                    }
                    chunks.lambdaUpdate().eq(ChunkEntity::getDocumentId, key(documentId)).remove();
                    pages.lambdaUpdate().eq(DocumentPageEntity::getDocumentId, key(documentId)).remove();
                    Instant now = Instant.now();
                    current.setStatus("deleted");
                    current.setDeletedAt(now);
                    current.setUpdatedAt(now);
                    documents.updateById(current);
                    // MP 默认 updateById 忽略 null 字段；失败资料的 error_json 非空，
                    // 必须显式 SET error_json = NULL，否则墓碑上残留旧的失败信息。
                    documents.lambdaUpdate().eq(DocumentEntity::getId, current.getId())
                            .set(DocumentEntity::getErrorJson, null).update();
                    if (current.getActiveJobId() != null) {
                        ImportJobEntity job = jobs.getById(current.getActiveJobId());
                        if (job != null && !isTerminal(job.getStatus())) {
                            job.setStatus("cancelled");
                            job.setFinishedAt(now);
                            jobs.updateById(job);
                        }
                    }
                    return null;
                });
                index.invalidate(courseId);
                return null;
            });
        } catch (RuntimeException ex) {
            LOG.error("资料 {} 衍生数据清理失败", documentId, ex);
            markCleanupFailed(documentId);
        }
    }

    private void markCleanupFailed(UUID documentId) {
        transactions.execute(() -> {
            DocumentEntity current = documents.getById(key(documentId));
            if (current == null || !"deleting".equals(current.getStatus())) return null;
            current.setErrorJson(ModelJson.MAPPER.writeValueAsString(
                    new ServiceException("DELETE_FAILED", 500, "原文件或衍生数据清理失败，可重试清理", true).asError()));
            current.setUpdatedAt(Instant.now());
            documents.updateById(current);
            return null;
        });
    }

    private static boolean isTerminal(String status) {
        return "completed".equals(status) || "failed".equals(status)
                || "interrupted".equals(status) || "cancelled".equals(status);
    }

    /**
     * 中断恢复时的任务阶段：按中断前资料状态回推，而不是无条件写 indexing。
     * 若把 PDF 提取期间退出的任务强行标成 indexing，
     * 轮询会看到"已开始向量化"的假进度（此时没有任何页与片段落库）。
     */
    private static String recoveredStage(String previousStatus, String jobStage) {
        return switch (previousStatus == null ? "" : previousStatus) {
            case "parsing" -> "parsing";
            case "indexing" -> "indexing";
            case "queued" -> "queued";
            // 资料状态不是已知在途值时，沿用任务已落库的阶段，仅对缺失/非法值兜底为 queued。
            default -> isKnownStage(jobStage) ? jobStage : "queued";
        };
    }

    private static boolean isKnownStage(String stage) {
        return "queued".equals(stage) || "parsing".equals(stage)
                || "indexing".equals(stage) || "publishing".equals(stage);
    }

    private Path resolved(String relpath) {
        Path file = dataRoot.resolve(relpath).normalize();
        if (!file.startsWith(dataRoot)) throw new ServiceException("INVALID_REQUEST", 422, "存储路径不合法", false);
        return file;
    }

    private void run(UUID documentId) {
        String jobId = null;
        try {
            // 初始读取也放在保护范围内：瞬时读失败必须走 fail，不能让资料卡在 indexing。
            DocumentEntity document = documents.getById(key(documentId));
            if (document == null || !"indexing".equals(document.getStatus())
                    || document.getActiveJobId() == null) return;
            jobId = document.getActiveJobId();
            String activeJob = jobId;
            UUID courseId = UUID.fromString(document.getKnowledgeBaseId());
            List<ChunkDraft> drafts = drafts(documentId);
            // C 对每个片段都检查取消标记；节流读取，避免大资料反复查库。
            // 让首次检查立即到期，后续只比较两个相近的 nanoTime 值。
            long[] lastCheck = {System.nanoTime() - ACTIVE_CHECK_INTERVAL};
            boolean[] lastActive = {true};
            BooleanSupplier cancelled = () -> {
                long now = System.nanoTime();
                if (now - lastCheck[0] >= ACTIVE_CHECK_INTERVAL) {
                    lastActive[0] = active(documentId, activeJob);
                    lastCheck[0] = now;
                }
                return !lastActive[0];
            };
            EmbeddingBuildSummary summary = index.embed(drafts,
                    batch -> saveBatch(documentId, activeJob, batch), cancelled);
            publish(documentId, courseId, activeJob, drafts.size(), summary.completed());
        } catch (CancellationException ex) {
            // 资料被删除或任务编号失效时，删除流程负责清理，不覆盖其状态。
        } catch (FeatureNotImplementedException ex) {
            fail(documentId, jobId, new ServiceException("FEATURE_NOT_IMPLEMENTED", 501, ex.getMessage(), false));
        } catch (ServiceException ex) {
            fail(documentId, jobId, ex);
        } catch (RuntimeException ex) {
            LOG.error("资料 {} 导入失败", documentId, ex);
            fail(documentId, jobId, new ServiceException("INTERNAL_ERROR", 500, "资料导入失败，请查看本机服务日志", false));
        }
    }

    private List<ChunkDraft> drafts(UUID documentId) {
        return chunks.lambdaQuery()
                .eq(ChunkEntity::getDocumentId, key(documentId))
                .orderByAsc(ChunkEntity::getOrdinal)
                .list()
                .stream()
                .map(chunk -> new ChunkDraft(UUID.fromString(chunk.getId()), documentId,
                        chunk.getOrdinal(), chunk.getPageNo(), chunk.getCharStart(), chunk.getCharEnd(),
                        chunk.getText(), chunk.getSearchText()))
                .toList();
    }

    /** 每批回调在短事务内保存向量与进度；保存前重新核对任务仍有效。 */
    private void saveBatch(UUID documentId, String jobId, EmbeddedBatch batch) {
        transactions.execute(() -> {
            if (!active(documentId, jobId)) throw new CancellationException("资料导入已取消");
            Instant now = Instant.now();
            List<ChunkEmbeddingEntity> rows = batch.chunks().stream().map(vector -> {
                float[] values = vector.vector();
                if (values == null || values.length != DIMENSIONS) {
                    throw new ServiceException("EMBEDDING_FAILED", 502, "向量维度不正确", true);
                }
                ChunkEmbeddingEntity entity = new ChunkEmbeddingEntity();
                entity.setChunkId(vector.chunkId().toString().toLowerCase(Locale.ROOT));
                entity.setModel(vector.model());
                entity.setDimensions(vector.dimensions());
                entity.setVector(encode(values));
                entity.setCreatedAt(now);
                return entity;
            }).toList();
            embeddings.saveBatch(rows);
            ImportJobEntity job = jobs.getById(jobId);
            if (job != null) {
                job.setChunksEmbedded(batch.completed());
                jobs.updateById(job);
            }
            return null;
        });
    }

    /** 课程锁内发布 ready 并使缓存失效；事务提交后才允许新检索读取。 */
    private void publish(UUID documentId, UUID courseId, String jobId, int total, int completed) {
        locks.withLock(courseId, () -> {
            boolean published = transactions.execute(() -> {
                DocumentEntity current = documents.getById(key(documentId));
                if (!active(documentId, jobId)) return false;
                List<String> ids = chunkIds(documentId);
                long stored = ids.isEmpty() ? 0
                        : embeddings.lambdaQuery().in(ChunkEmbeddingEntity::getChunkId, ids).count();
                if (completed != total || total != (current.getChunkCount() == null ? 0 : current.getChunkCount())
                        || stored != total) {
                    throw new ServiceException("INTERNAL_ERROR", 500, "向量未齐备，不能发布资料", false);
                }
                Instant now = Instant.now();
                current.setStatus("ready");
                current.setReservedChunkCount(0);
                current.setErrorJson(null);
                current.setUpdatedAt(now);
                documents.updateById(current);
                ImportJobEntity job = jobs.getById(jobId);
                if (job != null) {
                    job.setStatus("completed");
                    job.setStage("finished");
                    job.setChunksEmbedded(completed);
                    job.setFinishedAt(now);
                    job.setErrorJson(null);
                    jobs.updateById(job);
                }
                return true;
            });
            if (published) index.invalidate(courseId);
            return null;
        });
    }

    private void fail(UUID documentId, String jobId, ServiceException failure) {
        transactions.execute(() -> {
            DocumentEntity current = documents.getById(key(documentId));
            if (current == null || !"indexing".equals(current.getStatus())) return null;
            String activeJob = current.getActiveJobId();
            // jobId 为空表示失败发生在初始读取：仍以资料当前活动任务为保护条件。
            if (activeJob == null || (jobId != null && !jobId.equals(activeJob))) return null;
            ApiError error = failure.asError();
            boolean interrupted = "TASK_INTERRUPTED".equals(error.code());
            String endStatus = interrupted ? "interrupted" : "failed";
            Instant now = Instant.now();
            current.setStatus(endStatus);
            current.setErrorJson(ModelJson.MAPPER.writeValueAsString(error));
            current.setReservedChunkCount(0);
            current.setUpdatedAt(now);
            documents.updateById(current);
            // 清理半成品向量，避免下次重试出现主键冲突或旧模型残留。
            List<String> ids = chunkIds(documentId);
            if (!ids.isEmpty()) {
                embeddings.lambdaUpdate().in(ChunkEmbeddingEntity::getChunkId, ids).remove();
            }
            ImportJobEntity job = jobs.getById(activeJob);
            if (job != null) {
                job.setStatus(endStatus);
                job.setStage("indexing");
                job.setErrorJson(ModelJson.MAPPER.writeValueAsString(error));
                job.setFinishedAt(now);
                jobs.updateById(job);
            }
            return null;
        });
    }

    private List<String> chunkIds(UUID documentId) {
        return chunks.lambdaQuery()
                .eq(ChunkEntity::getDocumentId, key(documentId))
                .select(ChunkEntity::getId)
                .list()
                .stream().map(ChunkEntity::getId).toList();
    }

    /** 任务编号仍是活动任务、资料仍为 indexing 且未删除时才允许继续写进度与发布。 */
    private boolean active(UUID documentId, String jobId) {
        DocumentEntity current = documents.getById(key(documentId));
        return current != null && "indexing".equals(current.getStatus())
                && jobId.equals(current.getActiveJobId());
    }

    private static byte[] encode(float[] vector) {
        ByteBuffer buffer = ByteBuffer.allocate(vector.length * Float.BYTES).order(ByteOrder.LITTLE_ENDIAN);
        for (float value : vector) buffer.putFloat(value);
        return buffer.array();
    }

    private static String key(UUID id) { return id.toString().toLowerCase(Locale.ROOT); }
}
