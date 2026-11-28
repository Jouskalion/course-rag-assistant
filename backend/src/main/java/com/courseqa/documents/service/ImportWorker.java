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
import com.courseqa.documents.entity.ImportJobEntity;
import jakarta.annotation.PreDestroy;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
@Service
public class ImportWorker {
    private static final Logger LOG = LoggerFactory.getLogger(ImportWorker.class);
    private static final int DIMENSIONS = 1024;
    private static final long ACTIVE_CHECK_INTERVAL = TimeUnit.MILLISECONDS.toNanos(200);
    private final ExecutorService workers = Executors.newSingleThreadExecutor(
            Thread.ofPlatform().name("import-worker", 1).factory());
    private final IndexPort index;
    private final DocumentQueryService documents;
    private final ChunkService chunks;
    private final ChunkEmbeddingService embeddings;
    private final ImportJobService jobs;
    private final CourseLocks locks;
    private final WriteTransactions transactions;

    public ImportWorker(IndexPort index, DocumentQueryService documents, ChunkService chunks,
                        ChunkEmbeddingService embeddings, ImportJobService jobs,
                        CourseLocks locks, WriteTransactions transactions) {
        this.index = index;
        this.documents = documents;
        this.chunks = chunks;
        this.embeddings = embeddings;
        this.jobs = jobs;
        this.locks = locks;
        this.transactions = transactions;
    }

    /** 上传落库后投递；重放与失败资料不投递，避免重复活动任务。 */
    public void enqueue(UUID documentId) {
        try {
            workers.execute(() -> run(documentId));
        } catch (RejectedExecutionException ignored) {
            // 应用关闭时不再接收新任务；中断恢复属 B04。
        }
    }

    @PreDestroy
    public void shutdown() {
        workers.shutdownNow();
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
            long[] lastCheck = {Long.MIN_VALUE};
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
