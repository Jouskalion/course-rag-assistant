// 负责人 B。
package com.courseqa.documents.service;
import com.baomidou.mybatisplus.spring.service.impl.ServiceImpl;
import com.courseqa.common.CourseLocks;
import com.courseqa.common.ModelJson;
import com.courseqa.common.ServiceException;
import com.courseqa.contracts.dto.ApiError;
import com.courseqa.contracts.dto.Chunk;
import com.courseqa.contracts.dto.ChunkList;
import com.courseqa.contracts.dto.Document;
import com.courseqa.contracts.dto.DocumentList;
import com.courseqa.contracts.dto.DocumentPage;
import com.courseqa.contracts.dto.DocumentWarning;
import com.courseqa.contracts.dto.ImportAccepted;
import com.courseqa.contracts.dto.ImportJob;
import com.courseqa.contracts.dto.SlideOutline;
import com.courseqa.contracts.internal.ChunkDraft;
import com.courseqa.contracts.internal.ParsedPage;
import com.courseqa.contracts.port.IndexPort;
import com.courseqa.db.WriteTransactions;
import com.courseqa.documents.entity.ChunkEntity;
import com.courseqa.documents.entity.DocumentEntity;
import com.courseqa.documents.entity.DocumentPageEntity;
import com.courseqa.documents.entity.ImportJobEntity;
import com.courseqa.documents.entity.KnowledgeBaseEntity;
import com.courseqa.documents.repository.DocumentRepository;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;
@Service
public class DocumentService extends ServiceImpl<DocumentRepository, DocumentEntity> {
    private static final Logger LOG = LoggerFactory.getLogger(DocumentService.class);
    private static final int MAX_FILE_BYTES = 20 * 1024 * 1024;
    private static final int MAX_DOCUMENTS = 100;
    private static final int MAX_CHUNKS = 5000;
    private final Path dataRoot;
    private final KnowledgeBaseService knowledgeBaseService;
    private final DocumentPageService pageService;
    private final ChunkService chunkService;
    private final ImportJobService jobService;
    private final PdfPageExtractor extractor;
    private final PageChunker chunker;
    private final WriteTransactions transactions;
    private final CourseLocks locks;
    private final ImportWorker importWorker;
    private final IndexPort index;

    public DocumentService(KnowledgeBaseService knowledgeBaseService,
                           DocumentPageService pageService,
                           ChunkService chunkService,
                           ImportJobService jobService,
                           PdfPageExtractor extractor,
                           PageChunker chunker,
                           WriteTransactions transactions,
                           CourseLocks locks,
                           ImportWorker importWorker,
                           IndexPort index,
                           @Value("${app.home}") String appHome,
                           @Value("${app.data-dir}") String dataDir) {
        this.knowledgeBaseService = knowledgeBaseService;
        this.pageService = pageService;
        this.chunkService = chunkService;
        this.jobService = jobService;
        this.extractor = extractor;
        this.chunker = chunker;
        this.transactions = transactions;
        this.locks = locks;
        this.importWorker = importWorker;
        this.index = index;
        this.dataRoot = Path.of(appHome).toAbsolutePath().normalize().resolve(dataDir).normalize();
    }

    public UploadResult upload(UUID knowledgeBaseId, MultipartFile file, UUID clientRequestId) {
        String fileName = file.getOriginalFilename();
        if (fileName == null || fileName.isBlank()
                || fileName.codePointCount(0, fileName.length()) > 255) throw invalid("文件名须为 1 至 255 码点");
        byte[] bytes = readFile(file);
        String format = detectFormat(fileName, bytes);
        String requestId = key(clientRequestId);
        Accepted accepted = locks.withLock(knowledgeBaseId, () -> transactions.execute(() -> {
            // 课程校验与建资料共用锁和事务，避免检查后被删导致外键失败与孤儿文件。
            validateKnowledgeBase(knowledgeBaseId);
            DocumentEntity prior = lambdaQuery()
                    .eq(DocumentEntity::getKnowledgeBaseId, key(knowledgeBaseId))
                    .eq(DocumentEntity::getUploadClientRequestId, requestId)
                    .one();
            if (prior != null) return new Accepted(prior, true);
            long documents = lambdaQuery()
                    .eq(DocumentEntity::getKnowledgeBaseId, key(knowledgeBaseId))
                    .ne(DocumentEntity::getStatus, "deleted")
                    .count();
            if (documents >= MAX_DOCUMENTS) {
                throw new ServiceException("DOCUMENT_LIMIT_EXCEEDED", 409, "本课程未删除资料已达 100 份", false);
            }
            return create(knowledgeBaseId, fileName, requestId, bytes, format);
        }));
        if (accepted.replayed()) {
            DocumentEntity prior = accepted.document();
            return new UploadResult(false, replay(prior, bytes, fileName));
        }
        UUID documentId = UUID.fromString(accepted.document().getId());
        var receipt = new ImportAccepted(toDto(accepted.document()),
                toJob(jobService.getById(accepted.document().getActiveJobId())));
        importWorker.enqueue(documentId, this::parseAndStore);
        return new UploadResult(true, receipt);
    }

    private ImportAccepted replay(DocumentEntity prior, byte[] bytes, String fileName) {
        if ("deleted".equals(prior.getStatus())) throw conflict("原文件已删除不能复用该上传编号");
        if (!fileName.equals(prior.getFileName()) || !Arrays.equals(bytes, readStored(prior))) {
            throw conflict("相同上传编号对应不同内容");
        }
        return new ImportAccepted(toDto(prior), toJob(jobService.getById(prior.getActiveJobId())));
    }

    private static String detectFormat(String name, byte[] bytes) {
        String lower = name.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".ppt") || lower.endsWith(".pptx")) {
            boolean modern = lower.endsWith(".pptx");
            byte[] signature = modern ? new byte[]{'P', 'K', 3, 4}
                    : new byte[]{(byte) 0xd0, (byte) 0xcf, 0x11, (byte) 0xe0, (byte) 0xa1, (byte) 0xb1, 0x1a, (byte) 0xe1};
            if (bytes.length < signature.length || !Arrays.equals(bytes, 0, signature.length, signature, 0, signature.length)) {
                throw new ServiceException("INVALID_PRESENTATION", 415, "课件格式与内容不符，或文件已加密", false);
            }
            return modern ? "pptx" : "ppt";
        }
        if (bytes.length >= 5 && "%PDF-".equals(new String(bytes, 0, 5, StandardCharsets.US_ASCII))) return "pdf";
        throw new ServiceException("INVALID_PDF", 415, "请选择有效的 PDF、PPT 或 PPTX 文件", false);
    }

    private static String format(DocumentEntity doc) {
        String path = doc.getStorageRelpath();
        return path.substring(path.lastIndexOf('.') + 1);
    }

    private Accepted create(UUID knowledgeBaseId, String fileName, String requestId, byte[] bytes, String format) {
        String documentId = UUID.randomUUID().toString().toLowerCase(Locale.ROOT);
        String jobId = UUID.randomUUID().toString().toLowerCase(Locale.ROOT);
        String relpath = "documents/" + documentId + "." + format;
        store(bytes, relpath);
        Instant now = Instant.now();
        DocumentEntity document = new DocumentEntity();
        document.setId(documentId);
        document.setKnowledgeBaseId(key(knowledgeBaseId));
        document.setUploadClientRequestId(requestId);
        document.setFileName(fileName);
        document.setStorageRelpath(relpath);
        document.setFileSizeBytes((long) bytes.length);
        document.setPageCount(0);
        document.setChunkCount(0);
        document.setReservedChunkCount(0);
        document.setStatus("queued");
        document.setEnabled(1);
        document.setWarningsJson("[]");
        document.setCreatedAt(now);
        document.setUpdatedAt(now);
        save(document);
        ImportJobEntity job = new ImportJobEntity();
        job.setId(jobId);
        job.setDocumentId(documentId);
        job.setStatus("queued");
        job.setStage("queued");
        job.setPagesProcessed(0);
        job.setChunksEmbedded(0);
        job.setCreatedAt(now);
        jobService.save(job);
        document.setActiveJobId(jobId);
        updateById(document);
        return new Accepted(document, false);
    }

    public DocumentList list(UUID knowledgeBaseId, int page, int pageSize) {
        requirePage(page, pageSize);
        validateKnowledgeBase(knowledgeBaseId);
        long total = lambdaQuery()
                .eq(DocumentEntity::getKnowledgeBaseId, key(knowledgeBaseId))
                .ne(DocumentEntity::getStatus, "deleted")
                .count();
        long offset = ((long) page - 1) * pageSize;
        List<Document> items = lambdaQuery()
                .eq(DocumentEntity::getKnowledgeBaseId, key(knowledgeBaseId))
                .ne(DocumentEntity::getStatus, "deleted")
                .orderByDesc(DocumentEntity::getCreatedAt)
                .orderByAsc(DocumentEntity::getId)
                .last("LIMIT " + offset + "," + pageSize)
                .list()
                .stream()
                .map(this::toDto)
                .toList();
        return new DocumentList(items, page, pageSize, (int) total);
    }

    public Document get(UUID documentId) {
        DocumentEntity entity = getById(key(documentId));
        if (entity == null) throw notFound("资料不存在");
        return toDto(entity);
    }

    public ImportJob getJob(UUID jobId) {
        ImportJobEntity job = jobService.getById(key(jobId));
        if (job == null) throw notFound("导入任务不存在");
        return toJob(job);
    }

    /** 启停只作用于 ready 资料；状态提交后在同一课程锁内使检索缓存失效。 */
    public Document update(UUID documentId, Boolean enabled) {
        if (enabled == null) throw invalid("enabled 不能为空");
        DocumentEntity found = getById(key(documentId));
        if (found == null) throw notFound("资料不存在");
        UUID courseId = UUID.fromString(found.getKnowledgeBaseId());
        locks.withLock(courseId, () -> {
            transactions.execute(() -> {
                DocumentEntity current = getById(key(documentId));
                if (current == null) throw notFound("资料不存在");
                if (!"ready".equals(current.getStatus())) {
                    throw new ServiceException("DOCUMENT_NOT_READY", 409, "只有已就绪资料可以启停", false);
                }
                current.setEnabled(enabled ? 1 : 0);
                current.setUpdatedAt(Instant.now());
                updateById(current);
                return null;
            });
            index.invalidate(courseId);
            return null;
        });
        return toDto(getById(key(documentId)));
    }

    /** 删除先退出检索并取消导入，再异步清理文件与衍生数据；重复调用返回 200。 */
    public MutationResult delete(UUID documentId) {
        DocumentEntity found = getById(key(documentId));
        if (found == null) throw notFound("资料不存在");
        if ("deleted".equals(found.getStatus()) || "deleting".equals(found.getStatus())) {
            importWorker.enqueueCleanup(documentId);
            return new MutationResult(toDto(found), false);
        }
        UUID courseId = UUID.fromString(found.getKnowledgeBaseId());
        boolean[] changed = {false};
        locks.withLock(courseId, () -> {
            transactions.execute(() -> {
                DocumentEntity current = getById(key(documentId));
                if (current == null || "deleted".equals(current.getStatus())
                        || "deleting".equals(current.getStatus())) return null;
                Instant now = Instant.now();
                current.setEnabled(0);
                current.setStatus("deleting");
                current.setReservedChunkCount(0);
                current.setUpdatedAt(now);
                updateById(current);
                if (current.getActiveJobId() != null) {
                    ImportJobEntity job = jobService.getById(current.getActiveJobId());
                    if (job != null && ("queued".equals(job.getStatus()) || "running".equals(job.getStatus()))) {
                        job.setStatus("cancelled");
                        job.setFinishedAt(now);
                        jobService.updateById(job);
                    }
                }
                changed[0] = true;
                return null;
            });
            // 资料已禁用，必须让当前课程的检索快照失效，避免继续命中待删片段。
            if (changed[0]) index.invalidate(courseId);
            return null;
        });
        importWorker.enqueueCleanup(documentId);
        return new MutationResult(toDto(getById(key(documentId))), changed[0]);
    }

    /** failed/interrupted 重新导入；deleting 继续清理；已有活动任务不重复投递。 */
    public MutationResult retry(UUID documentId) {
        DocumentEntity found = getById(key(documentId));
        if (found == null) throw notFound("资料不存在");
        if ("deleted".equals(found.getStatus())) return new MutationResult(toDto(found), false);
        if ("deleting".equals(found.getStatus())) {
            importWorker.enqueueCleanup(documentId);
            return new MutationResult(toDto(found), false);
        }
        UUID courseId = UUID.fromString(found.getKnowledgeBaseId());
        boolean[] started = {false};
        locks.withLock(courseId, () -> {
            DocumentEntity current = getById(key(documentId));
            if (current == null) throw notFound("资料不存在");
            String status = current.getStatus();
            if ("deleted".equals(status)) return null;
            if ("deleting".equals(status)) {
                importWorker.enqueueCleanup(documentId);
                return null;
            }
            if ("ready".equals(status)) {
                throw new ServiceException("IMPORT_NOT_RETRYABLE", 409, "已就绪资料不能重试", false);
            }
            // queued/parsing/indexing 说明已有活动任务，复用其编号而不重复投递。
            if ("queued".equals(status) || "parsing".equals(status) || "indexing".equals(status)) return null;
            transactions.execute(() -> {
                DocumentEntity retrying = getById(key(documentId));
                if (retrying == null || !("failed".equals(retrying.getStatus())
                        || "interrupted".equals(retrying.getStatus()))) return null;
                // 失败原因可能被标记为不可主动重试（如 PDF_ENCRYPTED、PDF_NO_TEXT、CHUNK_LIMIT_EXCEEDED、
                // INTERNAL_ERROR），必须尊重持久化的 retryable，否则 IMPORT_NOT_RETRYABLE 形同虚设。
                ApiError previous = retrying.getErrorJson() == null ? null
                        : ModelJson.MAPPER.readValue(retrying.getErrorJson(), ApiError.class);
                if (previous != null && Boolean.FALSE.equals(previous.retryable())) {
                    throw new ServiceException("IMPORT_NOT_RETRYABLE", 409,
                            "该失败原因不支持主动重试：" + previous.message(), false);
                }
                // 文档必须与任务在同一事务内离开终态，否则轮询会看到无错误的 failed/interrupted，
                // 且进程在 parseAndStore 提交前退出时 recover 只扫 queued/parsing/indexing，会漏掉该资料。
                retrying.setStatus("queued");
                retrying.setUpdatedAt(Instant.now());
                updateById(retrying);
                // MP 默认 updateById 忽略 null 字段，setXxx(null) 不会写库；必须显式 SET col = NULL。
                lambdaUpdate().eq(DocumentEntity::getId, retrying.getId())
                        .set(DocumentEntity::getErrorJson, null).update();
                if (retrying.getActiveJobId() != null) {
                    ImportJobEntity job = jobService.getById(retrying.getActiveJobId());
                    if (job != null) {
                        job.setStatus("queued");
                        job.setStage("queued");
                        job.setPagesProcessed(0);
                        job.setChunksEmbedded(0);
                        jobService.updateById(job);
                        // 所有 attempt-specific 进度与时间一并复位，否则 queued 任务带着上次的页数与总数，
                        // 进程在重新解析前退出时这些旧值会留在 interrupted 任务上误导轮询。
                        jobService.lambdaUpdate().eq(ImportJobEntity::getId, job.getId())
                                .set(ImportJobEntity::getErrorJson, null)
                                .set(ImportJobEntity::getPagesTotal, null)
                                .set(ImportJobEntity::getChunksTotal, null)
                                .set(ImportJobEntity::getStartedAt, null)
                                .set(ImportJobEntity::getFinishedAt, null)
                                .update();
                    }
                }
                started[0] = true;
                return null;
            });
            return null;
        });
        if (started[0]) importWorker.enqueue(documentId, this::parseAndStore);
        return new MutationResult(toDto(getById(key(documentId))), started[0]);
    }

    public ChunkList listChunks(UUID documentId, int page, int pageSize) {
        requirePage(page, pageSize);
        DocumentEntity document = getById(key(documentId));
        if (document == null) throw notFound("资料不存在");
        long total = chunkService.lambdaQuery()
                .eq(ChunkEntity::getDocumentId, key(documentId))
                .count();
        long offset = ((long) page - 1) * pageSize;
        List<Chunk> items = chunkService.lambdaQuery()
                .eq(ChunkEntity::getDocumentId, key(documentId))
                .orderByAsc(ChunkEntity::getOrdinal)
                .last("LIMIT " + offset + "," + pageSize)
                .list()
                .stream()
                .map(chunk -> new Chunk(
                        UUID.fromString(chunk.getId()), documentId,
                        UUID.fromString(document.getKnowledgeBaseId()),
                        chunk.getOrdinal(), chunk.getPageNo(),
                        chunk.getCharStart(), chunk.getCharEnd(), chunk.getText()))
                .toList();
        return new ChunkList(items, page, pageSize, (int) total);
    }

    public DocumentPage getPage(UUID documentId, int pageNo) {
        if (pageNo < 1) throw invalid("页码须从 1 开始");
        DocumentPageEntity page = pageService.lambdaQuery()
                .eq(DocumentPageEntity::getDocumentId, key(documentId))
                .eq(DocumentPageEntity::getPageNo, pageNo)
                .one();
        if (page == null) throw notFound("该页不存在");
        return new DocumentPage(documentId, pageNo, page.getText(),
                page.getCharCount(), page.getExtractionStatus());
    }

    public Resource getFile(UUID documentId) {
        DocumentEntity document = getById(key(documentId));
        if (document == null || "deleted".equals(document.getStatus())
                || "deleting".equals(document.getStatus())) throw notFound("原文件不存在");
        Path file = resolved(document.getStorageRelpath());
        if (!Files.isRegularFile(file)) throw notFound("原文件不存在");
        return new FileSystemResource(file);
    }

    private DocumentEntity presentation(UUID id) {
        var doc = getById(key(id));
        if (doc == null || "deleted".equals(doc.getStatus()) || "deleting".equals(doc.getStatus())) throw notFound("课件已移除");
        if ("pdf".equals(format(doc))) throw invalid("请选择 PowerPoint 课件");
        return doc;
    }

    public byte[] slideImage(UUID id, int pageNo) {
        var doc = presentation(id);
        if (doc.getPageCount() == null || pageNo < 1 || pageNo > doc.getPageCount()) throw notFound("这张幻灯片尚不可用");
        return PresentationSlides.image(resolved(doc.getStorageRelpath()), pageNo);
    }

    public SlideOutline slideOutline(UUID id) {
        var doc = presentation(id);
        var pages = pageService.lambdaQuery().eq(DocumentPageEntity::getDocumentId, key(id))
                .orderByAsc(DocumentPageEntity::getPageNo).list().stream()
                .map(p -> new DocumentPage(id, p.getPageNo(), p.getText(), p.getCharCount(), p.getExtractionStatus())).toList();
        if (pages.isEmpty()) throw new ServiceException("DOCUMENT_NOT_READY", 409, "课件文字尚未解析完成", false);
        return new SlideOutline(id, doc.getFileName(), pages);
    }

    /** 上传和重试共用导入线程，耗时的 PDF 提取与切分不持有写事务或课程锁。 */
    public void parseAndStore(UUID documentId) {
        try {
            DocumentEntity task = transactions.execute(() -> beginParsing(documentId));
            if (task == null) return;
            Path file = resolved(task.getStorageRelpath());
            List<ParsedPage> pages = "pdf".equals(format(task)) ? extractor.extract(documentId, file)
                    : PresentationSlides.extract(documentId, file);
            List<ChunkDraft> chunks = chunker.split(documentId, pages);
            storeParsed(documentId, task.getActiveJobId(), pages, chunks);
        } catch (ServiceException failure) {
            markParseFailed(documentId, failure.asError());
        } catch (RuntimeException failure) {
            LOG.error("资料 {} 解析或保存失败", documentId, failure);
            markParseFailed(documentId, new ServiceException(
                    "INTERNAL_ERROR", 500, "资料解析或保存失败，请查看本机服务日志", false).asError());
        }
    }

    private DocumentEntity beginParsing(UUID documentId) {
        DocumentEntity current = getById(key(documentId));
        if (current == null || !"queued".equals(current.getStatus())) return null;
        ImportJobEntity job = jobService.getById(current.getActiveJobId());
        Instant now = Instant.now();
        current.setStatus("parsing");
        current.setUpdatedAt(now);
        updateById(current);
        job.setStatus("running");
        job.setStage("parsing");
        job.setStartedAt(now);
        jobService.updateById(job);
        return current;
    }

    private void storeParsed(UUID documentId, String jobId, List<ParsedPage> pages, List<ChunkDraft> chunks) {
        transactions.execute(() -> {
            // 提取期间可能已删除资料。复核后在同一事务中写页、片段与容量预留。
            DocumentEntity document = getById(key(documentId));
            if (document == null || !"parsing".equals(document.getStatus())
                    || !jobId.equals(document.getActiveJobId())) return null;
            checkChunkCapacity(chunks.size());
            pageService.lambdaUpdate()
                    .eq(DocumentPageEntity::getDocumentId, key(documentId))
                    .remove();
            chunkService.lambdaUpdate()
                    .eq(ChunkEntity::getDocumentId, key(documentId))
                    .remove();
            for (ParsedPage page : pages) {
                DocumentPageEntity entity = new DocumentPageEntity();
                entity.setId(UUID.randomUUID().toString().toLowerCase(Locale.ROOT));
                entity.setDocumentId(key(documentId));
                entity.setPageNo(page.pageNo());
                entity.setText(page.text());
                entity.setCharCount(page.text().codePointCount(0, page.text().length()));
                entity.setExtractionStatus(page.extractionStatus());
                pageService.save(entity);
            }
            Instant now = Instant.now();
            for (ChunkDraft chunk : chunks) {
                ChunkEntity entity = new ChunkEntity();
                entity.setId(chunk.chunkId().toString().toLowerCase(Locale.ROOT));
                entity.setDocumentId(key(documentId));
                entity.setOrdinal(chunk.ordinal());
                entity.setPageNo(chunk.pageNo());
                entity.setCharStart(chunk.charStart());
                entity.setCharEnd(chunk.charEnd());
                entity.setText(chunk.text());
                entity.setSearchText(chunk.searchText());
                entity.setCreatedAt(now);
                chunkService.save(entity);
            }
            document.setPageCount(pages.size());
            document.setChunkCount(chunks.size());
            document.setReservedChunkCount(chunks.size());
            document.setWarningsJson(ModelJson.MAPPER.writeValueAsString(warnings(pages)));
            document.setStatus("indexing");
            document.setUpdatedAt(now);
            updateById(document);
            ImportJobEntity job = jobService.getById(document.getActiveJobId());
            if (job != null) {
                job.setStage("indexing");
                job.setPagesProcessed(pages.size());
                job.setPagesTotal(pages.size());
                job.setChunksTotal(chunks.size());
                jobService.updateById(job);
            }
            return null;
        });
    }

    private void markParseFailed(UUID documentId, ApiError error) {
        transactions.execute(() -> {
            DocumentEntity document = getById(key(documentId));
            if (document == null || !("queued".equals(document.getStatus()) || "parsing".equals(document.getStatus()))) {
                return null;
            }
            Instant now = Instant.now();
            String errorJson = ModelJson.MAPPER.writeValueAsString(error);
            document.setStatus("failed");
            document.setErrorJson(errorJson);
            document.setUpdatedAt(now);
            updateById(document);
            ImportJobEntity job = jobService.getById(document.getActiveJobId());
            if (job != null) {
                job.setStatus("failed");
                job.setStage("parsing");
                job.setErrorJson(errorJson);
                job.setFinishedAt(now);
                jobService.updateById(job);
            }
            return null;
        });
    }

    private List<DocumentWarning> warnings(List<ParsedPage> pages) {
        return pages.stream()
                .filter(page -> !"text".equals(page.extractionStatus()))
                .map(page -> new DocumentWarning(
                        "empty".equals(page.extractionStatus()) ? "EMPTY_PAGE" : "LOW_TEXT",
                        page.pageNo(),
                        "empty".equals(page.extractionStatus()) ? "该页没有可提取文字" : "该页文字较少"))
                .toList();
    }

    private void checkChunkCapacity(int incoming) {
        long reserved = lambdaQuery()
                .eq(DocumentEntity::getStatus, "indexing")
                .select(DocumentEntity::getReservedChunkCount)
                .list()
                .stream()
                .mapToInt(value -> value.getReservedChunkCount() == null ? 0 : value.getReservedChunkCount())
                .sum();
        long ready = lambdaQuery()
                .eq(DocumentEntity::getStatus, "ready")
                .select(DocumentEntity::getChunkCount)
                .list()
                .stream()
                .mapToInt(value -> value.getChunkCount() == null ? 0 : value.getChunkCount())
                .sum();
        if (reserved + ready + incoming > MAX_CHUNKS) {
            throw new ServiceException("CHUNK_LIMIT_EXCEEDED", 409, "就绪加预留片段数超过 5000", false);
        }
    }

    private Document toDto(DocumentEntity entity) {
        List<DocumentWarning> warnings = entity.getWarningsJson() == null
                ? List.of()
                : ModelJson.MAPPER.readValue(entity.getWarningsJson(),
                        ModelJson.MAPPER.getTypeFactory().constructCollectionType(List.class, DocumentWarning.class));
        ApiError error = entity.getErrorJson() == null
                ? null : ModelJson.MAPPER.readValue(entity.getErrorJson(), ApiError.class);
        return new Document(
                UUID.fromString(entity.getId()),
                UUID.fromString(entity.getKnowledgeBaseId()),
                entity.getFileName(),
                entity.getFileSizeBytes().intValue(),
                entity.getPageCount(),
                entity.getChunkCount(),
                entity.getStatus(),
                entity.getEnabled() != null && entity.getEnabled() == 1,
                warnings,
                error,
                entity.getActiveJobId() == null ? null : UUID.fromString(entity.getActiveJobId()),
                entity.getCreatedAt(), entity.getUpdatedAt(), entity.getDeletedAt(), format(entity));
    }

    private ImportJob toJob(ImportJobEntity job) {
        if (job == null) return null;
        ApiError error = job.getErrorJson() == null
                ? null : ModelJson.MAPPER.readValue(job.getErrorJson(), ApiError.class);
        return new ImportJob(
                UUID.fromString(job.getId()), UUID.fromString(job.getDocumentId()),
                job.getStatus(), job.getStage(), job.getPagesProcessed(), job.getPagesTotal(),
                job.getChunksEmbedded(), job.getChunksTotal(), error,
                job.getCreatedAt(), job.getStartedAt(), job.getFinishedAt());
    }

    private byte[] readFile(MultipartFile file) {
        try {
            byte[] bytes = file.getBytes();
            if (bytes.length < 1 || bytes.length > MAX_FILE_BYTES) {
                throw new ServiceException("FILE_TOO_LARGE", 413, "每份资料须在 1 字节至 20 MiB 之间", false);
            }
            return bytes;
        } catch (IOException exception) {
            throw invalid("无法读取上传文件");
        }
    }

    private byte[] readStored(DocumentEntity document) {
        try {
            return Files.readAllBytes(resolved(document.getStorageRelpath()));
        } catch (IOException exception) {
            throw new ServiceException("NOT_FOUND", 404, "原文件不存在", false);
        }
    }

    private void store(byte[] bytes, String relpath) {
        Path target = resolved(relpath);
        try {
            Files.createDirectories(target.getParent());
            try (var output = Files.newOutputStream(target, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)) {
                // 文件与资料行共用上传的提交结果。事务回滚时也清理已写入的部分内容。
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override
                    public void afterCompletion(int status) {
                        if (status != STATUS_ROLLED_BACK) return;
                        try {
                            Files.deleteIfExists(target);
                        } catch (IOException failure) {
                            LOG.error("上传回滚后无法清理原文件 {}", target, failure);
                        }
                    }
                });
                output.write(bytes);
            }
        } catch (IOException exception) {
            throw new ServiceException("INTERNAL_ERROR", 500, "原文件保存失败", false);
        }
    }

    private Path resolved(String relpath) {
        Path file = dataRoot.resolve(relpath).normalize();
        if (!file.startsWith(dataRoot)) throw invalid("存储路径不合法");
        return file;
    }

    private void validateKnowledgeBase(UUID knowledgeBaseId) {
        KnowledgeBaseEntity entity = knowledgeBaseService.getById(key(knowledgeBaseId));
        if (entity == null) throw notFound("课程不存在");
    }

    private void requirePage(int page, int pageSize) {
        if (page < 1 || pageSize < 1 || pageSize > 100) throw invalid("分页参数不合法");
    }

    private String key(UUID id) { return id.toString().toLowerCase(Locale.ROOT); }

    private ServiceException notFound(String message) { return new ServiceException("NOT_FOUND", 404, message, false); }

    private ServiceException invalid(String message) { return new ServiceException("INVALID_REQUEST", 422, message, false); }

    private ServiceException pdfError(String code, String message) { return new ServiceException(code, 415, message, false); }

    private ServiceException conflict(String message) { return new ServiceException("IDEMPOTENCY_CONFLICT", 409, message, false); }

    private record Accepted(DocumentEntity document, boolean replayed) {
    }

    public record UploadResult(boolean created, ImportAccepted accepted) {
    }

    public record MutationResult(Document document, boolean created) {
    }
}
