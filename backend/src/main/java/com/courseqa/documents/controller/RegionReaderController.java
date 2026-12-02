package com.courseqa.documents.controller;

import com.courseqa.contracts.dto.RegionRecognition;
import com.courseqa.documents.service.DocumentService;
import com.courseqa.documents.service.RegionRecognitionService;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/documents/{id}/pages/{page}/recognize-region")
public class RegionReaderController {
    private final DocumentService documents;
    private final RegionRecognitionService reader;
    public RegionReaderController(DocumentService documents, RegionRecognitionService reader) {
        this.documents = documents;
        this.reader = reader;
    }
    @PostMapping(consumes = "multipart/form-data")
    public RegionRecognition recognize(@PathVariable("id") UUID id, @PathVariable("page") int page,
                                       @RequestPart("image") MultipartFile image) {
        documents.getPage(id, page);
        return reader.read(image);
    }
}
