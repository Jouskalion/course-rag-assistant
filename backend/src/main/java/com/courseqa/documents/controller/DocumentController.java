// 负责人 B。
package com.courseqa.documents.controller;
import com.courseqa.contracts.dto.ChunkList;
import com.courseqa.contracts.dto.Document;
import com.courseqa.contracts.dto.DocumentList;
import com.courseqa.contracts.dto.DocumentPage;
import com.courseqa.contracts.dto.DocumentUpdate;
import com.courseqa.contracts.dto.ImportAccepted;
import com.courseqa.contracts.dto.SlideOutline;
import org.springframework.http.MediaType;
import org.springframework.http.MediaTypeFactory;
import com.courseqa.documents.service.DocumentService;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
@RestController
@RequestMapping("/api/v1")
public class DocumentController {
    private final DocumentService service;

    public DocumentController(DocumentService service) {
        this.service = service;
    }

    @GetMapping(value = "/knowledge-bases/{knowledge_base_id}/documents")
    public ResponseEntity<DocumentList> listDocuments(
            @PathVariable(value = "knowledge_base_id") UUID knowledgeBaseId,
            @RequestParam(value = "page", defaultValue = "1") Integer page,
            @RequestParam(value = "page_size", defaultValue = "20") Integer pageSize) {
        return ResponseEntity.ok(service.list(knowledgeBaseId, page, pageSize));
    }

    @PostMapping(value = "/knowledge-bases/{knowledge_base_id}/documents", consumes = "multipart/form-data")
    public ResponseEntity<ImportAccepted> uploadDocument(
            @PathVariable(value = "knowledge_base_id") UUID knowledgeBaseId,
            @RequestPart("file") MultipartFile file,
            @RequestParam("client_request_id") UUID clientRequestId) {
        DocumentService.UploadResult result = service.upload(knowledgeBaseId, file, clientRequestId);
        return ResponseEntity.status(result.created() ? HttpStatus.ACCEPTED : HttpStatus.OK)
                .body(result.accepted());
    }

    @GetMapping(value = "/documents/{document_id}")
    public ResponseEntity<Document> getDocument(@PathVariable(value = "document_id") UUID documentId) {
        return ResponseEntity.ok(service.get(documentId));
    }

    @PatchMapping(value = "/documents/{document_id}")
    public ResponseEntity<Document> updateDocument(
            @PathVariable(value = "document_id") UUID documentId,
            @Valid @RequestBody DocumentUpdate body) {
        return ResponseEntity.ok(service.update(documentId, body.enabled()));
    }

    @DeleteMapping(value = "/documents/{document_id}")
    public ResponseEntity<Document> deleteDocument(@PathVariable(value = "document_id") UUID documentId) {
        DocumentService.MutationResult result = service.delete(documentId);
        return ResponseEntity.status(result.created() ? HttpStatus.ACCEPTED : HttpStatus.OK).body(result.document());
    }

    @GetMapping(value = "/documents/{document_id}/chunks")
    public ResponseEntity<ChunkList> listChunks(
            @PathVariable(value = "document_id") UUID documentId,
            @RequestParam(value = "page", defaultValue = "1") Integer page,
            @RequestParam(value = "page_size", defaultValue = "20") Integer pageSize) {
        return ResponseEntity.ok(service.listChunks(documentId, page, pageSize));
    }

    @GetMapping(value = "/documents/{document_id}/pages/{page_no}")
    public ResponseEntity<DocumentPage> getDocumentPage(
            @PathVariable(value = "document_id") UUID documentId,
            @PathVariable(value = "page_no") Integer pageNo) {
        return ResponseEntity.ok(service.getPage(documentId, pageNo));
    }

    @GetMapping(value = "/documents/{document_id}/file")
    public ResponseEntity<Resource> getDocumentFile(@PathVariable(value = "document_id") UUID documentId) {
        Resource file = service.getFile(documentId);
        return ResponseEntity.ok().contentType(MediaTypeFactory.getMediaType(file).orElse(MediaType.APPLICATION_OCTET_STREAM)).body(file);
    }

    @GetMapping(value = "/documents/{document_id}/slides/{page_no}/image", produces = "image/png")
    public byte[] slideImage(@PathVariable("document_id") UUID id, @PathVariable("page_no") int page) {
        return service.slideImage(id, page);
    }

    @GetMapping("/documents/{document_id}/slide-outline")
    public SlideOutline slideOutline(@PathVariable("document_id") UUID id) {
        return service.slideOutline(id);
    }

    @PostMapping(value = "/documents/{document_id}/retry")
    public ResponseEntity<Document> retryDocument(@PathVariable(value = "document_id") UUID documentId) {
        DocumentService.MutationResult result = service.retry(documentId);
        return ResponseEntity.status(result.created() ? HttpStatus.ACCEPTED : HttpStatus.OK).body(result.document());
    }
}
