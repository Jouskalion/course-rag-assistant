// 负责人 B。
package com.courseqa.documents.repository;
import com.courseqa.common.ServiceException;
import com.courseqa.contracts.internal.CatalogChunk;
import com.courseqa.contracts.internal.CatalogData;
import com.courseqa.contracts.port.CatalogReadPort;
import com.courseqa.documents.entity.ChunkEmbeddingEntity;
import com.courseqa.documents.entity.ChunkEntity;
import com.courseqa.documents.entity.DocumentEntity;
import com.courseqa.documents.service.ChunkEmbeddingService;
import com.courseqa.documents.service.ChunkService;
import com.courseqa.documents.service.DocumentQueryService;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Repository;
@Repository
public class JdbcCatalogReader implements CatalogReadPort {
    private static final int DIMENSIONS = 1024;
    private final DocumentQueryService documents;
    private final ChunkService chunks;
    private final ChunkEmbeddingService embeddings;

    public JdbcCatalogReader(DocumentQueryService documents, ChunkService chunks,
                             ChunkEmbeddingService embeddings) {
        this.documents = documents;
        this.chunks = chunks;
        this.embeddings = embeddings;
    }

    /** 调用方 C 的快照注册表已持有同一课程锁；只读取 ready 且启用的资料。 */
    @Override
    public CatalogData load(UUID knowledgeBaseId) {
        String courseKey = key(knowledgeBaseId);
        List<DocumentEntity> ready = documents.lambdaQuery()
                .eq(DocumentEntity::getKnowledgeBaseId, courseKey)
                .eq(DocumentEntity::getStatus, "ready")
                .eq(DocumentEntity::getEnabled, 1)
                .isNull(DocumentEntity::getDeletedAt)
                .list();
        if (ready.isEmpty()) return new CatalogData(knowledgeBaseId, List.of());
        Map<String, DocumentEntity> byId = ready.stream()
                .collect(Collectors.toMap(DocumentEntity::getId, Function.identity()));
        List<ChunkEntity> rows = chunks.lambdaQuery()
                .in(ChunkEntity::getDocumentId, byId.keySet())
                .list();
        if (rows.isEmpty()) return new CatalogData(knowledgeBaseId, List.of());
        List<String> chunkIds = rows.stream().map(ChunkEntity::getId).toList();
        Map<String, ChunkEmbeddingEntity> vectors = embeddings.lambdaQuery()
                .in(ChunkEmbeddingEntity::getChunkId, chunkIds)
                .list().stream()
                .collect(Collectors.toMap(ChunkEmbeddingEntity::getChunkId, Function.identity()));
        List<CatalogChunk> result = new ArrayList<>();
        for (ChunkEntity row : rows) {
            DocumentEntity document = byId.get(row.getDocumentId());
            ChunkEmbeddingEntity stored = vectors.get(row.getId());
            if (document == null || stored == null) throw incomplete(row.getId(), "缺少已保存的向量");
            float[] vector = decode(stored.getVector());
            if (vector == null) throw incomplete(row.getId(), "向量长度或内容无效");
            result.add(new CatalogChunk(knowledgeBaseId,
                    UUID.fromString(document.getId()), UUID.fromString(row.getId()),
                    document.getFileName(), row.getPageNo(), row.getCharStart(), row.getCharEnd(),
                    row.getText(), row.getSearchText(), stored.getModel(), stored.getDimensions(), vector));
        }
        return new CatalogData(knowledgeBaseId, List.copyOf(result));
    }

    /** ready 资料的向量不齐时整份快照不可信，必须显式报错，不能静默漏掉源资料。 */
    private static ServiceException incomplete(String chunkId, String detail) {
        return new ServiceException("INTERNAL_ERROR", 500,
                "课程片段 " + chunkId + " 的快照不完整：" + detail + "，请修复该资料后重试", false);
    }

    /** B03 以小端 float32 写入；维度不符或非有限分量都不能进入快照。 */
    private static float[] decode(byte[] bytes) {
        if (bytes == null || bytes.length != DIMENSIONS * Float.BYTES) return null;
        ByteBuffer buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        float[] values = new float[DIMENSIONS];
        for (int i = 0; i < values.length; i++) {
            values[i] = buffer.getFloat();
            if (!Float.isFinite(values[i])) return null;
        }
        return values;
    }

    private static String key(UUID id) { return id.toString().toLowerCase(Locale.ROOT); }
}
