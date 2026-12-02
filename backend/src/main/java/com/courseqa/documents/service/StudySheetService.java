package com.courseqa.documents.service;

import com.baomidou.mybatisplus.spring.service.impl.ServiceImpl;
import com.courseqa.common.CourseLocks;
import com.courseqa.common.ServiceException;
import com.courseqa.contracts.dto.StudySheet;
import com.courseqa.contracts.dto.StudySheetList;
import com.courseqa.contracts.dto.StudySheetSummary;
import com.courseqa.contracts.dto.StudySheetWrite;
import com.courseqa.db.WriteTransactions;
import com.courseqa.documents.entity.StudySheetEntity;
import com.courseqa.documents.repository.StudySheetRepository;
import java.time.Instant;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
public class StudySheetService extends ServiceImpl<StudySheetRepository, StudySheetEntity> {
    private final KnowledgeBaseService courses;
    private final DocumentService documents;
    private final CourseLocks locks;
    private final WriteTransactions writes;

    public StudySheetService(KnowledgeBaseService courses, DocumentService documents, CourseLocks locks, WriteTransactions writes) {
        this.courses = courses;
        this.documents = documents;
        this.locks = locks;
        this.writes = writes;
    }

    public StudySheetList list(UUID course) {
        if (courses.getById(course.toString()) == null) throw missing();
        var rows = lambdaQuery().select(StudySheetEntity::getId, StudySheetEntity::getKind, StudySheetEntity::getTitle,
                StudySheetEntity::getRevision, StudySheetEntity::getUpdatedAt)
                .eq(StudySheetEntity::getKnowledgeBaseId, course.toString()).orderByDesc(StudySheetEntity::getUpdatedAt)
                .orderByAsc(StudySheetEntity::getId).list();
        return new StudySheetList(rows.stream().map(row -> new StudySheetSummary(UUID.fromString(row.getId()), course,
                row.getKind(), row.getTitle(), row.getRevision(), Instant.parse(row.getUpdatedAt()))).toList());
    }

    public StudySheet get(UUID course, UUID id) {
        return toDto(course, id, owned(course, id));
    }

    public StudySheet put(UUID course, UUID id, StudySheetWrite body) {
        String title = body.title().strip();
        if (title.isEmpty()) throw StudyContent.invalid();
        var references = StudyContent.documentIds(body.kind(), body.content());
        return locks.withLock(course, () -> writes.execute(() -> {
            if (courses.getById(course.toString()) == null) throw missing();
            var row = getById(id.toString());
            boolean create = row == null;
            if (create) {
                if (body.expectedRevision() != 0) throw conflict();
                row = new StudySheetEntity();
                row.setId(id.toString());
                row.setKnowledgeBaseId(course.toString());
                row.setKind(body.kind());
                row.setRevision(0);
            } else {
                if (!course.toString().equals(row.getKnowledgeBaseId())) throw missing();
                if (!row.getKind().equals(body.kind())) throw conflict();
                if (row.getTitle().equals(title) && row.getContent().equals(body.content())) return toDto(course, id, row);
                if (!row.getRevision().equals(body.expectedRevision())) throw conflict();
            }
            for (UUID reference : references) {
                if (!documents.get(reference).knowledgeBaseId().equals(course)) {
                    throw new ServiceException("SCOPE_MISMATCH",409,"学习记录包含其他课程的资料。",false);
                }
            }
            row.setTitle(title);
            row.setContent(body.content());
            row.setRevision(row.getRevision() + 1);
            row.setUpdatedAt(Instant.now().toString());
            if (create) save(row); else updateById(row);
            return toDto(course, id, row);
        }));
    }

    public void delete(UUID course, UUID id, int revision) {
        locks.withLock(course, () -> writes.execute(() -> {
            var row = owned(course, id);
            if (row.getRevision() != revision) throw conflict();
            removeById(id.toString());
            return null;
        }));
    }

    private StudySheetEntity owned(UUID course, UUID id) {
        var row = getById(id.toString());
        if (row == null || !course.toString().equals(row.getKnowledgeBaseId())) throw missing();
        return row;
    }
    private StudySheet toDto(UUID course, UUID id, StudySheetEntity row) {
        return new StudySheet(id, course, row.getKind(), row.getTitle(), row.getRevision(),
                Instant.parse(row.getUpdatedAt()), row.getContent());
    }
    private static ServiceException missing() { return new ServiceException("NOT_FOUND", 404, "课程或学习记录不存在。", false); }
    private static ServiceException conflict() { return new ServiceException("IDEMPOTENCY_CONFLICT", 409, "这份记录已在其他窗口更改。可另存一份，或重新打开最新版本。", false); }
}
