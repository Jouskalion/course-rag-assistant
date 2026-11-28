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
import com.courseqa.contracts.internal.ChunkDraft;
import com.courseqa.contracts.internal.ParsedPage;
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
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
@Service
public class DocumentService extends ServiceImpl<DocumentRepository, DocumentEntity> {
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

    public DocumentService(KnowledgeBaseService knowledgeBaseService,
                           DocumentPageService pageService,
                           ChunkService chunkService,
                           ImportJobService jobService,
                           PdfPageExtractor extractor,
                           PageChunker chunker,
                           WriteTransactions transactions,
                           CourseLocks locks,
                           ImportWorker importWorker,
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
        this.dataRoot = Path.of(appHome).toAbsolutePath().normalize().resolve(dataDir).normalize();
    }

    public UploadResult upload(UUID knowledgeBaseId, MultipartFile file, UUID clientRequestId) {
        String fileName = file.getOriginalFilename();
        if (fileName == null || fileName.isBlank()
                || fileName.codePointCount(0, fileName.length()) > 255) throw invalid("文件名须为 1 至 255 码点");
        byte[] bytes = readFile(file);
        if (bytes.length < 5 || !"%PDF-".equals(new String(bytes, 0, 5, StandardCharsets.US_ASCII))) {
            throw pdfError("INVALID_PDF", "文件不是有效的 PDF");
        }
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
            return create(knowledgeBaseId, fileName, requestId, bytes);
        }));
        if (accepted.replayed()) {
            DocumentEntity prior = accepted.document();
            return new UploadResult(false, replay(prior, bytes, fileName));
        }
        // PDF 解析在事务外执行，产物落库在 parseAndStore 的短事务内。
        UUID documentId = UUID.fromString(accepted.document().getId());
        parseAndStore(documentId);
        DocumentEntity fresh = getById(accepted.document().getId());
        // 解析成功进入 indexing 才投递向量任务；失败资料由 parseAndStore 自行标记。
        if ("indexing".equals(fresh.getStatus())) importWorker.enqueue(documentId);
        return new UploadResult(true,
                new ImportAccepted(toDto(fresh), toJob(jobService.getById(fresh.getActiveJobId()))));
    }

    private ImportAccepted replay(DocumentEntity prior, byte[] bytes, String fileName) {
        if ("deleted".equals(prior.getStatus())) throw conflict("原文件已删除不能复用该上传编号");
        if (!fileName.equals(prior.getFileName()) || !Arrays.equals(bytes, readStored(prior))) {
            throw conflict("相同上传编号对应不同内容");
        }
        return new ImportAccepted(toDto(prior), toJob(jobService.getById(prior.getActiveJobId())));
    }

    private Accepted create(UUID knowledgeBaseId, String fileName, String requestId, byte[] bytes) {
        String documentId = UUID.randomUUID().toString().toLowerCase(Locale.ROOT);
        String jobId = UUID.randomUUID().toString().toLowerCase(Locale.ROOT);
        String relpath = "documents/" + documentId + ".pdf";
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

    // 解析切分入口：页与片段在短事务内落库；容量检查与预留共用全局写锁，避免并发超额。
    public void parseAndStore(UUID documentId) {
        DocumentEntity document = getById(key(documentId));
        if (document == null) throw notFound("资料不存在");
        locks.withLock(UUID.fromString(document.getKnowledgeBaseId()), () -> {
            try {
                List<ParsedPage> pages = extractor.extract(documentId, resolved(document.getStorageRelpath()));
                List<ChunkDraft> chunks = chunker.split(documentId, pages);
                transactions.execute(() -> {
                    // 检查与预留必须在同一全局写事务内，否则不同课程同时通过检查后各自预留会突破上限。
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
                        job.setStatus("running");
                        job.setStage("indexing");
                        job.setPagesProcessed(pages.size());
                        job.setPagesTotal(pages.size());
                        job.setChunksTotal(chunks.size());
                        job.setStartedAt(now);
                        jobService.updateById(job);
                    }
                    return null;
                });
            } catch (ServiceException failure) {
                markFailed(document, failure.asError());
            }
            return null;
        });
    }

    private void markFailed(DocumentEntity document, ApiError error) {
        Instant now = Instant.now();
        transactions.execute(() -> {
            document.setStatus("failed");
            document.setErrorJson(ModelJson.MAPPER.writeValueAsString(error));
            document.setUpdatedAt(now);
            updateById(document);
            ImportJobEntity job = jobService.getById(document.getActiveJobId());
            if (job != null) {
                job.setStatus("failed");
                job.setStage("parsing");
                job.setErrorJson(ModelJson.MAPPER.writeValueAsString(error));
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
                entity.getCreatedAt(), entity.getUpdatedAt(), entity.getDeletedAt());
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
                throw new ServiceException("FILE_TOO_LARGE", 413, "单个 PDF 不能超过 20 MiB", false);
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
            Files.write(target, bytes);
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
}
