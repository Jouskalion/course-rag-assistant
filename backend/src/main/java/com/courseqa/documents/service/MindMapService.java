package com.courseqa.documents.service;

import com.baomidou.mybatisplus.spring.service.impl.ServiceImpl;
import com.courseqa.common.CourseLocks;
import com.courseqa.common.ModelJson;
import com.courseqa.common.ServiceException;
import com.courseqa.contracts.dto.*;
import com.courseqa.db.WriteTransactions;
import com.courseqa.documents.entity.MindMapEntity;
import com.courseqa.documents.repository.MindMapRepository;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
public class MindMapService extends ServiceImpl<MindMapRepository, MindMapEntity> {
    private final KnowledgeBaseService courses;
    private final DocumentService documents;
    private final CourseLocks locks;
    private final WriteTransactions writes;

    public MindMapService(KnowledgeBaseService courses, DocumentService documents, CourseLocks locks, WriteTransactions writes) {
        this.courses = courses;
        this.documents = documents;
        this.locks = locks;
        this.writes = writes;
    }

    public void requireCourse(UUID course) {
        if (courses.getById(course.toString()) == null) throw missing();
    }

    public MindMapList list(UUID course) {
        requireCourse(course);
        var rows = lambdaQuery().select(MindMapEntity::getId, MindMapEntity::getTitle, MindMapEntity::getCreatedAt)
                .eq(MindMapEntity::getKnowledgeBaseId, course.toString()).orderByDesc(MindMapEntity::getCreatedAt)
                .orderByAsc(MindMapEntity::getId).list();
        return new MindMapList(rows.stream().map(row -> new MindMapSummary(UUID.fromString(row.getId()),
                row.getTitle(), Instant.parse(row.getCreatedAt()))).toList());
    }

    public SavedMindMap get(UUID course, UUID id) {
        var row = getById(id.toString());
        if (row == null || !course.toString().equals(row.getKnowledgeBaseId())) throw missing();
        return new SavedMindMap(id, course, Instant.parse(row.getCreatedAt()), ModelJson.MAPPER.readValue(row.getRootJson(), MapTopic.class));
    }

    public SavedMindMap saveVersion(UUID course, UUID id, MapTopic root) {
        Map<UUID, Document> referenced = new HashMap<>();
        var budget = new int[]{2500, 12000};
        validate(root, 0, budget);
        String json = ModelJson.MAPPER.writeValueAsString(root);
        if (json.length() > 4_000_000) throw limit();
        return locks.withLock(course, () -> writes.execute(() -> {
            requireCourse(course);
            var prior = getById(id.toString());
            if (prior != null) {
                if (!course.toString().equals(prior.getKnowledgeBaseId())) throw missing();
                if (!json.equals(prior.getRootJson())) throw new ServiceException("IDEMPOTENCY_CONFLICT", 409, "此版本已经保存，请另存为新版", false);
                return new SavedMindMap(id, course, Instant.parse(prior.getCreatedAt()), root);
            }
            verifySources(course, root, referenced);
            var row = new MindMapEntity();
            Instant now = Instant.now();
            row.setId(id.toString());
            row.setKnowledgeBaseId(course.toString());
            row.setTitle(root.title());
            row.setRootJson(json);
            row.setCreatedAt(now.toString());
            save(row);
            return new SavedMindMap(id, course, now, root);
        }));
    }

    private void verifySources(UUID course, MapTopic node, Map<UUID, Document> cache) {
        for (var src : node.sources()) {
            var doc = cache.computeIfAbsent(src.documentId(), documents::get);
            if (!course.equals(doc.knowledgeBaseId()) || doc.sourceFormat().equals("pdf")
                    || !doc.fileName().equals(src.fileName()) || doc.pageCount() == null || src.pageNo() > doc.pageCount()) {
                throw new ServiceException("SCOPE_MISMATCH", 409, "导图出处与课程课件或页码不一致", false);
            }
        }
        for (var child : node.children()) verifySources(course, child, cache);
    }

    static void validate(MapTopic n, int depth, int[] budget) {
        if (n == null || n.title() == null || n.title().isBlank() || n.title().codePointCount(0,n.title().length()) > 500
                || n.notes() == null || n.notes().codePointCount(0,n.notes().length()) > 16000 || n.children() == null || n.sources() == null
                || depth > 32 || --budget[0] < 0 || (budget[1] -= n.sources().size()) < 0) throw limit();
        for (var src : n.sources()) {
            if (src == null || src.documentId() == null || src.fileName() == null || src.pageNo() == null
                    || src.pageNo() < 1 || src.pageNo() > 200) throw limit();
        }
        for (var child : n.children()) validate(child, depth + 1, budget);
    }

    public void deleteVersion(UUID course, UUID id) {
        locks.withLock(course, () -> writes.execute(() -> {
            if (!lambdaUpdate().eq(MindMapEntity::getId,id.toString()).eq(MindMapEntity::getKnowledgeBaseId,course.toString()).remove()) throw missing();
            return null;
        }));
    }

    static ServiceException limit() {
        return new ServiceException("MAP_LIMIT_EXCEEDED", 422, "导图过大或节点超出文字、层级限制。请拆分导图或减少所选课件。", false);
    }
    private static ServiceException missing() { return new ServiceException("NOT_FOUND",404,"课程或导图不存在",false); }
}
